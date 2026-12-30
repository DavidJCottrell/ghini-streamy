import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { client, unwrap } from '../../api/client';
import { groupsQuery, keys } from '../../api/queries';
import type { Group, Invitation } from '../../api/types';
import { useMe } from '../../app/me';
import { plural } from '../../lib/format';
import { Field } from '../../ui/Field';
import { ErrorNotice, errorMessage, Loading } from '../../ui/feedback';

export function GroupsPage() {
  const groups = useQuery(groupsQuery);
  if (groups.isPending) return <Loading />;
  if (groups.error) return <ErrorNotice error={groups.error} onRetry={() => void groups.refetch()} />;
  return (
    <div className="page narrow settings">
      <h1 className="title">Group accounts</h1>
      <p>
        A group has its own history and favorites, and its own matches from swiping. There is no password: you
        stay signed in as yourself, and join only if you accept an invitation.
      </p>
      {groups.data.invitations.map((invitation) => (
        <InvitationCard key={invitation.groupId} invitation={invitation} />
      ))}
      {groups.data.groups.map((group) => (
        <GroupDetails key={group.id} group={group} />
      ))}
      <section>
        <h2>New group</h2>
        <NewGroup />
      </section>
    </div>
  );
}

/** Every change here can alter who sees what, so all that depends on it is fetched again. */
function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.removeQueries({ queryKey: keys.library });
    void queryClient.invalidateQueries({ queryKey: keys.swipe });
    return queryClient.invalidateQueries({ queryKey: keys.groups });
  };
}

function useRemove(groupId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (userId: string) =>
      unwrap(
        client.DELETE('/api/v1/groups/{id}/members/{userId}', {
          params: { path: { id: groupId, userId } },
        }),
      ),
    onSuccess: refresh,
  });
}

function InvitationCard({ invitation }: { invitation: Invitation }) {
  const me = useMe();
  const refresh = useRefresh();
  const accept = useMutation({
    mutationFn: () =>
      unwrap(client.POST('/api/v1/groups/{id}/accept', { params: { path: { id: invitation.groupId } } })),
    onSuccess: refresh,
  });
  const decline = useRemove(invitation.groupId);
  const busy = accept.isPending || decline.isPending;
  const error = accept.error ?? decline.error;
  return (
    <section>
      <h2>
        {invitation.invitedBy?.displayName ?? 'Someone'} invited you to {invitation.name}
      </h2>
      <p className="secondary">In it: {invitation.members.map((user) => user.displayName).join(', ')}</p>
      <div className="settings-main">
        <button type="button" className="button button-main" disabled={busy} onClick={() => accept.mutate()}>
          Join {invitation.name}
        </button>
        <button type="button" className="button" disabled={busy} onClick={() => decline.mutate(me.id)}>
          No thanks
        </button>
      </div>
      {error && <p role="alert">{errorMessage(error)}</p>}
    </section>
  );
}

function GroupDetails({ group }: { group: Group }) {
  const me = useMe();
  const remove = useRemove(group.id);
  const inCharge = group.ownerId === me.id;
  return (
    <section>
      <h2>{group.name}</h2>
      <ul className="list">
        {[...group.members, ...group.invited].map((user) => {
          const invited = group.invited.includes(user);
          return (
            <li key={user.id}>
              <span>
                {user.displayName}
                <span className="secondary">
                  {invited ? 'Invited, not answered yet' : user.id === group.ownerId ? 'In charge' : 'Member'}
                </span>
              </span>
              {inCharge && user.id !== me.id && (
                <Confirm
                  label={invited ? 'Withdraw' : 'Remove'}
                  name={user.displayName}
                  disabled={remove.isPending}
                  onConfirm={() => remove.mutate(user.id)}
                />
              )}
            </li>
          );
        })}
      </ul>
      {inCharge && <Invite group={group} />}
      {inCharge && <Rename group={group} />}
      {inCharge && <BringHistory group={group} />}
      <div className="settings-links">
        <Confirm label="Leave group" name={group.name} onConfirm={() => remove.mutate(me.id)} />
        {inCharge && <DeleteGroup group={group} />}
      </div>
      {remove.error && <p role="alert">{errorMessage(remove.error)}</p>}
    </section>
  );
}

interface ConfirmProps {
  label: string;
  name: string;
  warning?: string;
  disabled?: boolean;
  onConfirm: () => void;
}

/** Asks once before doing something that takes things away. */
function Confirm({ label, name, warning, disabled, onConfirm }: ConfirmProps) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        className="text-button"
        aria-label={`${label}: ${name}`}
        onClick={() => setAsking(true)}
      >
        {label}
      </button>
    );
  }
  return (
    <span className="confirm">
      {warning && <span>{warning}</span>}
      <button type="button" className="text-button" onClick={() => setAsking(false)}>
        Keep
      </button>
      <button type="button" className="text-button" disabled={disabled} onClick={onConfirm}>
        Yes, {label.toLowerCase()}
      </button>
    </span>
  );
}

function DeleteGroup({ group }: { group: Group }) {
  const refresh = useRefresh();
  const remove = useMutation({
    mutationFn: () => unwrap(client.DELETE('/api/v1/groups/{id}', { params: { path: { id: group.id } } })),
    onSuccess: refresh,
  });
  return (
    <>
      <Confirm
        label="Delete group"
        name={group.name}
        warning="Its history, favorites and matches go for good."
        disabled={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
      {remove.error && <span role="alert">{errorMessage(remove.error)}</span>}
    </>
  );
}

function Invite({ group }: { group: Group }) {
  const refresh = useRefresh();
  const [username, setUsername] = useState('');
  const invite = useMutation({
    mutationFn: () =>
      unwrap(
        client.POST('/api/v1/groups/{id}/invitations', {
          params: { path: { id: group.id } },
          body: { username: username.trim() },
        }),
      ),
    onSuccess: () => {
      setUsername('');
      return refresh();
    },
  });
  return (
    <form
      className="form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        invite.mutate();
      }}
    >
      <Field
        label={`Invite someone to ${group.name}`}
        hint="Type their username. They have to accept."
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={32}
        required
        value={username}
        onChange={(event) => setUsername(event.target.value)}
      />
      {invite.error && <p role="alert">{errorMessage(invite.error)}</p>}
      <button type="submit" className="button" disabled={invite.isPending}>
        Invite
      </button>
    </form>
  );
}

function Rename({ group }: { group: Group }) {
  const refresh = useRefresh();
  const [name, setName] = useState(group.name);
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        client.PATCH('/api/v1/groups/{id}', {
          params: { path: { id: group.id } },
          body: { name: name.trim() },
        }),
      ),
    onSuccess: refresh,
  });
  return (
    <details>
      <summary>Rename</summary>
      <form
        className="form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field
          label="Group name"
          maxLength={40}
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        {save.error && <p role="alert">{errorMessage(save.error)}</p>}
        <button type="submit" className="button" disabled={save.isPending || !name.trim()}>
          Save name
        </button>
      </form>
    </details>
  );
}

function BringHistory({ group }: { group: Group }) {
  const refresh = useRefresh();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const bring = useMutation({
    mutationFn: () =>
      unwrap(
        client.POST('/api/v1/groups/{id}/history', {
          params: { path: { id: group.id } },
          body: { username: username.trim(), password },
        }),
      ),
    onSuccess: () => {
      setPassword('');
      return refresh();
    },
  });
  return (
    <details>
      <summary>Copy history from a shared account</summary>
      <form
        className="form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          bring.mutate();
        }}
      >
        <p className="secondary">
          If you used to share one sign-in, copy what it has watched, its favorites and its warnings into{' '}
          {group.name}. The old account is not changed.
        </p>
        <Field
          label="Its username"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          required
          maxLength={32}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
        />
        <Field
          label="Its password"
          type="password"
          autoComplete="off"
          required
          maxLength={200}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {bring.error && <p role="alert">{errorMessage(bring.error)}</p>}
        {bring.data && (
          <p role="status">
            Copied {plural(bring.data.watched, 'thing watched', 'things watched')} and{' '}
            {plural(bring.data.favorites, 'favorite')}.
          </p>
        )}
        <button type="submit" className="button" disabled={bring.isPending}>
          Copy into {group.name}
        </button>
      </form>
    </details>
  );
}

function NewGroup() {
  const refresh = useRefresh();
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: () => unwrap(client.POST('/api/v1/groups', { body: { name: name.trim() } })),
    onSuccess: () => {
      setName('');
      return refresh();
    },
  });
  return (
    <form
      className="form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        create.mutate();
      }}
    >
      <Field
        label="Name"
        hint="Such as Us, or Family. You invite people next."
        maxLength={40}
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      {create.error && <p role="alert">{errorMessage(create.error)}</p>}
      <button type="submit" className="button" disabled={create.isPending || !name.trim()}>
        Make group
      </button>
    </form>
  );
}
