import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { client, unwrap } from '../../api/client';
import { foldersQuery, keys } from '../../api/queries';
import { links } from '../../app/links';
import { plural } from '../../lib/format';
import { ErrorNotice, errorMessage, Loading } from '../../ui/feedback';
import { NextIcon } from '../../ui/icons';

/** Looks through the server's folders to add one. Each folder has its own address, so Back goes up. */
export function FoldersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const folder = params.get('in') ?? undefined;
  const listing = useQuery(foldersQuery(folder));
  const add = useMutation({
    mutationFn: (path: string) => unwrap(client.POST('/api/v1/admin/media-folders', { body: { path } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.admin });
      navigate(links.settings, { replace: true });
    },
  });

  if (listing.isPending) return <Loading />;
  if (listing.error) return <ErrorNotice error={listing.error} onRetry={() => void listing.refetch()} />;

  const { path, name, parent, videoCount, unavailable, folders } = listing.data;
  const steps = name?.split(' / ') ?? [];
  return (
    <div className="page narrow">
      <h1 className="title">{steps.at(-1) ?? 'Add a folder'}</h1>
      {path === null ? (
        <p>
          Choose where your films or shows are on the server. They stay where they are, and everything inside
          the folder is included.
        </p>
      ) : (
        <>
          <Link className="text-button" to={links.folders(parent)}>
            Up to {steps.at(-2) ?? 'all places'}
          </Link>
          {unavailable ? (
            <p>{unavailable}</p>
          ) : (
            <>
              <button
                type="button"
                className="button button-main"
                disabled={add.isPending}
                onClick={() => add.mutate(path)}
              >
                Add this folder
              </button>
              <p className="secondary">
                {videoCount > 0 && `${plural(videoCount, 'video')} here. `}
                Folders inside it are included too.
              </p>
            </>
          )}
          {add.error && <p role="alert">{errorMessage(add.error)}</p>}
        </>
      )}
      {folders.length > 0 ? (
        <ul className="list">
          {folders.map((inner) => (
            <li key={inner.path}>
              <Link className="list-link" to={links.folders(inner.path)}>
                <span>{inner.name}</span>
                <NextIcon />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="secondary">
          {path === null
            ? 'This server has no other places to choose from.'
            : 'There are no folders in here.'}
        </p>
      )}
    </div>
  );
}
