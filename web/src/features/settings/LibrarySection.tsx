import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { client, unwrap } from '../../api/client';
import { awayQuery, keys, settingsQuery, statusQuery } from '../../api/queries';
import type { ServerStatus } from '../../api/types';
import { links } from '../../app/links';
import { fileSize, plural } from '../../lib/format';
import { Field } from '../../ui/Field';
import { ErrorNotice, errorMessage, Loading } from '../../ui/feedback';

export function LibrarySection() {
  return (
    <section>
      <h2>Library</h2>
      <Status />
      <TmdbKey />
    </section>
  );
}

function Status() {
  const queryClient = useQueryClient();
  const status = useQuery(statusQuery);
  // Folders can only be changed at home. The server refuses it from anywhere else.
  const atHome = useQuery(awayQuery).data?.atHome ?? false;
  const scan = useMutation({
    mutationFn: () => unwrap(client.POST('/api/v1/admin/scan')),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.status }),
  });

  if (status.isPending) return <Loading />;
  if (status.error) return <ErrorNotice error={status.error} onRetry={() => void status.refetch()} />;

  const { counts, mediaFolders, scan: progress } = status.data;
  return (
    <>
      <p>
        {plural(counts.movies, 'film')}, {plural(counts.shows, 'show')} and{' '}
        {plural(counts.episodes, 'episode')}.
      </p>
      <ul className="list">
        {mediaFolders.map((folder) => (
          <FolderRow key={folder.path} folder={folder} canRemove={atHome && folder.removable} />
        ))}
      </ul>
      {atHome && (
        <Link className="text-button" to={links.folders()}>
          Add a folder
        </Link>
      )}
      {progress.running ? (
        <p role="status">
          Looking through your files: {progress.filesDone} of {progress.filesTotal}
        </p>
      ) : (
        <button type="button" className="button" disabled={scan.isPending} onClick={() => scan.mutate()}>
          Look for new files
        </button>
      )}
      {scan.error && <p role="alert">{errorMessage(scan.error)}</p>}
      {progress.problems.length > 0 && (
        <details>
          <summary>{plural(progress.problems.length, 'file')} could not be read</summary>
          <ul className="list">
            {progress.problems.map((problem) => (
              <li key={problem.path}>
                <span>
                  {problem.path}
                  <span className="secondary">{problem.message}</span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

interface FolderRowProps {
  folder: ServerStatus['mediaFolders'][number];
  canRemove: boolean;
}

function FolderRow({ folder, canRemove }: FolderRowProps) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: () =>
      unwrap(client.DELETE('/api/v1/admin/media-folders', { params: { query: { path: folder.path } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.admin }),
  });
  const state = !folder.available
    ? 'Cannot be found. Is the drive plugged in?'
    : folder.freeBytes !== null && `${fileSize(folder.freeBytes)} free`;
  return (
    <li>
      <span>
        {folder.name}
        <span className="secondary">
          {asking ? 'Its films and shows will leave the app. The files are not deleted.' : state}
        </span>
        {remove.error && <span role="alert">{errorMessage(remove.error)}</span>}
      </span>
      {!canRemove ? null : asking ? (
        <>
          <button type="button" className="text-button" onClick={() => setAsking(false)}>
            Keep
          </button>
          <button
            type="button"
            className="text-button"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Remove
          </button>
        </>
      ) : (
        <button
          type="button"
          className="text-button"
          aria-label={`Remove ${folder.name}`}
          onClick={() => setAsking(true)}
        >
          Remove
        </button>
      )}
    </li>
  );
}

/** Posters and descriptions come from TMDB, which needs a free key. */
function TmdbKey() {
  const queryClient = useQueryClient();
  const settings = useQuery(settingsQuery);
  const [tmdbToken, setTmdbToken] = useState('');
  const save = useMutation({
    mutationFn: () =>
      unwrap(client.PATCH('/api/v1/admin/settings', { body: { tmdbToken: tmdbToken.trim() } })),
    onSuccess: (saved) => {
      setTmdbToken('');
      queryClient.setQueryData(keys.settings, saved);
    },
  });
  if (!settings.data) return null;

  const { tmdbConfigured } = settings.data;
  return (
    <details open={!tmdbConfigured}>
      <summary>
        {tmdbConfigured ? 'Pictures and descriptions are on' : 'Turn on pictures and descriptions'}
      </summary>
      <form
        className="form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <p className="secondary">
          They come from TMDB, which is free. Make an account at{' '}
          <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noreferrer">
            themoviedb.org
          </a>
          , ask for an API key, and paste the “API Read Access Token” here.
        </p>
        <Field
          label="API Read Access Token"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          required
          maxLength={1000}
          value={tmdbToken}
          onChange={(event) => setTmdbToken(event.target.value)}
        />
        {save.error && <p role="alert">{errorMessage(save.error)}</p>}
        <button type="submit" className="button" disabled={save.isPending}>
          {tmdbConfigured ? 'Replace' : 'Turn on'}
        </button>
      </form>
    </details>
  );
}
