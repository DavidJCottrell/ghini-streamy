import { Link } from 'react-router';
import { links, titleLink } from '../../app/links';
import { inProgress, metaLine } from '../../lib/titles';
import { FULL_SCREEN, Picture, ProgressLine } from '../../ui/Picture';
import { PlayButton } from '../../ui/PlayButton';
import type { FeedItem } from './feed';

/** One film fills the screen, and scrolling moves to the next. */
export function PhoneFeed({ feed }: { feed: FeedItem[] }) {
  return (
    <div className="feed">
      <h1 className="visually-hidden">Watch</h1>
      {feed.map((item, index) => (
        <Slide key={item.id} item={item} first={index === 0} />
      ))}
      <section className="slide slide-last">
        <h2 className="title">That’s everything new</h2>
        <Link className="button button-main" to={links.library}>
          See all films and shows
        </Link>
      </section>
    </div>
  );
}

function Slide({ item, first }: { item: FeedItem; first: boolean }) {
  const episode = item.kind === 'episode';
  const progress = item.kind === 'show' ? null : inProgress(item.watchState);
  return (
    <section className="slide">
      <Picture
        wide={episode ? (item.showBackdrop ?? item.still) : item.backdrop}
        poster={episode ? item.showPoster : item.poster}
        sizes={FULL_SCREEN}
        eager={first}
      />
      <div className="fade slide-text">
        <h2 className="title">{episode ? item.showTitle : item.title}</h2>
        <p className="secondary">{metaLine(item)}</p>
        {progress && (
          <div className="slide-progress">
            <ProgressLine percent={progress.percent} />
            {progress.left}
          </div>
        )}
        <div className="slide-buttons">
          <PlayButton item={item} />
          <Link className="button" to={titleLink(item)}>
            About
          </Link>
        </div>
      </div>
    </section>
  );
}
