// Draws the upper edge of the broad back muscle further up, over the lower corner of the shoulder blade: node tools/cover.mjs [male female]   (after tools/even.mjs, before npm run fibres; a second)
// In the source model it ends right where the trapezius begins. As soon as the blade lifts or turns, a hole opens between them and a rib shows. On a real back the muscle covers the corner of the blade, so there is something left to slide.
// The points near the edge move up along the back (UP), those further down less and less (DEEP), none near the armpit (IN to OUT), where the two faces of the muscle would come through each other. They come to lie on what is under them there and under the trapezius.
// With raised arms the blade pulls the trapezius outwards over that edge, which then came through it. So the points under the trapezius now follow what it follows, fully at the edge and less further down (tie). The number of points and triangles stays the same.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel } from '../src/model.js';
import { cross, sub, unit } from '../src/math.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  UP = 0.026,
  DEEP = 0.1,
  IN = 0.07,
  OUT = 0.115,
  DONE = ' The upper edge of the latissimus reaches further over the shoulder blade.';
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const AXIS = 0.05,
  STEP = 0.002,
  W = 200,
  H = 260; // maps of the back: across, the way round an upright line through the chest; up, the height. Each holds a distance from that line
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['male', 'female']) {
  const file = join(root, `assets/body-${name}.bin`),
    b = readFileSync(file),
    m = readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)),
    base = 8 + b.readUInt32LE(4),
    h = JSON.parse(b.subarray(8, base));
  if (h.changed?.includes(DONE)) {
    console.log(name, 'was done already');
    continue;
  }
  const own = new Map([...m.structures.map(s => [s.cell, s.id]), ...m.patches.map(q => [q.cell, q.covering])]),
    corner = m.joints.find(j => j.name === 'blade_angle_r').pos,
    size = -corner[0] / 0.092,
    low = corner[1] - 0.26,
    up = UP * size,
    deep = DEEP * size;
  const at = (p, i) => [0, 2, 4].map(k => b.readInt16LE(base + p.v[0] + i * 20 + k) * m.scale),
    id = (p, i) => own.get(b.readUInt16LE(base + p.v[0] + i * 20 + 6)) || '',
    round = x => [Math.atan2(Math.abs(x[0]), AXIS - x[2]) * 0.13, x[1], Math.hypot(x[0], x[2] - AXIS)];
  const cape = []; // the trapezius of the right half: where its points are and what they follow
  m.parts
    .filter(p => p.lod === 'full')
    .forEach(p => {
      for (let i = 0; i < p.vertices; i++)
        if (/^trapezius_(lower|middle)_r/.test(id(p, i))) {
          const x = at(p, i),
            o = base + p.v[0] + i * 20;
          if (x[1] < corner[1] + 0.09 && x[1] > corner[1] - 0.12) cape.push([x, o]);
        }
    });
  /** Lets a point follow the trapezius over it with a share k, as far as four places allow. */
  const tie = (o, x, k) => {
    const right = x[0] < 0,
      q = [-Math.abs(x[0]), x[1], x[2]],
      near = cape
        .map(([y, a]) => [Math.hypot(...sub(y, q)), a])
        .sort((a, c) => a[0] - c[0])
        .slice(0, 6),
      w = new Map(),
      put = (j, g) => w.set(j, (w.get(j) || 0) + g);
    k *= 1 - smooth(0.012, 0.04, near[0][0]);
    if (k < 0.01) return;
    const sum = near.reduce((a, [d]) => a + 1 / (d + 0.003), 0);
    for (let a = 0; a < 4; a++) {
      put(b[o + 12 + a], b[o + 16 + a] * (1 - k));
      for (const [d, y] of near) put(right ? b[y + 12 + a] : other(b[y + 12 + a]), (b[y + 16 + a] * k) / (d + 0.003) / sum);
    }
    const l = [...w].sort((a, c) => c[1] - a[1]).slice(0, 4),
      all = l.reduce((a, c) => a + c[1], 0),
      r = l.map(([, g]) => Math.round((g / all) * 255));
    r[0] += 255 - r.reduce((a, c) => a + c, 0);
    for (let a = 0; a < 4; a++) {
      b[o + 12 + a] = (l[a] || l[0])[0];
      b[o + 16 + a] = r[a] || 0;
    }
  };
  const other = j =>
    j < m.joints.length
      ? m.joints.findIndex(q => q.name === m.joints[j].name.replace(/_r$/, '_l'))
      : m.joints.length + ((j - m.joints.length) ^ 1); // the same joint, or mix, on the other side
  const full = m.parts.filter(p => p.lod === 'full');
  const facing = o => {
    const [f, g] = [b.readInt8(o + 8) / 127, b.readInt8(o + 9) / 127],
      z = 1 - Math.abs(f) - Math.abs(g),
      t = Math.max(-z, 0);
    return unit([f - Math.sign(f) * t, g - Math.sign(g) * t, z]);
  };
  /** Farthest out (or in) that muscles of the right half reach. */
  const map = (test, out = true) => {
    const M = new Float32Array(W * H).fill(out ? 0 : 9),
      best = out ? Math.max : Math.min;
    for (const p of full)
      for (let t = 0; t < p.ibuf.length; t += 3) {
        if (!test.test(id(p, p.ibuf[t]))) continue;
        const [A, B, C] = [0, 1, 2].map(k => at(p, p.ibuf[t + k]));
        if (A[0] > 0.004 || A[2] > 0.12 || A[1] < low - 0.05 || A[1] > low + H * STEP + 0.05) continue;
        const [a, c, d] = [A, B, C].map(round),
          D = (c[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (c[1] - a[1]);
        if (Math.abs(D) < 1e-12) continue;
        const lo = k => Math.floor((Math.min(a[k], c[k], d[k]) - (k ? low : 0)) / STEP),
          hi = k => Math.ceil((Math.max(a[k], c[k], d[k]) - (k ? low : 0)) / STEP);
        for (let y = Math.max(0, lo(1)); y <= Math.min(H - 1, hi(1)); y++)
          for (let x = Math.max(0, lo(0)); x <= Math.min(W - 1, hi(0)); x++) {
            const X = x * STEP,
              Y = y * STEP + low,
              u = ((X - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (Y - a[1])) / D,
              v = ((c[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (c[1] - a[1])) / D;
            if (u < -0.02 || v < -0.02 || u + v > 1.02) continue;
            const r = a[2] + u * (c[2] - a[2]) + v * (d[2] - a[2]);
            M[y * W + x] = best(M[y * W + x], r);
          }
      }
    return M;
  };
  const read = (M, x, y) => {
    const X = Math.max(0, Math.min(W - 1.001, x / STEP)),
      Y = Math.max(0, Math.min(H - 1.001, (y - low) / STEP)),
      i = Math.floor(X),
      j = Math.floor(Y),
      a = X - i,
      c = Y - j;
    return (
      (M[j * W + i] * (1 - a) + M[j * W + i + 1] * a) * (1 - c) + (M[(j + 1) * W + i] * (1 - a) + M[(j + 1) * W + i + 1] * a) * c
    );
  };
  /** The highest within 4 mm, then smoothed, so that the sheet spans small hollows. */
  const span = M => {
    let A = M;
    for (const [r, f] of [
      [2, 'max'],
      [3, 'mean'],
      [3, 'mean'],
    ]) {
      const N = new Float32Array(W * H);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          let s = 0,
            n = 0;
          for (let j = Math.max(0, y - r); j <= Math.min(H - 1, y + r); j++)
            for (let i = Math.max(0, x - r); i <= Math.min(W - 1, x + r); i++) {
              const q = A[j * W + i];
              if (f === 'max') s = Math.max(s, q);
              else if (q) {
                s += q;
                n++;
              }
            }
          N[y * W + x] = f === 'max' ? s : n ? s / n : 0;
        }
      A = N;
    }
    return A;
  };
  const under = span(map(/^(rhomboids|infraspinatus|teres_minor|teres_major|erector_spinae|serratus|intercostals|ribs|scapula)/)),
    over = map(/^trapezius/, false),
    sheet = map(/^latissimus/),
    skin = span(sheet);
  const edge = new Float32Array(W);
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (sheet[y * W + x]) edge[x] = y * STEP + low;
  for (let k = 0; k < 3; k++) {
    const e = edge.slice();
    for (let x = 1; x < W - 1; x++) if (e[x - 1] && e[x] && e[x + 1]) edge[x] = (e[x - 1] + e[x] + e[x + 1]) / 3;
  }
  let moved = 0,
    most = 0;
  for (const p of m.parts) {
    const face = () => {
        const N = new Float64Array(p.vertices * 3);
        for (let t = 0; t < p.ibuf.length; t += 3) {
          const I = [0, 1, 2].map(k => p.ibuf[t + k]);
          if (!/^latissimus/.test(id(p, I[0]))) continue;
          const [A, B, C] = I.map(i => at(p, i)),
            n = cross(sub(B, A), sub(C, A));
          for (const i of I) for (let k = 0; k < 3; k++) N[3 * i + k] += n[k];
        }
        return N;
      },
      before = face(),
      done = [];
    for (let i = 0; i < p.vertices; i++) {
      if (!/^latissimus/.test(id(p, i))) continue;
      const x = at(p, i),
        [u, y, r] = round(x),
        e = edge[Math.min(W - 1, Math.round(u / STEP))];
      if (!e || x[2] > 0.12) continue;
      const s = smooth(e - deep, e, y) * (1 - smooth(IN * size, OUT * size, Math.abs(x[0])));
      if (s < 0.01) continue;
      const o = base + p.v[0] + i * 20,
        n = facing(o),
        out = -n[0] * Math.sin(u / 0.13) * (x[0] > 0 ? -1 : 1) - n[2] * Math.cos(u / 0.13) > 0; // the outer or the inner face of the sheet
      const Y = y + up * s,
        own = read(skin, u, Math.min(y, e - 0.004)),
        roof = read(over, u, Y);
      let R = Math.max(own, read(under, u, Y) + 0.0025);
      if (roof < 8) R = Math.min(R, roof - 0.003);
      if (!out) R -= Math.max(0.0018, own - r);
      R = r + (R - r) * smooth(0, 0.4, s);
      const a = u / 0.13,
        q = [Math.sign(x[0]) * Math.sin(a) * R, Y, AXIS - Math.cos(a) * R];
      q.forEach((c, k) => b.writeInt16LE(Math.round(c / m.scale), o + 2 * k));
      tie(o, q, s);
      done.push(i);
      moved++;
      most = Math.max(most, Math.hypot(...sub(q, x)));
    }
    const after = face(),
      oct = n => {
        const l = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]);
        let a = n[0] / l,
          c = n[1] / l;
        if (n[2] < 0) [a, c] = [(1 - Math.abs(c)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (c < 0 ? -1 : 1)];
        return [a, c];
      };
    for (const i of done) {
      const o = base + p.v[0] + i * 20,
        n = facing(o),
        [N0, N1] = [before, after].map(N => unit([N[3 * i], N[3 * i + 1], N[3 * i + 2]])),
        q = oct(unit(n.map((c, k) => c + N1[k] - N0[k])));
      b.writeInt8(Math.round(q[0] * 127), o + 8);
      b.writeInt8(Math.round(q[1] * 127), o + 9);
    }
  }
  h.changed = (h.changed || '') + DONE;
  let text = Buffer.from(JSON.stringify(h));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
  const head = Buffer.alloc(8);
  b.copy(head, 0, 0, 4);
  head.writeUInt32LE(text.length, 4);
  writeFileSync(file, Buffer.concat([head, text, b.subarray(base)]));
  console.log(name, `${moved} points moved, ${(most * 1000).toFixed(1)} mm at most`);
}
