import { type FormEvent, useState } from 'react';
import { errorMessage } from '../../ui/feedback';
import { AccountFields, emptyAccount } from './AccountFields';
import { useRequestAccount } from './session';

/** Asks for an account, then says that an admin has to approve it. */
export function SignUpForm({ onBack }: { onBack: () => void }) {
  const request = useRequestAccount();
  const [account, setAccount] = useState(emptyAccount);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    request.mutate(account);
  };

  if (request.isSuccess) {
    return (
      <main className="auth">
        <h1 className="title">Nearly there</h1>
        <p role="status">
          An admin needs to approve your account. Once they have, sign in as {account.username} with the
          password you chose.
        </p>
        <button type="button" className="button button-main" onClick={onBack}>
          Back to sign in
        </button>
      </main>
    );
  }
  return (
    <main className="auth">
      <h1 className="title">Create account</h1>
      <p>An admin approves new accounts before they can be used.</p>
      <form className="form" onSubmit={submit}>
        <AccountFields value={account} onChange={setAccount} />
        {request.error && <p role="alert">{errorMessage(request.error)}</p>}
        <button type="submit" className="button button-main" disabled={request.isPending}>
          {request.isPending ? 'Sending…' : 'Ask for an account'}
        </button>
        <button type="button" className="text-button" onClick={onBack}>
          Back to sign in
        </button>
      </form>
    </main>
  );
}
