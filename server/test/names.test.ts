import { describe, expect, it } from 'vitest';
import { guessFromPath, isExtra, normalise, safeFileName, sortTitle } from '../src/media/names.js';

describe('films', () => {
  it.each([
    ['The.Matrix.1999.1080p.BluRay.x264-GROUP.mkv', 'The Matrix', 1999],
    ['Movies/Blade Runner 2049 (2017)/Blade Runner 2049 (2017).mkv', 'Blade Runner 2049', 2017],
    ['Blade.Runner.2049.2017.2160p.UHD.BluRay.REMUX.HDR.mkv', 'Blade Runner 2049', 2017],
    ['2001 A Space Odyssey (1968).mp4', '2001 A Space Odyssey', 1968],
    ['1917.2019.WEB-DL.mkv', '1917', 2019],
    ['1917.mkv', '1917', null],
    ['2012.2009.720p.mkv', '2012', 2009],
    ['Films/Amélie (2001).avi', 'Amélie', 2001],
    ['The Matrix (1999)/movie.mkv', 'The Matrix', 1999],
    ['Spirited Away (2001)/spirited.away.1080p.mkv', 'Spirited Away', 2001],
    ['Paddington 2.mkv', 'Paddington 2', null],
    ['Alien [1979] [Directors Cut].mkv', 'Alien', 1979],
    ['Movies/Collection/Toy.Story.3.2010.mkv', 'Toy Story 3', 2010],
    ['Spider-Man No Way Home (2021).mkv', 'Spider-Man No Way Home', 2021],
    ['[YTS] Up (2009) [1080p].mp4', 'Up', 2009],
    ['S.W.A.T.2003.mkv', 'S W A T', 2003],
  ])('%s', (path, title, year) => {
    expect(guessFromPath(path)).toMatchObject({ kind: 'movie', title, year });
  });
});

describe('episodes', () => {
  it.each([
    ['Breaking.Bad.S01E02.720p.mkv', 'Breaking Bad', null, 1, [2]],
    ['TV Shows/Breaking Bad/Season 1/Breaking Bad - S01E02 - Cat.mkv', 'Breaking Bad', null, 1, [2]],
    ['TV/Doctor Who (2005)/Series 4/Doctor Who S04E10.mkv', 'Doctor Who', 2005, 4, [10]],
    ['Fawlty Towers/Season 02/03 - Waldorf Salad.avi', 'Fawlty Towers', null, 2, [3]],
    ['Fawlty Towers/Season 02/Episode 4.avi', 'Fawlty Towers', null, 2, [4]],
    ['Friends 1x05.avi', 'Friends', null, 1, [5]],
    ['Friends.S10E17E18.mkv', 'Friends', null, 10, [17, 18]],
    ['Friends.S10E17-E18.1080p.mkv', 'Friends', null, 10, [17, 18]],
    ['Lost.S01E01-03.mkv', 'Lost', null, 1, [1, 2, 3]],
    ['Friends S10E17-1080p.mkv', 'Friends', null, 10, [17]],
    ['The.Office.US.S02.1080p.BluRay/The.Office.US.S02E03.mkv', 'The Office US', null, 2, [3]],
    ['Sherlock/Specials/S00E01.mkv', 'Sherlock', null, 0, [1]],
    ['Severance S02/S02E01.mkv', 'Severance', null, 2, [1]],
    ['24/Season 1/24 S01E01.mkv', '24', null, 1, [1]],
  ])('%s', (path, title, year, seasonNumber, episodeNumbers) => {
    expect(guessFromPath(path)).toEqual({ kind: 'show', title, year, seasonNumber, episodeNumbers });
  });
});

it('skips samples and bonus material, but not a show called Extras', () => {
  expect(isExtra('Alien (1979)/Sample/alien-sample.mkv')).toBe(true);
  expect(isExtra('Alien (1979)/Featurettes/making of.mkv')).toBe(true);
  expect(isExtra('Alien (1979)/Alien-trailer.mkv')).toBe(true);
  expect(isExtra('Extras/Season 1/Extras S01E01.mkv')).toBe(false);
  expect(isExtra('Alien (1979)/Alien (1979).mkv')).toBe(false);
});

it('normalises, sorts and makes safe file names', () => {
  expect(normalise("Amélie & Ocean's 11!")).toBe('amelie and oceans 11');
  expect(sortTitle('The Matrix')).toBe('matrix');
  expect(sortTitle('A')).toBe('a');
  expect(safeFileName('Alien: Resurrection?')).toBe('Alien - Resurrection');
  expect(safeFileName('../..')).toBe('Untitled');
});
