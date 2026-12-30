import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { client, unwrap } from '../../api/client';
import { keys, signupsQuery, usersQuery } from '../../api/queries';
import type { Signup, User } from '../../api/types';
import { useMe } from '../../app/me';
import { ErrorNotice, errorMessage, Loading } from '../../ui/feedback';
import { AccountFields, emptyAccount } from '../auth/AccountFields';

export function PeopleSection() {
  const users = useQuery(usersQuery);
  const section = useRef<HTMLElement>(null);
  const loaded = users.data !== undefined;
  // The notice links here. What is above loads at its own pace, so go there once this has its list.
  useEffect(() => {
    if (loaded && window.location.hash === '#people') section.current?.scrollIntoView?.();
  }, [loaded]);
  return (
    <section id="people" ref={section}>
      <h2>People</h2>
      <Waiting />
      {users.isPending && <Loading />}
      {users.error && <ErrorNotice error={users.error} onRetry={() => void users.refetch()} />}
      <ul className="list">
        {users.data?.map((user) => (
          <PersonRow key={user.id} user={user} />
        ))}
      </ul>
      <details>
        <summary>Add someone</summary>
        <AddPerson />
      </details>
    </section>
  );
}

/** Accounts people have asked for. Nothing is shown when there are none. */
function Waiting() {
  const signups = useQuery(signupsQuery);
  if (signups.error) return <ErrorNotice error={signups.error} onRetry={() => void signups.refetch()} />;
  if (!signups.data?.length) return null;
  return (
    <>
      <h3>Waiting for approval</h3>
      <ul className="list">
        {signups.data.map((signup) => (
          <SignupRow key={signup.id} signup={signup} />
        ))}
      </ul>
    </>
  );
}

function SignupRow({ signup }: { signup: Signup }) {
  const queryClient = useQueryClient();
  const answer = useMutation({
    mutationFn: async (approve: boolean) => {
      const params = { path: { id: signup.id } };
      if (approve) await unwrap(client.POST('/api/v1/signups/{id}/approve', { params }));
      else await unwrap(client.DELETE('/api/v1/signups/{id}', { params }));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: keys.signups });
      void queryClient.invalidateQueries({ queryKey: keys.users });
    },
  });
  return (
    <li>
      <span>
        {signup.displayName}
        <span className="secondary">{signup.username}</span>
        {answer.error && <span role="alert">{errorMessage(answer.error)}</span>}
      </span>
      <button
        type="button"
        className="text-button"
        aria-label={`Reject ${signup.displayName}`}
        disabled={answer.isPending}
        onClick={() => answer.mutate(false)}
      >
        Reject
      </button>
      <button
        type="button"
        className="button"
        aria-label={`Approve ${signup.displayName}`}
        disabled={answer.isPending}
        onClick={() => answer.mutate(true)}
      >
        Approve
      </button>
    </li>
  );
}

function PersonRow({ user }: { user: User }) {
  const me = useMe();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: () => unwrap(client.DELETE('/api/v1/users/{id}', { params: { path: { id: user.id } } })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.users });
      void queryClient.invalidateQueries({ queryKey: keys.swipe });
    },
  });
  return (
    <li>
      <span>
        {user.displayName}
        <span className="secondary">
          {asking ? 'Their progress and swipes will be deleted too.' : user.username}
        </span>
        {remove.error && <span role="alert">{errorMessage(remove.error)}</span>}
      </span>
      {user.id === me.id ? null : asking ? (
        <>
          <button type="button" className="text-button" onClick={() => setAsking(false)}>
            Keep
          </button>
          <button
            type="button"
            className="text-button"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Delete
          </button>
        </>
      ) : (
        <button
          type="button"
          className="text-button"
          aria-label={`Remove ${user.displayName}`}
          onClick={() => setAsking(true)}
        >
          Remove
        </button>
      )}
    </li>
  );
}

function AddPerson() {
  const queryClient = useQueryClient();
  const [account, setAccount] = useState(emptyAccount);
  const add = useMutation({
    mutationFn: () => unwrap(client.POST('/api/v1/users', { body: account })),
    onSuccess: () => {
      setAccount(emptyAccount);
      void queryClient.invalidateQueries({ queryKey: keys.users });
    },
  });
  return (
    <form
      className="form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        add.mutate();
      }}
    >
      <AccountFields value={account} onChange={setAccount} />
      {add.error && <p role="alert">{errorMessage(add.error)}</p>}
      {add.data && <p role="status">{add.data.displayName} can now sign in.</p>}
      <button type="submit" className="button" disabled={add.isPending}>
        Add
      </button>
    </form>
  );
}
