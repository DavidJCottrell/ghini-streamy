/**
 * Works out when something happens from what people wrote on DoesTheDogDie.com. Few of them fill in the time
 * fields, so most times only exist as words such as "about 42 minutes in". All of this is a best guess.
 */
import type { Moment, WarningComment, WarningMark } from '../api/schemas.js';

export interface Playing {
  /** Null for a film. */
  episode: { season: number; number: number } | null;
  runtimeMinutes: number | null;
}

interface Span {
  seconds: number;
  untilSeconds: number | null;
}

interface Found {
  from: number;
  to: number;
  at: number;
  /** Set when the words were a range in themselves. */
  until: number | null;
}

/** Reports this close to where a marker began are taken to be about the same thing. */
const SAME_THING = 120;
/** So are ones that start this soon after it ends. */
const NEARLY_TOUCHING = 30;
/** A longer "range" is two separate times. */
const LONGEST_RANGE = 30 * 60;

const PATTERNS: [RegExp, (match: RegExpExecArray, playing: Playing) => number[]][] = [
  // 1:02:03
  [/(?<![\d:])(\d):([0-5]\d):([0-5]\d)(?![\d:])/g, (m) => [clock(m[1], m[2], m[3])]],
  // 42:10, or in a film 1:23 for an hour and 23 minutes
  [
    /(?<![\d:])(\d{1,3}):([0-5]\d)(?![\d:])(?!\s*[ap]\.?m\b)/g,
    (m, { episode, runtimeMinutes }) => {
      const [first, second] = [Number(m[1]), Number(m[2])];
      const asHours = first * 3600 + second * 60;
      const fits = runtimeMinutes === null || asHours <= (runtimeMinutes + 20) * 60;
      return [!episode && first <= 3 && fits ? asHours : first * 60 + second];
    },
  ],
  // 1h23m, 1 hour and 5 minutes
  [
    /(?<!\d)(\d)\s*(?:h|hrs?|hours?)\s*(?:and\s+)?([0-5]?\d)\s*(?:m|mins?|minutes?)\b/g,
    (m) => [clock(m[1], m[2], '0')],
  ],
  // 40-45 minutes in
  [
    /(?<![\d:])(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})[\s-]*(?:mins?|minutes?)[\s-]*(?:in\b|into\b|mark\b)/g,
    (m) => [Number(m[1]) * 60, Number(m[2]) * 60],
  ],
  // 42 minutes in, the 42 minute mark
  [
    /(?<![\d:])(\d{1,3})(?:ish)?[\s-]*(?:mins?|minutes?)(?:\s+or so)?[\s-]*(?:in\b|into\b|mark\b)/g,
    (m) => [Number(m[1]) * 60],
  ],
  // at about 42 minutes, around minute 42
  [
    /\b(?:at|around|@)\s+(?:(?:about|around|roughly|approximately|the)\s+)*(\d{1,3})\s*(?:mins?|minutes?)\b/g,
    (m) => [Number(m[1]) * 60],
  ],
  [/\b(?:at|around)\s+(?:(?:about|around|the)\s+)*minute\s+(\d{1,3})\b/g, (m) => [Number(m[1]) * 60]],
];

/** Every time, or stretch of time, that a comment names. */
export function timesIn(comment: string, playing: Playing): Span[] {
  const text = comment.toLowerCase().replace(/\b(?:an|one) hour\b/g, '1 hour');
  const found: Found[] = [];
  const taken = (from: number, to: number) => found.some((other) => from < other.to && to > other.from);
  for (const [pattern, read] of PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const [from, to] = [match.index, match.index + match[0].length];
      if (taken(from, to)) continue;
      // Counted from the end, or a length of time: not a place in the film that can be trusted.
      const after = text.slice(to, to + 30);
      const before = text.slice(Math.max(0, from - 12), from);
      if (/^\s*(?:before the end|from the end|left\b|remaining|later\b|long\b)/.test(after)) continue;
      if (/\b(?:last|final)\s+$/.test(before)) continue;
      const [at, until = null] = read(match, playing);
      found.push({ from, to, at: at!, until });
    }
  }
  found.sort((a, b) => a.from - b.from);

  const spans: Span[] = [];
  let previous: Found | undefined;
  for (const time of found) {
    const between = previous ? text.slice(previous.to, time.from) : '';
    const last = spans.at(-1);
    const isOver = /\b(?:skip to|resume at|safe (?:at|after|from)|back at|over by|ends at|until)\s+$/.test(
      text.slice(Math.max(0, time.from - 20), time.from),
    );
    const joined =
      previous !== undefined &&
      (/^\s*(?:-+|–|—|to|until|till|through|thru)\s*(?:(?:about|around)\s+)?$/.test(between) ||
        (/^\s*and\s*$/.test(between) && /between\s+\S*$/.test(text.slice(0, previous.from))));
    const length = last ? time.at - last.seconds : 0;
    if (last && last.untilSeconds === null && (joined || isOver) && length > 0 && length <= LONGEST_RANGE) {
      last.untilSeconds = time.at;
    } else if (!isOver) {
      spans.push({ seconds: time.at, untilSeconds: time.until });
    }
    previous = time;
  }
  return spans.filter((span) => span.seconds > 0);
}

/** The one episode that a comment names, if it names exactly one. */
function episodeIn(text: string): { season: number; number: number } | null {
  const pattern = /\b(?:s|season\s*)(\d{1,2})[\s,.]*(?:e|ep\.?\s*|episode\s*)(\d{1,3})\b/gi;
  const named = new Map(
    [...text.matchAll(pattern)].map((m) => [
      `${Number(m[1])}-${Number(m[2])}`,
      { season: Number(m[1]), number: Number(m[2]) },
    ]),
  );
  return named.size === 1 ? [...named.values()][0]! : null;
}

/** Whether something said about a title is about what is playing. For a show, the episode has to be known. */
function isAbout(
  { seasonNumber, episodeNumber }: { seasonNumber: number | null; episodeNumber: number | null },
  text: string,
  { episode }: Playing,
): boolean {
  if (!episode) return true;
  if (episodeNumber === null) {
    const named = episodeIn(text);
    return named?.season === episode.season && named.number === episode.number;
  }
  return episodeNumber === episode.number && (seasonNumber ?? 1) === episode.season;
}

/** Every report of one topic that has a time, with the ones that are close together made into one marker. */
export function marksFor(
  name: string,
  moments: Moment[],
  comments: WarningComment[],
  playing: Playing,
): WarningMark[] {
  const spans: Span[] = [];
  for (const moment of moments) {
    const text = [moment.comment, moment.cue].filter(Boolean).join('\n');
    if (!isAbout(moment, text, playing)) continue;
    if (moment.seconds !== null) {
      const { seconds, untilSeconds } = moment;
      spans.push({ seconds, untilSeconds: (untilSeconds ?? 0) > seconds ? untilSeconds : null });
    }
    spans.push(...timesIn(text, playing));
  }
  for (const comment of comments) {
    // Someone who voted no may well be saying when it does not happen.
    if (!comment.saysNo && isAbout(comment, comment.text, playing)) {
      spans.push(...timesIn(comment.text, playing));
    }
  }
  spans.sort((a, b) => a.seconds - b.seconds);

  // People disagree by a little: warn from the earliest time and keep the marker to the latest.
  const marks: WarningMark[] = [];
  for (const { seconds, untilSeconds } of spans) {
    const mark = marks.at(-1);
    const end = untilSeconds ?? seconds;
    const markEnd = mark ? (mark.untilSeconds ?? mark.seconds) : 0;
    if (mark && (seconds - mark.seconds <= SAME_THING || seconds <= markEnd + NEARLY_TOUCHING)) {
      const latest = Math.max(markEnd, end);
      mark.untilSeconds = latest > mark.seconds ? latest : null;
    } else {
      marks.push({ name, seconds, untilSeconds });
    }
  }
  return marks;
}

const clock = (hours = '0', minutes = '0', seconds = '0') =>
  Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
