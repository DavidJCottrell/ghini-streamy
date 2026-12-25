import { useSearchParams } from 'react-router';
import type { Sort, TitleFilters } from '../../api/queries';

export const sorts: { value: Sort; label: string }[] = [
  { value: 'added', label: 'Newest here' },
  { value: 'title', label: 'A to Z' },
  { value: 'year', label: 'Release year' },
  { value: 'rating', label: 'Highest rated' },
];

export function readFilters(params: URLSearchParams): TitleFilters {
  const sort = sorts.find(({ value }) => value === params.get('sort'))?.value ?? 'added';
  const genre = params.get('genre');
  const watched = params.get('watched');
  return {
    sort,
    ...(genre && { genre }),
    ...((watched === 'yes' || watched === 'no') && { watched: watched === 'yes' }),
  };
}

/** Filters live in the address, so going back from a film returns to the same list. */
export function useFilters() {
  const [params, setParams] = useSearchParams();
  const setFilter = (name: 'sort' | 'genre' | 'watched', value: string) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(name, value);
        else next.delete(name);
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  };
  return { filters: readFilters(params), setFilter };
}
