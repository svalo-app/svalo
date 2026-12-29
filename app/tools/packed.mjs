// Packs with gzip so that every computer makes the same bytes. A file with other bytes has another name, and phones would fetch it again.
import { gzipSync } from 'node:zlib';

/** Byte 9 names the system it was packed on: 3 on Linux, 10 on Windows, where the published Android file is built. Nobody reads it. */
export function packed(data) {
  const out = gzipSync(data, { level: 9 });
  out[9] = 10;
  return out;
}
