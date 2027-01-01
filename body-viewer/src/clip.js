// Finds things that go into each other, float or move although they should stand, in one repetition. Used by tools/clip.mjs; needs no files, so it runs in a browser too.
import { Skeleton, solve } from './solver.js';
import { props } from './props.js';
import { frame, frames } from './timing.js';
import { Solid, NAMES } from './solid.js';
import { Neighbours } from './neighbours.js';
import { sub, add, mul, dot, cross, unit, len, qrot, qinv, lerp } from './math.js';

const RESTS = { preacher: /^upper arm/, mat: /^trunk/ }; // pads made for one part of the body: that part has to lie on them, a chest that leans against the edge does not count; somebody who lies on a mat lies on it with the trunk, feet and hands alone do not count
const thick = (e, l) => {
  if (!e.shape) return e.r;
  const S = e.shape,
    t = Math.max(0, Math.min(1, l / e.l)),
    i = Math.max(
      1,
      S.findIndex(p => p[0] >= t),
    ),
    a = S[i - 1],
    b = S[i];
  return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
}; // half the thickness of a round body at a place along it
const inside = (e, q) => {
  // how deep a point is inside a tube or box
  if (e.kind === 'box') {
    const l = qrot(e.i, sub(q, e.c));
    return Math.min(e.s[0] / 2 - Math.abs(l[0]), e.s[1] / 2 - Math.abs(l[1]), e.s[2] / 2 - Math.abs(l[2]));
  }
  const x = q[0] - e.a[0],
    y = q[1] - e.a[1],
    z = q[2] - e.a[2],
    l = x * e.u[0] + y * e.u[1] + z * e.u[2],
    d = Math.sqrt(Math.max(0, x * x + y * y + z * z - l * l));
  return Math.min(thick(e, l) - d, l, e.l - l);
};
const gapTo = (e, q) => {
  if (e.kind === 'box') {
    const l = qrot(e.i, sub(q, e.c)),
      o = l.map((v, k) => Math.max(0, Math.abs(v) - e.s[k] / 2));
    return Math.hypot(...o);
  }
  const x = sub(q, e.a),
    l = Math.max(0, Math.min(e.l, dot(x, e.u)));
  return Math.max(0, len(sub(x, mul(e.u, l))) - thick(e, l));
};
const ready = e => {
  if (e.kind === 'box') {
    e.i = qinv(e.q);
    const h = [0, 1, 2].map(k =>
      [0, 1, 2].reduce(
        (n, j) =>
          n +
          (Math.abs(
            qrot(
              e.q,
              [0, 1, 2].map(i => +(i === j)),
            )[k],
          ) *
            e.s[j]) /
            2,
        0,
      ),
    );
    e.lo = sub(e.c, h);
    e.hi = add(e.c, h);
  } else {
    const d = sub(e.b, e.a);
    e.l = len(d) || 1e-6;
    e.u = mul(d, 1 / e.l);
    e.lo = [0, 1, 2].map(k => Math.min(e.a[k], e.b[k]) - e.r * Math.sqrt(Math.max(0, 1 - e.u[k] ** 2)));
    e.hi = [0, 1, 2].map(k => Math.max(e.a[k], e.b[k]) + e.r * Math.sqrt(Math.max(0, 1 - e.u[k] ** 2)));
    if (e.shape && Math.abs(e.l - 2 * e.r) < 1e-4) {
      const c = lerp(e.a, e.b, 0.5);
      e.lo = c.map(v => v - e.r);
      e.hi = c.map(v => v + e.r);
    } // a ball
  }
  return e;
};
// points on the surface of a solid, and along its middle where it is thin; [point, what to add to its depth in the body]
const points = e => {
  const out = [];
  if (e.kind === 'box') {
    const n = e.s.map(v => Math.max(1, Math.ceil(v / 0.04)));
    for (let x = 0; x <= n[0]; x++)
      for (let y = 0; y <= n[1]; y++)
        for (let z = 0; z <= n[2]; z++)
          if (!(x % n[0]) || !(y % n[1]) || !(z % n[2]))
            out.push(add(e.c, qrot(e.q, [(x / n[0] - 0.5) * e.s[0], (y / n[1] - 0.5) * e.s[1], (z / n[2] - 0.5) * e.s[2]])));
    return out;
  }
  const n = Math.max(1, Math.ceil(e.l / 0.015)),
    side = unit(cross(e.u, Math.abs(e.u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])),
    up = cross(e.u, side),
    of = r => (r > 0.03 ? [r, r / 2] : [r]);
  for (let k = 0; k <= n; k++)
    for (const r of k && k < n ? [thick(e, (e.l * k) / n)] : [0, ...of(thick(e, (e.l * k) / n))])
      for (let a = 0; a < (r ? 16 : 1); a++)
        out.push(
          add(lerp(e.a, e.b, k / n), add(mul(side, r * Math.cos((a * Math.PI) / 8)), mul(up, r * Math.sin((a * Math.PI) / 8)))),
        );
  return out;
};
const middle = e => {
  if (e.kind === 'box') {
    const k = e.s.indexOf(Math.max(...e.s)),
      [h, wide] = e.s.toSorted((a, b) => a - b).map(v => v / 2);
    if (wide > 0.035) return null;
    const n = Math.ceil(e.s[k] / 0.015);
    return [
      h,
      Array.from({ length: n + 1 }, (_, i) =>
        add(
          e.c,
          qrot(
            e.q,
            [0, 1, 2].map(j => (j === k ? (i / n - 0.5) * e.s[k] : 0)),
          ),
        ),
      ),
    ];
  }
  if (e.r > 0.035) return null;
  const n = Math.max(1, Math.ceil(e.l / 0.012));
  return [e.r, Array.from({ length: n + 1 }, (_, i) => lerp(e.a, e.b, i / n))];
};
const apart = (a, b) => a.lo.some((v, k) => v > b.hi[k]) || b.lo.some((v, k) => v > a.hi[k]);
const plain = n => n.replace(/_[rl]$/, ''),
  hand = s => (s < 0 ? '_r' : '_l');
const NEAR = { 'upper arm': ['trunk', 0.42], forearm: ['trunk', 0], hand: ['trunk', 0] }; // the armpit always touches: of the upper arm only the outer part is looked at
const pairs = [];
for (const s of ['_r', '_l']) {
  const o = s === '_r' ? '_l' : '_r';
  for (const p of ['upper arm', 'forearm', 'hand']) {
    for (const q of ['trunk', 'head', 'thigh_r', 'thigh_l', 'shin_r', 'shin_l', 'foot_r', 'foot_l']) pairs.push([p + s, q]);
    for (const q of ['upper arm', 'forearm', 'hand']) pairs.push([p + s, q + o]);
  }
  pairs.push(['hand' + s, 'upper arm' + s], ['foot' + s, 'trunk'], ['shin' + s, 'trunk']);
  for (const p of ['shin', 'foot', 'thigh']) for (const q of ['thigh', 'shin', 'foot']) pairs.push([p + s, q + o]);
  pairs.push(['foot' + s, 'thigh' + s]);
}
const GROIN = 0.032; // half the width of the soft parts between the legs, which our bodies don't show: a cable or bar between the legs has to stay clear of them
const groin = (sk, W) => {
  const k = sk.index.get('pelvis'),
    top = add(W.P[k], qrot(W.R[k], [0, -0.11 * sk.size, 0.075 * sk.size]));
  return [0, 0.02, 0.04, 0.06].map(d => sub(top, [0, d, 0]));
}; // they hang straight down from the front of the pelvis, 6 cm
/** One body, ready to be measured. model: from readModel(). */
export function load(model) {
  const sk = new Skeleton(model),
    S = new Solid(model, sk);
  return {
    sk,
    S,
    next: new Neighbours(model, sk),
    byPart: NAMES.map((_, k) => {
      const l = [];
      for (let i = 0; i < S.n; i++) if (S.part[i] === k) l.push(i);
      return l;
    }),
  };
}
/** The worst of every kind of contact in one repetition: { what: { d: metres, n: frame, p: place } }. ex: from pick(), most: how many frames to look at. */
export function measure({ sk, S, byPart, next }, ex, most = 24) {
  const F = frames(ex),
    step = Math.max(1, Math.ceil(F / most)),
    worst = {},
    put = (what, d, n, p) => {
      if (!(worst[what]?.d >= d)) worst[what] = { d, n, p };
    },
    first = [],
    gaps = {};
  for (let n = 0; n < F; n += step) {
    const { t, x } = frame(ex, n),
      pose = solve(sk, ex, t, x),
      E = props(sk, ex, pose).map(ready);
    const W = sk.world(pose.q, pose.root);
    S.pose(W);
    const q = [0, 0, 0],
      name = e =>
        e.of === 'cable'
          ? { rope: 'rope', band: 'held band', cable: 'cable', plate: 'stack or rope end', steel: 'cable hook' }[e.m]
          : e.of + ((e.m === 'pad' || e.m === 'foam') && !/pad|seat|bench/.test(e.of) ? ' pad' : '');
    const reach = E.map(e =>
      NAMES.map((_, k) => {
        const B = S.box[k];
        return !(e.lo.some((w, a) => w > B[a + 3]) || e.hi.some((w, a) => w < B[a]));
      }),
    );
    E.forEach((e, j) =>
      NAMES.forEach((part, k) => {
        if (!reach[j][k]) return;
        let deep = 0,
          pt;
        for (const i of byPart[k]) {
          q[0] = S.p[i * 3];
          if (q[0] < e.lo[0] || q[0] > e.hi[0]) continue;
          q[1] = S.p[i * 3 + 1];
          if (q[1] < e.lo[1] || q[1] > e.hi[1]) continue;
          q[2] = S.p[i * 3 + 2];
          if (q[2] < e.lo[2] || q[2] > e.hi[2]) continue;
          const d = inside(e, q);
          if (d > deep) {
            deep = d;
            pt = q.slice();
          }
        }
        if (/^(hand|foot)/.test(part)) {
          if (e.kind === 'tube' && e.r < 0.0133) deep *= 0.0133 / e.r;
          if (deep > 0.002) put(`${plain(part)} in ${name(e)}`, deep, n, pt);
          return;
        } // a fist is hollow and a foot is a shell: only its own points count, and for something thin the share of it that is sunk
        const mid = middle(e);
        if (mid)
          for (const c of mid[1]) {
            let [d] = S.depth(k, c);
            if (d > 0 && d + mid[0] > Math.max(deep, 0.008)) d = S.out(k, c, d);
            if (d + mid[0] > deep) {
              deep = d + mid[0];
              pt = c;
            }
          }
        if (deep > 0.002) put(`${plain(part)} in ${name(e)}`, deep, n, pt);
      }),
    );
    const soft = groin(sk, W);
    for (const e of E)
      if (e.kind === 'tube' && !['pad', 'foam', 'frame', 'mat'].includes(e.m)) {
        const near = Math.min(...soft.map(c => gapTo(e, c)));
        if (near < GROIN) put(`${name(e)} at the crotch`, GROIN - near, n, soft[0]);
      }
    for (let i = 0; i < E.length; i++)
      for (let j = i + 1; j < E.length; j++) {
        const a = E[i],
          c = E[j];
        if (
          (a.of === c.of && (a.side === c.side || !a.side || !c.side || !/dumbbell|kettlebell|cables|handles/.test(a.of))) ||
          apart(a, c)
        )
          continue;
        let deep = 0,
          pt;
        for (const p of points(a)) {
          const d = inside(c, p);
          if (d > deep) {
            deep = d;
            pt = p;
          }
        }
        for (const p of points(c)) {
          const d = inside(a, p);
          if (d > deep) {
            deep = d;
            pt = p;
          }
        }
        if (deep > 0.002)
          put(a.of === c.of ? `${a.of} in the other ${c.of}` : [name(a), name(c)].sort().join(' in '), deep, n, pt);
      }
    E.forEach((e, j) => {
      if (e.of !== 'mat' && -e.lo[1] > 0.002) put(`${e.of} in floor`, -e.lo[1], n, e.lo);
      const now = e.kind === 'box' ? e.c : lerp(e.a, e.b, 0.5);
      if (!n)
        first[j] = {
          now,
          low: e.lo[1] < 0.06 && e.m === 'frame',
          long: e.a && ['frame', 'pad'].includes(e.m) && len(sub(e.a, e.b)),
        };
      else if (first[j]?.long && e.a && Math.abs(len(sub(e.a, e.b)) - first[j].long) > 0.002)
        put(`${e.of} stretches`, Math.abs(len(sub(e.a, e.b)) - first[j].long), n, now);
      if (n && first[j]?.low && e.lo[1] < 0.06) {
        const far = len(sub(now, first[j].now));
        if (far > 0.002) put(`${e.of} stand moves`, far, n, now);
      }
    });
    if (n % (4 * step) === 0)
      for (const side of next.each(W)) for (const { kind, d, p } of side) if (d > 0.002) put(`${kind} in back`, d, n, p); // the shoulder moves slowly there: every fourth moment is enough
    for (const [a, c] of pairs) {
      const ka = NAMES.indexOf(a),
        kc = NAMES.indexOf(c),
        A = S.box[ka],
        B = S.box[kc];
      if (A[0] > B[3] || A[1] > B[4] || A[2] > B[5] || B[0] > A[3] || B[1] > A[4] || B[2] > A[5]) continue;
      const from = plain(a) === 'upper arm' && c === 'trunk' ? 0.6 : plain(a) === 'thigh' ? 0.45 : 0;
      let deep = 0,
        pt;
      for (const i of byPart[ka]) {
        q[0] = S.p[i * 3];
        q[1] = S.p[i * 3 + 1];
        q[2] = S.p[i * 3 + 2];
        if (q[0] < B[0] || q[0] > B[3] || q[1] < B[1] || q[1] > B[4] || q[2] < B[2] || q[2] > B[5]) continue;
        let [d] = S.depth(kc, q);
        if (d > deep && (!from || (S.polar(ka, q)?.[1] ?? 0) / S.axes[ka].long > from)) {
          if (d > 0.008) d = S.out(kc, q, d);
          if (d <= deep) continue;
          deep = d;
          pt = q.slice();
        }
      }
      if (deep > 0.002) put(`${plain(a)} in ${plain(c) === plain(a) ? 'the other ' + plain(c) : plain(c)}`, deep, n, pt);
    }
    E.forEach((e, j) => {
      if (e.m !== 'pad' && !(e.of === 'mat' && ex.position === 'lying')) return;
      const only = RESTS[e.of],
        near = NAMES.map((name, k) => {
          const B = S.box[k];
          return (
            (!only || only.test(name)) && !(e.lo.some((w, a) => w - 0.06 > B[a + 3]) || e.hi.some((w, a) => w + 0.06 < B[a]))
          );
        });
      let g = 0.06;
      for (let i = 0; i < S.n; i++) {
        if (S.part[i] < 0 || !near[S.part[i]]) continue;
        q[0] = S.p[i * 3];
        q[1] = S.p[i * 3 + 1];
        q[2] = S.p[i * 3 + 2];
        if (
          q[0] < e.lo[0] - g ||
          q[0] > e.hi[0] + g ||
          q[1] < e.lo[1] - g ||
          q[1] > e.hi[1] + g ||
          q[2] < e.lo[2] - g ||
          q[2] > e.hi[2] + g
        )
          continue;
        const d = gapTo(e, q);
        if (d < g) g = d;
        if (!g) break;
      }
      (gaps[j] ||= { of: name(e), g: [] }).g.push([g, n, e.kind === 'box' ? e.c : lerp(e.a, e.b, 0.5)]);
    });
  }
  for (const { of, g } of Object.values(gaps)) {
    const [far, n, p] = g.reduce((a, c) => (c[0] > a[0] ? c : a)),
      close = Math.min(...g.map(c => c[0]));
    if (close > 0.008) put(`${of} never touched`, close, n, p);
    else if (far > 0.012) put(`off the ${of}`, far, n, p);
  }
  return worst;
}
/** What is allowed for this contact: [millimetres, the rule]. C: data/contact.json. */
export function allowed(C, what, id, v) {
  const r = C.meant.find(
    r => new RegExp(`^(${r.what})$`).test(what) && (!r.in || r.in.split(' ').some(k => k === id || k === `${id}:${v || ''}`)),
  );
  return [
    r
      ? r.mm
      : what.endsWith('stand moves')
        ? C.limit.moves
        : what.endsWith('stretches')
          ? C.limit.stretches
          : / never touched$|^off the /.test(what)
            ? C.limit.floats
            : C.limit.in,
    r,
  ];
}
