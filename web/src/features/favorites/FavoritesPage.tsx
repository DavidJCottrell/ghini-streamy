import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { favoritesQuery } from '../../api/queries';
import { links } from '../../app/links';
import { ErrorNotice, Loading } from '../../ui/feedback';
import { Thumbnails } from '../../ui/Thumbnails';

/** The films and shows that the signed-in person marked, and nobody else's. */
export function FavoritesPage() {
  const favorites = useQuery(favoritesQuery);

  if (favorites.isPending) return <Loading />;
  if (favorites.error) {
    return <ErrorNotice error={favorites.error} onRetry={() => void favorites.refetch()} />;
  }
  return (
    <div className="page library">
      <title>Favorites · GhiniStreamy</title>
      <h1 className="title">Favorites</h1>
      {favorites.data.length > 0 ? (
        <Thumbnails items={favorites.data} />
      ) : (
        <>
          <p>Films and shows you add to your favorites appear here. Only you see this list.</p>
          <Link className="button button-main" to={links.library}>
            Find something to add
          </Link>
        </>
      )}
    </div>
  );
}
