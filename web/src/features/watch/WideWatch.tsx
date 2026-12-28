import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { movieQuery, showQuery } from '../../api/queries';
import { titleLink } from '../../app/links';
import { inProgress, metaLine } from '../../lib/titles';
import { FULL_SCREEN, Picture } from '../../ui/Picture';
import { PlayButton } from '../../ui/PlayButton';
import { Thumbnails } from '../../ui/Thumbnails';
import { FavoriteButton } from '../favorites/FavoriteButton';
import { TitleGrid, TitleTabs } from '../library/TitleGrid';
import { MatchesGrid } from '../swipe/MatchesGrid';
import type { FeedItem } from './feed';

/** The chosen film fills the top of the window. Picking another below changes it. */
export function WideWatch({ feed }: { feed: FeedItem[] }) {
  const [params, setParams] = useSearchParams();
  const [picked, setPicked] = useState<FeedItem | null>(null);
  const current = picked ?? feed[0]!;

  const started = feed.filter((item) => item.kind === 'episode' || inProgress(watchState(item)));
  const tabs = [
    ...(started.length > 0 ? [{ id: 'started', label: 'Carry on' }] : []),
    { id: 'all', label: 'Everything' },
    { id: 'films', label: 'Films' },
    { id: 'shows', label: 'Shows' },
    { id: 'both', label: 'You both liked' },
  ];
  const tab = tabs.find(({ id }) => id === params.get('tab'))?.id ?? tabs[0]!.id;

  const pick = (item: FeedItem) => {
    setPicked(item);
    window.scrollTo({ top: 0 });
  };

  return (
    <>
      <Hero item={current} />
      <section className="below-hero">
        <TitleTabs
          tabs={tabs}
          current={tab}
          onChange={(id) => setParams({ tab: id }, { replace: true, preventScrollReset: true })}
        />
        {tab === 'started' ? (
          <Thumbnails items={started} onPick={pick} pickedId={current.id} />
        ) : tab === 'both' ? (
          <MatchesGrid onPick={pick} pickedId={current.id} />
        ) : (
          <TitleGrid kind={tab as 'all' | 'films' | 'shows'} onPick={pick} pickedId={current.id} />
        )}
      </section>
    </>
  );
}

const watchState = (item: FeedItem) => (item.kind === 'show' ? null : item.watchState);

function Hero({ item }: { item: FeedItem }) {
  const episode = item.kind === 'episode';
  const progress = inProgress(watchState(item));
  // The lists leave the description out, so it comes from the title's own page.
  const film = useQuery({ ...movieQuery(item.id), enabled: item.kind === 'movie' });
  const show = useQuery({ ...showQuery(item.id), enabled: item.kind === 'show' });
  const details = film.data ?? show.data;
  const overview = episode ? item.overview : details?.overview;

  return (
    <section className="hero">
      <Picture
        wide={episode ? (item.showBackdrop ?? item.still) : item.backdrop}
        poster={episode ? item.showPoster : item.poster}
        sizes={FULL_SCREEN}
        eager
      />
      <div className="fade hero-text">
        <h1 className="title">{episode ? item.showTitle : item.title}</h1>
        {overview && <p className="overview clamp">{overview}</p>}
        <div className="hero-buttons">
          <PlayButton item={item} />
          <Link className="button" to={titleLink(item)}>
            About
          </Link>
          {details && <FavoriteButton title={details} />}
          <span className="secondary">{metaLine(item)}</span>
          {progress && <span className="secondary">{progress.left}</span>}
        </div>
      </div>
    </section>
  );
}
