import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { searchQuery } from '../../api/queries';
import { useDebounced } from '../../lib/useDebounced';
import { ErrorNotice, Loading } from '../../ui/feedback';
import { SearchIcon } from '../../ui/icons';
import { Thumbnails } from '../../ui/Thumbnails';
import { TitleGrid, TitleTabs } from './TitleGrid';

const tabs = [
  { id: 'all', label: 'Everything' },
  { id: 'films', label: 'Films' },
  { id: 'shows', label: 'Shows' },
];

/** The whole library, narrowed down as someone types. */
export function LibraryPage() {
  const [params, setParams] = useSearchParams();
  const addressQ = params.get('q') ?? '';
  const [text, setText] = useState(addressQ);
  const q = useDebounced(text.trim());

  // Keep the address in step, so coming back from a film shows the same results.
  useEffect(() => {
    if (q === addressQ) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (q) next.set('q', q);
        else next.delete('q');
        return next;
      },
      { replace: true },
    );
  }, [q, addressQ, setParams]);

  const tab = (tabs.find(({ id }) => id === params.get('tab'))?.id ?? 'all') as 'all' | 'films' | 'shows';
  return (
    <div className="page library">
      <h1 className="visually-hidden">Search</h1>
      <label className="search-box">
        <SearchIcon />
        <input
          type="search"
          aria-label="Search films and shows"
          placeholder="Search"
          autoCorrect="off"
          enterKeyHint="search"
          maxLength={100}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      {q ? (
        <Results q={q} />
      ) : (
        <>
          <TitleTabs
            tabs={tabs}
            current={tab}
            onChange={(id) => setParams({ tab: id }, { replace: true, preventScrollReset: true })}
          />
          <TitleGrid kind={tab} />
        </>
      )}
    </div>
  );
}

function Results({ q }: { q: string }) {
  const search = useQuery({ ...searchQuery(q), placeholderData: keepPreviousData });
  if (search.isPending) return <Loading />;
  if (search.error) return <ErrorNotice error={search.error} onRetry={() => void search.refetch()} />;

  const { movies, shows, episodes } = search.data;
  if (movies.length + shows.length + episodes.length === 0) return <p>Nothing matches that.</p>;
  return (
    <>
      <Thumbnails items={[...movies, ...shows]} />
      {episodes.length > 0 && (
        <>
          <h2>Episodes</h2>
          <Thumbnails items={episodes} />
        </>
      )}
    </>
  );
}
