// Looks for holes in the muscles: node tools/holes.mjs [exercise ids] [--quick] [--body male] [--top 40]   (--quick: only poses that differ from each other, about 2 minutes; all movements on both bodies: 20 to 30 minutes on 4 cores)
// Every movement is posed at its moments that differ most and looked at from all sides, like in tools/surface.mjs, but in each picture this tool searches for small spots that should not be there:
//   through  a piece of another muscle or bone inside a muscle that hides it when the body stands,
//   inside   the inner face of a muscle, seen through a hole in its outer one,
//   bare     bone that is covered when the body stands, in a gap between muscles,
//   usual    what belongs there, see `usual` below; it comes last in the list.
// Writes tests/out/holes.json: for each pair of parts the largest spot, where to look at it, and in how many movements it shows. tests/holes.test.mjs holds the worst of them down.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { readModel, KIND, BONE, sunk, joints, blend } from '../src/model.js';
import { Skeleton, solve } from '../src/solver.js';
import { pick, all } from '../src/exercises.js';
import { frame, frames, round } from '../src/timing.js';
import { unit, cross } from '../src/math.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  json = f => JSON.parse(readFileSync(join(root, f), 'utf8')),
  PX = 1 / 400, // metres a dot
  SIDE = 1000,
  FAR = 0.3, // metres that some joint has to be away from its place in the other moments
  RANK = ['through', 'inside', 'bare', 'usual'],
  QUICK = +process.env.Q || 0.4, // the same between all movements, with --quick
  SMALL = 3, // dots
  LARGE = 700,
  ROUND = 0.85, // share of its edge that has to lie on one and the same muscle
  NEAR = 0.05; // metres in depth between a spot and what is around it; further away one looks past an edge
/** What belongs there: the bent knee shows what lies beside the tendon over it, and tendons and small muscles under the skin of hands and feet are as grey as it is. */
export const usual = s =>
  /^(hand|foot)_[lr]$/.test(s.by) ||
  (/^rectus_femoris/.test(s.by) && /^(vastus|femur)/.test(s.id)) ||
  (/^vastus_inter/.test(s.by) && /^rectus_femoris/.test(s.id));
const DIRS = [];
for (const [pitch, n] of [
  [0, 10],
  [40, 6],
  [-40, 6],
])
  for (let k = 0; k < n; k++) DIRS.push([(360 * (k + pitch / 90)) / n, pitch]);
DIRS.push([0, 89], [0, -89]);
const way = ([yaw, pitch]) => {
  const a = (yaw * Math.PI) / 180,
    p = (pitch * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p)];
};
/** Is some joint further than `far` from its place in the other pose, both seen from the pelvis? */
const apart = (P, Q, far) => P.some((p, i) => Math.hypot(...p.map((v, a) => v - P[0][a] - Q[i][a] + Q[0][a])) > far);
export class Watcher {
  /** blind: only for poses. flat: as if nothing were drawn further away than it is (`sunk` in src/model.js). */
  constructor(name, { blind, flat } = {}) {
    const b = readFileSync(join(root, `assets/body-${name}.bin`)),
      m = (this.m = readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
    this.sk = new Skeleton(m);
    this.name = name;
    this.D = json('data/exercises.json');
    this.D.timing = json('data/timing.json');
    this.own = [...new Set(m.structures.map(s => s.id))];
    const kind = new Map(m.structures.map(s => [s.cell, KIND[s.id] || 0])),
      layer = new Map(m.structures.map(s => [s.id, s.layer])),
      owner = new Map(m.structures.map(s => [s.cell, this.own.indexOf(s.id)]));
    for (const q of m.patches) {
      kind.set(q.cell, KIND[q.covering] || 0);
      owner.set(q.cell, this.own.indexOf(q.covering));
    }
    this.bone = this.own.map(id => layer.get(id) === 'bones');
    this.meat = this.own.map(id => layer.get(id) === 'muscles');
    this.T = [];
    let off = 0;
    for (const p of m.parts) {
      const v = new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength),
        n = p.ibuf.length / 3,
        of = new Int16Array(n),
        turned = new Int8Array(n);
      const at = i => [0, 2, 4].map(k => v.getInt16(i * 20 + k, true)),
        facing = i => {
          let [a, b] = [v.getInt8(i * 20 + 8) / 127, v.getInt8(i * 20 + 9) / 127];
          const c = 1 - Math.abs(a) - Math.abs(b);
          if (c < 0) [a, b] = [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)];
          return [a, b, c];
        };
      for (let t = 0; t < n; t++) {
        const cell = v.getUint16(p.ibuf[3 * t] * 20 + 6, true),
          k = kind.get(cell);
        of[t] = (p.lod === 'lite' ? k === 5 : k !== 3 && k !== 9) ? owner.get(cell) : -1;
        const i = [0, 1, 2].map(q => p.ibuf[3 * t + q]),
          [a, b, c] = i.map(at),
          f = cross(
            b.map((x, q) => x - a[q]),
            c.map((x, q) => x - a[q]),
          );
        turned[t] = i.reduce((s, j) => s + facing(j).reduce((r, x, q) => r + x * f[q], 0), 0) < 0 ? -1 : 1;
      }
      const sink = Float32Array.from({ length: p.vertices }, (_, i) =>
        flat
          ? 0
          : sunk(
              v.getUint8(i * 20 + 10) / 255,
              this.bone[owner.get(v.getUint16(i * 20 + 6, true))] ? BONE : kind.get(v.getUint16(i * 20 + 6, true)),
            ),
      );
      this.T.push({ sink, p, v, of, turned, off, xyz: new Float32Array(p.vertices * 3), s: new Float32Array(p.vertices * 3) });
      off += n;
    }
    this.known = new Uint8Array(off); // triangles that show while the body stands
    this.zb = new Float32Array(SIDE * SIDE);
    this.ib = new Int32Array(SIDE * SIDE);
    this.lb = new Int32Array(SIDE * SIDE);
    this.of = new Int16Array(off);
    for (const t of this.T) this.of.set(t.of, t.off);
    if (blind) return;
    this.place(solve(this.sk, json('data/stand.json'), 0));
    for (const d of [...DIRS, ...DIRS.map(([y, p]) => [y + 17, p])]) {
      this.look(d);
      for (const i of this.ib) if (i >= 0) this.known[i] = 1;
    }
  }
  /** Moments of a movement that differ, as { k, t, u, pose, P }, or only the given ones. */
  moments(e, only) {
    const ex = pick(this.D, ...e),
      n = frames(ex),
      kept = [];
    for (const k of only || new Set([0, round(ex).turn, ...Array.from({ length: 16 }, (_, i) => Math.floor((n * i) / 16))])) {
      const { t, x } = frame(ex, k),
        pose = solve(this.sk, ex, t, x),
        P = this.sk.world(pose.q, pose.root).P;
      if (only || kept.every(q => apart(P, q.P, FAR))) kept.push({ k, t, u: k / n, pose, P });
    }
    return kept;
  }
  /** The moment where a movement turns round. */
  turn(e) {
    return round(pick(this.D, ...e)).turn;
  }
  place(pose) {
    const B = new Float64Array(12),
      { m } = this,
      J = joints(m, this.sk.world(pose.q, pose.root)),
      lo = [9, 9, 9],
      hi = [-9, -9, -9];
    for (const { p, v, xyz } of this.T)
      for (let i = 0; i < p.vertices; i++) {
        const o = i * 20,
          x = v.getInt16(o, true) * m.scale,
          y = v.getInt16(o + 2, true) * m.scale,
          z = v.getInt16(o + 4, true) * m.scale;
        blend(J, v, o, B);
        for (let a = 0; a < 3; a++) {
          const c = B[4 * a] * x + B[4 * a + 1] * y + B[4 * a + 2] * z + B[4 * a + 3];
          xyz[3 * i + a] = c;
          if (c < lo[a]) lo[a] = c;
          if (c > hi[a]) hi[a] = c;
        }
      }
    this.mid = lo.map((x, a) => (x + hi[a]) / 2);
  }
  /** Draws one side: ib the nearest triangle at each dot, lb whose it is, twice, plus 1 where one looks at the inner face. */
  look(dir) {
    const { zb, ib, lb, mid } = this,
      d = way(dir),
      X = unit(cross([0, 1, 0], d)),
      Y = cross(d, X);
    zb.fill(-1e9);
    ib.fill(-1);
    lb.fill(-1);
    Object.assign(this, { d, X, Y });
    for (const { p, of, turned, off, xyz, s, sink } of this.T) {
      for (let i = 0; i < xyz.length; i += 3) {
        const a = xyz[i] - mid[0],
          b = xyz[i + 1] - mid[1],
          c = xyz[i + 2] - mid[2];
        s[i] = (a * X[0] + b * X[1] + c * X[2]) / PX + SIDE / 2;
        s[i + 1] = (a * Y[0] + b * Y[1] + c * Y[2]) / PX + SIDE / 2;
        s[i + 2] = a * d[0] + b * d[1] + c * d[2] - sink[i / 3];
      }
      const I = p.ibuf;
      for (let t = 0; t < of.length; t++) {
        if (of[t] < 0) continue;
        const a = I[3 * t] * 3,
          b = I[3 * t + 1] * 3,
          c = I[3 * t + 2] * 3,
          ax = s[a],
          ay = s[a + 1],
          bx = s[b],
          by = s[b + 1],
          cx = s[c],
          cy = s[c + 1],
          ar = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
        if (Math.abs(ar) < 1e-6) continue;
        const x0 = Math.max(1, Math.ceil(Math.min(ax, bx, cx) - 0.5)),
          x1 = Math.min(SIDE - 2, Math.floor(Math.max(ax, bx, cx) - 0.5)),
          y0 = Math.max(1, Math.ceil(Math.min(ay, by, cy) - 0.5)),
          y1 = Math.min(SIDE - 2, Math.floor(Math.max(ay, by, cy) - 0.5)),
          label = 2 * of[t] + (ar * turned[t] < 0 ? 1 : 0);
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const px = x + 0.5,
              py = y + 0.5,
              u = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / ar,
              w = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / ar,
              q = 1 - u - w;
            if (u < 0 || w < 0 || q < 0) continue;
            const z = u * s[a + 2] + w * s[b + 2] + q * s[c + 2],
              k = y * SIDE + x;
            if (z > zb[k]) {
              zb[k] = z;
              ib[k] = off + t;
              lb[k] = label;
            }
          }
      }
    }
  }
  /** The spots in the picture that was drawn last. */
  spots() {
    const { zb, ib, lb, own } = this,
      done = new Uint8Array(SIDE * SIDE),
      out = [],
      stack = [];
    for (let k0 = 0; k0 < lb.length; k0++) {
      if (done[k0] || lb[k0] < 0) continue;
      const l = lb[k0],
        dots = [];
      stack.push(k0);
      done[k0] = 1;
      const edge = new Map();
      let far = 0,
        rim = 0;
      while (stack.length) {
        const k = stack.pop();
        if (dots.length <= LARGE) dots.push(k);
        for (const j of [k - 1, k + 1, k - SIDE, k + SIDE]) {
          if (lb[j] === l) {
            if (!done[j]) {
              done[j] = 1;
              stack.push(j);
            }
          } else {
            rim++;
            edge.set(lb[j], (edge.get(lb[j]) || 0) + 1);
            if (lb[j] < 0 || Math.abs(zb[j] - zb[k]) > NEAR) far++;
          }
        }
      }
      if (dots.length < SMALL || dots.length > LARGE || far > 0.2 * rim) continue;
      const fresh = dots.filter(k => !this.known[ib[k]]).length;
      if (fresh < 0.6 * dots.length) continue;
      const id = l >> 1,
        [most, n] = [...edge].sort((a, b) => b[1] - a[1])[0],
        by = most >> 1;
      let kind,
        soft = 0; // edge that lies on the outer face of a muscle
      for (const [k, c] of edge) if (k >= 0 && !(k & 1) && this.meat[k >> 1]) soft += c;
      if (l & 1 && this.meat[id]) kind = n > ROUND * rim ? 'inside' : null;
      else if (n > ROUND * rim && by !== id && most >= 0 && !this.bone[by] && !(most & 1)) kind = 'through';
      else if (this.bone[id] && soft > ROUND * rim) kind = 'bare';
      if (!kind) continue;
      const c = dots
          .reduce((s, k) => [s[0] + (k % SIDE), s[1] + Math.floor(k / SIDE), s[2] + zb[k]], [0, 0, 0])
          .map(x => x / dots.length),
        [x, y] = [(c[0] + 0.5 - SIDE / 2) * PX, (c[1] + 0.5 - SIDE / 2) * PX];
      out.push({
        kind,
        id: own[id],
        by: own[by],
        dots: dots.length,
        at: [0, 1, 2].map(a => +(this.mid[a] + x * this.X[a] + y * this.Y[a] + c[2] * this.d[a]).toFixed(3)),
      });
    }
    return out;
  }
  /** All spots of a movement, the largest view of each pair at each moment. */
  movement(e, only) {
    const best = new Map();
    for (const { t, u, pose } of this.moments(e, only)) {
      this.place(pose);
      for (const dir of DIRS) {
        this.look(dir);
        for (const s of this.spots()) {
          const key = `${s.kind} ${s.id} ${s.by}`;
          if (s.dots > (best.get(key)?.dots || 0))
            best.set(key, {
              ...s,
              ex: e[0],
              variant: e[1],
              t: +(t.length ? t.reduce((a, [x, share]) => a + x * share, 0) : t).toFixed(3),
              u: +u.toFixed(3),
              yaw: Math.round(dir[0]),
              pitch: dir[1],
              body: this.name,
            });
        }
      }
    }
    return [...best.values()];
  }
}
if (!isMainThread) {
  if (workerData?.holes) {
    const known = {};
    parentPort.on('message', j => {
      if (!j) process.exit();
      const w = (known[j[0]] ||= new Watcher(j[0]));
      parentPort.postMessage(w.movement(j[1], j[2]));
    });
  }
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = process.argv.slice(2),
    opt = n => (arg.includes(n) ? arg.splice(arg.indexOf(n), 2)[1] : null),
    body = opt('--body'),
    top = +(opt('--top') || 40),
    file = opt('--out') || 'tests/out/holes.json',
    quick = arg.includes('--quick') && arg.splice(arg.indexOf('--quick'), 1),
    D = json('data/exercises.json'),
    jobs = (body ? [body] : ['male', 'female']).flatMap(b =>
      all(D)
        .filter(e => !arg.length || arg.includes(e[0]))
        .map(e => [b, e]),
    ),
    found = [];
  if (quick) {
    // Poses that differ from each other among all movements, instead of all poses of each.
    const w = new Watcher('male', { blind: true }),
      kept = [],
      of = new Map();
    for (const [b, e] of jobs)
      if (b === jobs[0][0])
        for (const { k, P } of w.moments(e))
          if (kept.every(Q => apart(P, Q, QUICK))) {
            kept.push(P);
            of.set(`${e}`, [...(of.get(`${e}`) || []), k]);
          }
    jobs.splice(0, jobs.length, ...jobs.filter(([, e]) => of.has(`${e}`)).map(([b, e]) => [b, e, of.get(`${e}`)]));
    console.log(`${kept.length} poses that differ, from ${jobs.length} movements and bodies`);
  }
  let next = 0,
    done = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(jobs.length, 8, availableParallelism()) },
      () =>
        new Promise((res, rej) => {
          const w = new Worker(fileURLToPath(import.meta.url), { workerData: { holes: true } });
          const go = () => {
            if (next < jobs.length) return w.postMessage(jobs[next++]);
            w.postMessage(null);
            res();
          };
          w.on('message', s => {
            found.push(...s);
            if (++done % 50 === 0) console.log(`${done} of ${jobs.length} movements looked at`);
            go();
          });
          w.on('error', rej);
          go();
        }),
    ),
  );
  for (const s of found) if (usual(s)) s.kind = 'usual';
  const pairs = new Map(),
    flat = id => id.replace(/_[lr]$/, '');
  for (const s of found) {
    const key = `${s.kind} ${flat(s.id)} ${flat(s.by)}`,
      p = pairs.get(key) || pairs.set(key, { key, worst: s, seen: new Set(), sum: 0 }).get(key);
    if (s.dots > p.worst.dots) p.worst = s;
    p.seen.add(`${s.ex} ${s.variant || ''}`);
    p.sum += s.dots;
  }
  const list = [...pairs.values()]
    .map(p => ({ key: p.key, movements: p.seen.size, sum: p.sum, worst: p.worst }))
    .sort((a, b) => Math.max(1, RANK.indexOf(a.worst.kind)) - Math.max(1, RANK.indexOf(b.worst.kind)) || b.sum - a.sum);
  mkdirSync(join(root, 'tests/out'), { recursive: true });
  writeFileSync(resolve(root, file), JSON.stringify({ px: PX, list, found }));
  for (const p of list.slice(0, top))
    console.log(
      `${p.key}: ${p.movements} movements, up to ${(p.worst.dots * PX * PX * 1e4).toFixed(1)} cm2 in ${p.worst.ex} ${p.worst.variant || ''} at ${p.worst.t} on ${p.worst.body}, from ${p.worst.yaw}, ${p.worst.pitch}`,
    );
}
