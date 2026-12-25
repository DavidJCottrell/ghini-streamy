import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { genresQuery, moviesQuery, showsQuery, type TitleFilters } from '../../api/queries';
import type { Title } from '../../lib/titles';
import { ErrorNotice, Loading } from '../../ui/feedback';
import { Thumbnails } from '../../ui/Thumbnails';
import { sorts, useFilters } from './filters';
import { mergeNewest } from './mergeNewest';

interface GridProps {
  kind: 'all' | 'films' | 'shows';
  onPick?: (item: Title) => void;
  pickedId?: string;
}

/** Films, shows or both, loading more as the end comes near. */
export function TitleGrid({ kind, onPick, pickedId }: GridProps) {
  const { filters } = useFilters();
  // Mixed together there are no filters on screen, and newest first is the only order both share.
  const applied: TitleFilters = kind === 'all' ? { sort: 'added' } : filters;
  const films = useInfiniteQuery({ ...moviesQuery(applied), enabled: kind !== 'shows' });
  const shows = useInfiniteQuery({ ...showsQuery(applied), enabled: kind !== 'films' });

  const used = kind === 'all' ? [films, shows] : [kind === 'films' ? films : shows];
  const filmItems = films.data?.pages.flatMap((page) => page.items) ?? [];
  const showItems = shows.data?.pages.flatMap((page) => page.items) ?? [];
  const items: Title[] =
    kind === 'films'
      ? filmItems
      : kind === 'shows'
        ? showItems
        : mergeNewest(
            { items: filmItems, more: films.hasNextPage },
            { items: showItems, more: shows.hasNextPage },
          );

  const failed = used.find((query) => query.error);
  const pending = used.some((query) => query.isPending);
  const more = used.filter((query) => query.hasNextPage);
  const loadMore = () => {
    for (const query of more) if (!query.isFetchingNextPage) void query.fetchNextPage();
  };

  return (
    <>
      {kind !== 'all' && <Filters kind={kind} />}
      {pending && !failed ? <Loading /> : <Thumbnails items={items} onPick={onPick} pickedId={pickedId} />}
      {failed ? (
        <ErrorNotice
          error={failed.error}
          onRetry={() => void (failed.data ? failed.fetchNextPage() : failed.refetch())}
        />
      ) : (
        <>
          {!pending && items.length === 0 && <p>Nothing matches that.</p>}
          {more.length > 0 && (
            <EndOfList busy={used.some((query) => query.isFetchingNextPage)} onNear={loadMore} />
          )}
        </>
      )}
    </>
  );
}

interface TabsProps {
  tabs: { id: string; label: string }[];
  current: string;
  onChange: (id: string) => void;
}

export function TitleTabs({ tabs, current, onChange }: TabsProps) {
  return (
    <div className="title-tabs">
      {tabs.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          className="tab"
          aria-pressed={id === current}
          onClick={() => onChange(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Filters({ kind }: { kind: 'films' | 'shows' }) {
  const { filters, setFilter } = useFilters();
  const genres = useQuery(genresQuery(kind === 'films' ? 'movie' : 'show'));
  return (
    <div className="filters">
      <select
        aria-label="Order"
        value={filters.sort}
        onChange={(event) => setFilter('sort', event.target.value)}
      >
        {sorts.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <select
        aria-label="Genre"
        value={filters.genre ?? ''}
        onChange={(event) => setFilter('genre', event.target.value)}
      >
        <option value="">Any genre</option>
        {genres.data?.map(({ name, count }) => (
          <option key={name} value={name}>
            {name} ({count})
          </option>
        ))}
      </select>
      <select
        aria-label="Watched"
        value={filters.watched === undefined ? '' : filters.watched ? 'yes' : 'no'}
        onChange={(event) => setFilter('watched', event.target.value)}
      >
        <option value="">Watched or not</option>
        <option value="no">Not watched</option>
        <option value="yes">Watched</option>
      </select>
    </div>
  );
}

/** Calls `onNear` shortly before the end of the list comes into view. */
function EndOfList({ busy, onNear }: { busy: boolean; onNear: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const near = useRef(onNear);
  near.current = onNear;

  // Looking again after each page matters: on a tall screen the end can still be in view.
  useEffect(() => {
    if (busy || !ref.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) near.current();
      },
      { rootMargin: '800px' },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [busy]);

  return (
    <div ref={ref}>
      <Loading label="Loading more" />
    </div>
  );
}
