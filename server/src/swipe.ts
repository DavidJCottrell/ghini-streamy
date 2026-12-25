import type { Accounts } from './accounts.js';
import type { Movie, SwipeCard, SwipeFilters, SwipeRound, User } from './api/schemas.js';
import type { Database } from './db.js';
import type { Events } from './events.js';
import type { Library } from './library/library.js';
import { AppError, newId, notFound, now } from './util.js';

interface RoundRow {
  id: string;
  created_by: string;
  created_at: string;
  closed_at: string | null;
  filters: string;
}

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
    private readonly library: Library,
    private readonly events: Events,
  ) {}

  create(user: User, participantIds: string[], filters: SwipeFilters): SwipeRound {
    const people = [...new Set(participantIds)];
    if (!people.includes(user.id) || people.length < 2) {
      throw new AppError(400, 'wrong_participants', 'A round needs you and at least one other person.');
    }
    if (this.accounts.find(people).length !== people.length) throw notFound('One of those people');
    const movies = this.pick(people, filters);
    if (movies.length === 0) {
      throw new AppError(409, 'no_films', 'No films fit those choices. Try fewer filters.');
    }

    const id = newId('rnd');
    this.db.transaction(() => {
      this.db.run('INSERT INTO swipe_rounds VALUES (?, ?, ?, NULL, ?)', [
        id,
        user.id,
        now(),
        JSON.stringify(filters),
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
        `SELECT r.* FROM swipe_rounds r JOIN swipe_people p ON p.round_id = r.id
         WHERE p.user_id = ? ORDER BY r.created_at DESC LIMIT 50`,
        [user.id],
      )
      .map((row) => this.describe(row));
  }

  get(user: User, id: string): SwipeRound {
    return this.describe(this.find(user, id));
  }

  cards(user: User, id: string, limit: number): { cards: SwipeCard[]; remaining: number } {
    this.find(user, id);
    const left = this.db.all<{ movie_id: string }>(
      `SELECT c.movie_id FROM swipe_cards c WHERE c.round_id = :round AND NOT EXISTS (
         SELECT 1 FROM swipe_votes v
         WHERE v.round_id = c.round_id AND v.movie_id = c.movie_id AND v.user_id = :user)
       ORDER BY c.position`,
      { round: id, user: user.id },
    );
    // A film whose file has gone is skipped, since there would be nothing to watch.
    const cards = this.library.moviesById(
      user.id,
      left.map((row) => row.movie_id),
    );
    return { cards: cards.slice(0, limit), remaining: cards.length };
  }

  vote(user: User, id: string, movieId: string, like: boolean): { matched: boolean; round: SwipeRound } {
    this.requireOpen(this.find(user, id));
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
      for (const { user: person } of round.participants) {
        const [movie] = this.library.moviesById(person.id, [movieId]);
        if (movie) this.events.send([person.id], { type: 'swipe.match', roundId: id, movie });
      }
    }
    return { matched, round };
  }

  undo(user: User, id: string, movieId: string): SwipeRound {
    this.requireOpen(this.find(user, id));
    this.db.run('DELETE FROM swipe_votes WHERE round_id = ? AND movie_id = ? AND user_id = ?', [
      id,
      movieId,
      user.id,
    ]);
    return this.announce(id);
  }

  matches(user: User, id: string): Movie[] {
    this.find(user, id);
    return this.library.moviesById(user.id, this.matchIds(id));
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
    this.events.send(
      round.participants.map(({ user }) => user.id),
      { type: 'swipe.round', round },
    );
    return round;
  }

  private find(user: User, id: string): RoundRow {
    const row = this.db.get<RoundRow>(
      `SELECT r.* FROM swipe_rounds r JOIN swipe_people p ON p.round_id = r.id
       WHERE r.id = ? AND p.user_id = ?`,
      [id, user.id],
    );
    if (!row) throw notFound('That round');
    return row;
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
