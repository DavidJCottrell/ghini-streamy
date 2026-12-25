import { type FormEvent, useState } from 'react';
import { errorMessage } from '../../ui/feedback';
import { AccountFields, emptyAccount } from './AccountFields';
import { useSetup } from './session';

/** Seen once, the first time anyone opens a new server. */
export function SetupPage() {
  const setup = useSetup();
  const [account, setAccount] = useState(emptyAccount);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setup.mutate(account);
  };

  return (
    <main className="auth">
      <h1 className="title">Welcome to GhiniStreamy</h1>
      <p>Create your account. You can add other people afterwards, in Settings.</p>
      <form className="form" onSubmit={submit}>
        <AccountFields value={account} onChange={setAccount} />
        {setup.error && <p role="alert">{errorMessage(setup.error)}</p>}
        <button type="submit" className="button button-main" disabled={setup.isPending}>
          {setup.isPending ? 'Creating…' : 'Create account'}
        </button>
      </form>
    </main>
  );
}
