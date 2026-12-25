import { createReadStream, existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { normalise } from '../media/names.js';
import { type DemoFilm, type DemoShow, FILMS, SHOWS } from './catalogue.js';

/** Answers like TMDB for the made-up titles, so the demo and the tests use the real lookup code. */
export function createDemoTmdb(pictures: string): Server {
  const date = (year: number) => `${year}-06-15`;
  const summary = (item: DemoFilm | DemoShow) => ({
    id: item.id,
    ...('seasons' in item
      ? { name: item.title, original_name: item.title, first_air_date: date(item.year) }
      : { title: item.title, original_title: item.title, release_date: date(item.year) }),
    overview: item.overview,
    poster_path: `/poster${item.id}.jpg`,
    backdrop_path: `/backdrop${item.id}.jpg`,
    vote_count: 1000,
    vote_average: item.rating,
  });
  const details = (item: DemoFilm | DemoShow) => ({
    ...summary(item),
    tagline: item.tagline,
    genres: item.genres.map((name) => ({ name })),
    credits: {
      cast: item.cast.map(([name, character]) => ({ name, character, profile_path: null })),
      crew: [{ name: item.director, job: 'Director' }],
    },
    ...('seasons' in item
      ? {
          created_by: [{ name: item.director }],
          content_ratings: { results: [{ iso_3166_1: 'GB', rating: item.certification }] },
        }
      : {
          runtime: item.minutes,
          release_dates: {
            results: [{ iso_3166_1: 'GB', release_dates: [{ certification: item.certification }] }],
          },
        }),
  });

  const answer = (url: URL): object | null => {
    const search = /^\/3\/search\/(movie|tv)$/.exec(url.pathname);
    if (search) {
      const words = normalise(url.searchParams.get('query') ?? '').split(' ');
      const year =
        url.searchParams.get('primary_release_year') ?? url.searchParams.get('first_air_date_year');
      const items = search[1] === 'movie' ? FILMS : SHOWS;
      const results = items.filter(
        (item) =>
          words.every((word) => normalise(item.title).split(' ').includes(word)) &&
          (!year || Number(year) === item.year),
      );
      return { results: results.map(summary) };
    }
    const title = /^\/3\/(movie|tv)\/(\d+)$/.exec(url.pathname);
    if (title) {
      const items: (DemoFilm | DemoShow)[] = title[1] === 'movie' ? FILMS : SHOWS;
      const item = items.find(({ id }) => id === Number(title[2]));
      return item ? details(item) : null;
    }
    const season = /^\/3\/tv\/(\d+)\/season\/(\d+)$/.exec(url.pathname);
    if (season) {
      const show = SHOWS.find(({ id }) => id === Number(season[1]));
      const number = Number(season[2]);
      const episodes = show?.seasons[number - 1];
      if (!show || !episodes) return null;
      return {
        name: `Season ${number}`,
        overview: '',
        poster_path: `/poster${show.id}.jpg`,
        episodes: episodes.map((name, index) => ({
          episode_number: index + 1,
          name,
          overview: `Episode ${index + 1} of season ${number}. ${show.overview}`,
          air_date: `${show.year + number - 1}-09-${String(index * 7 + 1).padStart(2, '0')}`,
          runtime: 47,
          still_path: `/backdrop${show.id}.jpg`,
        })),
      };
    }
    return url.pathname === '/3/configuration' ? {} : null;
  };

  return createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const picture = /^\/images\/\w+\/(\w+\.jpg)$/.exec(url.pathname);
    if (picture) {
      const file = path.join(pictures, picture[1]!);
      if (existsSync(file)) {
        response.writeHead(200, { 'content-type': 'image/jpeg' });
        createReadStream(file).pipe(response);
        return;
      }
    }
    const signedIn = request.headers.authorization === 'Bearer demo';
    const result = signedIn ? answer(url) : null;
    response.writeHead(signedIn ? (result ? 200 : 404) : 401, { 'content-type': 'application/json' });
    response.end(JSON.stringify(result ?? { status_message: 'Not found' }));
  });
}
