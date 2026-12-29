import type { Moment, Warning, WarningComment } from '../../api/types';
import { clock, episodeCode } from '../../lib/format';

/** The votes are always shown, so nobody has to take the app's word for it. */
export function votes({ answer, yesVotes, noVotes }: Warning): string {
  if (answer === 'unknown') return 'Not known. Nobody has voted.';
  const verdict = answer === 'unclear' ? 'Not clear. ' : answer === 'no' ? 'Voted no. ' : '';
  return `${verdict}${yesVotes} yes, ${noVotes} no`;
}

/** Everything people wrote or timed, with the times first. */
export function details({ moments, comments }: Warning): { heading: string; text: string | null }[] {
  return [
    ...(moments ?? []).map((moment) => ({
      heading: when(moment) + (moment.cue ? `. Just before: ${moment.cue}` : ''),
      text: moment.comment,
    })),
    ...(comments ?? []).map((comment) => ({ heading: writer(comment), text: comment.text })),
  ];
}

function writer({ saysNo, seasonNumber, episodeNumber }: WarningComment): string {
  const where =
    episodeNumber !== null
      ? when({ seasonNumber, episodeNumber, seconds: null, untilSeconds: null })
      : seasonNumber !== null && `Season ${seasonNumber}`;
  return [where, saysNo && 'From someone who voted no'].filter(Boolean).join('. ');
}

/** Such as `S1 E3, around 21:00 to 22:30`. */
export function when({
  seasonNumber,
  episodeNumber,
  seconds,
  untilSeconds,
}: Pick<Moment, 'seasonNumber' | 'episodeNumber' | 'seconds' | 'untilSeconds'>): string {
  const episode =
    seasonNumber !== null && episodeNumber !== null
      ? episodeCode({ seasonNumber, episodeNumber })
      : episodeNumber !== null && `Episode ${episodeNumber}`;
  const until = seconds !== null && untilSeconds !== null && untilSeconds > seconds;
  const time = seconds !== null && `around ${clock(seconds)}${until ? ` to ${clock(untilSeconds)}` : ''}`;
  const words = [episode, time].filter(Boolean).join(', ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One line for each kind of answer, short enough for a swipe card. Long lists of the calmer ones are counted. */
export function summary(warnings: Warning[]): { answer: Warning['answer']; text: string }[] {
  const headings = [
    ['yes', ''],
    ['unclear', 'Not clear: '],
    ['unknown', 'Not known: '],
    ['no', 'Voted no: '],
  ] as const;
  return headings.flatMap(([answer, heading]) => {
    const names = warnings.filter((warning) => warning.answer === answer).map(({ name }) => name);
    if (names.length === 0) return [];
    const counted = answer !== 'yes' && names.length > 2;
    return [{ answer, text: heading + (counted ? `${names.length} of your warnings` : names.join(', ')) }];
  });
}
