import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { signupsQuery } from '../../api/queries';
import { links } from '../../app/links';
import { useMe } from '../../app/me';

/** Tells an admin that someone is waiting, until they have been answered. */
export function SignupNotice() {
  const me = useMe();
  const { data } = useQuery({ ...signupsQuery, enabled: me.isAdmin });
  const [first, ...others] = data ?? [];
  if (!first) return null;
  return (
    <Link className="invitation-notice" to={`${links.settings}#people`}>
      <strong>{first.displayName}</strong>
      {others.length > 0 && ` and ${others.length} more`}
      {others.length > 0 ? ' are' : ' is'} waiting for an account
    </Link>
  );
}
