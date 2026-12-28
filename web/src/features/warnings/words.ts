import type { Moment, Warning } from '../../api/types';
import { clock, episodeCode } from '../../lib/format';

/** The votes are always shown, so nobody has to take the app's word for it. */
export function votes({ answer, yesVotes, noVotes }: Warning): string {
  if (answer === 'unknown') return 'Not known. Nobody has voted.';
  const verdict = answer === 'unclear' ? 'Not clear. ' : answer === 'no' ? 'Voted no. ' : '';
  return `${verdict}${yesVotes} yes, ${noVotes} no`;
}

/** Such as `S1 E3, around 21:00 to 22:30`. */
export function when({ seasonNumber, episodeNumber, seconds, untilSeconds }: Moment): string {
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
