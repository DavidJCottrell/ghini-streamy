/**
 * Writes the smallest useful Blu-ray subtitle file: one white rectangle, shown from 1 second until
 * the end. FFmpeg cannot make picture subtitles from text, so the tests need their own.
 */
export function pgsSubtitles(width: number, height: number, endSeconds: number): Buffer {
  const box = { width: 48, height: 16, x: (width - 48) / 2, y: height - 24 };
  const u8 = (value: number) => Buffer.from([value]);
  const u16 = (value: number) => Buffer.from([value >> 8, value & 0xff]);
  const segment = (seconds: number, type: number, body: Buffer) => {
    const header = Buffer.alloc(13);
    header.write('PG', 'latin1');
    header.writeUInt32BE(seconds * 90_000, 2);
    header.writeUInt8(type, 10);
    header.writeUInt16BE(body.length, 11);
    return Buffer.concat([header, body]);
  };
  const composition = (number: number, objects: Buffer[]) =>
    Buffer.concat([
      ...[u16(width), u16(height), u8(0x10), u16(number), u8(objects.length ? 0x80 : 0), u8(0), u8(0)],
      ...[u8(objects.length), ...objects],
    ]);
  const window = Buffer.concat([u8(1), u8(0), u16(box.x), u16(box.y), u16(box.width), u16(box.height)]);
  // Colour 1 is solid white. Each line is one run of it.
  const palette = Buffer.from([0, 0, 1, 235, 128, 128, 255]);
  const line = Buffer.from([0, 0x80 | box.width, 1, 0, 0]);
  const pixels = Buffer.concat(Array.from({ length: box.height }, () => line));
  const object = Buffer.concat([
    ...[u16(0), u8(0), u8(0xc0), u8(0), u16(pixels.length + 4), u16(box.width), u16(box.height), pixels],
  ]);
  const end = Buffer.alloc(0);
  return Buffer.concat([
    // Nothing at first. Without this, FFmpeg would move the whole file to start at zero.
    segment(0, 0x16, composition(2, [])),
    segment(0, 0x17, window),
    segment(0, 0x80, end),
    segment(1, 0x16, composition(0, [Buffer.concat([u16(0), u8(0), u8(0), u16(box.x), u16(box.y)])])),
    segment(1, 0x17, window),
    segment(1, 0x14, palette),
    segment(1, 0x15, object),
    segment(1, 0x80, end),
    segment(endSeconds, 0x16, composition(1, [])),
    segment(endSeconds, 0x17, window),
    segment(endSeconds, 0x80, end),
  ]);
}
