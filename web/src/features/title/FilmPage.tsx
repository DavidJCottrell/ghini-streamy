import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { movieQuery } from '../../api/queries';
import type { MediaFile } from '../../api/types';
import { links } from '../../app/links';
import { fileSize } from '../../lib/format';
import { inProgress } from '../../lib/titles';
import { ErrorNotice, Loading } from '../../ui/feedback';
import { ProgressLine } from '../../ui/Picture';
import { DownloadButton } from '../download/DownloadButton';
import { TitleView } from './TitleView';

export function FilmPage() {
  const { id = '' } = useParams();
  const query = useQuery(movieQuery(id));

  if (query.isPending) return <Loading />;
  if (query.error) return <ErrorNotice error={query.error} onRetry={() => void query.refetch()} />;

  const film = query.data;
  const progress = inProgress(film.watchState);
  return (
    <TitleView
      title={film}
      note={
        <>
          {progress && (
            <>
              <div className="slide-progress">
                <ProgressLine percent={progress.percent} />
                {progress.left}
              </div>
              <Link className="button" to={`${links.playFilm(film.id)}?from=start`}>
                Play from the start
              </Link>
            </>
          )}
          <DownloadButton id={film.id} name={film.title} />
        </>
      }
    >
      {film.files.length > 0 && (
        <details>
          <summary>About the file</summary>
          {film.files.map((file) => (
            <FileFacts key={file.id} file={file} />
          ))}
        </details>
      )}
    </TitleView>
  );
}

function FileFacts({ file }: { file: MediaFile }) {
  const names = (tracks: MediaFile['audioTracks']) => tracks.map(({ label }) => label).join(', ') || 'None';
  return (
    <dl className="facts">
      <dt>Name</dt>
      <dd>{file.fileName}</dd>
      <dt>Size</dt>
      <dd>{fileSize(file.sizeBytes)}</dd>
      <dt>Picture</dt>
      <dd>
        {file.width} × {file.height}, {file.videoCodec}
      </dd>
      <dt>Sound</dt>
      <dd>{names(file.audioTracks)}</dd>
      <dt>Subtitles</dt>
      <dd>{names(file.subtitleTracks)}</dd>
    </dl>
  );
}
