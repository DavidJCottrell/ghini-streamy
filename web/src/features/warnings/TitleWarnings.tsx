import { useQuery } from '@tanstack/react-query';
import { warningsQuery } from '../../api/queries';
import type { Warning } from '../../api/types';
import { plural } from '../../lib/format';
import { QuestionIcon, WarningIcon } from '../../ui/icons';
import { PoweredBy } from './PoweredBy';
import { votes, when } from './words';

const MOMENTS_SHOWN = 5;

/** This person's own warnings on the page of a film or show. Nothing at all when they chose none. */
export function TitleWarnings({ id, kind }: { id: string; kind: 'movie' | 'show' }) {
  const { data, error, refetch } = useQuery(warningsQuery(id, true));
  if (data?.state === 'off') return null;
  if (!data) {
    return error ? (
      <section className="warnings" aria-label="Content warnings">
        <NotChecked message="Your content warnings could not be checked." onRetry={() => void refetch()} />
      </section>
    ) : (
      <p className="secondary warnings-checking" role="status">
        Checking your content warnings
      </p>
    );
  }
  return (
    <section className="warnings" aria-label="Content warnings">
      {data.state === 'unavailable' ? (
        <NotChecked
          message={`Your content warnings could not be checked. ${data.message}`}
          onRetry={() => void refetch()}
        />
      ) : (
        <>
          {data.message && <p>{data.message}</p>}
          <ul>
            {data.warnings.map((warning) => (
              <WarningRow key={warning.topicId} warning={warning} />
            ))}
          </ul>
          <p className="secondary">
            {kind === 'show' ? 'Votes from the public, about the whole show.' : 'Votes from the public.'}{' '}
            <PoweredBy url={data.url} />
          </p>
        </>
      )}
    </section>
  );
}

function NotChecked({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <>
      <p className="warning">
        <QuestionIcon />
        <span>{message}</span>
      </p>
      <button type="button" className="text-button" onClick={onRetry}>
        Check again
      </button>
    </>
  );
}

function WarningRow({ warning }: { warning: Warning }) {
  const { answer, moments, name } = warning;
  return (
    <li className={`warning warning-${answer}`}>
      <AnswerIcon answer={answer} />
      <span>
        <span className="warning-name">{name}</span>
        <span className="secondary">{votes(warning)}</span>
        {moments?.slice(0, MOMENTS_SHOWN).map((moment) => (
          <span key={JSON.stringify(moment)} className="secondary">
            {when(moment)}
            {moment.cue && `. Just before: ${moment.cue}`}
          </span>
        ))}
        {moments && moments.length > MOMENTS_SHOWN && (
          <span className="secondary">
            And {plural(moments.length - MOMENTS_SHOWN, 'more time', 'more times')} on their site
          </span>
        )}
        {(answer === 'yes' || answer === 'unclear') && warning.yesVotes > 0 && !moments?.length && (
          <span className="secondary">
            {moments ? 'Nobody has said when.' : 'The times could not be checked.'}
          </span>
        )}
      </span>
    </li>
  );
}

/** A "no" has no icon. A tick would promise more than votes can. */
export function AnswerIcon({ answer }: { answer: Warning['answer'] }) {
  if (answer === 'yes') return <WarningIcon />;
  return answer === 'no' ? <span className="icon" /> : <QuestionIcon />;
}
