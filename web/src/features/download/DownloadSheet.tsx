import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type CSSProperties, useEffect, useRef } from 'react';
import { client, unwrap } from '../../api/client';
import { downloadQuery, keys } from '../../api/queries';
import type { Download } from '../../api/types';
import { isOnHomeScreen } from '../../lib/device';
import { fileSize, runtime } from '../../lib/format';
import { errorMessage, Loading } from '../../ui/feedback';
import { DownloadIcon } from '../../ui/icons';

interface Props {
  id: string;
  name: string;
  onClose: () => void;
}

/** Follows a film while the server gets it ready, then explains how to put it in Photos. */
export function DownloadSheet({ id, name, onClose }: Props) {
  const queryClient = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const path = { params: { path: { id } } };
  const onSuccess = (download: Download) => queryClient.setQueryData(keys.download(id), download);
  const start = useMutation({
    mutationFn: () => unwrap(client.POST('/api/v1/items/{id}/download', path)),
    onSuccess,
  });
  const cancel = useMutation({
    mutationFn: () => unwrap(client.DELETE('/api/v1/items/{id}/download', path)),
    onSuccess: (download) => {
      onSuccess(download);
      onClose();
    },
  });
  const status = useQuery({ ...downloadQuery(id), enabled: start.isSuccess });

  const { mutate: begin } = start;
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    begin();
    return () => element?.close();
  }, [begin]);

  const download = start.isSuccess ? status.data : undefined;
  const error = start.error ?? cancel.error ?? status.error;
  const working = download?.state === 'waiting' || download?.state === 'preparing';
  // The server forgets what it was doing when it restarts.
  const stopped = download?.state === 'failed' || download?.state === 'none';

  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby="download-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id="download-title">{name}</h2>
      {error ? (
        <p role="alert">{errorMessage(error)}</p>
      ) : (
        <>
          {!download && <Loading label="Asking the server" />}
          {download && working && <Preparing download={download} />}
          {download?.url && <Ready url={download.url} bytes={download.bytes ?? 0} />}
          {stopped && <p role="alert">{download.message ?? 'The server stopped before this was ready.'}</p>}
        </>
      )}
      {(error || stopped) && (
        <button type="button" className="button" disabled={start.isPending} onClick={() => begin()}>
          Try again
        </button>
      )}
      {working && (
        <button type="button" className="button" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
          Cancel download
        </button>
      )}
      <button type="button" className="text-button" onClick={onClose}>
        Close
      </button>
    </dialog>
  );
}

function Preparing({ download }: { download: Download }) {
  const percent = download.percent ?? 0;
  const minutes = download.secondsLeft === null ? null : Math.max(1, Math.round(download.secondsLeft / 60));
  return (
    <>
      <p role="status">
        {download.state === 'waiting'
          ? 'Waiting for another download to be ready'
          : 'Getting it ready for iPhone'}
      </p>
      <span className="progress" style={{ '--done': `${percent}%` } as CSSProperties} />
      <p className="secondary">
        {download.state === 'preparing' &&
          `${percent}%${minutes ? `, about ${runtime(minutes)} left` : ''}. `}
        You can close this and come back later. It carries on without you.
      </p>
    </>
  );
}

function Ready({ url, bytes }: { url: string; bytes: number }) {
  const inSafari = !isOnHomeScreen();
  // Downloads get an app on the home screen stuck, so hand the address over to Safari itself.
  const address = new URL(url, window.location.origin).href;
  return (
    <>
      <a
        className="button button-main"
        href={inSafari ? url : `x-safari-${address}`}
        download={inSafari ? true : undefined}
      >
        <DownloadIcon />
        {inSafari ? 'Download' : 'Download in Safari'} ({fileSize(bytes)})
      </a>
      <p>To put it in Photos:</p>
      <ol className="steps">
        <li>Tap the button above, then tap Download when Safari asks.</li>
        <li>When it finishes, open the Files app, then Downloads, and tap the video.</li>
        <li>Tap Share, then Save Video.</li>
        <li>Delete the copy in Downloads, so it does not take up space twice.</li>
      </ol>
      {!inSafari && (
        <p className="secondary">
          If nothing happens, open GhiniStreamy in Safari and download it from there.
        </p>
      )}
    </>
  );
}
