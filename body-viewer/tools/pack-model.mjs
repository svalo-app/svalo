// Repacks human-muscle-rig (GLB + JSON) into one small binary per body, readable without any library.
//   node tools/pack-model.mjs <folder with human-muscle-rig.glb, .lite.glb, .json> <male|female>
// Output: assets/body-<name>.bin = "GYMB", uint32 header length, JSON header, then the buffers.
// Vertex, 20 bytes: int16 x,y,z (scale in header), uint16 cell, int8 octahedral normal x2, uint8 shade, uint8 belly,
//                   uint8 joint x4, uint8 weight x4 (sums to 255). Indices are uint16, or uint32 in a part with more than 65,535 points.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const [dir, name] = process.argv.slice(2);
if (!dir || !name) {
  console.error('usage: node tools/pack-model.mjs <release folder> <male|female>');
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = readdirSync(dir),
  find = end =>
    join(
      dir,
      files.find(f => /^human-muscle-rig(\.female)?/.test(f) && f.replace(/^human-muscle-rig(\.female)?/, '') === end),
    );
const meta = JSON.parse(readFileSync(find('.json'), 'utf8'));
const cellInfo = new Map(meta.structures.map(s => [s.cell, s]));
for (const p of meta.patches)
  cellInfo.set(
    p.cell,
    meta.structures.find(s => s.id === p.covering),
  );

function glb(path) {
  const b = readFileSync(path),
    n = b.readUInt32LE(12),
    g = JSON.parse(b.subarray(20, 20 + n)),
    bin = b.subarray(28 + n);
  const T = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array },
    W = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const read = i => {
    const a = g.accessors[i],
      v = g.bufferViews[a.bufferView],
      C = T[a.componentType],
      w = W[a.type],
      at = (v.byteOffset || 0) + (a.byteOffset || 0);
    const step = v.byteStride || w * C.BYTES_PER_ELEMENT,
      out = new C(a.count * w);
    for (let k = 0; k < a.count; k++)
      out.set(
        new C(bin.buffer.slice(bin.byteOffset + at + k * step, bin.byteOffset + at + k * step + w * C.BYTES_PER_ELEMENT)),
        k * w,
      );
    return out;
  };
  const names = g.skins[0].joints.map(j => g.nodes[j].name.split('/').pop());
  return {
    names,
    prims: g.meshes[0].primitives.map(p => ({
      pos: read(p.attributes.POSITION),
      nor: read(p.attributes.NORMAL),
      uv: read(p.attributes.TEXCOORD_0),
      jo: read(p.attributes.JOINTS_0),
      we: read(p.attributes.WEIGHTS_0),
      idx: read(p.indices),
    })),
  };
}
const SCALE = 1 / 16000,
  used = new Set(); // 0.0625 mm; the palette cells that occur
const sgn = x => (x < 0 ? -1 : 1);
function pack(p, order) {
  const n = p.pos.length / 3,
    buf = new ArrayBuffer(n * 20),
    d = new DataView(buf),
    cells = new Uint16Array(n);
  for (let i = 0; i < n; i++) cells[i] = Math.floor(p.uv[2 * i] * meta.palette.cells);
  // belly: 0 at both ends of a muscle, 1 half way along it. Lets the shader swell a working muscle.
  const by = new Map();
  cells.forEach((c, i) => {
    if (!by.has(c)) by.set(c, []);
    by.get(c).push(i);
  });
  const belly = new Float32Array(n);
  for (const [c, list] of by) {
    if (cellInfo.get(c)?.layer !== 'muscles') continue;
    let lo = Infinity,
      hi = -Infinity;
    for (const i of list) {
      lo = Math.min(lo, p.pos[3 * i + 1]);
      hi = Math.max(hi, p.pos[3 * i + 1]);
    }
    for (const i of list) belly[i] = Math.sin((Math.PI * (p.pos[3 * i + 1] - lo)) / (hi - lo || 1)) ** 2;
  }
  for (let i = 0; i < n; i++) {
    const o = i * 20;
    for (let a = 0; a < 3; a++) d.setInt16(o + 2 * a, Math.round(p.pos[3 * i + a] / SCALE), true);
    d.setUint16(o + 6, cells[i], true);
    let [x, y, z] = p.nor.subarray(3 * i, 3 * i + 3);
    const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
    x /= l;
    y /= l;
    z /= l;
    if (z < 0) [x, y] = [(1 - Math.abs(y)) * sgn(x), (1 - Math.abs(x)) * sgn(y)];
    d.setInt8(o + 8, Math.round(x * 127));
    d.setInt8(o + 9, Math.round(y * 127));
    const shade = (p.uv[2 * i + 1] * meta.palette.rows - 0.5) / (meta.palette.rows - 1);
    d.setUint8(o + 10, Math.round(255 * Math.max(0, Math.min(1, shade))));
    d.setUint8(o + 11, Math.round(255 * belly[i]));
    const w = [...p.we.subarray(4 * i, 4 * i + 4)],
      s = w.reduce((a, b) => a + b, 0),
      q = w.map(v => Math.round((255 * v) / s));
    q[q.indexOf(Math.max(...q))] += 255 - q.reduce((a, b) => a + b, 0);
    for (let k = 0; k < 4; k++) {
      d.setUint8(o + 12 + k, order[p.jo[4 * i + k]]);
      d.setUint8(o + 16 + k, q[k]);
    }
  }
  cells.forEach(c => used.add(c));
  return {
    v: Buffer.from(buf),
    i: Buffer.from((n > 65535 ? Uint32Array : Uint16Array).from(p.idx).buffer),
    n,
    t: p.idx.length / 3,
  };
}
const at = new Map(meta.joints.map((j, i) => [j.name, i])),
  parts = [],
  chunks = [];
let off = 0;
const push = b => {
  const r = [off, b.length];
  chunks.push(b);
  off += b.length;
  const pad = (4 - (off % 4)) % 4;
  if (pad) {
    chunks.push(Buffer.alloc(pad));
    off += pad;
  }
  return r;
};
for (const [lod, path, ids] of [
  ['full', find('.glb'), meta.layers.map(l => l.id)],
  ['lite', find('.lite.glb'), ['body']],
]) {
  const m = glb(path),
    order = m.names.map(n => {
      if (!at.has(n)) throw new Error('joint ' + n);
      return at.get(n);
    });
  m.prims.forEach((p, k) => {
    const r = pack(p, order);
    parts.push({ lod, layer: ids[k], vertices: r.n, triangles: r.t, v: push(r.v), i: push(r.i) });
  });
}
const header = Buffer.from(
  JSON.stringify({
    body: name,
    source: `human-muscle-rig ${meta.version}`,
    attribution: meta.attribution,
    changed: 'Quantised and repacked for Svalo; a belly weight per vertex added.',
    scale: SCALE,
    parts,
    joints: meta.joints.map(j => ({
      name: j.name,
      parent: j.parent === null ? -1 : at.get(j.parent),
      pos: j.position,
      mirror: j.mirror,
      dof: j.dof,
      limits: Object.fromEntries(Object.entries(j.limits || {}).map(([k, v]) => [k, v.limit])),
      ...(j.ease ? { ease: [at.get(j.ease.of), j.ease.share] } : {}),
      ...(j.keeps ? { keeps: at.get(j.keeps) } : {}),
      ...(j.driven ? { driven: true } : {}),
    })),
    drivers: meta.drivers,
    ...(meta.jointRules ? { jointRules: meta.jointRules, contact: meta.contact } : {}),
    anchors: Object.fromEntries(
      ['palm_r', 'heel_r', 'ball_r', 'seat_r', 'knee_r'].map(k => [
        k,
        (({ joint, offset, along, back }) => ({ joint, offset, along, back }))(meta.anchors[k]),
      ]),
    ),
    structures: meta.structures
      .filter(s => used.has(s.cell))
      .map(s => ({
        id: s.id,
        cell: s.cell,
        layer: s.layer,
        group: s.group,
        name: s.names.en,
        ...(s.surface ? { surface: s.surface } : {}),
      })),
    patches: meta.patches.map(({ cell, covering, deep }) => ({ cell, covering, deep })),
  }),
);
const head = Buffer.concat([header, Buffer.alloc((4 - (header.length % 4)) % 4, 32)]),
  pre = Buffer.alloc(8);
pre.write('GYMB');
pre.writeUInt32LE(head.length, 4);
mkdirSync(join(root, 'assets'), { recursive: true });
const out = Buffer.concat([pre, head, ...chunks]);
writeFileSync(join(root, 'assets', `body-${name}.bin`), out);
console.log(name, (out.length / 1024).toFixed(0), 'KB', parts.map(p => `${p.lod}/${p.layer} ${p.triangles}`).join(', '));
