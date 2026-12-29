// Finds how near the camera may stand to every movement: node tools/frames.mjs [--list] writes data/frames.json, --list also prints the movements that go closer.
// Every movement is played on every body. The points that are outermost from any side at any moment are kept, usually about 40 of them; src/frame.js finds the camera from them while the figure is turned.
// Short form of a list, base64: origin x y z in mm (int16), step in 0.1 mm (uint16), then x y z of each point in steps (uint8). The first point is the pelvis at the start.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { root, bodies, json } from '../tests/common.mjs';
import { pick, all } from '../src/exercises.js';
import { skin } from '../src/model.js';
import { Player } from '../src/player.js';
import { fit, axes, PITCH } from '../src/frame.js';
import { qrot, add, mul, sub, cross, unit, len, dot, rad } from '../src/math.js';
const MOMENTS = 60,
  TINY = 0.004;
/** Muscles too small to see well on a whole body. */
const SMALL = [
  'biceps',
  'triceps',
  'forearm_flexors',
  'forearm_extensors',
  'shoulders_side',
  'shoulders_front',
  'shoulders_rear',
  'rotator_cuff',
  'neck',
];
const LEGS = ['hip_flexors', 'glutes', 'quads', 'hamstrings', 'adductors', 'calves', 'shins', 'hip_abductors', 'peroneals'],
  isLeg = n => /^(thigh|shin|foot|toes)/.test(n);
/** The outermost points of every bone's piece of the body. */
export function outer(model) {
  const lite = model.parts.find(q => q.lod === 'lite'),
    v = new DataView(lite.vbuf.buffer, lite.vbuf.byteOffset, lite.vbuf.byteLength),
    by = new Map(),
    ids = new Set();
  for (let i = 0; i < lite.vertices; i++) {
    let top = 0,
      most = 0;
    for (let k = 0; k < 4; k++) {
      const w = v.getUint8(i * 20 + 16 + k);
      if (w > most) {
        most = w;
        top = v.getUint8(i * 20 + 12 + k);
      }
    }
    if (!by.has(top)) by.set(top, []);
    by.get(top).push(i);
  }
  for (const list of by.values())
    for (const x of [-1, 0, 1])
      for (const y of [-1, 0, 1])
        for (const z of [-1, 0, 1]) {
          if (!x && !y && !z) continue;
          let best = -1e9,
            id = 0;
          for (const i of list) {
            const s = x * v.getInt16(i * 20, true) + y * v.getInt16(i * 20 + 2, true) + z * v.getInt16(i * 20 + 4, true);
            if (s > best) {
              best = s;
              id = i;
            }
          }
          ids.add(id);
        }
  return { lite, ids: [...ids] };
}
const corners = q => {
  if (q.kind === 'tube') {
    const u = unit(sub(q.b, q.a)),
      x = unit(cross(u, Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])),
      y = cross(u, x),
      ring = c =>
        Array.from({ length: 12 }, (_, k) =>
          add(c, add(mul(x, q.r * Math.cos((k * Math.PI) / 6)), mul(y, q.r * Math.sin((k * Math.PI) / 6)))),
        );
    return [ring(q.a), ring(q.b)];
  }
  const out = [];
  for (const a of [-0.5, 0.5])
    for (const b of [-0.5, 0.5]) for (const c of [-0.5, 0.5]) out.push(add(q.c, qrot(q.q, [a * q.s[0], b * q.s[1], c * q.s[2]])));
  return [out];
};
/** Body and equipment at even moments of a repetition. shift moves all of them, for tests. */
export function moments(player, renderer, skinOf, ex, n = MOMENTS, shift = 0) {
  return Array.from({ length: n }, (_, k) => {
    player.play(ex, (k + shift) / n);
    const s = skin(player.model, skinOf.lite, player.pose, player.world, skinOf.ids);
    return {
      body: s.map(q => q.p),
      joints: s.map(q => q.joint),
      pelvis: player.world.P[player.model.joints.findIndex(j => j.name === 'pelvis')],
      gear: renderer.list.map(corners),
      stack: renderer.list.map(q => !!q.stack),
    };
  });
}
/** What must stay in the picture: person (body and moving equipment), all, body, and work (without legs that stand still and hardly work; null when they do something). */
export function groups(ms, ex) {
  const first = ms[0],
    leg = first.joints.map(isLeg),
    body = ms.flatMap(m => m.body),
    moving = [],
    near = [],
    gear = [];
  let step = 0;
  for (const m of ms)
    m.body.forEach((p, i) => {
      if (leg[i]) step = Math.max(step, len(sub(p, first.body[i])));
    });
  const same = ms.every(m => m.gear.length === first.gear.length);
  ms.forEach(m =>
    m.gear.forEach((g, j) =>
      g.forEach((pts, e) => {
        gear.push(...pts);
        if (same && !ms.some(o => o.gear[j][e]?.some((p, i) => len(sub(p, first.gear[j][e][i])) > 0.02))) return;
        moving.push(...pts);
        if (!m.stack[j]) near.push(...pts);
      }),
    ),
  );
  const still = step < 0.08 && Math.max(0, ...LEGS.map(k => ex.load[k] || 0)) < 0.3;
  return {
    body,
    person: [...body, ...moving],
    all: [...body, ...gear],
    work: still ? [...ms.flatMap(m => m.body.filter((p, i) => !leg[i] || len(sub(p, m.pelvis)) < 0.22)), ...near] : null,
  };
}
/** Only the points that decide the camera: it looks at sums of a sideways or upright part and a part towards the camera, see fit(). */
const LOOKS = Array.from({ length: 36 }, (_, i) => {
  const { e, x, y } = axes(i * 10, PITCH),
    to = (v, s, k) => add(mul(v, s), mul(e, k));
  return [
    ...[0.12, 0.3, 0.6].flatMap(k => [to(x, 1, k), to(x, -1, k)]),
    to(y, 1, 0.1),
    to(y, 1, 0.2),
    to(y, -1, 0.08),
    to(y, -1, 0.16),
  ];
}).flat();
export function few(points, pelvis) {
  const P = Float64Array.from(points.flat()),
    keep = [pelvis];
  for (const [x, y, z] of LOOKS) {
    let best = -1e9,
      at = 0;
    for (let i = 0; i < P.length; i += 3) {
      const s = P[i] * x + P[i + 1] * y + P[i + 2] * z;
      if (s > best) {
        best = s;
        at = i;
      }
    }
    if (!keep.some(p => p[0] * x + p[1] * y + p[2] * z > best - TINY)) keep.push([P[at], P[at + 1], P[at + 2]]);
  }
  return keep;
}
function pack(points) {
  const low = [0, 1, 2].map(k => Math.floor(Math.min(...points.map(p => p[k])) * 1000)),
    step = Math.ceil((Math.max(...points.flatMap(p => p.map((v, k) => v * 1000 - low[k]))) / 255) * 10),
    b = Buffer.alloc(8 + points.length * 3);
  low.forEach((v, k) => b.writeInt16LE(v, k * 2));
  b.writeUInt16LE(step, 6);
  points.forEach((p, i) =>
    p.forEach((v, k) => {
      b[8 + i * 3 + k] = Math.round(((v * 1000 - low[k]) / step) * 10);
    }),
  );
  return b.toString('base64');
}
/** Goes closer where equipment makes the person small, only small muscles do the main work, and closer is worth it. */
const BOX = { W: 360, H: 420, pad: [8, 44] };
export function closer(g, ex) {
  const main = Object.entries(ex.load)
    .filter(([, v]) => v >= 0.7)
    .map(([m]) => m);
  if (!g.work || !main.length || !main.every(m => SMALL.includes(m))) return false;
  const size = pts => 1 / fit(Float64Array.from(pts.flat()), ex.view.yaw, PITCH, BOX).span;
  return size(g.all) < 0.9 * size(g.body) && size(g.work) > 1.5 * size(g.all) && size(g.work) > 1.2 * size(g.person);
}
const load = () => {
  const D = json('data/exercises.json');
  D.timing = json('data/timing.json');
  return D;
};
if (!isMainThread && workerData?.frames) {
  const D = load(),
    muscles = json('data/muscles.json'),
    { body, part, parts, near } = workerData,
    { model } = bodies.find(b => b.name === body),
    r = {
      model,
      setModel() {},
      setPose() {},
      setSwell() {},
      setProps(l) {
        this.list = l;
      },
    },
    p = new Player(r, model, muscles),
    s = outer(model),
    out = [];
  all(D).forEach(([id, v], i) => {
    if (i % parts !== part) return;
    const ex = pick(D, id, v),
      key = ex.variantId ? `${id} ${ex.variantId}` : id,
      ms = moments(p, r, s, ex),
      g = groups(ms, ex),
      pk = q => pack(few(q, ms[0].pelvis)),
      go = near ? near.includes(key) && !!g.work : closer(g, ex);
    out.push([key, go ? [pk(g.person), pk(g.all), pk(g.work)] : pk(g.person)]);
  });
  parentPort.postMessage(out);
}
if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) {
  const parts = Math.max(1, availableParallelism()),
    run = (body, near) =>
      Promise.all(
        Array.from(
          { length: parts },
          (_, part) =>
            new Promise((ok, no) =>
              new Worker(fileURLToPath(import.meta.url), { workerData: { frames: true, body, part, parts, near } })
                .on('message', ok)
                .on('error', no),
            ),
        ),
      ).then(l => new Map(l.flat())),
    names = bodies.map(b => b.name).sort((a, b) => (b === 'male') - (a === 'male')),
    out = {},
    D = load(),
    keys = all(D)
      .map(([id, v]) => {
        const e = pick(D, id, v);
        return e.variantId ? `${id} ${e.variantId}` : id;
      })
      .sort();
  let near = null;
  for (const n of names) {
    const m = await run(n, near);
    near ||= [...m].filter(([, v]) => Array.isArray(v)).map(([k]) => k);
    out[n] = Object.fromEntries(keys.map(k => [k, m.get(k)]));
  } // the first body decides which movements go closer, so that both do the same
  const text = `{${names.map(n => `${JSON.stringify(n)}:{\n${keys.map(k => `${JSON.stringify(k)}:${JSON.stringify(out[n][k])}`).join(',\n')}\n}`).join(',\n')}}\n`;
  writeFileSync(join(root, 'data/frames.json'), text); // one line for each, by name: a new exercise then moves no other
  console.log(
    `data/frames.json, ${Math.round(text.length / 1024)} KB, ${keys.length} movements on ${names.length} bodies, ${near.length} go closer`,
  );
  if (process.argv.includes('--list')) console.log(near.join('\n'));
}
