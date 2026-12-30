import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import type { Signup, User } from './api/schemas.js';
import type { Database } from './db.js';
import { AppError, newId, notFound, now } from './util.js';

type Client = 'web' | 'tv';

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  color: string;
  password_hash: string;
  is_admin: number;
}

interface SignupRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  created_at: string;
}

interface Pairing {
  code: string;
  deviceName: string;
  expiresAt: number;
  token: string | null;
  user: User | null;
}

export interface SignedIn {
  user: User;
  deviceId: string;
  /** The group this device is watching as, if any. */
  watching: string | null;
  /** Whose history, favorites and warnings the device shows: the group's, or else the person's. */
  viewer: string;
}

const DAY = 24 * 60 * 60 * 1000;
const IDLE_LIMIT: Record<Client, number> = { web: 90 * DAY, tv: 365 * DAY };
const PAIRING_MINUTES = 10;
/** Requests for an account. The limits stop someone filling the list an admin has to read. */
const SIGNUPS_WAITING = 20;
const SIGNUPS_WAITING_PER_ADDRESS = 3;
const SIGNUP_KEPT = 14 * DAY;
const COLORS = ['#e2725b', '#3d8b8b', '#d9a441', '#7a6bb0', '#5b8c5a', '#c05c7e'];
// No 0, O, 1, I or L, which look alike on a TV across the room.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, 32, SCRYPT, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}:${(await deriveKey(password, salt)).toString('base64')}`;
}

async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [salt = '', key = ''] = stored.split(':');
  return timingSafeEqual(await deriveKey(password, Buffer.from(salt, 'base64')), Buffer.from(key, 'base64'));
}

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/** Refuses after too many attempts in a while, to stop passwords and codes being guessed. */
export class AttemptLimit {
  private readonly attempts = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  use(key: string): void {
    const time = Date.now();
    for (const [other, entry] of this.attempts) if (entry.resetAt <= time) this.attempts.delete(other);
    const entry = this.attempts.get(key) ?? { count: 0, resetAt: time + this.windowMs };
    if (entry.count >= this.max) {
      throw new AppError(429, 'too_many_attempts', 'Too many attempts. Wait a few minutes and try again.');
    }
    entry.count++;
    this.attempts.set(key, entry);
  }

  clear(key: string): void {
    this.attempts.delete(key);
  }
}

export class Accounts {
  private readonly pairings = new Map<string, Pairing>();
  private readonly loginLimit = new AttemptLimit(10, 15 * 60 * 1000);
  private readonly codeLimit = new AttemptLimit(10, 15 * 60 * 1000);
  private readonly pairingLimit = new AttemptLimit(30, 15 * 60 * 1000);
  private readonly signupLimit = new AttemptLimit(10, 60 * 60 * 1000);
  private readonly unknownUserHash = hashPassword(randomBytes(16).toString('hex'));

  constructor(private readonly db: Database) {}

  setupRequired(): boolean {
    return !this.db.get('SELECT 1 FROM users LIMIT 1');
  }

  async setup(input: { username: string; displayName: string; password: string }): Promise<User> {
    const passwordHash = await hashPassword(input.password);
    // Checked after the slow step, so two requests at once cannot both succeed.
    if (!this.setupRequired()) {
      throw new AppError(409, 'already_set_up', 'This server has already been set up.');
    }
    return this.insert({ ...input, isAdmin: true, passwordHash });
  }

  async create(input: {
    username: string;
    displayName: string;
    password: string;
    isAdmin?: boolean;
  }): Promise<User> {
    const passwordHash = await hashPassword(input.password);
    return this.insert({ ...input, isAdmin: input.isAdmin ?? false, passwordHash });
  }

  async login(username: string, password: string, address: string): Promise<User> {
    const key = `${address} ${username.toLowerCase()}`;
    this.loginLimit.use(key);
    const row = this.db.get<UserRow>('SELECT * FROM users WHERE username = ?', [username]);
    // Doing the same work for an unknown name avoids revealing which names exist.
    const waiting = row ? undefined : this.signupByUsername(username);
    const stored = row?.password_hash ?? waiting?.password_hash ?? (await this.unknownUserHash);
    const matches = await passwordMatches(password, stored);
    // Only said to someone who knows the password they asked with.
    if (waiting && matches) {
      throw new AppError(403, 'awaiting_approval', 'An admin has not approved your account yet.');
    }
    if (!row || !matches) {
      throw new AppError(401, 'wrong_login', 'That username and password do not match.');
    }
    this.loginLimit.clear(key);
    return toUser(row);
  }

  /**
   * Asks for an account. Nothing can be done with it until an admin approves it, and it is never an admin.
   */
  async requestAccount(
    input: { username: string; displayName: string; password: string },
    address: string,
  ): Promise<void> {
    this.signupLimit.use(address);
    // Checked before the slow step to save work, and again after it, as other requests may have got in.
    this.requireRoomFor(input.username, address);
    const passwordHash = await hashPassword(input.password);
    this.requireRoomFor(input.username, address);
    this.db.run(
      `INSERT INTO signups (id, username, display_name, password_hash, address, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [newId('sig'), input.username, input.displayName, passwordHash, address, now()],
    );
  }

  /** The accounts waiting for an admin, the oldest first. */
  signups(): Signup[] {
    this.dropOldSignups();
    return this.db.all<SignupRow>('SELECT * FROM signups ORDER BY created_at, rowid').map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      createdAt: row.created_at,
    }));
  }

  approveSignup(id: string): User {
    this.dropOldSignups();
    return this.db.transaction(() => {
      const row = this.db.get<SignupRow>('SELECT * FROM signups WHERE id = ?', [id]);
      if (!row) throw notFound('That request');
      return this.insert({
        username: row.username,
        displayName: row.display_name,
        passwordHash: row.password_hash,
        isAdmin: false,
      });
    });
  }

  rejectSignup(id: string): void {
    if (!this.db.run('DELETE FROM signups WHERE id = ?', [id])) throw notFound('That request');
  }

  private signupByUsername(username: string): SignupRow | undefined {
    this.dropOldSignups();
    return this.db.get<SignupRow>('SELECT * FROM signups WHERE username = ?', [username]);
  }

  private dropOldSignups(): void {
    this.db.run('DELETE FROM signups WHERE created_at < ?', [
      new Date(Date.now() - SIGNUP_KEPT).toISOString(),
    ]);
  }

  private requireRoomFor(username: string, address: string): void {
    if (this.setupRequired()) {
      throw new AppError(409, 'not_set_up', 'This server has not been set up yet.');
    }
    if (this.byUsername(username) || this.signupByUsername(username)) {
      throw new AppError(409, 'username_taken', 'That username is already in use.');
    }
    const { total, mine } = this.db.get<{ total: number; mine: number }>(
      'SELECT count(*) AS total, count(*) FILTER (WHERE address = ?) AS mine FROM signups',
      [address],
    )!;
    if (total >= SIGNUPS_WAITING || mine >= SIGNUPS_WAITING_PER_ADDRESS) {
      throw new AppError(
        429,
        'too_many_requests',
        'Too many accounts are waiting for approval. Ask an admin to look at them.',
      );
    }
  }

  /** Signs a device in and returns its token. Only a hash of the token is stored. */
  addDevice(userId: string, client: Client, name: string): string {
    const token = randomBytes(32).toString('base64url');
    this.db.run(
      `INSERT INTO devices (id, token_hash, user_id, name, client, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [newId('dev'), hashToken(token), userId, name, client, now(), now()],
    );
    return token;
  }

  authenticate(token: string): SignedIn | null {
    const row = this.db.get<
      UserRow & { device_id: string; client: Client; last_seen_at: string; watching: string | null }
    >(
      // Only counts while the person is still in the group.
      `SELECT users.*, devices.id AS device_id, devices.client, devices.last_seen_at, m.group_id AS watching
       FROM devices JOIN users ON users.id = devices.user_id
       LEFT JOIN group_members m ON m.group_id = devices.watching AND m.user_id = devices.user_id
         AND m.joined_at IS NOT NULL
       WHERE token_hash = ?`,
      [hashToken(token)],
    );
    if (!row) return null;
    const idle = Date.now() - Date.parse(row.last_seen_at);
    if (idle > IDLE_LIMIT[row.client]) {
      this.db.run('DELETE FROM devices WHERE id = ?', [row.device_id]);
      return null;
    }
    if (idle > 5 * 60 * 1000) {
      this.db.run('UPDATE devices SET last_seen_at = ? WHERE id = ?', [now(), row.device_id]);
    }
    const { watching } = row;
    return { user: toUser(row), deviceId: row.device_id, watching, viewer: watching ?? row.id };
  }

  /** Makes a device watch as a group, or as the person again. Membership is checked by the caller. */
  watch(deviceId: string, groupId: string | null): void {
    this.db.run('UPDATE devices SET watching = ? WHERE id = ?', [groupId, deviceId]);
  }

  async changePassword(signedIn: SignedIn, current: string, next: string): Promise<void> {
    const { id } = signedIn.user;
    this.loginLimit.use(id);
    const row = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
    if (!row || !(await passwordMatches(current, row.password_hash))) {
      throw new AppError(403, 'wrong_password', 'Your current password is not right.');
    }
    this.loginLimit.clear(id);
    const passwordHash = await hashPassword(next);
    this.db.transaction(() => {
      this.db.run('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, id]);
      this.db.run('DELETE FROM devices WHERE user_id = ? AND id <> ?', [id, signedIn.deviceId]);
    });
  }

  update(userId: string, changes: { displayName?: string; color?: string }): User {
    this.db.run(
      'UPDATE users SET display_name = coalesce(?, display_name), color = coalesce(?, color) WHERE id = ?',
      [changes.displayName ?? null, changes.color ?? null, userId],
    );
    return this.find([userId])[0]!;
  }

  list(): User[] {
    return this.db.all<UserRow>('SELECT * FROM users ORDER BY created_at').map(toUser);
  }

  byUsername(username: string): User | undefined {
    const row = this.db.get<UserRow>('SELECT * FROM users WHERE username = ?', [username]);
    return row && toUser(row);
  }

  /** The accounts with these ids, in the same order. Unknown ids are left out. */
  find(ids: string[]): User[] {
    const everyone = new Map(this.list().map((user) => [user.id, user]));
    return ids.flatMap((id) => everyone.get(id) ?? []);
  }

  delete(userId: string): void {
    if (!this.db.run('DELETE FROM users WHERE id = ?', [userId])) throw notFound('That account');
  }

  devices(signedIn: SignedIn) {
    return this.db
      .all<{ id: string; name: string; client: Client; created_at: string; last_seen_at: string }>(
        'SELECT * FROM devices WHERE user_id = ? ORDER BY last_seen_at DESC',
        [signedIn.user.id],
      )
      .map((row) => ({
        id: row.id,
        name: row.name,
        client: row.client,
        createdAt: row.created_at,
        lastSeenAt: row.last_seen_at,
        current: row.id === signedIn.deviceId,
      }));
  }

  removeDevice(userId: string, deviceId: string): void {
    if (!this.db.run('DELETE FROM devices WHERE id = ? AND user_id = ?', [deviceId, userId])) {
      throw notFound('That device');
    }
  }

  startPairing(deviceName: string, address: string) {
    this.pairingLimit.use(address);
    for (const [secret, pairing] of this.pairings) {
      if (pairing.expiresAt < Date.now()) this.pairings.delete(secret);
    }
    const secret = randomBytes(32).toString('base64url');
    const code = Array.from({ length: 6 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
    const expiresAt = Date.now() + PAIRING_MINUTES * 60 * 1000;
    this.pairings.set(secret, { code, deviceName, expiresAt, token: null, user: null });
    return { code, secret, expiresAt: new Date(expiresAt).toISOString(), pollIntervalSeconds: 3 };
  }

  pollPairing(secret: string) {
    const pairing = this.pairings.get(secret);
    if (!pairing || pairing.expiresAt < Date.now()) {
      return { status: 'expired' as const, token: null, user: null };
    }
    if (!pairing.token) return { status: 'waiting' as const, token: null, user: null };
    this.pairings.delete(secret);
    return { status: 'approved' as const, token: pairing.token, user: pairing.user };
  }

  approvePairing(user: User, code: string): string {
    this.codeLimit.use(user.id);
    const wanted = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const pairing = [...this.pairings.values()].find(
      (candidate) => candidate.code === wanted && !candidate.token && candidate.expiresAt > Date.now(),
    );
    if (!pairing) throw new AppError(404, 'wrong_code', 'That code is not right, or it has run out.');
    this.codeLimit.clear(user.id);
    pairing.token = this.addDevice(user.id, 'tv', pairing.deviceName);
    pairing.user = user;
    return pairing.deviceName;
  }

  private insert(input: {
    username: string;
    displayName: string;
    isAdmin: boolean;
    passwordHash: string;
  }): User {
    if (this.db.get('SELECT 1 FROM users WHERE username = ?', [input.username])) {
      throw new AppError(409, 'username_taken', 'That username is already in use.');
    }
    // An admin adding someone by hand answers any request for the same name.
    this.db.run('DELETE FROM signups WHERE username = ?', [input.username]);
    const id = newId('usr');
    const color = COLORS[this.list().length % COLORS.length]!;
    this.db.run(
      `INSERT INTO users (id, username, display_name, color, password_hash, is_admin, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, input.username, input.displayName, color, input.passwordHash, input.isAdmin ? 1 : 0, now()],
    );
    return this.find([id])[0]!;
  }
}

const toUser = (row: UserRow): User => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name,
  color: row.color,
  isAdmin: row.is_admin === 1,
});
