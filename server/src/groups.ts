import { type Accounts, AttemptLimit } from './accounts.js';
import type { Group, Invitation, User } from './api/schemas.js';
import type { Database } from './db.js';
import type { Events } from './events.js';
import { AppError, newId, notFound, now } from './util.js';

const MOST_PEOPLE = 20;
const MOST_GROUPS = 20;

/**
 * Group accounts, such as a couple or a family. Nobody signs in to one: people stay signed in as themselves and
 * join by accepting an invitation. To anyone outside a group it does not exist.
 */
export class Groups {
  /** Stops invitations being used to find out which usernames exist. */
  private readonly inviteLimit = new AttemptLimit(20, 15 * 60 * 1000);

  constructor(
    private readonly db: Database,
    private readonly accounts: Accounts,
    private readonly events: Events,
  ) {}

  /**
   * Copies an account's history, favorites and warnings into a group, for a household that used to share one
   * sign-in. Its password has to be given, and the account itself is left as it was.
   */
  async bringHistory(user: User, id: string, username: string, password: string, address: string) {
    this.requireCharge(user, id);
    const from = (await this.accounts.login(username, password, address)).id;
    return this.db.transaction(() => {
      // Where both have watched something, whichever was watched last wins.
      const watched = this.db.run(
        `INSERT INTO progress SELECT ?, item_id, position, duration, watched, updated_at
           FROM progress WHERE user_id = ?
         ON CONFLICT DO UPDATE SET position = excluded.position, duration = excluded.duration,
           watched = excluded.watched, updated_at = excluded.updated_at
         WHERE excluded.updated_at > progress.updated_at`,
        [id, from],
      );
      const favorites = this.db.run(
        `INSERT OR IGNORE INTO favorites SELECT ?, title_id, added_at FROM favorites WHERE user_id = ?
         ORDER BY rowid`,
        [id, from],
      );
      this.db.run('INSERT OR IGNORE INTO triggers SELECT ?, topic_id FROM triggers WHERE user_id = ?', [
        id,
        from,
      ]);
      return { watched, favorites };
    });
  }

  list(user: User): { groups: Group[]; invitations: Invitation[] } {
    const mine = this.db.all<{ id: string; joined_at: string | null; invited_by: string | null }>(
      `SELECT g.id, m.joined_at, m.invited_by FROM groups g JOIN group_members m ON m.group_id = g.id
       WHERE m.user_id = ? ORDER BY g.name COLLATE NOCASE, g.rowid`,
      [user.id],
    );
    return {
      groups: mine.filter((row) => row.joined_at).map((row) => this.describe(row.id)),
      invitations: mine
        .filter((row) => !row.joined_at)
        .map((row) => {
          const { id, name, members } = this.describe(row.id);
          const invitedBy = row.invited_by ? this.accounts.find([row.invited_by])[0]! : null;
          return { groupId: id, name, invitedBy, members };
        }),
    };
  }

  create(user: User, name: string): Group {
    this.requireRoom(user.id);
    const id = newId('grp');
    this.db.transaction(() => {
      this.db.run('INSERT INTO groups VALUES (?, ?, ?)', [id, name.trim(), now()]);
      this.db.run('INSERT INTO group_members VALUES (?, ?, NULL, ?)', [id, user.id, now()]);
    });
    this.announce([user.id]);
    return this.describe(id);
  }

  rename(user: User, id: string, name: string): Group {
    this.requireCharge(user, id);
    this.db.run('UPDATE groups SET name = ? WHERE id = ?', [name.trim(), id]);
    this.announce(this.everyone(id));
    return this.describe(id);
  }

  delete(user: User, id: string): void {
    this.requireCharge(user, id);
    const people = this.everyone(id);
    this.db.run('DELETE FROM groups WHERE id = ?', [id]);
    this.announce(people);
  }

  invite(user: User, id: string, username: string): Group {
    this.requireCharge(user, id);
    this.inviteLimit.use(user.id);
    const person = this.accounts.byUsername(username.trim());
    if (!person) throw new AppError(404, 'not_found', 'Nobody has that username. Check the spelling.');
    if (this.everyone(id).includes(person.id)) {
      throw new AppError(
        409,
        'already_invited',
        `${person.displayName} is already in this group or invited.`,
      );
    }
    if (this.everyone(id).length >= MOST_PEOPLE) {
      throw new AppError(409, 'group_full', `A group can have ${MOST_PEOPLE} people at most.`);
    }
    this.db.run('INSERT INTO group_members VALUES (?, ?, ?, NULL)', [id, person.id, user.id]);
    this.announce(this.everyone(id));
    return this.describe(id);
  }

  accept(user: User, id: string): Group {
    const invited = this.db.get(
      'SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ? AND joined_at IS NULL',
      [id, user.id],
    );
    if (!invited) throw notFound('That invitation');
    this.requireRoom(user.id);
    this.db.run('UPDATE group_members SET joined_at = ? WHERE group_id = ? AND user_id = ?', [
      now(),
      id,
      user.id,
    ]);
    this.announce(this.everyone(id));
    return this.describe(id);
  }

  /** Leaving, declining, or removing someone else. */
  remove(user: User, id: string, userId: string): void {
    if (userId !== user.id) this.requireCharge(user, id);
    const people = this.everyone(id);
    if (!people.includes(userId)) throw notFound(userId === user.id ? 'That group' : 'That person');
    this.db.transaction(() => {
      this.db.run('DELETE FROM group_members WHERE group_id = ? AND user_id = ?', [id, userId]);
      // Their rounds end, so nobody is left waiting for them. Matches already made are kept.
      this.db.run(
        `UPDATE swipe_rounds SET closed_at = ? WHERE group_id = ? AND closed_at IS NULL
         AND id IN (SELECT round_id FROM swipe_people WHERE user_id = ?)`,
        [now(), id, userId],
      );
      this.deleteEmpty();
    });
    this.announce(people);
  }

  /** Deleting an account takes it out of its groups, and may leave one with nobody in it. */
  tidyAfterAccount(): void {
    this.deleteEmpty();
    for (const listener of this.accounts.list()) this.announce([listener.id]);
  }

  /** The members of a group, for someone who is one of them. */
  memberIds(user: User, id: string): string[] {
    const members = this.members(id);
    if (!members.includes(user.id)) throw notFound('That group');
    return members;
  }

  private members(id: string): string[] {
    return this.db
      .all<{ user_id: string }>(
        `SELECT user_id FROM group_members WHERE group_id = ? AND joined_at IS NOT NULL
         ORDER BY joined_at, rowid`,
        [id],
      )
      .map((row) => row.user_id);
  }

  /** Members and people invited. */
  private everyone(id: string): string[] {
    return this.db
      .all<{ user_id: string }>('SELECT user_id FROM group_members WHERE group_id = ? ORDER BY rowid', [id])
      .map((row) => row.user_id);
  }

  private describe(id: string): Group {
    const { name } = this.db.get<{ name: string }>('SELECT name FROM groups WHERE id = ?', [id])!;
    const members = this.members(id);
    const invited = this.everyone(id).filter((person) => !members.includes(person));
    return {
      id,
      name,
      ownerId: members[0]!,
      members: this.accounts.find(members),
      invited: this.accounts.find(invited),
    };
  }

  private requireCharge(user: User, id: string): void {
    const [owner] = this.memberIds(user, id);
    if (owner !== user.id) {
      throw new AppError(403, 'not_in_charge', 'Only the person in charge of this group can do that.');
    }
  }

  private requireRoom(userId: string): void {
    const { count } = this.db.get<{ count: number }>(
      'SELECT count(*) AS count FROM group_members WHERE user_id = ? AND joined_at IS NOT NULL',
      [userId],
    )!;
    if (count >= MOST_GROUPS) {
      throw new AppError(409, 'too_many_groups', `You can be in ${MOST_GROUPS} groups at most.`);
    }
  }

  private deleteEmpty(): void {
    this.db.run(
      `DELETE FROM groups WHERE NOT EXISTS (
         SELECT 1 FROM group_members m WHERE m.group_id = groups.id AND m.joined_at IS NOT NULL)`,
    );
  }

  private announce(userIds: string[]): void {
    this.events.send(userIds, { type: 'groups.changed' });
  }
}
