// Opens a zip file. Garmin hands out activities packed in one.
const END = 0x06054b50;
const ENTRY = 0x02014b50;

/** A year of activities is a few MB a file. A small zip can be made to unfold into more than the phone can hold. */
export const MOST_BYTES = 64 << 20;
/** What may still be unfolded, from all files that are opened together. */
export interface Room {
  bytes: number;
}
async function unfold(packed: Uint8Array, most: number, room: Room): Promise<Uint8Array | null> {
  const open = new Blob([packed as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await open.read();
    if (done) break;
    size += value.length;
    room.bytes -= value.length; // also of a file that turns out too large
    if (size > most || room.bytes < 0) {
      await open.cancel();
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
/** The files inside whose name is wanted, one after the other so that a large export does not fill the memory. */
export async function* unzip(
  b: Uint8Array,
  wanted: (name: string) => boolean,
  most = MOST_BYTES,
  room: Room = { bytes: Number.POSITIVE_INFINITY },
): AsyncGenerator<{ name: string; bytes: Uint8Array }> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = b.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== END) end--;
  if (end < 0) return;
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0 && at + 46 <= b.length && v.getUint32(at, true) === ENTRY; n--) {
    const way = v.getUint16(at + 10, true);
    const size = v.getUint32(at + 20, true);
    const letters = v.getUint16(at + 28, true);
    const name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + letters));
    const local = v.getUint32(at + 42, true);
    at += 46 + letters + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (!wanted(name)) continue;
    if (room.bytes < 0) return;
    const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const packed = b.subarray(from, from + size);
    if (way === 0) {
      room.bytes -= packed.length;
      yield { name, bytes: packed };
    } else if (way === 8) {
      const bytes = await unfold(packed, most, room);
      if (bytes) yield { name, bytes };
    }
  }
}
export const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b;
