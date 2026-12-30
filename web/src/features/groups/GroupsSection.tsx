import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { groupsQuery } from '../../api/queries';
import { links } from '../../app/links';
import { plural } from '../../lib/format';

/** The way in from Settings. */
export function GroupsSection() {
  const { data } = useQuery(groupsQuery);
  const waiting = data?.invitations.length ?? 0;
  return (
    <section>
      <h2>Group accounts</h2>
      <p>
        {data?.groups.length
          ? data.groups.map((group) => group.name).join(', ')
          : 'Watch and swipe together, as a couple, a family or friends.'}
      </p>
      <Link className="text-button" to={links.groups}>
        {waiting > 0 ? `${plural(waiting, 'invitation')} waiting` : 'Manage group accounts'}
      </Link>
    </section>
  );
}
