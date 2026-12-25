import { type FileHandle, open } from 'node:fs/promises';

/**
 * Video can only be cut at keyframes. When a film is repackaged without converting it, the playlist
 * has to list the cuts before any video is sent, so the server needs to know where they are.
 * MKV and MP4 files both contain an index, which takes milliseconds to read. Asking FFmpeg would
 * mean reading the entire film.
 *
 * Returns times in seconds, or null when the file has no usable index.
 */
export async function readKeyframes(file: string, container: string): Promise<number[] | null> {
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    const reader = new Reader(handle, size);
    const times =
      container === 'mp4'
        ? await readMp4(reader)
        : container === 'mkv' || container === 'webm'
          ? await readMatroska(reader)
          : null;
    if (!times || times.length < 2) return null;
    return [...new Set(times)].sort((a, b) => a - b);
  } catch (error) {
    // A damaged index only means falling back to converting the video.
    if (error instanceof RangeError) return null;
    throw error;
  } finally {
    await handle.close();
  }
}

const MAX_INDEX_BYTES = 256 * 1024 * 1024;

class Reader {
  constructor(
    private readonly handle: FileHandle,
    readonly size: number,
  ) {}

  async read(position: number, length: number): Promise<Buffer> {
    if (length < 0 || length > MAX_INDEX_BYTES) throw new RangeError('Index is too large');
    const buffer = Buffer.alloc(Math.max(0, Math.min(length, this.size - position)));
    let done = 0;
    while (done < buffer.length) {
      const { bytesRead } = await this.handle.read(buffer, done, buffer.length - done, position + done);
      if (bytesRead === 0) throw new RangeError('File ended early');
      done += bytesRead;
    }
    return buffer;
  }
}

// --- Matroska --------------------------------------------------------------------------------

const EBML = {
  segment: 0x18538067,
  seekHead: 0x114d9b74,
  seek: 0x4dbb,
  seekId: 0x53ab,
  seekPosition: 0x53ac,
  info: 0x1549a966,
  timestampScale: 0x2ad7b1,
  tracks: 0x1654ae6b,
  trackEntry: 0xae,
  trackNumber: 0xd7,
  trackType: 0x83,
  cues: 0x1c53bb6b,
  cuePoint: 0xbb,
  cueTime: 0xb3,
  cueTrackPositions: 0xb7,
  cueTrack: 0xf7,
  cluster: 0x1f43b675,
};

interface Element {
  id: number;
  /** Where the contents start and end. */
  start: number;
  end: number;
}

function elementAt(buffer: Buffer, offset: number, limit: number): Element | null {
  const idLength = Math.clz32(buffer[offset] ?? 0) - 23;
  if (idLength > 4 || offset + idLength >= buffer.length) return null;
  const id = buffer.readUIntBE(offset, idLength);
  const sizeAt = offset + idLength;
  const sizeLength = Math.clz32(buffer[sizeAt] ?? 0) - 23;
  if (sizeLength > 8 || sizeAt + sizeLength > buffer.length) return null;
  let size = buffer[sizeAt]! & (0xff >> sizeLength);
  let unknown = size === 0xff >> sizeLength;
  for (let i = 1; i < sizeLength; i++) {
    const byte = buffer[sizeAt + i]!;
    unknown &&= byte === 0xff;
    size = size * 256 + byte;
  }
  const start = sizeAt + sizeLength;
  return { id, start, end: unknown ? limit : start + size };
}

function* children(buffer: Buffer, start = 0, end = buffer.length): Generator<Element> {
  let offset = start;
  while (offset < end) {
    const element = elementAt(buffer, offset, end);
    if (!element || element.end > end) return;
    yield element;
    offset = element.end;
  }
}

const unsigned = (buffer: Buffer, element: Element): number => {
  let value = 0;
  for (let i = element.start; i < element.end; i++) value = value * 256 + buffer[i]!;
  return value;
};

async function readMatroska(reader: Reader): Promise<number[] | null> {
  const headerAt = async (position: number, limit: number) => {
    const element = elementAt(await reader.read(position, 16), 0, limit - position);
    return element && { id: element.id, start: position + element.start, end: position + element.end };
  };

  const ebmlHeader = await headerAt(0, reader.size);
  const segment = ebmlHeader && (await headerAt(ebmlHeader.end, reader.size));
  if (segment?.id !== EBML.segment) return null;

  const found = new Map<number, Buffer>();
  const load = async (position: number) => {
    const element = await headerAt(position, reader.size);
    if (element && !found.has(element.id)) {
      found.set(element.id, await reader.read(element.start, element.end - element.start));
    }
  };

  // Read the parts before the first cluster of video. One of them says where the cues are.
  let position = segment.start;
  while (position < segment.end) {
    const element = await headerAt(position, segment.end);
    if (!element || element.id === EBML.cluster) break;
    if ([EBML.seekHead, EBML.info, EBML.tracks, EBML.cues].includes(element.id)) await load(position);
    position = element.end;
  }
  const seekHead = found.get(EBML.seekHead);
  if (seekHead) {
    for (const seek of children(seekHead)) {
      if (seek.id !== EBML.seek) continue;
      const parts = [...children(seekHead, seek.start, seek.end)];
      const id = parts.find((part) => part.id === EBML.seekId);
      const target = parts.find((part) => part.id === EBML.seekPosition);
      if (id && target && unsigned(seekHead, id) === EBML.cues) {
        await load(segment.start + unsigned(seekHead, target));
      }
    }
  }

  const cues = found.get(EBML.cues);
  const tracks = found.get(EBML.tracks);
  if (!cues || !tracks) return null;

  let videoTrack: number | null = null;
  for (const entry of children(tracks)) {
    if (entry.id !== EBML.trackEntry) continue;
    const parts = [...children(tracks, entry.start, entry.end)];
    const type = parts.find((part) => part.id === EBML.trackType);
    const number = parts.find((part) => part.id === EBML.trackNumber);
    if (type && number && unsigned(tracks, type) === 1) {
      videoTrack = unsigned(tracks, number);
      break;
    }
  }

  let scale = 1_000_000;
  const info = found.get(EBML.info);
  if (info) {
    for (const element of children(info)) {
      if (element.id === EBML.timestampScale) scale = unsigned(info, element);
    }
  }

  const times: number[] = [];
  for (const point of children(cues)) {
    if (point.id !== EBML.cuePoint) continue;
    const parts = [...children(cues, point.start, point.end)];
    const time = parts.find((part) => part.id === EBML.cueTime);
    const forVideo = parts.some(
      (part) =>
        part.id === EBML.cueTrackPositions &&
        [...children(cues, part.start, part.end)].some(
          (inner) => inner.id === EBML.cueTrack && unsigned(cues, inner) === videoTrack,
        ),
    );
    if (time && forVideo) times.push((unsigned(cues, time) * scale) / 1e9);
  }
  return times;
}

// --- MP4 -------------------------------------------------------------------------------------

interface Box {
  type: string;
  start: number;
  end: number;
}

function* boxes(buffer: Buffer, start: number, end: number): Generator<Box> {
  let offset = start;
  while (offset + 8 <= end) {
    let size = buffer.readUInt32BE(offset);
    let header = 8;
    if (size === 1) {
      size = Number(buffer.readBigUInt64BE(offset + 8));
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < header || offset + size > end) return;
    yield {
      type: buffer.toString('latin1', offset + 4, offset + 8),
      start: offset + header,
      end: offset + size,
    };
    offset += size;
  }
}

function inside(buffer: Buffer, parent: Box, ...route: string[]): Box | null {
  let current: Box | null = parent;
  for (const type of route) {
    if (!current) return null;
    current = [...boxes(buffer, current.start, current.end)].find((box) => box.type === type) ?? null;
  }
  return current;
}

async function readMp4(reader: Reader): Promise<number[] | null> {
  let position = 0;
  while (position + 8 <= reader.size) {
    const header = await reader.read(position, 16);
    let size = header.readUInt32BE(0);
    if (size === 1) size = Number(header.readBigUInt64BE(8));
    else if (size === 0) size = reader.size - position;
    if (size < 8) return null;
    if (header.toString('latin1', 4, 8) === 'moov') return readMoov(await reader.read(position, size));
    position += size;
  }
  return null;
}

function readMoov(buffer: Buffer): number[] | null {
  const moov: Box = { type: 'moov', start: 8, end: buffer.length };
  const movieHeader = inside(buffer, moov, 'mvhd');
  if (!movieHeader) return null;
  const movieScale = buffer.readUInt32BE(movieHeader.start + (buffer[movieHeader.start] === 1 ? 20 : 12));

  for (const track of boxes(buffer, moov.start, moov.end)) {
    if (track.type !== 'trak') continue;
    const handler = inside(buffer, track, 'mdia', 'hdlr');
    if (!handler || buffer.toString('latin1', handler.start + 8, handler.start + 12) !== 'vide') continue;

    const mediaHeader = inside(buffer, track, 'mdia', 'mdhd');
    const table = inside(buffer, track, 'mdia', 'minf', 'stbl');
    const durations = table && inside(buffer, table, 'stts');
    const sync = table && inside(buffer, table, 'stss');
    // Without this table every frame is a keyframe, which is rare enough not to handle.
    if (!mediaHeader || !durations || !sync) return null;
    const scale = buffer.readUInt32BE(mediaHeader.start + (buffer[mediaHeader.start] === 1 ? 20 : 12));

    const shift = editShift(buffer, track, movieScale, scale);
    const composition = inside(buffer, table, 'ctts');
    const decodeTime = runs(buffer, durations, true);
    const offset = composition ? runs(buffer, composition, false) : () => 0;

    const count = buffer.readUInt32BE(sync.start + 4);
    const times: number[] = [];
    for (let i = 0; i < count; i++) {
      const sample = buffer.readUInt32BE(sync.start + 8 + i * 4) - 1;
      const time = (decodeTime(sample) + offset(sample) + shift) / scale;
      if (time >= -0.001) times.push(Math.max(0, time));
    }
    return times;
  }
  return null;
}

/** The edit list says which part of the track plays when. The usual use is hiding a small delay. */
function editShift(buffer: Buffer, track: Box, movieScale: number, scale: number): number {
  const list = inside(buffer, track, 'edts', 'elst');
  if (!list) return 0;
  const wide = buffer[list.start] === 1;
  const count = buffer.readUInt32BE(list.start + 4);
  let empty = 0;
  for (let i = 0; i < count; i++) {
    const entry = list.start + 8 + i * (wide ? 20 : 12);
    const duration = wide ? Number(buffer.readBigUInt64BE(entry)) : buffer.readUInt32BE(entry);
    const mediaTime = wide ? Number(buffer.readBigInt64BE(entry + 8)) : buffer.readInt32BE(entry + 4);
    if (mediaTime >= 0) return (empty / movieScale) * scale - mediaTime;
    empty += duration;
  }
  return 0;
}

/** Looks up a run-length table. Samples must be asked for in increasing order. */
function runs(buffer: Buffer, box: Box, cumulative: boolean): (sample: number) => number {
  const count = buffer.readUInt32BE(box.start + 4);
  let entry = 0;
  let first = 0;
  let total = 0;
  return (sample) => {
    while (entry < count) {
      const at = box.start + 8 + entry * 8;
      const length = buffer.readUInt32BE(at);
      const value = cumulative ? buffer.readUInt32BE(at + 4) : buffer.readInt32BE(at + 4);
      if (sample < first + length) return cumulative ? total + (sample - first) * value : value;
      first += length;
      total += length * value;
      entry++;
    }
    return cumulative ? total : 0;
  };
}
