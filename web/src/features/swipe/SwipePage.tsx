import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { groupsQuery, roundsQuery } from '../../api/queries';
import type { Group, SwipeRound } from '../../api/types';
import { links } from '../../app/links';
import { useMe } from '../../app/me';
import { Empty, ErrorNotice, Loading } from '../../ui/feedback';
import { Deck } from './Deck';
import { currentRound } from './rounds';

/**
 * Goes straight to the films when it is clear who they are for: the group asked for, the one the device is
 * watching as, or the only one there is. Otherwise asks.
 */
export function SwipePage() {
  const me = useMe();
  const [params] = useSearchParams();
  const groups = useQuery(groupsQuery);
  const rounds = useQuery(roundsQuery);
  if (groups.isPending || rounds.isPending) return <Loading />;
  if (groups.error) return <ErrorNotice error={groups.error} onRetry={() => void groups.refetch()} />;
  if (rounds.error) return <ErrorNotice error={rounds.error} onRetry={() => void rounds.refetch()} />;

  const ready = groups.data.groups.filter((group) => group.members.length > 1);
  if (ready.length === 0) return <NoGroups alone={groups.data.groups.length > 0} />;

  const wanted = params.has('choose') ? null : (params.get('group') ?? groups.data.watching);
  const group = ready.find(({ id }) => id === wanted) ?? (ready.length === 1 ? ready[0] : undefined);
  if (!group) return <ChooseGroup groups={ready} rounds={rounds.data} />;

  const round = currentRound(rounds.data, group.id, me.id);
  return round ? <Deck key={round.id} roundId={round.id} /> : <StartFor group={group} />;
}

function StartFor({ group }: { group: Group }) {
  return (
    <Empty title={group.name}>
      <p>The matches from this round go to {group.name}.</p>
      <Link className="button button-main" to={links.newRound(group.id)}>
        Start swiping
      </Link>
      <Link className="text-button" to={links.chooseGroup}>
        Choose another group
      </Link>
    </Empty>
  );
}

function ChooseGroup({ groups, rounds }: { groups: Group[]; rounds: SwipeRound[] }) {
  const me = useMe();
  return (
    <div className="page narrow">
      <h1 className="title">Who are you swiping for?</h1>
      <ul className="list">
        {groups.map((group) => {
          const open = currentRound(rounds, group.id, me.id);
          return (
            <li key={group.id}>
              <Link className="list-link" to={open ? links.swipeFor(group.id) : links.newRound(group.id)}>
                <span>
                  {group.name}
                  <span className="secondary">
                    {group.members.map((user) => (user.id === me.id ? 'You' : user.displayName)).join(', ')}
                  </span>
                </span>
                <span>{open ? 'Carry on' : 'Start'}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function NoGroups({ alone }: { alone: boolean }) {
  return (
    <Empty title="It takes two">
      <p>
        {alone
          ? 'Swiping needs someone else in your group. Invite them, and they accept.'
          : 'Swiping is done in a group account. Make one and invite someone.'}
      </p>
      <Link className="button button-main" to={links.groups}>
        Group accounts
      </Link>
    </Empty>
  );
}
