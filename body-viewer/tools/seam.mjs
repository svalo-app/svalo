// Joins the left and right muscles over the spine: node tools/seam.mjs [male female]   (after tools/tuck.mjs; a second; npm run fibres afterwards)
// In the source model the two halves of the trapezius, and of the sheet over the lower back, end 1 to 2 mm beside the middle. The gap showed dark, with white flecks of the vertebrae in it, like a zip down the back.
// Their inner edges are moved to the middle, points up to FAR beside it go along less and less.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel } from '../src/model.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  DONE = ' Left and right meet over the spine.',
  WHO = /^(trapezius|thoracolumbar_fascia)/,
  EDGE = 0.003, // metres beside the middle: nearer than this belongs to the edge
  FAR = 0.012;
/** Points of these muscles near the middle, as { at: where x stands in the file, x } in metres. */
export function edge(m) {
  const own = new Map(m.structures.map(s => [s.cell, s.id])),
    out = [];
  for (const q of m.patches) own.set(q.cell, q.covering);
  for (const p of m.parts) {
    if (p.lod !== 'full') continue;
    const v = new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength);
    for (let i = 0; i < p.vertices; i++) {
      const x = v.getInt16(i * 20, true) * m.scale;
      if (Math.abs(x) < FAR && WHO.test(own.get(v.getUint16(i * 20 + 6, true)))) out.push({ at: p.v[0] + i * 20, x });
    }
  }
  return out;
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['male', 'female']) {
    const file = join(root, `assets/body-${name}.bin`),
      b = readFileSync(file),
      base = 8 + b.readUInt32LE(4),
      h = JSON.parse(b.subarray(8, base));
    if (h.changed?.includes(DONE)) {
      console.log(name, 'is done already');
      continue;
    }
    const m = readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)),
      all = edge(m);
    for (const { at, x } of all)
      b.writeInt16LE(Math.round((Math.sign(x) * Math.max(0, ((Math.abs(x) - EDGE) * FAR) / (FAR - EDGE))) / m.scale), base + at);
    h.changed = (h.changed || '') + DONE;
    let text = Buffer.from(JSON.stringify(h));
    text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
    const head = Buffer.alloc(8);
    b.copy(head, 0, 0, 4);
    head.writeUInt32LE(text.length, 4);
    writeFileSync(file, Buffer.concat([head, text, b.subarray(base)]));
    console.log(name, `${all.filter(p => Math.abs(p.x) < EDGE).length} points moved to the middle`);
  }
