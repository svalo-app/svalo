// Settles muscles that stood off the body or left bone bare: node tools/settle.mjs [male female]   (after tools/cover.mjs, before npm run fibres; about a minute for each body)
// Shoulder: with the elbows raised a corner of the rear shoulder stood up like a spike, because neighbouring points followed the arm at very different rates. Each point of the rear and the side head now follows it by as much as stretches the muscle least, tried in poses taken from all movements.
// Ribs: the upper tips of the serratus followed the shoulder blade instead of the ribs they are fixed to, so a shrug lifted them over the collarbone.
// Hip: the buttock muscle ended behind the hip bone. On a real body it goes on over it, into the tendon sheet that we leave out (iliotibial tract). Its front edge is drawn forward along that sheet.
// The number of points and triangles stays the same.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel, joints, blend } from '../src/model.js';
import { Skeleton, solve } from '../src/solver.js';
import { pick } from '../src/exercises.js';
import { frame, frames } from '../src/timing.js';
import { depth as inside } from '../src/neighbours.js';
import { clamp, cross, sub, unit } from '../src/math.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  read = f => JSON.parse(readFileSync(join(root, f), 'utf8')),
  D = read('data/exercises.json'),
  DONE = ' Rear shoulder, upper serratus and front edge of the buttock muscle settled.';
D.timing = read('data/timing.json');
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  add = (w, j, s) => s > 1e-4 && w.set(j, (w.get(j) || 0) + s),
  ease = x => {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  },
  other = n => n.replace(/_[lr]$/, e => (e === '_l' ? '_r' : '_l')),
  right = n => n.replace(/_l$/, '_r'),
  kin = id => id.replace(/_[lr]$/, '');
/** Up to four joints and their weights in bytes that add up to 255. */
const pack = shares => {
  const l = [...shares].sort((a, b) => b[1] - a[1]).slice(0, 4),
    sum = l.reduce((s, x) => s + x[1], 0),
    out = l.map(([j, w]) => [j, Math.round((w / sum) * 255)]);
  out[0][1] += 255 - out.reduce((s, x) => s + x[1], 0);
  return out;
};
const write = (view, o, list) => {
  for (let k = 0; k < 4; k++) {
    view.setUint8(o + 12 + k, (list[k] || list[0])[0]);
    view.setUint8(o + 16 + k, list[k] ? list[k][1] : 0);
  }
};
class Body {
  constructor(name) {
    this.file = join(root, `assets/body-${name}.bin`);
    const b = (this.b = readFileSync(this.file)),
      m = (this.m = readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
    this.base = 8 + b.readUInt32LE(4);
    this.view = new DataView(b.buffer, b.byteOffset, b.length);
    this.own = new Map([...m.structures.map(s => [s.cell, s.id]), ...m.patches.map(p => [p.cell, p.covering])]);
    this.patch = new Set(m.patches.map(p => p.cell));
    this.joint = n => m.joints.findIndex(j => j.name === n);
  }
  at(o) {
    return [0, 2, 4].map(k => this.view.getInt16(o + k, true) * this.m.scale);
  }
  put(o, x) {
    x.forEach((c, k) => this.view.setInt16(o + 2 * k, Math.round(c / this.m.scale), true));
  }
  cell(o) {
    return this.view.getUint16(o + 6, true);
  }
  shares(o) {
    const w = new Map();
    for (let k = 0; k < 4; k++) add(w, this.view.getUint8(o + 12 + k), this.view.getUint8(o + 16 + k) / 255);
    return w;
  }
  /** The same joint, or mix of joints, on the other side. */
  swap(j) {
    const { joints: J } = this.m;
    return j < J.length ? this.joint(other(J[j].name)) : J.length + ((j - J.length) ^ 1);
  }
  /** Points of the structures that fit: n part, i number in it, o place in the file, id, x where it rests, w what it follows. */
  points(test, lod) {
    return this.m.parts.flatMap((p, n) => {
      const out = [];
      if (!lod || p.lod === lod)
        for (let i = 0; i < p.vertices; i++) {
          const o = this.base + p.v[0] + i * 20,
            id = this.own.get(this.cell(o)) || '';
          if (test.test(id)) out.push({ n, i, o, id, x: this.at(o), w: this.shares(o) });
        }
      return out;
    });
  }
  /** Which way the surface faces at a point. */
  facing(o) {
    const [f, g] = [this.view.getInt8(o + 8) / 127, this.view.getInt8(o + 9) / 127],
      z = 1 - Math.abs(f) - Math.abs(g),
      t = Math.max(-z, 0);
    return unit([f - Math.sign(f) * t, g - Math.sign(g) * t, z]);
  }
  face(o, n) {
    const l = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]);
    let [a, c] = [n[0] / l, n[1] / l];
    if (n[2] < 0) [a, c] = [(1 - Math.abs(c)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (c < 0 ? -1 : 1)];
    this.view.setInt8(o + 8, Math.round(a * 127));
    this.view.setInt8(o + 9, Math.round(c * 127));
  }
  save() {
    const h = JSON.parse(this.b.subarray(8, this.base));
    // the latissimus lies over the lower end of the rhomboids since tools/cover.mjs drew it further up: a window opens in it too
    for (const p of h.patches) {
      const r = `rhomboids_${p.covering.slice(-1)}`;
      if (/^latissimus/.test(p.covering) && !p.also?.includes(r)) (p.also ||= []).push(r);
    }
    h.changed = (h.changed || '') + DONE;
    let text = Buffer.from(JSON.stringify(h));
    text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
    const head = Buffer.alloc(8);
    this.b.copy(head, 0, 0, 4);
    head.writeUInt32LE(text.length, 4);
    writeFileSync(this.file, Buffer.concat([head, text, this.b.subarray(this.base)]));
  }
}

const MOVE = /^deltoid_(posterior|lateral)/,
  BACK = /^(latissimus|teres|infraspinatus)/,
  SHARE = { upper_arm_r: 1, upper_arm_ease1_r: 1 / 3, upper_arm_ease2_r: 2 / 3 },
  POSES = 40,
  TRIES = 25, // how finely the share of the arm is tried
  SEAM = 0.5, // how much the seams between the heads count, beside the edges of the triangles
  FACES = 0.4, // the same for points close to each other, so that the inner and the outer face move together
  SINK = 0.3, // for each centimetre, squared, that a point goes into the back
  DEEPER = 0.4, // the same where it would go in deeper than it did before, in any pose, however rare
  KEEP = 0.2;
/** The positions of the shoulder that differ most from each other, out of all movements, each with the share of movements that are close to it. */
function shoulders(sk) {
  const I = sk.index.get('upper_arm_r'),
    B = sk.index.get('scapula_r'),
    all = D.exercises.flatMap(e => {
      const ex = pick(D, e.id),
        F = frames(ex);
      return [0, 0.15, 0.3, 0.5, 0.75].map(u => {
        const f = frame(ex, Math.min(F - 1, Math.floor(u * F))),
          p = solve(sk, ex, f.t, f.x);
        return { p, arm: p.q[I], blade: p.q[B] };
      });
    }),
    angle = (a, b) => Math.acos(Math.min(1, Math.abs(a.reduce((s, x, k) => s + x * b[k], 0)))),
    apart = (a, b) => 2 * angle(a.arm, b.arm) + angle(a.blade, b.blade),
    first = all[D.exercises.findIndex(e => e.id === 'back-squat') * 5 + 2], // a bar behind the neck presses the rear shoulder deepest into the back
    out = [first],
    d = all.map(a => apart(a, first)),
    near = all.map(() => 0);
  while (out.length < POSES) {
    const k = d.indexOf(Math.max(...d));
    out.push(all[k]);
    all.forEach((a, i) => {
      const x = apart(a, all[k]);
      if (x < d[i]) {
        d[i] = x;
        near[i] = out.length - 1;
      }
    });
  }
  return out.map((o, k) => ({
    world: sk.world(o.p.q, o.p.root),
    often: near.filter(x => x === k).length / all.length + 0.3 / POSES,
  }));
}
/** A point that follows the arm by g (0 to 1), through the joints that take a third and two thirds of its turn. */
function shared(w, g) {
  const out = new Map(),
    still = [...w].filter(([j]) => SHARE[j] === undefined),
    rest = still.reduce((a, [, s]) => a + s, 0),
    hat = c => clamp(1 - Math.abs(g * 3 - c), 0, 1);
  if (rest) for (const [j, s] of still) add(out, j, (s / rest) * hat(0));
  else add(out, 'scapula_r', hat(0));
  add(out, 'upper_arm_ease1_r', hat(1));
  add(out, 'upper_arm_ease2_r', hat(2));
  add(out, 'upper_arm_r', hat(3));
  return out;
}
const follows = w => [...w].reduce((a, [j, s]) => a + s * (SHARE[j] || 0), 0);
function shoulder(body) {
  const { m, view } = body,
    sk = new Skeleton(m),
    S = sk.p('upper_arm_r'),
    named = v => new Map([...v.w].map(([j, s]) => [m.joints[j]?.name || j, s])),
    index = w => [...w].map(([j, s]) => [typeof j === 'number' ? j : body.joint(j), s]),
    P = shoulders(sk),
    J = P.map(p => joints(m, p.world)),
    one = new DataView(new ArrayBuffer(20)),
    T = new Float64Array(12),
    carry = (Q, from, o, x) => {
      blend(Q, from, o, T);
      return [0, 4, 8].map(k => T[k] * x[0] + T[k + 1] * x[1] + T[k + 2] * x[2] + T[k + 3]);
    };
  // points of a muscle at the same place count as one
  const one_ = new Map(),
    of = new Map();
  for (const v of body.points(/_r$/, 'full')) {
    if (m.parts[v.n].layer === 'bones' || /^trapezius/.test(v.id) || far(v.x, S) > 0.3) continue;
    const key = kin(v.id) + v.x.join();
    if (!one_.has(key)) one_.set(key, { ...v, k: kin(v.id), at: one_.size, w: named(v) });
    const l = one_.get(key);
    l.free ||= MOVE.test(v.id) && !body.patch.has(body.cell(v.o)) && ![...l.w.keys()].some(j => /^(forearm|radius)/.test(j));
    of.set(`${v.n}:${v.i}`, l.at);
  }
  const L = [...one_.values()],
    F = L.filter(v => v.free),
    still = J.map(Q => L.map(v => carry(Q, view, v.o, v.x))),
    X = L.map(v => (v.free ? (v.g = follows(v.w)) : null));
  for (const v of F)
    v.tries = J.map(Q =>
      Array.from({ length: TRIES }, (_, a) => {
        write(one, 0, pack(index(shared(v.w, a / (TRIES - 1)))));
        return carry(Q, one, 0, v.x);
      }),
    );
  const where = (v, g, c) => {
    if (!v.free) return still[c][v.at];
    const u = clamp(g, 0, 0.99999) * (TRIES - 1),
      i = Math.floor(u),
      [A, B] = [v.tries[c][i], v.tries[c][i + 1]];
    return A.map((a, k) => a + (B[k] - a) * (u - i));
  };
  // what should keep its length: edges of triangles, seams to other heads, the way through to the other face
  const links = new Map(),
    link = (a, b, w) => {
      const k = Math.min(a, b) * 1e6 + Math.max(a, b);
      if (a !== b && (L[a].free || L[b].free) && !links.has(k)) links.set(k, [a, b, w]);
    },
    back = {};
  m.parts.forEach((p, n) => {
    if (p.lod !== 'full' || p.layer === 'bones') return;
    for (let t = 0; t < p.ibuf.length; t += 3) {
      const c = [0, 1, 2].map(k => of.get(`${n}:${p.ibuf[t + k]}`));
      for (let k = 0; k < 3; k++) if (c[k] !== undefined && c[(k + 1) % 3] !== undefined) link(c[k], c[(k + 1) % 3], 1);
      if (c.every(k => k !== undefined) && BACK.test(L[c[0]].k)) (back[L[c[0]].k] ||= []).push(c);
    }
  });
  for (const v of F) {
    const close = (r, count, f) =>
      L.filter(q => q !== v && f(q) && far(q.x, v.x) < r)
        .sort((a, b) => far(a.x, v.x) - far(b.x, v.x))
        .slice(0, count);
    for (const q of close(0.007, 3, q => q.k !== v.k && /^deltoid/.test(q.k))) link(v.at, q.at, SEAM);
    for (const q of close(0.014, 8, q => q.k === v.k)) link(v.at, q.at, FACES);
  }
  const near = L.map(() => []);
  for (const [a, b, w] of links.values()) {
    const l = far(L[a].x, L[b].x);
    near[a].push([b, w, l]);
    near[b].push([a, w, l]);
  }
  const TO = J.map(() => null),
    deep = places =>
      Object.values(back).map(t => {
        const on = [...new Set(t.flat())],
          box = [Math.min, Math.max].map(f => [0, 1, 2].map(a => on.reduce((x, i) => f(x, places[i][a]), places[on[0]][a])));
        return q => inside(q, places, t, box);
      }),
    most = (l, q) => Math.max(0, ...l.map(f => f(q))),
    resting = deep(L.map(v => v.x));
  for (const v of F) v.rest = Math.max(0.002, most(resting, v.x));
  for (const v of F) v.sunk = [];
  J.forEach((_, c) => {
    const l = (TO[c] = deep(still[c]));
    for (const v of F) v.sunk[c] = Array.from({ length: 7 }, (_, a) => Math.max(0, most(l, where(v, a / 6, c)) - v.rest) * 100);
  });
  for (const v of F)
    v.was = v.sunk.map(l => {
      const u = clamp(v.g, 0, 0.99999) * 6,
        i = Math.floor(u);
      return l[i] + (l[i + 1] - l[i]) * (u - i);
    });
  const cost = (v, g) => {
    let s = KEEP * (g - v.g) ** 2;
    for (let c = 0; c < P.length; c++) {
      const p = where(v, g, c),
        u = clamp(g, 0, 0.99999) * 6,
        i = Math.floor(u),
        sink = v.sunk[c][i] + (v.sunk[c][i + 1] - v.sunk[c][i]) * (u - i);
      let e = 0,
        sum = 0;
      for (const [j, w, l] of near[v.at]) {
        e += w * Math.min(4, ((far(p, where(L[j], X[j], c)) - l) / Math.max(l, 0.004)) ** 2);
        sum += w;
      }
      s += P[c].often * (e / Math.max(sum, 1) + SINK * sink ** 2) + DEEPER * Math.max(0, sink - Math.max(v.was[c], 0.5)) ** 2;
    }
    return s;
  };
  const all = () => F.reduce((a, v) => a + cost(v, X[v.at]), 0) / F.length,
    before = all();
  for (let round = 0, step = 0.12; round < 60 && step > 0.008; round++) {
    let moved = 0;
    for (const v of F) {
      const g = X[v.at];
      let best = cost(v, g);
      for (const h of [clamp(g - step, 0, 1), clamp(g + step, 0, 1)]) {
        const c = cost(v, h);
        if (c < best) {
          best = c;
          X[v.at] = h;
        }
      }
      if (X[v.at] !== g) moved++;
    }
    if (moved < F.length * 0.08) step /= 2;
  }
  // both sides and both models take the mean change round their place
  let done = 0;
  for (const v of body.points(/^deltoid/)) {
    const left = v.id.endsWith('_l'),
      x = [-Math.abs(v.x[0]), v.x[1], v.x[2]],
      w = new Map([...named(v)].map(([j, s]) => [typeof j === 'number' ? j : right(j), s]));
    if ([...w.keys()].some(j => /^(forearm|radius)/.test(j))) continue;
    let sum = 0,
      change = 0;
    for (const f of F) {
      const d = far(f.x, x);
      if (f.k !== kin(v.id) || d > 0.012) continue;
      const k = Math.exp(-((d / 0.004) ** 2) / 2);
      sum += k;
      change += k * (X[f.at] - f.g);
    }
    if (!sum || Math.abs(change / sum) < 0.008) continue;
    // the mean can press a single point deeper into the back than it was: that one goes only a part of the way
    const old = follows(w),
      at = part => pack(index(shared(w, clamp(old + (change / sum) * part, 0, 1)))),
      rest = most(resting, x),
      sunk = part => {
        write(one, 0, at(part));
        return J.map((Q, c) => most(TO[c], carry(Q, one, 0, x)) - rest);
      },
      was = sunk(0),
      part = [1, 0.75, 0.5, 0.25].find(a => sunk(a).every((d, c) => d < Math.max(was[c], 0.0075) + 0.0002));
    if (!part) continue;
    write(
      view,
      v.o,
      at(part).map(([j, s]) => [left ? body.swap(j) : j, s]),
    );
    done++;
  }
  return `${done} points of the shoulder (uneven by ${before.toFixed(3)} before, ${all().toFixed(3)} now)`;
}

const LIFT = 0.15; // so much of the lift of the blade the front tips of the serratus still follow
function ribs(body) {
  const { m, view } = body,
    corner = m.joints.find(j => j.name === 'blade_angle_r').pos,
    size = -corner[0] / 0.092,
    cage = body.points(/^ribs_r$/, 'full').filter(v => v.x[1] > corner[1]),
    blade = j => /^(scapula|blade|clavicle|girdle)/.test(m.joints[j]?.name);
  let done = 0;
  for (const v of body.points(/^serratus_anterior/)) {
    const left = v.id.endsWith('_l'),
      x = [-Math.abs(v.x[0]), v.x[1], v.x[2]],
      front = ease(((x[2] - corner[2]) / size - 0.03) / 0.045),
      high = ease(((x[1] - corner[1]) / size - 0.05) / 0.04),
      old = [...v.w].reduce((a, [j, s]) => a + (blade(j) ? s : 0), 0),
      now = old - Math.max(0, old - 1 + front * (1 - LIFT)) * high;
    if (old - now < 0.01) continue;
    const rib = cage.reduce((a, r) => (far(r.x, x) < far(a.x, x) ? r : a)),
      w = new Map();
    for (const [j, s] of v.w) add(w, j, blade(j) ? (s * now) / old : s);
    for (const [j, s] of rib.w) add(w, left ? body.swap(j) : j, s * (old - now));
    write(view, v.o, pack(w));
    done++;
  }
  return `${done} at the ribs`;
}

// Hip: maps round an upright line through the joint. Across the angle (0 = straight out, minus = to the back), up the height. Each holds the distance from that line.
const W = 110,
  H = 120,
  FIRST = -2,
  TURN = 0.034,
  ROUNDS = 16,
  STAYS = -1.75; // from here to the back nothing moves: otherwise the inner edge comes along and the tailbone shows between the buttocks
// how far forward the edge should lie, by the height over the joint in metres: over the hip bone and onto the muscles in front of it
const WANT = [
  [0.06, -0.57],
  [0.045, -0.37],
  [0.02, -0.03],
  [-0.005, 0.28],
  [-0.03, 0.38],
  [-0.05, 0.35],
  [-0.065, 0.18],
  [-0.08, -0.2],
  [-0.1, -0.44],
];
function hip(body) {
  const { b, m } = body,
    O = m.joints.find(j => j.name === 'thigh_r').pos,
    size = O[1] / 0.811,
    STEP = 0.002 * size,
    low = O[1] - 0.12 * size,
    GLUTE = /^gluteus_maximus/,
    round = x => {
      const out = Math.abs(x[0]) + O[0],
        z = x[2] - O[2];
      return [Math.atan2(z, out), x[1], Math.hypot(out, z)];
    },
    row = y => Math.round((y - low) / STEP);
  /** Farthest out that these structures reach. */
  const map = test => {
    const M = new Float32Array(W * H);
    m.parts.forEach(p => {
      if (p.lod !== 'full') return;
      const start = body.base + p.v[0];
      for (let t = 0; t < p.ibuf.length; t += 3) {
        if (!test.test(body.own.get(body.cell(start + p.ibuf[t] * 20)) || '')) continue;
        const q = [0, 1, 2].map(k => round(body.at(start + p.ibuf[t + k] * 20)));
        if (Math.max(...q.map(a => a[0])) - Math.min(...q.map(a => a[0])) > 1) continue; // it goes round the back of the line
        for (let a = 0; a <= 8; a++)
          for (let c = 0; c <= 8 - a; c++) {
            const [T, y, r] = [0, 1, 2].map(k => (q[0][k] * a + q[1][k] * c + q[2][k] * (8 - a - c)) / 8),
              X = Math.round((T - FIRST) / TURN),
              Y = row(y);
            if (X >= 0 && X < W && Y >= 0 && Y < H) M[Y * W + X] = Math.max(M[Y * W + X], r);
          }
      }
    });
    return M;
  };
  const soft = (M, times) => {
      for (let n = 0; n < times; n++)
        M = M.map((_, at) => {
          const x = at % W;
          let s = 0,
            c = 0;
          for (let j = -2; j <= 2; j++)
            for (let i = -1; i <= 1; i++) {
              const q = x + i >= 0 && x + i < W && M[at + j * W + i];
              if (q) {
                s += q;
                c++;
              }
            }
          return c ? s / c : 0;
        });
      return M;
    },
    look = (M, T, y) => M[clamp(row(y), 0, H - 1) * W + clamp(Math.round((T - FIRST) / TURN), 0, W - 1)],
    even = l => l.map((e, i) => (l[Math.max(0, i - 1)] + e + l[Math.min(H - 1, i + 1)]) / 3);
  const own = map(/^gluteus_maximus_r/),
    sheet = soft(map(/^iliotibial_tract_r/), 2),
    under = soft(map(/^(femur|gluteus_med|gluteus_min|vastus|tensor)\w*_r/), 1),
    want = y => {
      const d = (y - O[1]) / size,
        i = WANT.findIndex(w => w[0] <= d);
      if (i < 1) return -9;
      const [[h, e], [l, f]] = [WANT[i - 1], WANT[i]];
      return f + ((e - f) * (d - l)) / (h - l);
    };
  let edge = Array.from({ length: H }, (_, y) => {
    let x = W - 1;
    while (x > 0 && !own[y * W + x]) x--;
    return FIRST + x * TURN;
  });
  for (let k = 0; k < 6; k++) edge = even(edge);
  let go = edge.map((e, y) => Math.max(0, want(low + y * STEP) - e));
  for (let k = 0; k < 6; k++) go = even(go);
  const tendon = body.points(/^iliotibial_tract_r/, 'full');
  let done = 0;
  for (const p of m.parts) {
    const start = body.base + p.v[0],
      glute = i => GLUTE.test(body.own.get(body.cell(start + i * 20)) || ''),
      faces = [];
    for (let t = 0; t < p.ibuf.length; t += 3) if (glute(p.ibuf[t])) faces.push([0, 1, 2].map(k => p.ibuf[t + k]));
    const normals = () => {
        const N = new Map();
        for (const f of faces) {
          const [A, B, C] = f.map(i => body.at(start + i * 20)),
            n = cross(sub(B, A), sub(C, A));
          for (const i of f)
            N.set(
              i,
              (N.get(i) || [0, 0, 0]).map((c, k) => c + n[k]),
            );
        }
        return N;
      },
      before = normals(),
      moved = new Map();
    for (const i of before.keys()) {
      const o = start + i * 20,
        x = body.at(o),
        s = Math.sign(x[0]),
        [t, y, r] = round(x),
        g = go[row(y)];
      if (!(g >= 0.02)) continue;
      const d = Math.max(0, edge[row(y)] - t) / Math.min(3 * g, edge[row(y)] - STAYS);
      if (d >= 1) continue;
      const f = (1 - d) ** 2,
        T = t + g * f,
        n = body.facing(o),
        out = n[0] * s * Math.cos(t) + n[2] * Math.sin(t) > 0,
        k = ease(f * 2.2),
        skin = look(own, t, y) || r,
        bone = look(under, T, y);
      let R = Math.max(look(sheet, T, y) || skin, bone && bone + 0.0025 * size);
      if (!out) R -= Math.max(0.002 * size, (skin - r) * (1 - f));
      R = r + (R - r) * k;
      moved.set(i, { o, s, k, out, x: [s * (Math.cos(T) * R - O[0]), y, O[2] + Math.sin(T) * R] });
    }
    // evens out what was drawn forward, without shrinking it: one round towards the mean of the neighbours, the next one away from it. Points at one place count as one
    const key = i => body.at(start + i * 20).join(),
      place = new Map(),
      share = new Map(),
      near = new Map();
    for (const i of before.keys()) {
      place.set(key(i), moved.get(i)?.x || body.at(start + i * 20));
      if (moved.has(i)) share.set(key(i), moved.get(i).k);
    }
    for (const f of faces) {
      const K = f.map(key);
      for (const a of K) near.set(a, new Set([...(near.get(a) || []), ...K.filter(c => c !== a)]));
    }
    for (let n = 0; n < ROUNDS; n++) {
      const next = [...share].map(([k, s]) => {
        const l = [...near.get(k)].map(c => place.get(c)),
          g = (n % 2 ? -0.48 : 0.5) * s;
        return [k, place.get(k).map((c, a) => c + (l.reduce((e, x) => e + x[a], 0) / l.length - c) * g)];
      });
      for (const [k, x] of next) place.set(k, x);
    }
    for (const [i, v] of moved) v.x = place.get(key(i));
    for (const { o, s, k, out, x } of moved.values()) {
      const q = [-Math.abs(x[0]), x[1], x[2]],
        close = tendon
          .map(v => [far(v.x, q), v])
          .sort((a, c) => a[0] - c[0])
          .slice(0, 5),
        sum = close.reduce((a, [d]) => a + 1 / (d + 0.003), 0),
        w = new Map();
      for (const [j, g] of body.shares(o)) add(w, j, g * (1 - k));
      for (const [d, v] of close) for (const [j, g] of v.w) add(w, s < 0 ? j : body.swap(j), (g * k) / (d + 0.003) / sum);
      body.put(o, x);
      write(body.view, o, pack(w));
      if (out) b[o + 10] += Math.round(k * Math.max(0, Math.max(...close.map(([, v]) => b[v.o + 10])) - b[o + 10])); // it was darkened for lying under the sheet
      done++;
    }
    const after = normals();
    for (const [i, { o }] of moved) {
      const n = body.facing(o),
        [A, B] = [unit(before.get(i)), unit(after.get(i))];
      body.face(o, unit(n.map((c, k) => c + B[k] - A[k])));
    }
  }
  return `${done} at the hip`;
}

for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['male', 'female']) {
  const body = new Body(name);
  if (body.m.changed?.includes(DONE)) {
    console.log(name, 'was done already');
    continue;
  }
  const said = [shoulder(body), ribs(body), hip(body)].join(', ');
  body.save();
  console.log(name, said);
}
