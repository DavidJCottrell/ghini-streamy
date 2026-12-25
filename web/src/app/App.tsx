import { useQuery } from '@tanstack/react-query';
import { RouterProvider } from 'react-router/dom';
import { meQuery, serverQuery } from '../api/queries';
import { SetupPage } from '../features/auth/SetupPage';
import { SignInPage } from '../features/auth/SignInPage';
import { ErrorNotice, Loading } from '../ui/feedback';
import { useLiveUpdates } from './live';
import { router } from './router';

/** Decides between first-time setup, signing in, and the app itself. */
export function App() {
  const me = useQuery(meQuery);
  const server = useQuery({ ...serverQuery, enabled: me.data === null });

  if (me.data) return <SignedIn key={me.data.id} />;
  if (me.isPending || (me.data === null && server.isPending)) return <Loading />;
  if (me.error || server.error) {
    return (
      <ErrorNotice
        error={me.error ?? server.error}
        onRetry={() => void (me.error ? me.refetch() : server.refetch())}
      />
    );
  }
  return server.data?.setupRequired ? <SetupPage /> : <SignInPage />;
}

function SignedIn() {
  useLiveUpdates();
  return <RouterProvider router={router} />;
}
