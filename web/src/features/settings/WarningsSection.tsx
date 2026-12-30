import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { client, unwrap } from '../../api/client';
import { keys, settingsQuery, triggersQuery } from '../../api/queries';
import { links } from '../../app/links';
import { useMe } from '../../app/me';
import { plural } from '../../lib/format';
import { Field } from '../../ui/Field';
import { errorMessage } from '../../ui/feedback';
import { useWatching } from '../groups/useGroups';

/** For everybody. Only an admin also sees where the key goes. */
export function WarningsSection() {
  const me = useMe();
  const group = useWatching();
  const triggers = useQuery(triggersQuery);
  const chosen = triggers.data?.chosen.length ?? 0;
  return (
    <section>
      <h2>Content warnings</h2>
      <p>
        {group && `Choices here are for ${group.name}. Your own still apply as well. `}
        {chosen > 0
          ? `${group ? group.name : 'You'} ${group ? 'is' : 'are'} warned about ${plural(chosen, 'thing')}.`
          : 'Get a warning when a film or show has something you would rather not see.'}
      </p>
      {triggers.error && <p role="alert">{errorMessage(triggers.error)}</p>}
      {triggers.data?.available && (
        <Link className="text-button" to={links.warnings}>
          {chosen > 0 ? 'Change your warnings' : 'Choose your warnings'}
        </Link>
      )}
      {triggers.data && !triggers.data.available && (
        <p className="secondary">
          {chosen > 0 && 'They are not being checked at the moment. '}
          {me.isAdmin
            ? 'They need a free key first.'
            : 'The person who runs the server has to turn them on first.'}
        </p>
      )}
      {me.isAdmin && <WarningsKey />}
    </section>
  );
}

function WarningsKey() {
  const queryClient = useQueryClient();
  const settings = useQuery(settingsQuery);
  const [key, setKey] = useState('');
  const save = useMutation({
    mutationFn: (warningsKey: string) =>
      unwrap(client.PATCH('/api/v1/admin/settings', { body: { warningsKey } })),
    onSuccess: (saved) => {
      setKey('');
      queryClient.setQueryData(keys.settings, saved);
      void queryClient.invalidateQueries({ queryKey: keys.warnings });
    },
  });
  if (!settings.data) return null;

  const { warningsConfigured } = settings.data;
  return (
    <details open={!warningsConfigured}>
      <summary>{warningsConfigured ? 'The key for everyone’s warnings' : 'Turn on content warnings'}</summary>
      <form
        className="form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          save.mutate(key.trim());
        }}
      >
        <p className="secondary">
          They come from votes on DoesTheDogDie.com, which is free for personal use. Make an account, ask for
          a free key on{' '}
          <a href="https://www.doesthedogdie.com/api" target="_blank" rel="noreferrer">
            their page for apps
          </a>
          , and paste it here.
        </p>
        <Field
          label="DoesTheDogDie.com API key"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          required
          maxLength={1000}
          value={key}
          onChange={(event) => setKey(event.target.value)}
        />
        {save.error && <p role="alert">{errorMessage(save.error)}</p>}
        <button type="submit" className="button" disabled={save.isPending}>
          {warningsConfigured ? 'Replace' : 'Turn on'}
        </button>
        {warningsConfigured && (
          <button
            type="button"
            className="text-button"
            disabled={save.isPending}
            onClick={() => save.mutate('')}
          >
            Turn off for everyone
          </button>
        )}
      </form>
    </details>
  );
}
