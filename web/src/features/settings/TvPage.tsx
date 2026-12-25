import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { client, unwrap } from '../../api/client';
import { keys } from '../../api/queries';
import { links } from '../../app/links';
import { useMe } from '../../app/me';
import { Empty, errorMessage } from '../../ui/feedback';
import { CODE_LENGTH, cleanCode } from './pairingCode';

/** Signs a TV in with the code it is showing. A TV can also link here with the code filled in. */
export function TvPage() {
  const me = useMe();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const [code, setCode] = useState(cleanCode(params.get('code') ?? ''));
  const approve = useMutation({
    mutationFn: () => unwrap(client.POST('/api/v1/auth/pairing/approve', { body: { code } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.devices }),
  });

  if (approve.data) {
    return (
      <Empty title="Lights up">
        <p>
          {approve.data.deviceName} is signed in as {me.displayName}.
        </p>
        <Link className="button button-main" to={links.watch}>
          Done
        </Link>
      </Empty>
    );
  }

  return (
    <div className="page narrow">
      <h1 className="title">Sign in on a TV</h1>
      <p>Open GhiniStreamy on the TV and type the code it shows. Only do this for a TV in front of you.</p>
      <form
        className="form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          approve.mutate();
        }}
      >
        <input
          className="code-box"
          aria-label="Code from the TV"
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          placeholder={'•'.repeat(CODE_LENGTH)}
          value={code}
          onChange={(event) => setCode(cleanCode(event.target.value))}
        />
        {approve.error && <p role="alert">{errorMessage(approve.error)}</p>}
        <button
          type="submit"
          className="button button-main"
          disabled={code.length !== CODE_LENGTH || approve.isPending}
        >
          Sign in as {me.displayName}
        </button>
      </form>
    </div>
  );
}
