// Decides again how much the muscles round the elbow and the rear shoulder follow each bone: node tools/bends.mjs   (after tools/mend.mjs, before tools/even.mjs and npm run fibres; a body that was done already is left alone)
// Elbow: in the source model neighbouring muscles follow the forearm at different rates, so in a deep bend they tore apart and bone showed. Now the same place moves the same way, whichever muscle it belongs to.
// Armpit: with a raised arm the rear shoulder sank into the muscles of the back. Its points follow the arm a little more or less, found by trying in 48 poses taken from all movements. The triceps stays as it is: it has joints of its own near the armpit, and changing it tore it into spikes with the arm raised.
// Only the shares change. Points, triangles and the resting body stay as they are, so drawing costs the same. Takes one to three minutes.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel, joints, blend } from '../src/model.js';
import { Skeleton, solve } from '../src/solver.js';
import { pick } from '../src/exercises.js';
import { frame, frames } from '../src/timing.js';
import { depth as inside } from '../src/neighbours.js';
import { sub, dot, unit, cross, len, clamp } from '../src/math.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  D = JSON.parse(readFileSync(join(root, 'data/exercises.json'), 'utf8')),
  DONE = ' Shares at the elbow and the armpit evened out.';
D.timing = JSON.parse(readFileSync(join(root, 'data/timing.json'), 'utf8'));
const step = x => {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  },
  soft = x => (clamp(x, 0, 1) + step(x)) / 2,
  mix = (a, b, t) => a + (b - a) * clamp(t, 0, 1);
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
const shares = (view, o) => {
  const w = new Map();
  for (let k = 0; k < 4; k++) {
    const g = view.getUint8(o + 16 + k),
      j = view.getUint8(o + 12 + k);
    if (g) w.set(j, (w.get(j) || 0) + g / 255);
  }
  return w;
};
const place = (view, o, scale) => [0, 2, 4].map(k => view.getInt16(o + k, true) * scale),
  right = x => [-Math.abs(x[0]), x[1], x[2]];

function elbow(m, view, starts) {
  const at = n => m.joints.findIndex(j => j.name === n),
    E = m.joints[at('forearm_r')].pos,
    axis = unit(m.joints[at('forearm_r')].dof.flexion),
    v = sub(m.joints[at('hand_r')].pos, E),
    along = unit(v.map((x, k) => x - axis[k] * dot(v, axis))),
    crook = cross(axis, along);
  const bend = n => (n.startsWith('forearm_ease1') ? 0.5 : /^(forearm|radius)/.test(n) ? 1 : 0);
  let done = 0;
  m.parts.forEach((p, n) => {
    if (p.layer === 'bones') return;
    for (let i = 0; i < p.vertices; i++) {
      const o = starts[n] + i * 20,
        x = place(view, o, m.scale),
        side = x[0] < 0 ? '_r' : '_l',
        d = sub(right(x), E).map(c => c * 100);
      if (len(d) > 17) continue; // centimetres from here on
      const old = [...shares(view, o)].map(([j, w]) => [m.joints[j].name, w]);
      if (!old.every(([j]) => /^(upper_arm|forearm|radius)/.test(j))) continue;
      // round the hinge: 90 degrees is down the forearm, -90 up the arm, 0 straight into the crook. The bend is spread evenly over that half, wider close to the hinge, so nothing folds over itself.
      const s = dot(d, along),
        q = dot(d, crook),
        r = Math.hypot(s, q),
        out = dot(d, axis),
        turn = (Math.atan2(s, q) * 180) / Math.PI,
        half = mix(80, 46, (r - 3) / 7),
        want = turn > 90 || turn < -90 ? (s > 0 ? 1 : 0) : soft((turn - 5 + half) / (2 * half));
      const outer = step((out + 1) / 3),
        low = mix(-1.5, 0, outer),
        high = mix(1, 2, outer),
        k = (1 - step((r - 10) / 4)) * step((q - low) / (high - low)); // behind the hinge the old shares stay: they keep the tip of the elbow covered
      const was = old.reduce((a, [j, w]) => a + w * bend(j), 0),
        F = was + (want - was) * k;
      if (Math.abs(F - was) < 0.004) continue;
      const now = new Map(),
        add = (j, w) => w > 0 && now.set(at(j), (now.get(at(j)) || 0) + w),
        arm = old.filter(([j]) => !bend(j)),
        up = arm.reduce((a, [, w]) => a + w, 0),
        stay = Math.max(0, 1 - 2 * F),
        go = Math.max(0, 2 * F - 1);
      if (up) for (const [j, w] of arm) add(j, (stay * w) / up);
      else add('upper_arm' + side, stay);
      add('forearm_ease1' + side, 1 - stay - go);
      const twist = old.filter(([j]) => j.startsWith('radius')),
        all = twist.reduce((a, [, w]) => a + w, 0),
        fit = all > go ? go / all : 1;
      for (const [j, w] of twist) add(j, w * fit);
      add('forearm' + side, go - all * fit);
      write(view, o, pack(now));
      done++;
    }
  });
  return done;
}

const MOVE = /^deltoid/,
  BACK = /^(latissimus|teres|infraspinatus|trapezius)/,
  SHARE = { upper_arm_r: 1, upper_arm_ease1_r: 1 / 3, upper_arm_ease2_r: 2 / 3 },
  REACH = 0.17,
  STEP = 0.07,
  MOST = 0.15,
  KEEP = { deltoid: 0.002, triceps: 0.005 },
  SMOOTH = 0.4,
  EVEN = 0.008,
  kin = id => id.split('_')[0];
/** The positions of the shoulder that differ most from each other, out of all movements, each with the share of movements that are close to it. */
function shoulders(sk, count) {
  const I = sk.index.get('upper_arm_r'),
    B = sk.index.get('scapula_r'),
    all = D.exercises.flatMap(e => {
      const ex = pick(D, e.id),
        F = frames(ex);
      return [0, 0.25, 0.5].map(u => {
        const f = frame(ex, Math.min(F - 1, Math.floor(u * F))),
          p = solve(sk, ex, f.t, f.x);
        return { world: sk.world(p.q, p.root), arm: p.q[I], blade: p.q[B] };
      });
    });
  const angle = (a, b) => Math.acos(Math.min(1, Math.abs(a.reduce((s, x, k) => s + x * b[k], 0)))),
    far = (a, b) => 2 * angle(a.arm, b.arm) + angle(a.blade, b.blade),
    out = [all[0]],
    d = all.map(a => far(a, all[0])),
    near = all.map(() => 0);
  while (out.length < count) {
    const k = d.indexOf(Math.max(...d));
    out.push(all[k]);
    all.forEach((a, i) => {
      const x = far(a, all[k]);
      if (x < d[i]) {
        d[i] = x;
        near[i] = out.length - 1;
      }
    });
  }
  out.forEach((o, k) => {
    o.often = near.filter(x => x === k).length / all.length;
  });
  return out;
}
function armpit(m, view, starts) {
  const sk = new Skeleton(m),
    S = sk.p('upper_arm_r'),
    at = n => m.joints.findIndex(j => j.name === n),
    own = new Map(m.structures.map(s => [s.cell, s.id]));
  m.patches.forEach(p => own.set(p.cell, p.covering));
  const part = m.parts.findIndex(p => p.lod === 'full' && p.layer === 'muscles'),
    I = m.parts[part].ibuf,
    V = [],
    of = new Map(),
    T = {},
    follow = w => [...w].reduce((a, [j, s]) => a + s * (SHARE[m.joints[j].name] || 0), 0),
    free = w => [...w.keys()].every(j => !/^(forearm|radius)/.test(m.joints[j].name));
  for (let i = 0; i < m.parts[part].vertices; i++) {
    const o = starts[part] + i * 20,
      id = own.get(view.getUint16(o + 6, true)) || '',
      x = place(view, o, m.scale);
    if (!id.endsWith('_r') || len(sub(x, S)) > 0.3 || !(MOVE.test(id) || BACK.test(id))) continue;
    const w = shares(view, o);
    of.set(i, V.length);
    V.push({ x, id: id.slice(0, -2), w, g: follow(w), move: MOVE.test(id) && free(w) && len(sub(x, S)) < REACH });
  }
  for (let t = 0; t < I.length; t += 3) {
    const c = [of.get(I[t]), of.get(I[t + 1]), of.get(I[t + 2])];
    if (c.every(k => k !== undefined) && BACK.test(V[c[0]].id)) (T[V[c[0]].id] ||= []).push(c);
  }
  /** The same point, following the arm by g (0 to 1), through the joints that take a third and two thirds of its turn. */
  const shared = (w, g) => {
    const out = new Map(),
      add = (j, s) => s > 1e-4 && out.set(j, (out.get(j) || 0) + s),
      k = g * 3,
      still = [...w].filter(([j]) => SHARE[m.joints[j].name] === undefined),
      rest = still.reduce((a, [, s]) => a + s, 0),
      hat = c => clamp(1 - Math.abs(k - c), 0, 1);
    if (rest) for (const [j, s] of still) add(j, (s / rest) * hat(0));
    else add(at('scapula_r'), hat(0));
    add(at('upper_arm_ease1_r'), hat(1));
    add(at('upper_arm_ease2_r'), hat(2));
    add(at('upper_arm_r'), hat(3));
    return out;
  };
  const one = new DataView(new ArrayBuffer(20)),
    M = new Float64Array(12),
    put = (J, x, w) => {
      write(one, 0, pack(w));
      blend(J, one, 0, M);
      return [0, 4, 8].map(k => M[k] * x[0] + M[k + 1] * x[1] + M[k + 2] * x[2] + M[k + 3]);
    };
  const back = P =>
      Object.values(T).map(t => {
        const box = [
          [1e9, 1e9, 1e9],
          [-1e9, -1e9, -1e9],
        ];
        for (const i of new Set(t.flat()))
          for (let a = 0; a < 3; a++) {
            box[0][a] = Math.min(box[0][a], P[i][a]);
            box[1][a] = Math.max(box[1][a], P[i][a]);
          }
        return q => inside(q, P, t, box);
      }),
    deepest = (q, B) => Math.max(0, ...B.map(f => f(q)));
  const move = V.map((_, k) => k).filter(k => V[k].move),
    steps = Array.from({ length: 11 }, (_, k) => (k - 5) * STEP),
    resting = back(V.map(v => v.x)),
    rest = move.map(k => deepest(V[k].x, resting)),
    cost = move.map(() => steps.map(() => 0)),
    poses = shoulders(sk, 48);
  for (const p of poses) {
    const J = joints(m, p.world),
      B = back(V.map(v => put(J, v.x, v.w)));
    move.forEach((k, n) =>
      steps.forEach((s, a) => {
        const q = put(J, V[k].x, s ? shared(V[k].w, clamp(V[k].g + s, 0, 1)) : V[k].w);
        cost[n][a] += (Math.max(0, deepest(q, B) - Math.max(0.002, rest[n])) * 100) ** 2 * (0.3 / poses.length + p.often);
      }),
    );
  }
  // points of the shoulder that lie close together count as one: what sinks the outer face also moves the inner face (for the triceps this tore its upper end, so there each point counts by itself)
  const close = move.map(k =>
      move.flatMap((j, n) => {
        const d = len(sub(V[k].x, V[j].x));
        return d < EVEN * 2.5 && kin(V[k].id) === kin(V[j].id) ? [[n, Math.exp(-((d / EVEN) ** 2) / 2)]] : [];
      }),
    ),
    alone = cost.map(c => c.slice());
  close.forEach((l, n) => {
    if (kin(V[move[n]].id) !== 'deltoid') return;
    const sum = l.reduce((a, [, w]) => a + w, 0);
    steps.forEach((_, a) => {
      cost[n][a] = l.reduce((t, [j, w]) => t + w * alone[j][a], 0) / sum;
    });
  });
  // each point takes the change that sinks it least, weighed against staying as it is and against what its neighbours within 12 mm do
  const near = move.map(k =>
      move.flatMap((j, n) => {
        const d = len(sub(V[k].x, V[j].x));
        return j !== k && d < 0.012 ? [[n, 1 - d / 0.013]] : [];
      }),
    ),
    X = move.map(() => 0),
    sunk = (c, x) => {
      const u = clamp(x / STEP + 5, 0, 9.999),
        i = Math.floor(u);
      return c[i] + (c[i + 1] - c[i]) * (u - i);
    };
  for (let round = 0; round < 400; round++)
    move.forEach((k, n) => {
      let sum = 0,
        mean = 0,
        best = Infinity,
        pickd = 0;
      for (const [j, w] of near[n]) {
        sum += w;
        mean += w * X[j];
      }
      if (sum) mean /= sum;
      const edge = Math.max(0.05, clamp((REACH - len(sub(V[k].x, S))) / 0.04, 0, 1));
      for (let x = -MOST; x <= MOST + 1e-9; x += 0.01) {
        const y = clamp(V[k].g + x, 0, 1) - V[k].g,
          e = sunk(cost[n], y) + (KEEP[kin(V[k].id)] * y * y) / edge + SMOOTH * (y - mean) ** 2;
        if (e < best) {
          best = e;
          pickd = y;
        }
      }
      X[n] = pickd;
    });
  const field = (x, id) => {
    let sum = 0,
      mean = 0;
    move.forEach((k, n) => {
      if (kin(V[k].id) !== kin(id)) return;
      const d = len(sub(x, V[k].x));
      if (d > EVEN * 3) return;
      const w = Math.exp(-((d / EVEN) ** 2) / 2);
      sum += w;
      mean += w * X[n];
    });
    return sum ? mean / sum : 0;
  };
  let done = 0; // the mean over a finger's width, so that the inner and the outer face of a muscle move together and never pass through each other
  m.parts.forEach((p, n) => {
    if (p.layer === 'bones') return;
    for (let i = 0; i < p.vertices; i++) {
      const o = starts[n] + i * 20,
        id = own.get(view.getUint16(o + 6, true)) || '',
        left = id.endsWith('_l'),
        flip = (j, a, b) => (left ? at(m.joints[j].name.replace(a, b)) : j);
      if (!MOVE.test(id)) continue;
      const w = new Map([...shares(view, o)].map(([j, s]) => [flip(j, /_l$/, '_r'), s])),
        change = free(w) ? field(right(place(view, o, m.scale)), id.slice(0, -2)) : 0;
      if (Math.abs(change) < 0.012) continue;
      write(
        view,
        o,
        pack(shared(w, clamp(follow(w) + change, 0, 1))).map(([j, s]) => [flip(j, /_r$/, '_l'), s]),
      );
      done++;
    }
  });
  return done;
}

for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['male', 'female']) {
  const file = join(root, `assets/body-${name}.bin`),
    b = readFileSync(file),
    m = readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)),
    base = 8 + b.readUInt32LE(4),
    starts = m.parts.map(p => base + p.v[0]),
    view = new DataView(b.buffer, b.byteOffset, b.length);
  if (m.changed?.includes(DONE)) {
    console.log(name, 'was done already');
    continue;
  }
  const a = elbow(m, view, starts),
    c = armpit(m, view, starts),
    h = JSON.parse(b.subarray(8, base));
  h.changed = (h.changed || '') + DONE;
  let text = Buffer.from(JSON.stringify(h));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
  const head = Buffer.alloc(8);
  b.copy(head, 0, 0, 4);
  head.writeUInt32LE(text.length, 4);
  writeFileSync(file, Buffer.concat([head, text, b.subarray(base)]));
  console.log(name, `${a} points at the elbow, ${c} at the armpit`);
}
