import type { Accounts } from './accounts.js';
import type { Movie, SwipeCard, SwipeFilters, SwipeRound, User } from './api/schemas.js';
import type { Database } from './db.js';
import type { Events } from './events.js';
import type { Groups } from './groups.js';
import type { Library } from './library/library.js';
import { AppError, newId, notFound, now } from './util.js';

interface RoundRow {
  id: string;
  created_by: string;
  created_at: string;
  closed_at: string | null;
  filters: string;
  group_id: string | null;
}

/**
 * Who may see a round. A group's rounds belong to whoever is in the group now; a round without a group belongs
 * to the people who were in it.
 */
const VISIBLE = `
  CASE WHEN r.group_id IS NULL
    THEN EXISTS (SELECT 1 FROM swipe_people p WHERE p.round_id = r.id AND p.user_id = :user)
    ELSE EXISTS (SELECT 1 FROM group_members m
      WHERE m.group_id = r.group_id AND m.user_id = :user AND m.joined_at IS NOT NULL)
  END`;

/** Films that everyone in a round has swiped right on. */
const MATCHES = `
  SELECT movie_id, max(voted_at) AS matched_at FROM swipe_votes
  WHERE round_id = :round AND liked = 1 GROUP BY movie_id
  HAVING count(*) = (SELECT count(*) FROM swipe_people WHERE round_id = :round)`;

/** Swiping through films to find ones that everybody wants to watch. */
export class Swiping {
  constructor(
    private readonly db: Database,
    private readonly accounts: Accounts,
    private readonly groups: Groups,
    private readonly library: Library,
    private readonly events: Events,
  ) {}

  create(
    user: User,
    groupId: string,
    participantIds: string[] | undefined,
    filters: SwipeFilters,
  ): SwipeRound {
    const members = this.groups.memberIds(user, groupId);
    const people = [...new Set(participantIds ?? members)];
    if (!people.includes(user.id) || people.length < 2) {
      throw new AppError(400, 'wrong_participants', 'A round needs you and at least one other person.');
    }
    if (!people.every((person) => members.includes(person))) {
      throw new AppError(400, 'wrong_participants', 'Everyone swiping has to be in the group.');
    }
    // What the group has watched together counts as seen too.
    const movies = this.pick([...people, groupId], filters);
    if (movies.length === 0) {
      throw new AppError(409, 'no_films', 'No films fit those choices. Try fewer filters.');
    }

    const id = newId('rnd');
    this.db.transaction(() => {
      this.db.run('INSERT INTO swipe_rounds VALUES (?, ?, ?, NULL, ?, ?)', [
        id,
        user.id,
        now(),
        JSON.stringify(filters),
        groupId,
      ]);
      for (const person of people) this.db.run('INSERT INTO swipe_people VALUES (?, ?)', [id, person]);
      movies.forEach((movie, position) => {
        this.db.run('INSERT INTO swipe_cards VALUES (?, ?, ?)', [id, movie, position]);
      });
    });
    return this.announce(id);
  }

  list(user: User): SwipeRound[] {
    return this.db
      .all<RoundRow>(
        `SELECT r.* FROM swipe_rounds r WHERE ${VISIBLE} ORDER BY r.created_at DESC, r.rowid DESC LIMIT 50`,
        { user: user.id },
      )
      .map((row) => this.describe(row));
  }

  get(user: User, id: string): SwipeRound {
    return this.describe(this.find(user, id));
  }

  cards(user: User, viewer: string, id: string, limit: number): { cards: SwipeCard[]; remaining: number } {
    this.requireTakingPart(user, this.find(user, id));
    const left = this.db.all<{ movie_id: string }>(
      `SELECT c.movie_id FROM swipe_cards c WHERE c.round_id = :round AND NOT EXISTS (
         SELECT 1 FROM swipe_votes v
         WHERE v.round_id = c.round_id AND v.movie_id = c.movie_id AND v.user_id = :user)
       ORDER BY c.position`,
      { round: id, user: user.id },
    );
    // A film whose file has gone is skipped, since there would be nothing to watch.
    const cards = this.library.moviesById(
      viewer,
      left.map((row) => row.movie_id),
    );
    return { cards: cards.slice(0, limit), remaining: cards.length };
  }

  vote(user: User, id: string, movieId: string, like: boolean): { matched: boolean; round: SwipeRound } {
    const row = this.find(user, id);
    this.requireTakingPart(user, row);
    this.requireOpen(row);
    if (!this.db.get('SELECT 1 FROM swipe_cards WHERE round_id = ? AND movie_id = ?', [id, movieId])) {
      throw notFound('That film');
    }
    const isMatch = () => this.matchIds(id).includes(movieId);
    const before = isMatch();
    this.db.run(
      `INSERT INTO swipe_votes VALUES (?, ?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET liked = excluded.liked, voted_at = excluded.voted_at`,
      [id, movieId, user.id, like ? 1 : 0, now()],
    );
    const matched = !before && isMatch();
    const round = this.announce(id);
    if (matched) {
      // Sent one by one, because each person sees their own progress on the film.
      const audience = this.audience(round);
      for (const { user: person } of round.participants) {
        if (!audience.includes(person.id)) continue;
        const [movie] = this.library.moviesById(person.id, [movieId]);
        if (movie) this.events.send([person.id], { type: 'swipe.match', roundId: id, movie });
      }
    }
    return { matched, round };
  }

  undo(user: User, id: string, movieId: string): SwipeRound {
    const row = this.find(user, id);
    this.requireTakingPart(user, row);
    this.requireOpen(row);
    this.db.run('DELETE FROM swipe_votes WHERE round_id = ? AND movie_id = ? AND user_id = ?', [
      id,
      movieId,
      user.id,
    ]);
    return this.announce(id);
  }

  matches(user: User, viewer: string, id: string): Movie[] {
    this.find(user, id);
    return this.library.moviesById(viewer, this.matchIds(id));
  }

  /** Every film the group has matched on, in any of its rounds. */
  groupMatches(user: User, viewer: string, groupId: string): Movie[] {
    this.groups.memberIds(user, groupId);
    const films = this.db.all<{ movie_id: string }>(
      `SELECT movie_id, max(matched_at) AS matched_at FROM (
         SELECT v.round_id, v.movie_id, max(v.voted_at) AS matched_at
         FROM swipe_votes v JOIN swipe_rounds r ON r.id = v.round_id
         WHERE r.group_id = ? AND v.liked = 1 GROUP BY v.round_id, v.movie_id
         HAVING count(*) = (SELECT count(*) FROM swipe_people p WHERE p.round_id = v.round_id)
       ) GROUP BY movie_id ORDER BY matched_at DESC`,
      [groupId],
    );
    return this.library.moviesById(
      viewer,
      films.map((film) => film.movie_id),
    );
  }

  close(user: User, id: string): SwipeRound {
    this.find(user, id);
    this.db.run('UPDATE swipe_rounds SET closed_at = coalesce(closed_at, ?) WHERE id = ?', [now(), id]);
    return this.announce(id);
  }

  private pick(people: string[], filters: SwipeFilters): string[] {
    const everyone = people.map(
      (person) => this.library.listMovies(person, { sort: 'random', limit: 100_000 }).items,
    );
    const watched = new Set(
      everyone.flat().flatMap((movie) => (movie.watchState?.watched ? [movie.id] : [])),
    );
    return everyone[0]!
      .filter(
        (movie) =>
          (!filters.genres?.length || filters.genres.some((genre) => movie.genres.includes(genre))) &&
          (!filters.maxRuntimeMinutes || (movie.runtimeMinutes ?? 0) <= filters.maxRuntimeMinutes) &&
          (!filters.unwatchedOnly || !watched.has(movie.id)),
      )
      .slice(0, filters.limit ?? 1000)
      .map((movie) => movie.id);
  }

  private matchIds(round: string): string[] {
    return this.db
      .all<{ movie_id: string }>(`${MATCHES} ORDER BY matched_at DESC`, { round })
      .map((row) => row.movie_id);
  }

  private announce(id: string): SwipeRound {
    const round = this.describe(this.db.get<RoundRow>('SELECT * FROM swipe_rounds WHERE id = ?', [id])!);
    this.events.send(this.audience(round), { type: 'swipe.round', round });
    return round;
  }

  /** Everyone who should hear how a round is going. */
  private audience(round: SwipeRound): string[] {
    if (!round.group) return round.participants.map(({ user }) => user.id);
    return this.db
      .all<{ user_id: string }>(
        'SELECT user_id FROM group_members WHERE group_id = ? AND joined_at IS NOT NULL',
        [round.group.id],
      )
      .map((row) => row.user_id);
  }

  private find(user: User, id: string): RoundRow {
    const row = this.db.get<RoundRow>(`SELECT r.* FROM swipe_rounds r WHERE r.id = :round AND ${VISIBLE}`, {
      round: id,
      user: user.id,
    });
    if (!row) throw notFound('That round');
    return row;
  }

  private requireTakingPart(user: User, row: RoundRow): void {
    if (!this.db.get('SELECT 1 FROM swipe_people WHERE round_id = ? AND user_id = ?', [row.id, user.id])) {
      throw new AppError(403, 'not_swiping', 'You are not swiping in this round.');
    }
  }

  private requireOpen(row: RoundRow): void {
    if (row.closed_at) throw new AppError(409, 'round_closed', 'This round has ended.');
  }

  private describe(row: RoundRow): SwipeRound {
    const { cards } = this.db.get<{ cards: number }>(
      'SELECT count(*) AS cards FROM swipe_cards WHERE round_id = ?',
      [row.id],
    )!;
    const people = this.db.all<{ user_id: string; votes: number }>(
      `SELECT p.user_id, (SELECT count(*) FROM swipe_votes v
         WHERE v.round_id = p.round_id AND v.user_id = p.user_id) AS votes
       FROM swipe_people p WHERE p.round_id = ? ORDER BY p.rowid`,
      [row.id],
    );
    const votes = new Map(people.map((person) => [person.user_id, person.votes]));
    return {
      id: row.id,
      status: row.closed_at ? 'closed' : 'open',
      createdAt: row.created_at,
      createdBy: row.created_by,
      group: row.group_id
        ? this.db.get<{ id: string; name: string }>('SELECT id, name FROM groups WHERE id = ?', [
            row.group_id,
          ])!
        : null,
      filters: JSON.parse(row.filters) as SwipeFilters,
      cardCount: cards,
      matchCount: this.matchIds(row.id).length,
      participants: this.accounts.find(people.map((person) => person.user_id)).map((user) => {
        const votedCount = votes.get(user.id) ?? 0;
        return { user, votedCount, finished: votedCount >= cards };
      }),
    };
  }
}
