import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import type { User } from './api/schemas.js';
import type { Database } from './db.js';
import { matchingStep, newSecret, setupLink } from './phone-code.js';
import { AppError, newId, notFound, now } from './util.js';

type Client = 'web' | 'tv';

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  color: string;
  password_hash: string;
  is_admin: number;
  /** Null until this person has set their phone up. */
  phone_secret: string | null;
  /** The moment of the last code used, so that no code works twice. */
  phone_step: number;
}

interface Pairing {
  code: string;
  deviceName: string;
  expiresAt: number;
  token: string | null;
  user: User | null;
}

interface Login {
  username: string;
  password: string;
  phoneCode?: string;
  address: string;
  /** From the internet, which also needs a code from the person's phone. */
  away: boolean;
}

export interface SignedIn {
  user: User;
  deviceId: string;
}

const DAY = 24 * 60 * 60 * 1000;
const IDLE_LIMIT: Record<Client, number> = { web: 90 * DAY, tv: 365 * DAY };
const PAIRING_MINUTES = 10;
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
class AttemptLimit {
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
  /** Shared by everyone on the internet, so that using many addresses does not allow more guesses. */
  private readonly awayLimit = new AttemptLimit(100, 15 * 60 * 1000);
  private readonly phoneCodeLimit = new AttemptLimit(10, 15 * 60 * 1000);
  /** Phones being set up, by person. */
  private readonly newPhones = new Map<string, string>();
  private readonly codeLimit = new AttemptLimit(10, 15 * 60 * 1000);
  private readonly pairingLimit = new AttemptLimit(30, 15 * 60 * 1000);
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

  async login({ username, password, phoneCode, address, away }: Login): Promise<User> {
    if (away) this.awayLimit.use('everyone');
    const key = `${address} ${username.toLowerCase()}`;
    this.loginLimit.use(key);
    const row = this.db.get<UserRow>('SELECT * FROM users WHERE username = ?', [username]);
    // Doing the same work for an unknown name avoids revealing which names exist.
    const matches = await passwordMatches(password, row?.password_hash ?? (await this.unknownUserHash));
    if (!row || !matches) {
      throw new AppError(401, 'wrong_login', 'That username and password do not match.');
    }
    this.loginLimit.clear(key);
    if (away) this.checkPhoneCode(row, phoneCode);
    return toUser(row);
  }

  private checkPhoneCode(row: UserRow, code: string | undefined): void {
    if (!row.phone_secret) {
      throw new AppError(
        403,
        'phone_code_not_set_up',
        'Signing in away from home needs a code from your phone. Set that up in Settings when you are home.',
      );
    }
    if (!code) throw new AppError(401, 'phone_code_needed', 'Type the 6-digit code from your phone.');
    this.phoneCodeLimit.use(row.id);
    const step = matchingStep(row.phone_secret, code, row.phone_step);
    if (step === null) throw wrongPhoneCode();
    this.phoneCodeLimit.clear(row.id);
    this.db.run('UPDATE users SET phone_step = ? WHERE id = ?', [step, row.id]);
  }

  phoneCodeOn(userId: string): boolean {
    return !!this.db.get('SELECT 1 FROM users WHERE id = ? AND phone_secret IS NOT NULL', [userId]);
  }

  async startPhoneCode(user: User, password: string) {
    await this.checkPassword(user.id, password);
    const secret = newSecret();
    this.newPhones.set(user.id, secret);
    return { secret, link: setupLink(secret, user.username) };
  }

  confirmPhoneCode(user: User, code: string): void {
    const secret = this.newPhones.get(user.id);
    if (!secret) throw new AppError(409, 'not_started', 'Start setting up your phone again.');
    const step = matchingStep(secret, code, 0);
    if (step === null) throw wrongPhoneCode();
    this.newPhones.delete(user.id);
    this.db.run('UPDATE users SET phone_secret = ?, phone_step = ? WHERE id = ?', [secret, step, user.id]);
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
    const row = this.db.get<UserRow & { device_id: string; client: Client; last_seen_at: string }>(
      `SELECT users.*, devices.id AS device_id, devices.client, devices.last_seen_at
       FROM devices JOIN users ON users.id = devices.user_id WHERE token_hash = ?`,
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
    return { user: toUser(row), deviceId: row.device_id };
  }

  async changePassword(signedIn: SignedIn, current: string, next: string): Promise<void> {
    const { id } = signedIn.user;
    await this.checkPassword(id, current);
    const passwordHash = await hashPassword(next);
    this.db.transaction(() => {
      this.db.run('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, id]);
      this.db.run('DELETE FROM devices WHERE user_id = ? AND id <> ?', [id, signedIn.deviceId]);
    });
  }

  /** Asks a signed-in person for their password again, before a change that matters. */
  private async checkPassword(id: string, password: string): Promise<void> {
    this.loginLimit.use(id);
    const row = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
    if (!row || !(await passwordMatches(password, row.password_hash))) {
      throw new AppError(403, 'wrong_password', 'Your current password is not right.');
    }
    this.loginLimit.clear(id);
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

const wrongPhoneCode = () =>
  new AppError(401, 'wrong_phone_code', 'That code is not right. Wait for the next one and try again.');

const toUser = (row: UserRow): User => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name,
  color: row.color,
  isAdmin: row.is_admin === 1,
});
