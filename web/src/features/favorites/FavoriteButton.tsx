import { useMutation, useQueryClient } from '@tanstack/react-query';
import { client, unwrap } from '../../api/client';
import { keys } from '../../api/queries';
import type { MovieDetail, ShowDetail } from '../../api/types';
import { errorMessage } from '../../ui/feedback';
import { HeartFilledIcon, HeartIcon } from '../../ui/icons';

/** Puts a film or a whole show in the signed-in person's favorites, or takes it out. */
export function FavoriteButton({ title: { id, favorite } }: { title: MovieDetail | ShowDetail }) {
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: () =>
      unwrap(
        client.PUT('/api/v1/titles/{id}/favorite', {
          params: { path: { id } },
          body: { favorite: !favorite },
        }),
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.library }),
  });
  return (
    <>
      <button type="button" className="button" disabled={change.isPending} onClick={() => change.mutate()}>
        {favorite ? <HeartFilledIcon /> : <HeartIcon />}
        {favorite ? 'Remove from favorites' : 'Add to favorites'}
      </button>
      {change.error && <p role="alert">{errorMessage(change.error)}</p>}
    </>
  );
}
