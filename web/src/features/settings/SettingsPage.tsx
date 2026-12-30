import { Link } from 'react-router';
import { links } from '../../app/links';
import { useMe } from '../../app/me';
import { errorMessage } from '../../ui/feedback';
import { useSignOut } from '../auth/session';
import { GroupsSection } from '../groups/GroupsSection';
import { WatchingAs } from '../groups/WatchingAs';
import { AwaySection } from './AwaySection';
import { DevicesSection } from './DevicesSection';
import { LibrarySection } from './LibrarySection';
import { PeopleSection } from './PeopleSection';
import { UpdatesSection } from './UpdatesSection';
import { WarningsSection } from './WarningsSection';
import { YouSection } from './YouSection';

export function SettingsPage() {
  const me = useMe();
  const signOut = useSignOut();
  return (
    <div className="page narrow settings">
      <h1 className="title">{me.displayName}</h1>
      <WatchingAs />
      <div className="settings-main">
        <Link className="button button-main" to={links.tv}>
          Sign in on a TV
        </Link>
        <button
          type="button"
          className="button"
          disabled={signOut.isPending}
          onClick={() => signOut.mutate()}
        >
          Switch person or sign out
        </button>
      </div>
      {signOut.error && <p role="alert">{errorMessage(signOut.error)}</p>}
      <GroupsSection />
      <YouSection />
      <WarningsSection />
      <DevicesSection />
      <AwaySection />
      {me.isAdmin && <PeopleSection />}
      {me.isAdmin && <LibrarySection />}
      {me.isAdmin && <UpdatesSection />}
      <Link className="text-button" to={links.about}>
        About GhiniStreamy
      </Link>
    </div>
  );
}
