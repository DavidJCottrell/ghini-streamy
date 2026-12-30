import { type FormEvent, useState } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useNavigate } from 'react-router';
import { SignupNotice } from '../features/auth/SignupNotice';
import { InvitationNotice } from '../features/groups/InvitationNotice';
import { useWatching } from '../features/groups/useGroups';
import { MatchNotice } from '../features/swipe/MatchNotice';
import { useIsWide } from '../lib/useMedia';
import { BackIcon, SearchIcon } from '../ui/icons';
import { links } from './links';
import { useMe } from './me';
import { useGoBack } from './useGoBack';

const tabs = [
  { to: links.watch, label: 'Watch' },
  { to: links.favorites, label: 'Favorites' },
  { to: links.swipe, label: 'Swipe' },
  { to: links.together, label: 'Together' },
];

/** Screens reached from the tabs. On a phone the others have a back button instead. */
const mainScreens = new Set<string>([
  links.watch,
  links.library,
  links.favorites,
  links.swipe,
  links.together,
]);

/** The frame around every screen but the player. */
export function Layout() {
  const wide = useIsWide();
  const { pathname } = useLocation();
  const main = mainScreens.has(pathname);

  return (
    <>
      {wide ? <WideHeader /> : pathname === links.watch ? <PhoneHeader /> : !main && <BackButton />}
      <main>
        <Outlet />
      </main>
      {!wide && main && (
        <nav className="tab-bar" aria-label="Main">
          <TabLinks />
        </nav>
      )}
      {main && (
        <div className="notices">
          <InvitationNotice />
          <SignupNotice />
        </div>
      )}
      <MatchNotice />
      <ScrollRestoration />
    </>
  );
}

function TabLinks() {
  return tabs.map(({ to, label }) => (
    <NavLink key={to} to={to} end className="tab">
      {label}
    </NavLink>
  ));
}

/** Shows who the device is watching as, so it is never a surprise whose history is filling up. */
function ProfileLink() {
  const me = useMe();
  const group = useWatching();
  const name = group?.name ?? me.displayName;
  return (
    <Link
      className={group ? 'watching-link' : 'round-link'}
      to={links.settings}
      aria-label={`Watching as ${name}. Your account and settings`}
    >
      {group ? <span>{group.name}</span> : [...name][0]?.toUpperCase()}
    </Link>
  );
}

function PhoneHeader() {
  return (
    <header className="phone-header">
      <span className="wordmark">GhiniStreamy</span>
      <Link className="round-link" to={links.library} aria-label="Search">
        <SearchIcon />
      </Link>
      <ProfileLink />
    </header>
  );
}

function WideHeader() {
  const { pathname } = useLocation();
  return (
    <header className="wide-header">
      <Link className="wordmark" to={links.watch}>
        GhiniStreamy
      </Link>
      <nav aria-label="Main">
        <TabLinks />
      </nav>
      {pathname !== links.library && <HeaderSearch />}
      <ProfileLink />
    </header>
  );
}

function HeaderSearch() {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    navigate(`${links.library}?${new URLSearchParams(text.trim() ? { q: text.trim() } : {})}`);
  };
  return (
    <search>
      <form className="header-search" onSubmit={submit}>
        <SearchIcon />
        <input
          type="search"
          aria-label="Search films and shows"
          placeholder="Search"
          maxLength={100}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </form>
    </search>
  );
}

function BackButton() {
  const goBack = useGoBack(links.watch);
  return (
    <button type="button" className="round-link back-button" aria-label="Back" onClick={goBack}>
      <BackIcon />
    </button>
  );
}
