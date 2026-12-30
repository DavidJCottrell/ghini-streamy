import { useQuery } from '@tanstack/react-query';
import { groupsQuery } from '../../api/queries';
import { useMe } from '../../app/me';
import { Choice } from '../../ui/Choice';
import { errorMessage } from '../../ui/feedback';
import { useWatchAs } from './useGroups';

export function WatchingAs() {
  const me = useMe();
  const { data } = useQuery(groupsQuery);
  const watchAs = useWatchAs();
  if (!data || data.groups.length === 0) return null;

  const options = [{ id: null, name: me.displayName }, ...data.groups];
  return (
    <section>
      <fieldset className="choices">
        <legend>Watching as</legend>
        {options.map(({ id, name }) => (
          <Choice
            key={id ?? 'me'}
            type="radio"
            label={name}
            checked={data.watching === id}
            disabled={watchAs.isPending}
            onChange={() => watchAs.mutate(id)}
          />
        ))}
      </fieldset>
      <p className="secondary">
        This device keeps that history, favorites and continue watching until you change it. Swiping is always
        you.
      </p>
      {watchAs.error && <p role="alert">{errorMessage(watchAs.error)}</p>}
    </section>
  );
}
