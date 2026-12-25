import { useMutation, useQueryClient } from '@tanstack/react-query';
import { client, unwrap } from '../../api/client';
import { keys } from '../../api/queries';

/** Marks a film, an episode or a whole show as watched or not. */
export function useSetWatched() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, watched }: { id: string; watched: boolean }) =>
      unwrap(client.PUT('/api/v1/items/{id}/watched', { params: { path: { id } }, body: { watched } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.library }),
  });
}
