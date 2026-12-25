import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { client, unwrap } from '../../api/client';
import { keys, usersQuery } from '../../api/queries';
import type { User } from '../../api/types';
import { useMe } from '../../app/me';
import { ErrorNotice, errorMessage, Loading } from '../../ui/feedback';
import { AccountFields, emptyAccount } from '../auth/AccountFields';

export function PeopleSection() {
  const users = useQuery(usersQuery);
  return (
    <section>
      <h2>People</h2>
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
