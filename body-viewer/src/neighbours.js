// How deep the muscles of the shoulder and the upper arm go into those of the back when the arm moves. src/clip.js leaves these neighbours out, because they always touch.
// Needs no files, so it runs in a browser too. Used by src/clip.js.
import { joints, blend } from './model.js';
import { sub, cross, dot, len } from './math.js';

const ARM = /^(deltoid|triceps_long|triceps_lateral)/,
  BACK = /^(latissimus|teres|infraspinatus)/,
  NEAR = 0.2; // metres round the shoulder joint
const RAYS = [
  [0.31, 0.92, 0.23],
  [-0.61, -0.33, 0.72],
  [0.11, -0.8, -0.58],
]; // three odd directions: a line that just meets an edge can count wrong
/** Distance from q to the triangle a, b, c. */
export function toTriangle(q, a, b, c) {
  const ab = sub(b, a),
    ac = sub(c, a),
    ap = sub(q, a),
    d1 = dot(ab, ap),
    d2 = dot(ac, ap),
    on = (p, e, t) => Math.hypot(p[0] - e[0] * t, p[1] - e[1] * t, p[2] - e[2] * t);
  if (d1 <= 0 && d2 <= 0) return len(ap);
  const bp = sub(q, b),
    d3 = dot(ab, bp),
    d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return len(bp);
  const cp = sub(q, c),
    d5 = dot(ab, cp),
    d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return len(cp);
  if (d1 * d4 - d3 * d2 <= 0 && d1 >= 0 && d3 <= 0) return on(ap, ab, d1 / (d1 - d3));
  if (d5 * d2 - d1 * d6 <= 0 && d2 >= 0 && d6 <= 0) return on(ap, ac, d2 / (d2 - d6));
  if (d3 * d6 - d5 * d4 <= 0 && d4 >= d3 && d5 >= d6) return on(bp, sub(c, b), (d4 - d3) / (d4 - d3 + d5 - d6));
  const n = cross(ab, ac);
  return Math.abs(dot(n, ap)) / (len(n) || 1e-12);
}
/** How deep q is inside a closed surface; 0 outside. P: places of the points, T: triangles, box: [low, high]. */
export function depth(q, P, T, box) {
  for (let a = 0; a < 3; a++) if (q[a] < box[0][a] || q[a] > box[1][a]) return 0;
  for (const r of RAYS) {
    let hits = 0;
    for (const [i, j, k] of T) {
      const o = P[i],
        e = sub(P[j], o),
        f = sub(P[k], o),
        h = cross(r, f),
        a = dot(e, h);
      if (Math.abs(a) < 1e-15) continue;
      const s = sub(q, o),
        u = dot(s, h) / a;
      if (u < 0 || u > 1) continue;
      const w = cross(s, e),
        v = dot(r, w) / a;
      if (v >= 0 && u + v <= 1 && dot(f, w) / a > 0) hits++;
    }
    if (hits % 2 === 0) return 0;
  }
  let d = 1;
  for (const [i, j, k] of T) d = Math.min(d, toTriangle(q, P[i], P[j], P[k]));
  return d;
}
export class Neighbours {
  constructor(model, sk) {
    this.model = model;
    const part = model.parts.find(p => p.lod === 'full' && p.layer === 'muscles'),
      v = (this.v = new DataView(part.vbuf.buffer, part.vbuf.byteOffset, part.vbuf.byteLength)),
      own = new Map(model.structures.map(s => [s.cell, s.id]));
    model.patches.forEach(p => own.set(p.cell, p.covering));
    this.sides = ['_r', '_l'].map(side => {
      const S = sk.p('upper_arm' + side),
        at = new Map(),
        points = [],
        back = {},
        arm = [];
      for (let i = 0; i < part.vertices; i++) {
        const id = own.get(v.getUint16(i * 20 + 6, true)) || '';
        if (!id.endsWith(side) || !(ARM.test(id) || BACK.test(id))) continue;
        const x = [0, 2, 4].map(k => v.getInt16(i * 20 + k, true) * model.scale);
        at.set(i, points.length);
        if (ARM.test(id) && len(sub(x, S)) < NEAR) arm.push(points.length);
        points.push({ i, x, id });
      }
      const I = part.ibuf;
      for (let t = 0; t < I.length; t += 3) {
        const a = at.get(I[t]),
          b = at.get(I[t + 1]),
          c = at.get(I[t + 2]);
        if (a === undefined || b === undefined || c === undefined || !BACK.test(points[a].id)) continue;
        (back[points[a].id] ||= []).push([a, b, c]);
      }
      const rest = points.map(p => p.x),
        one = { side, points, back, arm };
      one.rest = this.sunk(one, rest, new Map());
      return one;
    });
  }
  sunk({ back, arm }, P, rest) {
    // Map of point to [depth, muscle]; what is sunk while the body stands at rest was drawn like that and does not count
    const out = new Map();
    for (const [id, T] of Object.entries(back)) {
      const box = [
        [1e9, 1e9, 1e9],
        [-1e9, -1e9, -1e9],
      ];
      for (const t of T)
        for (const i of t)
          for (let a = 0; a < 3; a++) {
            box[0][a] = Math.min(box[0][a], P[i][a]);
            box[1][a] = Math.max(box[1][a], P[i][a]);
          }
      for (const k of arm) {
        const d = depth(P[k], P, T, box);
        if (d > (out.get(k)?.[0] || 0)) out.set(k, [d, id]);
      }
    }
    for (const [k, [d]] of rest) if (out.has(k)) out.get(k)[0] = Math.max(0, out.get(k)[0] - d);
    return out;
  }
  /** The deepest points on each side: a list per side of { kind: 'rear shoulder' or 'triceps', d: metres, p: place, arm, back: the two muscles }. world: from Skeleton.world(). */
  each(world, sides = this.sides) {
    const J = joints(this.model, world),
      m = new Float64Array(12);
    return sides.map(s => {
      const P = s.points.map(({ i, x }) => {
          blend(J, this.v, i * 20, m);
          return [0, 4, 8].map(k => m[k] * x[0] + m[k + 1] * x[1] + m[k + 2] * x[2] + m[k + 3]);
        }),
        worst = {};
      for (const [k, [d, back]] of this.sunk(s, P, s.rest)) {
        const arm = s.points[k].id,
          kind = arm.startsWith('triceps') ? 'triceps' : 'rear shoulder';
        if (d > (worst[kind]?.d || 0)) worst[kind] = { kind, d, p: P[k], arm, back };
      }
      return Object.values(worst);
    });
  }
}
