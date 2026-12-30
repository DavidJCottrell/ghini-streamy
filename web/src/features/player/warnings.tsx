import { useEffect, useRef, useState } from 'react';
import type { WarningMark, WarningMarks } from '../../api/types';
import { clock } from '../../lib/format';

/** How long before a marker the notice appears. */
const NOTICE_BEFORE = 120;
/** A single time has no end, so it counts as happening for this long. */
const LASTS = 30;
const NOTICE_STAYS_MS = 12_000;

/**
 * The warnings to tell the person about now. They appear when the film comes within two minutes of a marker,
 * including by skipping there, and go away by themselves.
 */
export function useWarningNotice(time: number, marks: WarningMark[]): WarningMark[] {
  const due = marks.filter(
    (mark) => time >= mark.seconds - NOTICE_BEFORE && time <= (mark.untilSeconds ?? mark.seconds + LASTS),
  );
  const dueKeys = due.map(keyOf).join('|');
  const announced = useRef(new Set<string>());
  const [notice, setNotice] = useState<string[]>([]);

  useEffect(() => {
    const keys = dueKeys ? dueKeys.split('|') : [];
    const isNew = keys.some((key) => !announced.current.has(key));
    announced.current = new Set(keys);
    if (isNew) setNotice(keys);
  }, [dueKeys]);
  useEffect(() => {
    if (notice.length === 0) return;
    const timer = window.setTimeout(() => setNotice([]), NOTICE_STAYS_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return due.filter((mark) => notice.includes(keyOf(mark)));
}

const keyOf = (mark: WarningMark) => `${mark.seconds} ${mark.name}`;

export function WarningNotice({ marks, time }: { marks: WarningMark[]; time: number }) {
  return (
    <div className="warning-notice" role="status">
      {marks.length > 0 && (
        <div>
          {marks.map((mark) => (
            <p key={keyOf(mark)}>
              <strong>{mark.name}</strong>
              <span>{time >= mark.seconds ? 'Around now' : `Around ${clock(mark.seconds)}`}</span>
            </p>
          ))}
          <p className="warning-notice-small">Time from viewers' comments, so it may be off.</p>
          <p className="warning-notice-small">Powered by DoesTheDogDie.com</p>
        </div>
      )}
    </div>
  );
}

/** Where on the timeline each warning is. */
export function TimelineMarks({ marks, duration }: { marks: WarningMark[]; duration: number }) {
  if (duration <= 0) return null;
  return marks
    .filter((mark) => mark.seconds < duration)
    .map((mark) => (
      <span
        key={keyOf(mark)}
        className="timeline-mark"
        title={`${mark.name}, around ${clock(mark.seconds)}`}
        style={{
          left: `${(mark.seconds / duration) * 100}%`,
          width: `${((Math.min(duration, mark.untilSeconds ?? mark.seconds) - mark.seconds) / duration) * 100}%`,
        }}
      />
    ));
}

/** Says under the controls what the markers cannot: that no marker does not mean it is safe. */
export function WarningKey({ warnings }: { warnings: WarningMarks | undefined }) {
  if (!warnings || warnings.state === 'off') return null;
  const { state, marks, untimed } = warnings;
  if (state === 'ready' && marks.length === 0 && untimed.length === 0) return null;
  return (
    <p className="warning-key">
      {state === 'unavailable' && 'Not all your warnings could be checked. '}
      {marks.length > 0 && 'Warning times are approximate. '}
      {untimed.length > 0 && `No time known for: ${untimed.join(', ')}. `}
      Powered by DoesTheDogDie.com
    </p>
  );
}
