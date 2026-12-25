import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { client, unwrap } from '../../api/client';
import { genresQuery, keys, usersQuery } from '../../api/queries';
import type { User } from '../../api/types';
import { links } from '../../app/links';
import { useMe } from '../../app/me';
import { Empty, ErrorNotice, errorMessage, Loading } from '../../ui/feedback';

const lengths = [
  { value: 0, label: 'Any length' },
  { value: 90, label: 'Up to 1h 30m' },
  { value: 120, label: 'Up to 2h' },
  { value: 150, label: 'Up to 2h 30m' },
];

export function NewRoundPage() {
  const me = useMe();
  const users = useQuery(usersQuery);
  if (users.isPending) return <Loading />;
  if (users.error) return <ErrorNotice error={users.error} onRetry={() => void users.refetch()} />;

  const others = users.data.filter((user) => user.id !== me.id);
  if (others.length === 0) {
    return (
      <Empty title="It takes two">
        <p>Swiping needs someone to swipe with.</p>
        {me.isAdmin && (
          <Link className="button button-main" to={links.settings}>
            Add someone in Settings
          </Link>
        )}
      </Empty>
    );
  }
  return <NewRound others={others} />;
}

const toggle = <T,>(list: T[], value: T): T[] =>
  list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

function NewRound({ others }: { others: User[] }) {
  const me = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const genres = useQuery(genresQuery('movie'));
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const [chosenGenres, setChosenGenres] = useState<string[]>([]);
  const [longest, setLongest] = useState(0);
  const [unwatchedOnly, setUnwatchedOnly] = useState(false);
  const partners = others.filter((user) => !leftOut.includes(user.id));

  const create = useMutation({
    mutationFn: () =>
      unwrap(
        client.POST('/api/v1/swipe/rounds', {
          body: {
            participantIds: [me.id, ...partners.map((user) => user.id)],
            filters: {
              ...(chosenGenres.length > 0 && { genres: chosenGenres }),
              ...(longest > 0 && { maxRuntimeMinutes: longest }),
              ...(unwatchedOnly && { unwatchedOnly }),
            },
          },
        }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.swipe });
      navigate(links.swipe, { replace: true });
    },
  });

  return (
    <form
      className="page form new-round"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        create.mutate();
      }}
    >
      <h1 className="title">What are you in the mood for?</h1>
      {others.length > 1 && (
        <fieldset className="choices">
          <legend>With</legend>
          {others.map((user) => (
            <Choice
              key={user.id}
              label={user.displayName}
              checked={!leftOut.includes(user.id)}
              onChange={() => setLeftOut((current) => toggle(current, user.id))}
            />
          ))}
        </fieldset>
      )}
      {genres.data && genres.data.length > 0 && (
        <fieldset className="choices">
          <legend>Pick any, or none for a bit of everything</legend>
          {genres.data.map(({ name }) => (
            <Choice
              key={name}
              label={name}
              checked={chosenGenres.includes(name)}
              onChange={() => setChosenGenres((current) => toggle(current, name))}
            />
          ))}
        </fieldset>
      )}
      <fieldset className="choices">
        <legend>How long have you got?</legend>
        {lengths.map(({ value, label }) => (
          <Choice
            key={value}
            type="radio"
            label={label}
            checked={longest === value}
            onChange={() => setLongest(value)}
          />
        ))}
      </fieldset>
      <fieldset className="choices">
        <legend>Seen before?</legend>
        <Choice
          type="radio"
          label="Include them"
          checked={!unwatchedOnly}
          onChange={() => setUnwatchedOnly(false)}
        />
        <Choice
          type="radio"
          label="Only new to all of us"
          checked={unwatchedOnly}
          onChange={() => setUnwatchedOnly(true)}
        />
      </fieldset>
      {create.error && <p role="alert">{errorMessage(create.error)}</p>}
      <button
        type="submit"
        className="button button-main"
        disabled={create.isPending || partners.length === 0}
      >
        {partners.length === 1 ? `Start swiping with ${partners[0]!.displayName}` : 'Start swiping'}
      </button>
    </form>
  );
}

interface ChoiceProps {
  label: string;
  checked: boolean;
  onChange: () => void;
  type?: 'checkbox' | 'radio';
}

function Choice({ label, checked, onChange, type = 'checkbox' }: ChoiceProps) {
  return (
    <label className="choice">
      <input type={type} checked={checked} onChange={onChange} />
      {label}
    </label>
  );
}
