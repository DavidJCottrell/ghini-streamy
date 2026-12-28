import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { client, unwrap } from '../../api/client';
import { awayQuery, keys } from '../../api/queries';
import { CodeField } from '../../ui/CodeField';
import { Field } from '../../ui/Field';
import { ErrorNotice, errorMessage } from '../../ui/feedback';
import { QrCode } from '../../ui/QrCode';

/** Only there once the server has been set up for watching away from home. */
export function AwaySection() {
  const { data: away, error, refetch } = useQuery(awayQuery);
  const [settingUp, setSettingUp] = useState(false);
  if (error) return <ErrorNotice error={error} onRetry={() => void refetch()} />;
  if (!away?.url) return null;

  return (
    <section>
      <h2>Away from home</h2>
      <p>
        Open this in any browser. It can change after a power cut or a router restart, so check before a trip.
      </p>
      <p className="away-address">{away.url}</p>
      {settingUp ? (
        <PhoneSetup onDone={() => setSettingUp(false)} />
      ) : (
        <>
          <p className="secondary">
            {away.phoneCodeOn
              ? 'Signing in away from home asks for the code from your phone.'
              : 'Signing in away from home needs a code from your phone. Set that up before you go.'}
          </p>
          {away.atHome && (
            <button
              type="button"
              className={away.phoneCodeOn ? 'button' : 'button button-main'}
              onClick={() => setSettingUp(true)}
            >
              {away.phoneCodeOn ? 'Use a different phone' : 'Set up your phone'}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function PhoneSetup({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const start = useMutation({
    mutationFn: () => unwrap(client.POST('/api/v1/auth/phone-code', { body: { password } })),
  });
  const confirm = useMutation({
    mutationFn: () => unwrap(client.POST('/api/v1/auth/phone-code/confirm', { body: { code } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.away });
      onDone();
    },
  });
  const step = start.data ? confirm : start;

  return (
    <form
      className="form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        step.mutate();
      }}
    >
      {start.data ? (
        <>
          <p>On this phone, open it in Passwords. On a computer, point your phone’s camera at the square.</p>
          <a className="button" href={start.data.link}>
            Open in Passwords
          </a>
          <QrCode value={start.data.link} label="Code to scan with your phone" />
          <p className="secondary">
            Or type this into any authenticator app: <span className="secret">{start.data.secret}</span>
          </p>
          <CodeField label="The 6 digits your phone shows now" value={code} onValue={setCode} />
        </>
      ) : (
        <Field
          label="Your password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      )}
      {step.error && <p role="alert">{errorMessage(step.error)}</p>}
      <button type="submit" className="button button-main" disabled={step.isPending}>
        {start.data ? 'Finish' : 'Continue'}
      </button>
      <button type="button" className="text-button" onClick={onDone}>
        Cancel
      </button>
    </form>
  );
}
