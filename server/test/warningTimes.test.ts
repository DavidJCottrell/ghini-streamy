import { describe, expect, it } from 'vitest';
import { marksFor, type Playing, timesIn } from '../src/metadata/warningTimes.js';

const film: Playing = { episode: null, runtimeMinutes: 110 };
const episode: Playing = { episode: { season: 1, number: 3 }, runtimeMinutes: 45 };
const spans = (text: string, playing = film) =>
  timesIn(text, playing).map(({ seconds, untilSeconds }) => [seconds, untilSeconds]);

describe('reading times from comments', () => {
  it.each<[string, [number, number | null][]]>([
    ['Skip from 42:00 to 42:40 and you miss nothing.', [[2520, 2640 - 80]]],
    ['It happens at 1:02:03.', [[3723, null]]],
    ['At 1:10 the dog dies', [[4200, null]]],
    ['at 1:10-1:12', [[4200, 4320]]],
    [
      '1h23m, and again 1 hr 40 min',
      [
        [4980, null],
        [6000, null],
      ],
    ],
    ['About an hour and 5 minutes in', [[3900, null]]],
    ['around 42 minutes in', [[2520, null]]],
    ['At the 42-minute mark.', [[2520, null]]],
    ['40-45 minutes in', [[2400, 2700]]],
    ['between 12:00 and 13:30', [[720, 810]]],
    ['Starts 12:00, safe after 13:30', [[720, 810]]],
    [
      '12:00 and 50:00',
      [
        [720, null],
        [3000, null],
      ],
    ],
    ['In the last 20 minutes', []],
    ['10 minutes before the end', []],
    ['It lasts for 5 minutes', []],
    ['No dogs here', []],
  ])('%s', (text, expected) => {
    expect(spans(text)).toEqual(expected);
  });

  it('reads 1:10 as minutes in an episode', () => {
    expect(spans('at 1:10', episode)).toEqual([[70, null]]);
  });
});

describe('making markers', () => {
  const comment = (text: string, extra = {}) => ({
    text,
    saysNo: false,
    seasonNumber: null,
    episodeNumber: null,
    ...extra,
  });
  const marks = (comments: ReturnType<typeof comment>[], playing = film) =>
    marksFor('A dog dies', [], comments, playing).map(({ seconds, untilSeconds }) => [seconds, untilSeconds]);

  it('joins times that are close, from the earliest to the latest', () => {
    expect(marks([comment('43:10'), comment('42:00'), comment('42:30-44:00'), comment('1:30:00')])).toEqual([
      [2520, 2640],
      [5400, null],
    ]);
  });

  it('leaves out what was written by someone who voted no', () => {
    expect(marks([comment('42:00', { saysNo: true })])).toEqual([]);
  });

  it('only marks an episode when it is clear the time is about that episode', () => {
    const said = [
      comment('5:00', { seasonNumber: 1, episodeNumber: 3 }),
      comment('10:00', { seasonNumber: 1, episodeNumber: 4 }),
      comment('S01E03 at 15:00'),
      comment('20:00'),
    ];
    expect(marks(said, episode)).toEqual([
      [300, null],
      [900, null],
    ]);
  });
});
