import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { homeQuery } from '../../api/queries';
import { links } from '../../app/links';
import { useMe } from '../../app/me';
import { useIsWide } from '../../lib/useMedia';
import { Empty, ErrorNotice, Loading } from '../../ui/feedback';
import { buildFeed } from './feed';
import { PhoneFeed } from './PhoneFeed';
import { WideWatch } from './WideWatch';

/** The home screen: one film at a time on a phone, and a large picture over a grid on anything wider. */
export function WatchPage() {
  const me = useMe();
  const wide = useIsWide();
  const home = useQuery(homeQuery);

  if (home.isPending) return <Loading />;
  if (home.error) return <ErrorNotice error={home.error} onRetry={() => void home.refetch()} />;

  const feed = buildFeed(home.data);
  if (feed.length === 0) {
    return (
      <Empty title="Nothing to watch yet">
        <p>Films and shows appear here as the server finds them.</p>
        {me.isAdmin && (
          <Link className="button" to={links.settings}>
            Check on the server
          </Link>
        )}
      </Empty>
    );
  }
  return wide ? <WideWatch feed={feed} /> : <PhoneFeed feed={feed} />;
}
