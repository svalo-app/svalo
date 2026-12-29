// The posed body as a solid, to measure how deep things go into each other. The muscles are thin shells side by side, so a point between two of them is
// still inside the body: every body part is therefore taken as filled out to its outermost points round its bone. Used by tools/clip.mjs, no drawing here.
import { sub, add, mul, dot, cross, unit, len, qrot } from './math.js';
import { joints, blend } from './model.js';
const GAP = 0.003,
  STRIDE = 0.004; // muscles lie closer than this to each other; how finely the way out is measured
const STEP = 0.02,
  TURN = 24,
  CORE = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'spine_04', 'spine_05', 'neck_01'];
/** name: [joints that belong to it, where its axis starts and ends, how far it goes on past the ends in metres] */
export const PARTS = {
  trunk: [
    /^(pelvis|spine|clavicle|scapula|thigh_ease|neck_01|girdle|shoulder|acromion|coracoid|pectoral|blade|trapezius)/,
    null,
    0.16,
    0.02,
  ],
  head: [/^(neck_02|head)/, ['neck_02', 'head'], 0.02, 0.26],
};
for (const s of ['_r', '_l'])
  Object.assign(PARTS, {
    ['upper arm' + s]: [
      new RegExp(`^(upper_arm|triceps|biceps|coracobrachialis|latissimus|teres).*${s}$`),
      ['upper_arm' + s, 'forearm' + s],
      0.06,
      0.02,
    ],
    ['forearm' + s]: [new RegExp(`^(forearm|radius).*${s}$`), ['forearm' + s, 'hand' + s], 0.03, 0.02],
    ['hand' + s]: [new RegExp(`^(hand|index|middle|ring|little|thumb).*${s}$`), ['hand' + s, 'middle_01' + s], 0.02, 0.06],
    ['thigh' + s]: [new RegExp(`^thigh.*${s}$`), ['thigh' + s, 'shin' + s], 0.02, 0.03],
    ['shin' + s]: [new RegExp(`^shin.*${s}$`), ['shin' + s, 'foot' + s], 0.04, 0.02],
    ['foot' + s]: [new RegExp(`^(foot|toes).*${s}$`), ['foot' + s, 'toes' + s], 0.08, 0.09],
  });
const names = Object.keys(PARTS),
  CELL = 0.03,
  key = (x, y, z) => (Math.floor(x / CELL) * 73856093) ^ (Math.floor(y / CELL) * 19349663) ^ (Math.floor(z / CELL) * 83492791);
export class Solid {
  constructor(model, sk) {
    this.model = model;
    this.sk = sk;
    const part = model.parts.find(p => p.lod === 'lite'),
      n = part.vertices,
      v = (this.v = new DataView(part.vbuf.buffer, part.vbuf.byteOffset, part.vbuf.byteLength)),
      own = model.joints.map(j => names.findIndex(k => PARTS[k][0].test(j.name)));
    model.mixes?.forEach(l => own.push(own[[...l].sort((a, b) => b[1] - a[1])[0][0]]));
    this.n = n;
    this.p = new Float32Array(n * 3);
    this.part = new Int8Array(n);
    this.box = names.map(() => new Float32Array(6));
    for (let i = 0; i < n; i++) {
      let top = 0,
        w = 0;
      for (let k = 0; k < 4; k++) {
        const x = v.getUint8(i * 20 + 16 + k);
        if (x > w) {
          w = x;
          top = v.getUint8(i * 20 + 12 + k);
        }
      }
      this.part[i] = own[top];
    }
  }
  pose(world) {
    this.near = null;
    const { v, n, p, part, model, sk } = this,
      J = (this.J = joints(model, world)),
      m = new Float64Array(12),
      s = model.scale,
      P = k => world.P[sk.index.get(k)],
      R = k => world.R[sk.index.get(k)];
    for (let i = 0, o = 0; i < n; i++, o += 20) {
      const x = v.getInt16(o, true) * s,
        y = v.getInt16(o + 2, true) * s,
        z = v.getInt16(o + 4, true) * s;
      blend(J, v, o, m);
      for (let k = 0; k < 3; k++) p[i * 3 + k] = m[k * 4] * x + m[k * 4 + 1] * y + m[k * 4 + 2] * z + m[k * 4 + 3];
    }
    this.axes = names.map(k => {
      const [, ends, before, after] = PARTS[k],
        pts = ends ? ends.map(P) : CORE.map(P),
        first = unit(sub(pts[1], pts[0])),
        last = unit(sub(pts.at(-1), pts.at(-2)));
      pts.unshift(add(pts[0], mul(first, -before)));
      pts.push(add(pts.at(-1), mul(last, after)));
      const side = qrot(R(ends ? ends[0] : 'pelvis'), [1, 0, 0]),
        legs = [];
      let at = 0;
      for (let i = 1; i < pts.length; i++) {
        const d = sub(pts[i], pts[i - 1]),
          l = len(d),
          u = mul(d, 1 / l),
          a = unit(sub(side, mul(u, dot(side, u))));
        legs.push({ o: pts[i - 1], u, l, a, b: cross(u, a), at });
        at += l;
      }
      const rows = Math.ceil(at / STEP) + 1;
      return { legs, long: at, rows, r: new Float32Array(rows * TURN) };
    });
    this.box.forEach(b => {
      b.fill(1e9, 0, 3);
      b.fill(-1e9, 3, 6);
    });
    const q = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const k = part[i];
      if (k < 0) continue;
      for (let a = 0; a < 3; a++) {
        q[a] = p[i * 3 + a];
        if (q[a] < this.box[k][a]) this.box[k][a] = q[a];
        if (q[a] > this.box[k][a + 3]) this.box[k][a + 3] = q[a];
      }
      const c = this.polar(k, q);
      if (!c) continue;
      const t = Math.floor(c[1] / STEP) * TURN + Math.floor(c[2]);
      if (c[0] > this.axes[k].r[t]) this.axes[k].r[t] = c[0];
    }
    for (const A of this.axes) {
      const { r, rows } = A,
        old = r.slice();
      for (let y = 0; y < rows; y++)
        for (let t = 0; t < TURN; t++)
          if (!old[y * TURN + t]) {
            let a = 1,
              b = 1;
            while (a < 7 && !old[y * TURN + ((t + a) % TURN)]) a++;
            while (b < 7 && !old[y * TURN + ((t + TURN - b) % TURN)]) b++;
            const u = a < 7 ? old[y * TURN + ((t + a) % TURN)] : 0,
              w = b < 7 ? old[y * TURN + ((t + TURN - b) % TURN)] : 0;
            r[y * TURN + t] = u && w ? (u * b + w * a) / (a + b) : 0;
          }
    } // a gap in a ring is filled from both sides
    return this;
  }
  /** Distance from the axis, place along it, and angle in steps; null past the ends. */
  polar(k, q) {
    let best = null,
      far = 1e9;
    for (const g of this.axes[k].legs) {
      const x = q[0] - g.o[0],
        y = q[1] - g.o[1],
        z = q[2] - g.o[2],
        l = x * g.u[0] + y * g.u[1] + z * g.u[2],
        c = l < 0 ? 0 : l > g.l ? g.l : l,
        dx = x - g.u[0] * c,
        dy = y - g.u[1] * c,
        dz = z - g.u[2] * c,
        d = dx * dx + dy * dy + dz * dz;
      if (d < far) {
        far = d;
        best = [g, x, y, z, l, c];
      }
    }
    const [g, x, y, z, l, c] = best;
    if ((l < -1e-6 && g === this.axes[k].legs[0]) || (l > g.l + 1e-6 && g === this.axes[k].legs.at(-1))) return null;
    const a = x * g.a[0] + y * g.a[1] + z * g.a[2],
      b = x * g.b[0] + y * g.b[1] + z * g.b[2];
    let t = (Math.atan2(b, a) / (2 * Math.PI)) * TURN;
    if (t < 0) t += TURN;
    if (t >= TURN) t = 0;
    return [Math.sqrt(far), g.at + c, t];
  }
  /** How deep a point is inside a body part, metres; below 0 when it is outside. Also the place along the part, 0 to 1. */
  depth(k, q) {
    const c = this.polar(k, q);
    if (!c) return [-1, 0];
    const A = this.axes[k],
      y = Math.max(0, Math.min(A.rows - 1.001, c[1] / STEP - 0.5)),
      t = c[2] - 0.5 + TURN,
      y0 = Math.floor(y),
      t0 = Math.floor(t),
      fy = y - y0,
      ft = t - t0,
      at = (i, j) => A.r[Math.min(A.rows - 1, i) * TURN + (j % TURN)];
    const four = [at(y0, t0), at(y0, t0 + 1), at(y0 + 1, t0), at(y0 + 1, t0 + 1)];
    if (four.some(v => !v)) return [-1, 0]; // the edge of the part
    return [(four[0] * (1 - ft) + four[1] * ft) * (1 - fy) + (four[2] * (1 - ft) + four[3] * ft) * fy - c[0], c[1] / A.long];
  }
  /** How far it really is from a point to the open air, going straight out from the bone. depth() fills hollows such as the armpit; here a point is in the open once its nearest piece of skin or muscle faces it from more than GAP away. */
  out(k, q, deep) {
    const c = this.polar(k, q);
    if (!c) return 0;
    const A = this.axes[k];
    let best = 1e9,
      foot;
    for (const g of A.legs) {
      const x = sub(q, g.o),
        f = add(g.o, mul(g.u, Math.max(0, Math.min(g.l, dot(x, g.u))))),
        d = len(sub(q, f));
      if (d < best) {
        best = d;
        foot = f;
      }
    }
    const dir = best > 1e-6 ? mul(sub(q, foot), 1 / best) : [0, 0, 1];
    for (let s = 0; s < deep; s += STRIDE) if (this.open(k, add(q, mul(dir, s)))) return s;
    return deep;
  }
  open(k, q) {
    const { p, part, v, J, n } = this;
    if (!this.near) {
      this.near = NAMES.map(() => new Map());
      for (let i = 0; i < n; i++)
        if (part[i] >= 0) {
          const g = this.near[part[i]],
            id = key(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
          g.has(id) ? g.get(id).push(i) : g.set(id, [i]);
        }
    }
    const g = this.near[k];
    let far = 1e9,
      at = -1;
    for (let x = -1; x < 2; x++)
      for (let y = -1; y < 2; y++)
        for (let z = -1; z < 2; z++)
          for (const i of g.get(key(q[0] + x * CELL, q[1] + y * CELL, q[2] + z * CELL)) || []) {
            const a = q[0] - p[i * 3],
              b = q[1] - p[i * 3 + 1],
              c = q[2] - p[i * 3 + 2],
              d = a * a + b * b + c * c;
            if (d < far) {
              far = d;
              at = i;
            }
          }
    if (at < 0) return false;
    if (far < GAP * GAP) return false;
    const o = at * 20,
      m = blend(J, v, o, []);
    let a = v.getInt8(o + 8) / 127,
      b = v.getInt8(o + 9) / 127;
    const c = 1 - Math.abs(a) - Math.abs(b);
    if (c < 0) [a, b] = [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)];
    return (
      [0, 1, 2].reduce((sum, r) => sum + (q[r] - p[at * 3 + r]) * (m[r * 4] * a + m[r * 4 + 1] * b + m[r * 4 + 2] * c), 0) > 0
    );
  }
}
export const NAMES = names;
