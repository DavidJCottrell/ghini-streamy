import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { Static } from 'typebox';
import type { Playback, ServerStatus, StartPlaybackRequest, User } from '../api/schemas.js';
import type { Config } from '../config.js';
import type { Library, StoredFile } from '../library/library.js';
import { readKeyframes } from '../media/keyframes.js';
import { audioTracks, subtitleTracks } from '../media/probe.js';
import { AppError, type Logger, newId, notFound } from '../util.js';
import { type Choice, chooseMethod, defaultAudio } from './decide.js';
import { convertedSize, type Job, planAudio, planPicture, type VideoEncoder } from './encoder.js';
import { codecNames } from './fmp4.js';
import { planSegments, SEGMENT_SECONDS, SegmentStream } from './segments.js';
import type { Subtitles } from './subtitles.js';

interface Active {
  id: string;
  /** Part of the video's address. Knowing it is what allows someone to watch. */
  token: string;
  user: User;
  /** Whose history this is being added to: the person's, or a group's. */
  viewer: string;
  itemId: string;
  file: StoredFile;
  job: Job | null;
  stream: SegmentStream | null;
  method: Choice['method'];
  subtitleTrackId: string | null;
  position: number;
  lastActive: number;
}

const IDLE_LIMIT_MS = 5 * 60 * 1000;
const RANK = { direct: 0, remux: 1, transcode: 2 };
const MIME_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  ts: 'video/mp2t',
};

/** Everything being watched at the moment. */
export class Playbacks {
  encoder: VideoEncoder = 'software';
  private readonly active = new Map<string, Active>();
  private readonly cleaner: NodeJS.Timeout;

  constructor(
    private readonly config: Config,
    private readonly library: Library,
    private readonly subtitles: Subtitles,
    private readonly log: Logger,
  ) {
    this.cleaner = setInterval(() => void this.endIdle(), 30_000);
    this.cleaner.unref();
  }

  get busy(): boolean {
    return this.active.size > 0;
  }

  async start(user: User, viewer: string, request: Static<typeof StartPlaybackRequest>): Promise<Playback> {
    const { capabilities, itemId } = request;
    const files = this.library.files(itemId).filter(({ id }) => !request.fileId || id === request.fileId);
    if (files.length === 0) throw notFound('A playable file for that title');

    // Files are ordered best picture first, and sorting keeps that order between equals.
    const options = files.map((file) => ({ file, ...this.options(file, request) }));
    options.sort((a, b) => RANK[a.choice.method] - RANK[b.choice.method]);
    const { file, audio, subtitle, burn } = options[0]!;
    let { choice } = options[0]!;

    let keyframes: number[] | null = null;
    if (choice.method === 'remux') {
      keyframes = await readKeyframes(file.path, file.info.container);
      if (!keyframes) {
        const reasons = [...choice.reasons, 'The file has no index, so it cannot be repackaged'];
        choice = { ...choice, method: 'transcode', reasons };
      }
    }

    const { durationSeconds } = file.info;
    const saved = request.startSeconds ?? this.library.resumePosition(viewer, itemId);
    const startSeconds = Math.min(saved, Math.max(0, durationSeconds - 1));
    const id = newId('play');
    const token = randomBytes(24).toString('base64url');
    const base = `/stream/${token}`;

    let job: Job | null = null;
    let stream: SegmentStream | null = null;
    if (choice.method !== 'direct') {
      job = {
        file: file.path,
        info: file.info,
        picture: choice.method === 'transcode' ? planPicture(capabilities, this.encoder, burn) : null,
        audio: planAudio(audio, choice.convertAudio, capabilities),
        segmentSeconds: SEGMENT_SECONDS,
      };
      stream = new SegmentStream(
        this.config,
        this.log,
        path.join(this.streamFolder, id),
        job,
        planSegments(durationSeconds, keyframes),
        durationSeconds,
        keyframes,
      );
      await stream.begin(startSeconds);
    }

    this.active.set(token, {
      id,
      token,
      user,
      viewer,
      itemId,
      file,
      job,
      stream,
      method: choice.method,
      subtitleTrackId: subtitle?.id ?? null,
      position: startSeconds,
      lastActive: Date.now(),
    });

    const delivery = !subtitle
      ? 'none'
      : burn
        ? 'burned-in'
        : choice.method === 'direct' && capabilities.switchesTracks && !subtitle.id.startsWith('x')
          ? 'embedded'
          : 'external';
    return {
      id,
      itemId,
      fileId: file.id,
      method: choice.method,
      reasons: choice.reasons,
      url: stream ? `${base}/master.m3u8` : `${base}/video.${file.info.container}`,
      mimeType: stream
        ? 'application/vnd.apple.mpegurl'
        : (MIME_TYPES[file.info.container] ?? 'application/octet-stream'),
      startSeconds,
      durationSeconds,
      audioTracks: audioTracks(file.info),
      audioTrackId: audio ? `a${audio.index}` : null,
      subtitleTracks: subtitleTracks(file.info, file.sideSubtitles).map(({ image, ...track }) => ({
        ...track,
        url: image ? null : `${base}/subtitles/${track.id}.vtt`,
      })),
      subtitleTrackId: subtitle?.id ?? null,
      subtitleDelivery: delivery,
    };
  }

  progress(user: User, id: string, position: number): void {
    const playback = [...this.active.values()].find((entry) => entry.id === id && entry.user.id === user.id);
    if (!playback) throw new AppError(404, 'playback_ended', 'This playback has ended.');
    playback.lastActive = Date.now();
    playback.position = Math.min(position, playback.file.info.durationSeconds);
    this.library.saveProgress(
      playback.viewer,
      playback.itemId,
      playback.position,
      playback.file.info.durationSeconds,
    );
  }

  async stop(user: User, id: string, position: number): Promise<void> {
    this.progress(user, id, position);
    const playback = [...this.active.values()].find((entry) => entry.id === id);
    if (playback) await this.end(playback);
  }

  /** Finds a playback by the secret in its address. */
  byToken(token: string): Active {
    const playback = this.active.get(token);
    if (!playback) throw new AppError(404, 'playback_ended', 'This playback has ended.');
    playback.lastActive = Date.now();
    return playback;
  }

  async masterPlaylist(token: string): Promise<string> {
    const { file, job, stream, method, subtitleTrackId } = this.byToken(token);
    if (!stream || !job) throw notFound('That playlist');
    // Waiting for the header means the exact formats can be listed, and problems show up early.
    const codecs = codecNames(await stream.header());
    const { video } = file.info;
    const size = job.picture ? convertedSize(video, job.picture.height) : video;
    const kbps = job.picture ? job.picture.maxKbps + 200 : Math.max(file.info.bitrateKbps, 500);

    const text = subtitleTracks(file.info, file.sideSubtitles).filter((track) => !track.image);
    const quote = (value: string) => `"${value.replace(/["\r\n]/g, "'")}"`;
    const names = new Set<string>();
    const media = text.map((track) => {
      // Players need every name in the list to be different.
      let name = track.label;
      for (let copy = 2; names.has(name); copy++) name = `${track.label} ${copy}`;
      names.add(name);
      return [
        '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs"',
        `NAME=${quote(name)}`,
        ...(track.language ? [`LANGUAGE=${quote(track.language)}`] : []),
        `DEFAULT=${track.id === subtitleTrackId ? 'YES' : 'NO'}`,
        `AUTOSELECT=${track.id === subtitleTrackId || track.forced ? 'YES' : 'NO'}`,
        `FORCED=${track.forced ? 'YES' : 'NO'}`,
        `URI="subtitles/${track.id}.m3u8"`,
      ].join(',');
    });
    const range =
      method === 'transcode' || !video.hdr || video.dolbyVisionFallback === 'sdr'
        ? 'SDR'
        : video.hdr === 'hlg' || video.dolbyVisionFallback === 'hlg'
          ? 'HLG'
          : 'PQ';
    const attributes = [
      `BANDWIDTH=${kbps * 1500}`,
      `AVERAGE-BANDWIDTH=${kbps * 1000}`,
      `RESOLUTION=${size.width}x${size.height}`,
      `VIDEO-RANGE=${range}`,
      ...(video.framesPerSecond ? [`FRAME-RATE=${video.framesPerSecond.toFixed(3)}`] : []),
      ...(codecs ? [`CODECS="${codecs.join(',')}"`] : []),
      ...(text.length ? ['SUBTITLES="subs"'] : []),
    ];
    return [
      '#EXTM3U',
      '#EXT-X-VERSION:7',
      ...media,
      `#EXT-X-STREAM-INF:${attributes.join(',')}`,
      'video.m3u8',
      '',
    ].join('\n');
  }

  videoPlaylist(token: string): string {
    const { stream } = this.byToken(token);
    if (!stream) throw notFound('That playlist');
    const { starts, durationSeconds } = stream;
    const lengths = starts.map((start, index) => (starts[index + 1] ?? durationSeconds) - start);
    return [
      '#EXTM3U',
      '#EXT-X-VERSION:7',
      '#EXT-X-PLAYLIST-TYPE:VOD',
      '#EXT-X-INDEPENDENT-SEGMENTS',
      `#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...lengths))}`,
      '#EXT-X-MEDIA-SEQUENCE:0',
      '#EXT-X-MAP:URI="init.mp4"',
      ...lengths.flatMap((length, index) => [`#EXTINF:${length.toFixed(5)},`, `${index}.m4s`]),
      '#EXT-X-ENDLIST',
      '',
    ].join('\n');
  }

  subtitlePlaylist(token: string, trackId: string): string {
    const seconds = this.byToken(token).file.info.durationSeconds;
    return [
      '#EXTM3U',
      '#EXT-X-VERSION:7',
      '#EXT-X-PLAYLIST-TYPE:VOD',
      `#EXT-X-TARGETDURATION:${Math.ceil(seconds)}`,
      '#EXT-X-MEDIA-SEQUENCE:0',
      `#EXTINF:${seconds.toFixed(5)},`,
      `${trackId}.hls.vtt`,
      '#EXT-X-ENDLIST',
      '',
    ].join('\n');
  }

  subtitleText(token: string, trackId: string, forHls: boolean): Promise<string> {
    return this.subtitles.webVtt(this.byToken(token).file, trackId, forHls);
  }

  status(): ServerStatus['activePlaybacks'] {
    return [...this.active.values()].map(({ id, user, itemId, method, position }) => ({
      id,
      userName: user.displayName,
      itemTitle: this.library.itemTitle(itemId),
      method,
      positionSeconds: position,
    }));
  }

  /** Removes video left over from a crash. */
  async cleanUp(): Promise<void> {
    await rm(this.streamFolder, { recursive: true, force: true });
  }

  async close(): Promise<void> {
    clearInterval(this.cleaner);
    await Promise.all([...this.active.values()].map((playback) => this.end(playback)));
  }

  private options(file: StoredFile, request: Static<typeof StartPlaybackRequest>) {
    const { capabilities, audioTrackId, subtitleTrackId } = request;
    const audio =
      file.info.audio.find(({ index }) => `a${index}` === audioTrackId) ?? defaultAudio(file.info);
    const subtitle =
      subtitleTracks(file.info, file.sideSubtitles).find(({ id }) => id === subtitleTrackId) ?? null;
    const image =
      (subtitle?.image && file.info.subtitles.find(({ index }) => `s${index}` === subtitle.id)) || null;

    let burn = image && !capabilities.imageSubtitles ? image : null;
    let choice = chooseMethod(file.info, capabilities, { audio, burnSubtitles: burn !== null });
    if (image && !burn && choice.method !== 'direct') {
      // The player could draw them from the original file, but HLS does not carry picture subtitles.
      burn = image;
      choice = chooseMethod(file.info, capabilities, { audio, burnSubtitles: true });
    }
    return { audio, subtitle, burn, choice };
  }

  private async end(playback: Active): Promise<void> {
    this.active.delete(playback.token);
    await playback.stream?.close();
  }

  private async endIdle(): Promise<void> {
    const limit = Date.now() - IDLE_LIMIT_MS;
    for (const playback of [...this.active.values()])
      if (playback.lastActive < limit) await this.end(playback);
  }

  private get streamFolder(): string {
    return path.join(this.config.dataDir, 'streams');
  }
}
