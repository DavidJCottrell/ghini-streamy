/** Made-up films and shows, so the demo needs no real media and no TMDB account. */

export interface DemoFilm {
  id: number;
  title: string;
  year: number;
  genres: string[];
  certification: string;
  rating: number;
  minutes: number;
  tagline: string;
  overview: string;
  director: string;
  cast: [name: string, character: string][];
  colors: [string, string];
}

export interface DemoShow extends Omit<DemoFilm, 'minutes'> {
  seasons: string[][];
}

const film = (
  id: number,
  title: string,
  year: number,
  genres: string[],
  certification: string,
  rating: number,
  minutes: number,
  colors: [string, string],
  tagline: string,
  overview: string,
): DemoFilm => ({
  id,
  title,
  year,
  genres,
  certification,
  rating,
  minutes,
  colors,
  tagline,
  overview,
  director: ['Mara Lindqvist', 'Theo Okafor', 'Ines Caldera'][id % 3]!,
  cast: (['Rowan Vale', 'Priya Marsh', 'Caspian Holt', 'June Adeyemi', 'Felix Tran'] as const)
    .slice(id % 2, (id % 2) + 4)
    .map((name, index) => [name, ['The Captain', 'Wren', 'Doctor Silva', 'Old Tom'][index]!]),
});

export const FILMS: DemoFilm[] = [
  film(
    101,
    'The Lantern Keeper',
    2019,
    ['Drama', 'Mystery'],
    '12',
    7.8,
    118,
    ['0x1b2a49', '0xe0a458'],
    'Some lights should stay lit.',
    'The last keeper of a remote lighthouse finds messages in the logbook, written in her own hand.',
  ),
  film(
    102,
    'Orbit of Two',
    2022,
    ['Science Fiction', 'Romance'],
    '12',
    7.4,
    131,
    ['0x0b0f2b', '0x7a5cff'],
    'Alone, together, at 28,000 km/h.',
    'Two rival astronauts share a failing space station and one working coffee machine.',
  ),
  film(
    103,
    'Paper Tigers of Porto',
    2016,
    ['Comedy', 'Crime'],
    '15',
    6.9,
    97,
    ['0x7a1f2b', '0xf2c14e'],
    'The perfect plan. The wrong bakery.',
    'Three retired forgers come back for one last job and accidentally start a successful bakery.',
  ),
  film(
    104,
    'Below the Ice',
    2021,
    ['Thriller', 'Science Fiction'],
    '15',
    7.1,
    109,
    ['0x07202b', '0x6fd3e3'],
    'It has been listening.',
    'A research team drills into a lake sealed for a million years, and something taps back.',
  ),
  film(
    105,
    'Maple Street Runners',
    2014,
    ['Family', 'Comedy'],
    'U',
    6.6,
    92,
    ['0x2d6a4f', '0xffd166'],
    'Last one home is it.',
    'Four children organise a race across town to save their street from becoming a car park.',
  ),
  film(
    106,
    'A Quiet Kind of Thunder',
    2018,
    ['Drama'],
    '12',
    8.1,
    124,
    ['0x2b2d42', '0x8d99ae'],
    'Listen closely.',
    'A piano tuner losing his hearing agrees to teach one last, impossible pupil.',
  ),
  film(
    107,
    'Red Dust Rodeo',
    2011,
    ['Western', 'Action'],
    '15',
    6.8,
    104,
    ['0x6b2d0f', '0xf4a259'],
    'Mars was never tame.',
    'A stubborn rancher on Mars takes on the water company that owns the sky.',
  ),
  film(
    108,
    'The Midnight Cartographer',
    2023,
    ['Fantasy', 'Adventure'],
    'PG',
    7.9,
    128,
    ['0x240046', '0xc77dff'],
    'Every map is a promise.',
    'A mapmaker discovers that the places she invents have begun to exist.',
  ),
  film(
    109,
    'Second Hand Hearts',
    2015,
    ['Romance', 'Comedy'],
    '12',
    6.7,
    101,
    ['0x9d4edd', '0xffafcc'],
    'Slightly used. Still working.',
    'Two charity shop volunteers follow the notes left in a donated coat.',
  ),
  film(
    110,
    'Ironwood',
    2020,
    ['Action', 'Thriller'],
    '18',
    7.0,
    113,
    ['0x14213d', '0xfca311'],
    'The forest keeps score.',
    'A ranger with a past has one night to get a witness across forty miles of trees.',
  ),
  film(
    111,
    'The Clockmaker of Kyoto',
    2009,
    ['Drama', 'Fantasy'],
    'PG',
    8.3,
    137,
    ['0x3d0c11', '0xd4af37'],
    'Time, repaired while you wait.',
    'A watch repairer offers his customers one hour of their lives again.',
  ),
  film(
    112,
    'Deep Field',
    2024,
    ['Documentary'],
    'U',
    8.0,
    86,
    ['0x03071e', '0x48cae4'],
    'Look up.',
    'A year with the people who point the largest telescopes at the emptiest parts of the sky.',
  ),
];

export const SHOWS: DemoShow[] = [
  {
    ...film(
      201,
      'Harbour Lights',
      2017,
      ['Drama', 'Crime'],
      '15',
      8.2,
      0,
      ['0x0d3b66', '0xf4d35e'],
      'Everyone in town has a boat, and a secret.',
      'A detective returns to the fishing town she left, on the day the ferry does not arrive.',
    ),
    seasons: [
      ['The Ferry', 'Low Tide', 'What the Nets Brought', 'Fog Signal'],
      ['New Moorings', 'The Harbour Master', 'Safe Water'],
    ],
  },
  {
    ...film(
      202,
      'Kitchen Table Kings',
      2021,
      ['Comedy'],
      '12',
      7.5,
      0,
      ['0x386641', '0xf2e8cf'],
      'Roll the dice.',
      'Five friends have run the same board game night for twenty years. Nobody has ever won.',
    ),
    seasons: [['House Rules', 'The Missing Piece', 'Best of Three']],
  },
];
