/**
 * FFmpeg sends one long fragmented MP4. This splits it into the header and its fragments, each of
 * which starts at a keyframe, so the server can group them into the exact pieces its playlist promised.
 */

export interface Fragment {
  /** When the first picture is shown, in seconds. */
  startSeconds: number;
  data: Buffer;
}

const HEADER = 8;

export class Fmp4Splitter {
  private pending: Buffer[] = [];
  private pendingBytes = 0;
  private header: Buffer[] = [];
  private fragmentHead: Buffer | null = null;
  private video: { id: number; scale: number } | null = null;

  constructor(
    private readonly onInit: (init: Buffer) => void,
    private readonly onFragment: (fragment: Fragment) => void,
  ) {}

  push(chunk: Buffer): void {
    this.pending.push(chunk);
    this.pendingBytes += chunk.length;
    for (let size = this.nextBoxSize(); size !== null; size = this.nextBoxSize()) {
      const all = this.pending.length === 1 ? this.pending[0]! : Buffer.concat(this.pending);
      this.pending = size < all.length ? [all.subarray(size)] : [];
      this.pendingBytes = all.length - size;
      this.onBox(all.subarray(0, size));
    }
  }

  /** The size of the next box once all of it has arrived, otherwise null. */
  private nextBoxSize(): number | null {
    if (this.pendingBytes < HEADER) return null;
    if (this.pending[0]!.length < HEADER) this.pending = [Buffer.concat(this.pending)];
    const size = this.pending[0]!.readUInt32BE(0);
    if (size < HEADER) throw new Error('FFmpeg sent something that is not MP4');
    return size <= this.pendingBytes ? size : null;
  }

  private onBox(box: Buffer): void {
    const type = box.toString('latin1', 4, 8);
    if (type === 'ftyp') {
      this.header = [box];
    } else if (type === 'moov') {
      this.video = findVideoTrack(box);
      this.onInit(Buffer.concat([...this.header, box]));
    } else if (type === 'moof') {
      this.fragmentHead = box;
    } else if (type === 'mdat' && this.fragmentHead && this.video) {
      const startSeconds = fragmentStart(this.fragmentHead, this.video);
      if (startSeconds !== null) {
        this.onFragment({ startSeconds, data: Buffer.concat([this.fragmentHead, box]) });
      }
      this.fragmentHead = null;
    }
  }
}

interface Box {
  type: string;
  body: Buffer;
}

function boxes(buffer: Buffer): Box[] {
  const found: Box[] = [];
  let offset = 0;
  while (offset + HEADER <= buffer.length) {
    const size = buffer.readUInt32BE(offset);
    if (size < HEADER || offset + size > buffer.length) break;
    found.push({
      type: buffer.toString('latin1', offset + 4, offset + HEADER),
      body: buffer.subarray(offset + HEADER, offset + size),
    });
    offset += size;
  }
  return found;
}

function inside(buffer: Buffer, ...route: string[]): Buffer | null {
  let current: Buffer | null = buffer;
  for (const type of route)
    current = (current && boxes(current).find((box) => box.type === type)?.body) ?? null;
  return current;
}

const tracks = (moov: Buffer) =>
  boxes(moov.subarray(HEADER)).flatMap((box) => {
    const handler = box.type === 'trak' ? inside(box.body, 'mdia', 'hdlr') : null;
    return handler ? [{ body: box.body, handler: handler.toString('latin1', 8, 12) }] : [];
  });

function findVideoTrack(moov: Buffer): { id: number; scale: number } | null {
  const track = tracks(moov).find(({ handler }) => handler === 'vide')?.body;
  const header = track && inside(track, 'tkhd');
  const media = track && inside(track, 'mdia', 'mdhd');
  if (!header || !media) return null;
  return {
    id: header.readUInt32BE(header[0] === 1 ? 20 : 12),
    scale: media.readUInt32BE(media[0] === 1 ? 20 : 12),
  };
}

function fragmentStart(moof: Buffer, video: { id: number; scale: number }): number | null {
  for (const { type, body } of boxes(moof.subarray(HEADER))) {
    if (type !== 'traf' || inside(body, 'tfhd')?.readUInt32BE(4) !== video.id) continue;
    const decode = inside(body, 'tfdt');
    const run = inside(body, 'trun');
    if (!decode || !run) return null;
    const decodeTime = decode[0] === 1 ? Number(decode.readBigInt64BE(4)) : decode.readUInt32BE(4);
    return (decodeTime + firstDisplayDelay(run)) / video.scale;
  }
  return null;
}

/** Pictures can be stored in a different order from the one they are shown in. */
function firstDisplayDelay(run: Buffer): number {
  const flags = run.readUInt32BE(0) & 0xffffff;
  if (!(flags & 0x800)) return 0;
  let offset = 8;
  for (const optional of [0x1, 0x4, 0x100, 0x200, 0x400]) if (flags & optional) offset += 4;
  return run.readInt32BE(offset);
}

/** The codec names that a playlist lists, such as `hvc1.2.4.L153.B0`, or null if any is unknown. */
export function codecNames(init: Buffer): string[] | null {
  const moov = boxes(init).find((box) => box.type === 'moov');
  if (!moov) return null;
  const names = boxes(moov.body)
    .filter((box) => box.type === 'trak')
    .map((track) => {
      const table = inside(track.body, 'mdia', 'minf', 'stbl', 'stsd');
      return table && describeEntry(boxes(table.subarray(8))[0]);
    });
  return names.length > 0 && names.every((name) => name !== null) ? names : null;
}

function describeEntry(entry: Box | undefined): string | null {
  if (!entry) return null;
  const VIDEO_FIELDS = 78;
  const setup = (type: string) =>
    boxes(entry.body.subarray(VIDEO_FIELDS)).find((box) => box.type === type)?.body;
  const hex = (value: number) => value.toString(16).padStart(2, '0');

  switch (entry.type) {
    case 'avc1': {
      const avc = setup('avcC');
      return avc ? `avc1.${hex(avc[1]!)}${hex(avc[2]!)}${hex(avc[3]!)}` : null;
    }
    case 'hvc1': {
      const hevc = setup('hvcC');
      if (!hevc) return null;
      const space = ['', 'A', 'B', 'C'][hevc[1]! >> 6];
      const tier = hevc[1]! & 0x20 ? 'H' : 'L';
      // The format wants these 32 bits in reverse order.
      let compatibility = 0;
      for (let bit = 0; bit < 32; bit++) {
        if ((hevc.readUInt32BE(2) >>> bit) & 1) compatibility |= 1 << (31 - bit);
      }
      const constraints = [...hevc.subarray(6, 12)];
      while (constraints.at(-1) === 0) constraints.pop();
      return [
        `hvc1.${space}${hevc[1]! & 0x1f}`,
        (compatibility >>> 0).toString(16).toUpperCase(),
        `${tier}${hevc[12]}`,
        ...constraints.map((value) => value.toString(16).toUpperCase()),
      ].join('.');
    }
    case 'av01': {
      const av1 = setup('av1C');
      if (!av1) return null;
      const profile = av1[1]! >> 5;
      const level = String(av1[1]! & 0x1f).padStart(2, '0');
      const depth = av1[2]! & 0x40 ? (av1[2]! & 0x20 ? '12' : '10') : '08';
      return `av01.${profile}.${level}${av1[2]! & 0x80 ? 'H' : 'M'}.${depth}`;
    }
    case 'vp09': {
      const vp9 = setup('vpcC');
      const two = (value: number) => String(value).padStart(2, '0');
      return vp9 ? `vp09.${two(vp9[4]!)}.${two(vp9[5]!)}.${two(vp9[6]! >> 4)}` : null;
    }
    case 'mp4a':
      return 'mp4a.40.2';
    case 'ac-3':
    case 'ec-3':
    case 'fLaC':
    case 'Opus':
      return entry.type;
    default:
      return null;
  }
}
