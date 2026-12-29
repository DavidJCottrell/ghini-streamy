import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { client, unwrap } from '../../api/client';
import { keys, updatesQuery } from '../../api/queries';
import type { Updates } from '../../api/types';
import { dayAndTime } from '../../lib/format';
import { ErrorNotice, errorMessage, Loading } from '../../ui/feedback';

const COMMANDS = `curl -fsSLO https://raw.githubusercontent.com/DavidJCottrell/ghini-streamy/main/setup.sh
sudo bash setup.sh`;
const LONG_AGO_MS = 24 * 60 * 60 * 1000;

export function UpdatesSection() {
  const updates = useQuery(updatesQuery);
  return (
    <section>
      <h2>Updates</h2>
      {updates.isPending && <Loading />}
      {updates.error && <ErrorNotice error={updates.error} onRetry={() => void updates.refetch()} />}
      {updates.data && <Details updates={updates.data} />}
    </section>
  );
}

function Details({ updates }: { updates: Updates }) {
  const queryClient = useQueryClient();
  const set = useMutation({
    mutationFn: (automatic: boolean) => unwrap(client.PUT('/api/v1/admin/updates', { body: { automatic } })),
    onSuccess: (saved) => queryClient.setQueryData(keys.updates, saved),
  });
  const { version, updatedAt, automatic } = updates;
  return (
    <>
      <p>
        Server version {version}
        {updatedAt && <span className="secondary">, installed {dayAndTime(updatedAt)}</span>}
      </p>
      <News updates={updates} />
      {automatic === null ? (
        <Setup>To let the server update itself, run this once in a terminal on it:</Setup>
      ) : (
        <button
          type="button"
          className="button"
          disabled={set.isPending}
          onClick={() => set.mutate(!automatic)}
        >
          {automatic ? 'Turn off automatic updates' : 'Turn on automatic updates'}
        </button>
      )}
      {set.error && <p role="alert">{errorMessage(set.error)}</p>}
    </>
  );
}

function News({ updates: { automatic, state, newVersion, checkedAt } }: { updates: Updates }) {
  if (automatic === null) return null;
  if (!automatic) return <p className="secondary">Automatic updates are off.</p>;
  if (state === 'needs-setup') {
    return <Setup>Version {newVersion} needs your help. Run this in a terminal on the server:</Setup>;
  }
  if (state === 'waiting') {
    return <p>Version {newVersion} is ready. It will be installed when nobody is using GhiniStreamy.</p>;
  }
  if (state === 'failed') {
    return (
      <p>
        Version {newVersion} did not work, so the server went back to this one. It will try the version after
        that.
      </p>
    );
  }
  if (checkedAt && Date.now() - Date.parse(checkedAt) > LONG_AGO_MS) {
    return <p>The server has not been able to look for updates since {dayAndTime(checkedAt)}.</p>;
  }
  return <p className="secondary">The server updates itself when nobody is watching.</p>;
}

function Setup({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <p>{children}</p>
      <pre className="commands">{COMMANDS}</pre>
    </div>
  );
}
