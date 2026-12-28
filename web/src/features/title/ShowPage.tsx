import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
import { showQuery } from '../../api/queries';
import type { Episode, ShowDetail } from '../../api/types';
import { links } from '../../app/links';
import { episodeCode, runtime } from '../../lib/format';
import { inProgress } from '../../lib/titles';
import { ErrorNotice, Loading } from '../../ui/feedback';
import { CheckIcon } from '../../ui/icons';
import { ProgressLine } from '../../ui/Picture';
import { DownloadButton } from '../download/DownloadButton';
import { TitleView } from './TitleView';
import { useSetWatched } from './useSetWatched';

export function ShowPage() {
  const { id = '' } = useParams();
  const query = useQuery(showQuery(id));

  if (query.isPending) return <Loading />;
  if (query.error) return <ErrorNotice error={query.error} onRetry={() => void query.refetch()} />;
  return (
    <TitleView title={query.data}>
      <Episodes show={query.data} />
    </TitleView>
  );
}

function Episodes({ show }: { show: ShowDetail }) {
  const [params, setParams] = useSearchParams();
  const wanted = params.get('series') ?? String(show.nextEpisode?.seasonNumber ?? '');
  const season =
    show.seasons.find(({ seasonNumber }) => String(seasonNumber) === wanted) ??
    show.seasons.find(({ seasonNumber }) => seasonNumber > 0) ??
    show.seasons[0];
  if (!season) return null;

  return (
    <section className="episodes" aria-label="Episodes">
      {show.seasons.length > 1 && (
        <div className="title-tabs">
          {show.seasons.map(({ seasonNumber, name }) => (
            <button
              key={seasonNumber}
              type="button"
              className="tab"
              aria-pressed={seasonNumber === season.seasonNumber}
              onClick={() =>
                setParams({ series: String(seasonNumber) }, { replace: true, preventScrollReset: true })
              }
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <ol>
        {season.episodes.map((episode) => (
          <EpisodeRow key={episode.id} episode={episode} />
        ))}
      </ol>
    </section>
  );
}

function EpisodeRow({ episode }: { episode: Episode }) {
  const setWatched = useSetWatched();
  const watched = episode.watchState?.watched ?? false;
  const progress = inProgress(episode.watchState);
  return (
    <li>
      <Link className="episode" to={links.playEpisode(episode.id)}>
        <span className="episode-number">{episode.episodeNumber}</span>
        <span className="episode-name">
          {episode.title}
          {progress && <ProgressLine percent={progress.percent} />}
        </span>
        <span className="secondary">
          {progress ? progress.left : episode.runtimeMinutes && runtime(episode.runtimeMinutes)}
        </span>
      </Link>
      <DownloadButton id={episode.id} name={`${episodeCode(episode)}, ${episode.title}`} small />
      <button
        type="button"
        className="tick"
        aria-pressed={watched}
        aria-label={`Watched ${episodeCode(episode)}`}
        disabled={setWatched.isPending}
        onClick={() => setWatched.mutate({ id: episode.id, watched: !watched })}
      >
        <CheckIcon />
      </button>
    </li>
  );
}
