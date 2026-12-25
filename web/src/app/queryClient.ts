import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiFailure } from '../api/client';
import { keys } from '../api/queries';

export function createQueryClient(): QueryClient {
  // A 401 anywhere means this device was signed out, so go back to the sign-in screen.
  const onError = (error: Error) => {
    if (error instanceof ApiFailure && error.status === 401) queryClient.setQueryData(keys.me, null);
  };
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      // Always try, even if the phone believes it is offline: the server may be on the same Wi-Fi.
      queries: {
        networkMode: 'always',
        staleTime: 30_000,
        // Only retry when an answer might be different: not for "not found" or "not allowed".
        retry: (count, error) =>
          count < 2 && !(error instanceof ApiFailure && error.status >= 400 && error.status < 500),
      },
      mutations: { networkMode: 'always' },
    },
  });
  return queryClient;
}
