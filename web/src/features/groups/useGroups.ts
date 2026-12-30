import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { client, unwrap } from '../../api/client';
import { groupsQuery, keys } from '../../api/queries';
import type { Group } from '../../api/types';

/** The group this device is watching as, if it is watching as one. */
export function useWatching(): Group | undefined {
  const { data } = useQuery(groupsQuery);
  return data?.groups.find((group) => group.id === data.watching);
}

/** Switches this device between a group and the person signed in. It stays that way until switched again. */
export function useWatchAs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (groupId: string | null) =>
      unwrap(client.PUT('/api/v1/auth/watching', { body: { groupId } })),
    onSuccess: () => {
      // Thrown away rather than refreshed, so one history is never shown under another name.
      queryClient.removeQueries({ queryKey: keys.library });
      queryClient.removeQueries({ queryKey: keys.warnings });
      void queryClient.invalidateQueries({ queryKey: keys.swipe });
      return queryClient.invalidateQueries({ queryKey: keys.groups });
    },
  });
}
