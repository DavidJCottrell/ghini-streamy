import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { groupsQuery } from '../../api/queries';
import { links } from '../../app/links';

/** A note that stays until the invitation is answered. */
export function InvitationNotice() {
  const { data } = useQuery(groupsQuery);
  const { pathname } = useLocation();
  const invitation = data?.invitations[0];
  if (!invitation || pathname === links.swipe) return null;
  return (
    <Link className="invitation-notice" to={links.groups}>
      {invitation.invitedBy?.displayName ?? 'Someone'} invited you to <strong>{invitation.name}</strong>
    </Link>
  );
}
