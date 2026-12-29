import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { client, unwrap } from '../../api/client';
import { keys, triggersQuery } from '../../api/queries';
import type { Topic, Triggers } from '../../api/types';
import { ErrorNotice, errorMessage, Loading } from '../../ui/feedback';
import { CheckIcon, SearchIcon } from '../../ui/icons';
import { PoweredBy } from '../warnings/PoweredBy';

/** Where each person picks what to be warned about. Every tap is saved. */
export function TriggersPage() {
  const triggers = useQuery(triggersQuery);
  if (triggers.isPending) return <Loading />;
  if (triggers.error) {
    return <ErrorNotice error={triggers.error} onRetry={() => void triggers.refetch()} />;
  }
  return <Chooser triggers={triggers.data} />;
}

const fits = (topic: Topic, words: string[]) => {
  const text = `${topic.name} ${topic.keywords}`.toLowerCase();
  return words.every((word) => text.includes(word));
};

function Chooser({ triggers: { available, topics, chosen } }: { triggers: Triggers }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const save = useMutation({
    // One after another, so quick taps cannot arrive in the wrong order.
    scope: { id: 'triggers' },
    mutationFn: (topicIds: number[]) => unwrap(client.PUT('/api/v1/triggers', { body: { topicIds } })),
    onError: () => queryClient.invalidateQueries({ queryKey: keys.triggers }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.titleWarnings }),
  });
  const choose = (next: number[]) => {
    void queryClient.cancelQueries({ queryKey: keys.triggers });
    queryClient.setQueryData(triggersQuery.queryKey, { available, topics, chosen: next });
    save.mutate(next);
  };

  const names = topics.filter(({ id }) => chosen.includes(id)).map(({ name }) => name);
  const shown = topics.filter((topic) => fits(topic, search.toLowerCase().split(/\s+/)));
  return (
    <div className="page narrow">
      <h1 className="title">Content warnings</h1>
      <p>
        Choose what you want to be warned about. The answers come from public votes, so they can be wrong or
        missing. Only you can see what you choose here, though your warnings do show on a TV while it is using
        your name.
      </p>
      {!available && <p>Content warnings are not set up on the server at the moment.</p>}
      {names.length > 0 && <p className="secondary">Chosen: {names.join(', ')}</p>}
      {chosen.length > 0 && (
        <button type="button" className="text-button" onClick={() => choose([])}>
          Turn them all off
        </button>
      )}
      {save.error && <p role="alert">{errorMessage(save.error)}</p>}
      {available && (
        <>
          <label className="search-box">
            <SearchIcon />
            <input
              type="search"
              aria-label="Search the warnings"
              placeholder="Search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <div className="triggers">
            {shown.map(({ id, name }) => (
              <label key={id} className="trigger">
                <input
                  type="checkbox"
                  checked={chosen.includes(id)}
                  onChange={(event) =>
                    choose(event.target.checked ? [...chosen, id] : chosen.filter((other) => other !== id))
                  }
                />
                <span>{name}</span>
                <CheckIcon />
              </label>
            ))}
            {shown.length === 0 && <p>Nothing fits that. Try another word for it.</p>}
          </div>
          <PoweredBy />
        </>
      )}
    </div>
  );
}
