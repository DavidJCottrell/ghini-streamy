import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { client, unwrap } from '../../api/client';
import { keys } from '../../api/queries';
import { useMe } from '../../app/me';
import { Field } from '../../ui/Field';
import { errorMessage } from '../../ui/feedback';

export function YouSection() {
  return (
    <section>
      <h2>You</h2>
      <NameForm />
      <details>
        <summary>Change password</summary>
        <PasswordForm />
      </details>
    </section>
  );
}

function NameForm() {
  const me = useMe();
  const queryClient = useQueryClient();
  const [name, setName] = useState(me.displayName);
  const save = useMutation({
    mutationFn: () => unwrap(client.PATCH('/api/v1/auth/me', { body: { displayName: name.trim() } })),
    onSuccess: (user) => {
      queryClient.setQueryData(keys.me, user);
      void queryClient.invalidateQueries({ queryKey: keys.users });
    },
  });
  const changed = name.trim() !== '' && name.trim() !== me.displayName;
  return (
    <form
      className="form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <Field
        label="Name"
        maxLength={40}
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      {save.error && <p role="alert">{errorMessage(save.error)}</p>}
      {changed && (
        <button type="submit" className="button" disabled={save.isPending}>
          Save name
        </button>
      )}
    </form>
  );
}

function PasswordForm() {
  const queryClient = useQueryClient();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const save = useMutation({
    mutationFn: () =>
      unwrap(client.POST('/api/v1/auth/password', { body: { currentPassword, newPassword } })),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      void queryClient.invalidateQueries({ queryKey: keys.devices });
    },
  });
  return (
    <form
      className="form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <Field
        label="Current password"
        type="password"
        autoComplete="current-password"
        required
        value={currentPassword}
        onChange={(event) => setCurrentPassword(event.target.value)}
      />
      <Field
        label="New password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        maxLength={200}
        hint="At least 8 characters. Your other devices will be signed out."
        value={newPassword}
        onChange={(event) => setNewPassword(event.target.value)}
      />
      {save.error && <p role="alert">{errorMessage(save.error)}</p>}
      {save.isSuccess && <p role="status">Password changed.</p>}
      <button type="submit" className="button" disabled={save.isPending}>
        Change password
      </button>
    </form>
  );
}
