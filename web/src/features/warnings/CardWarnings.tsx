import { useQueries, useQuery } from '@tanstack/react-query';
import { warningsQuery } from '../../api/queries';
import { QuestionIcon } from '../../ui/icons';
import { PoweredBy } from './PoweredBy';
import { AnswerIcon } from './TitleWarnings';
import { summary } from './words';

const AHEAD = 4;

/** Looks up the next few films, so their warnings are there before the card is. */
export function useWarningsAhead(cards: { id: string }[]) {
  useQueries({ queries: cards.slice(0, AHEAD).map(({ id }) => warningsQuery(id, false)) });
}

/** The same warnings in a few short lines, for a swipe card. */
export function CardWarnings({ id }: { id: string }) {
  const { data, error } = useQuery(warningsQuery(id, false));
  if (data?.state === 'off') return null;
  if (!data && !error) {
    return <p className="secondary warnings-checking">Checking your content warnings</p>;
  }
  if (!data || data.state === 'unavailable') {
    return (
      <p className="warning">
        <QuestionIcon />
        <span>Your content warnings could not be checked</span>
      </p>
    );
  }
  return (
    <div className="card-warnings">
      {summary(data.warnings).map(({ answer, text }) => (
        <p key={answer} className={`warning warning-${answer}`}>
          <AnswerIcon answer={answer} />
          <span>{text}</span>
        </p>
      ))}
      <PoweredBy url={data.url} />
    </div>
  );
}
