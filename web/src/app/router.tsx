import { createBrowserRouter } from 'react-router';
import { FavoritesPage } from '../features/favorites/FavoritesPage';
import { GroupsPage } from '../features/groups/GroupsPage';
import { LibraryPage } from '../features/library/LibraryPage';
import { AboutPage } from '../features/settings/AboutPage';
import { FoldersPage } from '../features/settings/FoldersPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { TriggersPage } from '../features/settings/TriggersPage';
import { TvPage } from '../features/settings/TvPage';
import { NewRoundPage } from '../features/swipe/NewRoundPage';
import { SwipePage } from '../features/swipe/SwipePage';
import { TogetherPage } from '../features/swipe/TogetherPage';
import { FilmPage } from '../features/title/FilmPage';
import { ShowPage } from '../features/title/ShowPage';
import { WatchPage } from '../features/watch/WatchPage';
import { CrashPage, NotFoundPage } from './ErrorPages';
import { Layout } from './Layout';

export const router = createBrowserRouter([
  {
    errorElement: <CrashPage />,
    children: [
      {
        element: <Layout />,
        children: [
          { path: '/', element: <WatchPage /> },
          { path: '/search', element: <LibraryPage /> },
          { path: '/favorites', element: <FavoritesPage /> },
          { path: '/films/:id', element: <FilmPage /> },
          { path: '/shows/:id', element: <ShowPage /> },
          { path: '/swipe', element: <SwipePage /> },
          { path: '/swipe/new', element: <NewRoundPage /> },
          { path: '/together', element: <TogetherPage /> },
          { path: '/settings', element: <SettingsPage /> },
          { path: '/settings/folders', element: <FoldersPage /> },
          { path: '/settings/groups', element: <GroupsPage /> },
          { path: '/settings/warnings', element: <TriggersPage /> },
          { path: '/tv', element: <TvPage /> },
          { path: '/about', element: <AboutPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
      {
        path: '/watch/:kind/:id',
        lazy: async () => ({ Component: (await import('../features/player/PlayerPage')).PlayerPage }),
        hydrateFallbackElement: <div className="player" />,
      },
    ],
  },
]);
