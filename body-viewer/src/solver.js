// Turns an exercise (plain data, see data/exercises.json) and a position in the rep into joint rotations.
// No drawing and no browser code here: the same rules can be ported to Kotlin, Swift or Rust, or replaced by the
// baked frames in motion/. Metres, +Y up, +Z front, +X the body's left. Solved for the right side and mirrored.
import {
  add,
  sub,
  mul,
  dot,
  cross,
  len,
  unit,
  clamp,
  lerp,
  rad,
  deg,
  flat,
  angle,
  root,
  Q0,
  qmul,
  qinv,
  qaxis,
  qrot,
  qpart,
  qlog,
  qtwist,
  wrap,
  qmap,
} from './math.js';

const X = [1, 0, 0],
  Y = [0, 1, 0],
  Z = [0, 0, 1];
const HEEL = sk => sk.anchors.heel_r.offset,
  side = v => [0, v[1], v[2]];
const FLAT = { index: [-4, 4, 2], middle: [-4, 4, 2], ring: [-4, 4, 2], little: [-4, 4, 2], thumb: [4, 6, 4], open: [-20, -6] }; // palm on the floor
const CUPPED = c => Object.fromEntries(['index', 'middle', 'ring', 'little'].map(f => [f, [c, c * 1.3, c * 0.7]])); // `arms.curl`: an open hand hollowed round something big, such as the end of a dumbbell
/* Joint bends of a hand closed round a handle, degrees, by the radius of the handle in metres: fitted finger by finger until each part touches it (`arms.round`; .0133 is every ordinary handle, .05 a hand laid over the other one on the end of a barbell).
   thumb: three bends, how far it stands off, its turn. A handle that lies slantwise in the fist asks for other bends: the forefinger closes further and the little finger less, or the other way round. */
const TILT = 22, // degrees of slant that the second and third table are for
  STRAIGHT = [
    [
      0.0133,
      { index: [63, 78, 33], middle: [78, 90, 44], ring: [76, 80, 34], little: [71, 66, 40], thumb: [-6, -5, 70, 15, 13] },
    ],
    [
      0.026,
      { index: [45, 37, 22], middle: [52, 49, 31], ring: [50, 46, 17], little: [46, 42, 25], thumb: [-25, 16, 37, 55, -37] },
    ],
    [
      0.035,
      { index: [24, 37, 20], middle: [38, 39, 22], ring: [32, 39, 17], little: [36, 29, 25], thumb: [-16, 5, 31, 63, -29] },
    ],
    [0.05, { index: [13, 26, 6], middle: [23, 28, 14], ring: [20, 31, 3], little: [25, 24, 3], thumb: [-30, -5, 14, 65, -25] }],
  ],
  SLANTED = [
    [0.0133, { index: [75, 70, 22], middle: [72, 92, 36], ring: [61, 84, 50], little: [41, 51, 31], thumb: [9, 28, 63, 24, 8] }],
    [
      0.026,
      { index: [46, 45, 30], middle: [51, 47, 28], ring: [39, 42, 24], little: [18, 40, 24], thumb: [-19, 22, 36, 65, -60] },
    ],
    [0.045, { index: [24, 35, 10], middle: [25, 36, 8], ring: [18, 30, 0], little: [9, 17, 10], thumb: [-12, 5, 24, 65, -9] }],
  ],
  BACKWARD = { index: [34, 81, 35], middle: [72, 86, 6], ring: [77, 66, 23], little: [64, 70, 45], thumb: [18, 31, 70, 15, 19] };
const mix = (a, b, u) => Object.fromEntries(Object.keys(a).map(f => [f, a[f].map((v, i) => v + (b[f][i] - v) * u)]));
const row = (T, r) => {
  const n = T.findIndex(([q]) => q >= r),
    k = n < 0 ? T.length - 1 : Math.max(1, n),
    [[a, A], [b, B]] = [T[k - 1], T[k]];
  return mix(A, B, clamp((r - a) / (b - a), 0, 1));
};
/** r: radius of the handle, lean: how slantwise it lies, radians. */
const around = (r, lean) => {
  const u = clamp(deg(lean) / TILT, -1, 1),
    A = row(STRAIGHT, r);
  return u >= 0 ? mix(A, row(SLANTED, r), u) : r > FISTFUL ? A : mix(A, BACKWARD, -u);
};
/* A gymnastic ring is no straight handle: at the edges of the fist it is 1 to 1.5 cm nearer to the strap. Where that is depends on how the strap runs along the forearm, -1: on past the hand (hanging, rowing), 1: back along the forearm (dips, push-ups).
   Degrees to add to a fist round a straight bar, fitted finger by finger as above for a ring by the norm. Hanging, the little finger lies nearly straight over the rising side. */
const ROUND_A_RING = [
  [-0.95, { index: [10, -4, 11], middle: [6, 7, 5], ring: [-10, 4, -14], little: [-49, 3, -2] }],
  [-0.65, { index: [11, -4, 11], middle: [6, 7, 5], ring: [-17, 2, -14], little: [-56, 29, 12] }],
  [-0.48, { index: [3, 1, 3], middle: [4, 1, 17], ring: [-10, 4, 1], little: [-29, 32, 13] }],
  [0.1, { index: [12, -6, 16], middle: [6, 6, 8], ring: [-1, 9, -19], little: [-10, 44, 16] }],
  [0.57, { index: [6, -2, 12], middle: [5, 0, 14], ring: [17, 6, -7], little: [23, 38, 9] }],
  [0.95, { index: [0, 0, 6], middle: [3, 0, 6], ring: [12, 5, 0], little: [16, 24, 6] }],
];
/** From the handle of a ring to its strap, square to the thumb. */
export const strapOf = (ring, grip, thumb, s) => {
  const up = add(unit(sub([ring.x ?? grip[0], (ring.y || 2.5) * s, (ring.z || 0) * s], grip)), [-(ring.out || 0), 0, 0]); // out: the forearm pushes the ring aside
  return unit(sub(up, mul(thumb, dot(up, thumb))));
};
const LOOSE = {
  index: [4, 12, 6],
  middle: [7, 14, 7],
  ring: [10, 16, 8],
  little: [13, 17, 8],
  thumb: [6, 8, 10],
  open: [-8, -12],
};
const PINCH = {
  index: [-4, 1, 0],
  middle: [-9, 0, 0],
  ring: [-13, 0, 0],
  little: [-14, 0, 0],
  thumb: [32, -5, 20],
  open: [16, -14],
}; // `arms.pinch`: a plate held between the straight thumb and the straight fingers
const ENDWISE = { index: [2, 6, 4], middle: [2, 6, 4], ring: [3, 6, 4], little: [4, 6, 4], thumb: [-30, 0, 0, 60, -40] }; // `arms.cupped`, a share: the end of a bar lies between two flat hands, fingers along it
const FREE_FOOT = -18; // degrees: the body file's foot points 28 out of the line of the thigh, in people it is about 10 (thigh-foot axis of adults, HSS); `legs.footTurn` overrides it
// `arms.fingers`: the bar lies on the shoulders and only the bent fingers hook round it, the wrist far back (front squat). Fitted for a bar 40 degrees across the hand, HOOK metres further out than in a fist and nearer to the back of the hand.
const HOOKED = {
    index: [-26, 86, 16],
    middle: [-20, 78, 42],
    ring: [-20, 24, 18],
    little: [-8, 26, 18],
    thumb: [0, 5, 10, 10, 0],
  },
  HOOK = [0.031, -0.012];
const FISTFUL = 0.0133; // radius of the handle a closed fist goes round, metres; `arms.round` is the radius of a thicker one: the fingers open and the palm steps back
const HOLD = 0.0047; // from 1.2 on the point in the palm lies this much further from the hand, metres; our fingers are fitted to the older place
const SHRUG = 0.76; // the longer chain lifts the shoulder 1.88 mm a degree where the old joint lifted it 1.43; the heights in the data stay
const BREATH = [0.9, 2]; // degrees a full breath straightens the spine and lifts the shoulder blades, chosen by eye
const CURL = [0.34, 0.28, 0.19, 0.12, 0.07]; // how a bend of the back is shared by the five parts of the spine, lowest first: about 60% in the lower back, as in a deadlift (PMC9528690)
const CLOSE = { index: -7, ring: 5, little: 9 }; // degrees each finger moves towards the middle one; the resting shape has them spread

/** A value of the data at rep position t: a number, [start, end], [start, middle, end], four or more evenly spaced points, or an object of those. */
export function at(v, t) {
  if (typeof v === 'number') return v;
  if (typeof t === 'object') return blend(v, t);
  if (v?.length > 3 && Array.isArray(v)) {
    // smooth curve through all points that never overshoots
    const n = v.length - 1,
      k = Math.min(n - 1, Math.floor(t * n)),
      u = t * n - k,
      step = i => v[i + 1] - v[i],
      slope = i => {
        if (i === 0) return step(0);
        if (i === n) return step(n - 1);
        const a = step(i - 1),
          b = step(i);
        return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
      };
    return (
      v[k] * (1 + 2 * u) * (1 - u) ** 2 +
      slope(k) * u * (1 - u) ** 2 +
      v[k + 1] * u * u * (3 - 2 * u) -
      slope(k + 1) * u * u * (1 - u)
    );
  }
  if (Array.isArray(v))
    return v.length === 2
      ? v[0] + (v[1] - v[0]) * t
      : v[0] * (2 * t - 1) * (t - 1) + v[1] * 4 * t * (1 - t) + v[2] * t * (2 * t - 1);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, at(x, t)]));
  return v;
}
// t may also be a list [[t, share], ...]: the mean of several places, read with straight lines between evenly spaced points. Jumps use this (src/timing.js): the pose can then turn a corner in a moment without a jerk.
function blend(v, t) {
  if (Array.isArray(v)) {
    const n = v.length - 1;
    let sum = 0;
    for (const [p, share] of t) {
      const k = Math.min(n - 1, Math.floor(p * n)),
        u = p * n - k;
      sum += share * (v[k] + (v[k + 1] - v[k]) * u);
    }
    return sum;
  }
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, at(x, t)]));
  return v;
}
const vec = (o, t, d = 0) => {
  const p = at(o, t);
  return [p.x ?? d, p.y ?? d, p.z ?? d];
};

export class Skeleton {
  constructor(header) {
    this.body = header.body;
    this.joints = header.joints;
    this.index = new Map(header.joints.map((j, i) => [j.name, i]));
    this.anchors = header.anchors;
    this.drivers = header.drivers;
    this.rules = header.jointRules;
    const p = n => this.joints[this.index.get(n)].pos,
      j = n => this.joints[this.index.get(n)];
    this.p = p;
    this.j = j;
    this.upper = sub(p('forearm_r'), p('upper_arm_r'));
    this.fore = sub(p('hand_r'), p('forearm_r'));
    this.thigh = sub(p('shin_r'), p('thigh_r'));
    this.shank = sub(p('foot_r'), p('shin_r'));
    this.sole = -this.anchors.heel_r.offset[1]; // height of the ankle joint over the floor
    this.size = len(this.thigh) / 0.42233; // lengths in the data are for the male body; this scales them
    this.toe = sub(p('toes_r'), p('foot_r'));
    this.share = Object.fromEntries(
      ['rotation', 'side_bend'].map(k => {
        const l = [1, 2, 3, 4, 5].map(i => j(`spine_0${i}`).limits[k][1]),
          all = l.reduce((a, b) => a + b);
        return [k, l.map(v => v / all)];
      }),
    ); // a turn or side bend of the trunk goes where the back can do it: the chest turns, the lower back hardly
    this.palm = this.chain
      ? sub(this.anchors.palm_r.offset, mul(unit(this.anchors.palm_r.back), -HOLD * this.size))
      : this.anchors.palm_r.offset;
  }
  /** human-muscle-rig from 1.2 on: collarbone and shoulder blade turn as a chain (girdle, shoulder, acromion) and some joints ride on others. */
  get chain() {
    return this.index.has('girdle_r');
  }
  /** The shoulder of the right side: the local turns, the whole turn against the chest, and where a resting point carried by the blade goes. a: protraction and elevation of the pose, rise: what the raised arm brings, degrees. */
  blade(a, rise) {
    const D = this.drivers,
      driven = Object.fromEntries(Object.entries(D.shoulder_rhythm.split).map(([k, v]) => [k, v * rise])),
      of = n =>
        Object.fromEntries(
          Object.entries(driven)
            .filter(([k]) => k.startsWith(n + '.'))
            .map(([k, v]) => [k.slice(n.length + 1), v]),
        );
    let set;
    if (!this.chain)
      set = { scapula: this.local('scapula_r', { protraction: a.protraction, elevation: a.elevation, ...of('scapula') }) };
    else {
      const up = a.elevation * SHRUG;
      for (const [k, by] of Object.entries(D.with))
        for (const [m, v] of Object.entries(by)) if (m === 'shoulder.elevation') driven[k] = (driven[k] || 0) + v * up;
      set = {
        girdle: this.local('girdle_r', of('girdle')),
        shoulder: this.local('shoulder_r', { elevation: up }),
        acromion: this.local('acromion_r', of('acromion')),
        scapula: this.local('scapula_r', { protraction: a.protraction, elevation: a.glide || 0, ...of('scapula') }),
      };
    }
    const names = Object.keys(set);
    return {
      set,
      whole: names.reduce((q, n) => qmul(q, set[n]), Q0),
      carry: (c, from = 0) =>
        names.slice(from).reduceRight((v, n) => {
          const o = this.p(n + '_r');
          return add(o, qrot(set[n], sub(v, o)));
        }, c),
    };
  }
  local(name, angles) {
    return Object.entries(this.j(name).dof).reduce((q, [k, axis]) => (angles[k] ? qmul(q, qaxis(axis, rad(angles[k]))) : q), Q0);
  }
  /** World rotation and position of every joint. */
  world(q, root) {
    const R = [],
      P = [];
    this.joints.forEach((j, i) => {
      if (j.parent < 0) {
        R.push(q[i]);
        P.push(add(j.pos, root));
        return;
      }
      R.push(qmul(R[j.parent], q[i]));
      P.push(add(P[j.parent], qrot(R[j.parent], sub(j.pos, this.joints[j.parent].pos))));
    });
    return { R, P };
  }
}

// Two bones from A to B with a real hinge between: bend angle, then the turn that puts the hinge towards `pole`.
function chain(sk, joint, u0, v0, D, range) {
  const axis = unit(sk.j(joint).dof.flexion),
    end = a => add(u0, qrot(qaxis(axis, a), v0)),
    far = a => len(end(a));
  const lo = rad(range[0]),
    hi = rad(range[1]),
    a = far(lo) <= D ? lo : far(hi) >= D ? hi : root(x => D - far(x), lo, hi),
    c = end(a);
  return { a, c, axis, short: D - far(a) };
}
function limb(sk, joint, u0, v0, A, B, pole, range) {
  const d = sub(B, A),
    k = chain(sk, joint, u0, v0, len(d), range);
  const out = mul(cross(k.axis, unit(u0)), -1),
    upper = qmap(k.c, flat(out, unit(k.c)), d, pole); // the side the hinge opens to, taken from its axis: the bones themselves do not show it when the limb is nearly straight
  return { upper, lower: qmul(upper, qaxis(k.axis, k.a)), mid: add(A, qrot(upper, u0)), bend: k.a, short: k.short };
}
// Same limb given by the direction of the upper bone, the bend and where the lower bone folds towards.
function swing(sk, joint, u0, v0, dir, bendDeg, towards) {
  const axis = unit(sk.j(joint).dof.flexion),
    fold = cross(axis, unit(u0)),
    upper = qmap(u0, fold, dir, towards);
  return { upper, lower: qmul(upper, qaxis(axis, rad(bendDeg))), bend: rad(bendDeg), short: 0 };
}

/** Everything about one frame: local rotations q[], root translation, key points and what the props need.
 *  x: what a moving body adds to the pose, see src/timing.js: { change: share of the other side's pose near a change of sides, still: that pose is the start, as the arm or leg that rests does not go along, arms: place on the path for the arms alone, lift: [y, z] feet off their place in metres, sway: degrees forward about the ankles, or about the hands when hanging, breath: 0 to 1, toss: [up, forward] how far a thrown weight is from the hands, metres, mirror: left and right change places, cycle: turns of a skipping rope, 0 under the feet } */
export function solve(sk, ex, t, x = {}) {
  const out = place(sk, ex, t, x);
  if (!x.change) return out;
  const other = x.still
    ? place(sk, ex, 0, { sway: x.sway, breath: x.breath, mirror: !x.mirror })
    : place(sk, ex, t, { ...x, mirror: !x.mirror });
  return between(out, other, x.change); // change of sides: a share of the other side's pose, so that nothing jumps
}
const isTurn = v => v.length === 4 && Math.abs(Math.hypot(...v) - 1) < 1e-3;
/** One pose on the way to another: u = 0 gives a, 1 gives b. Turns, points and numbers alike, also everything the equipment is drawn from. */
function between(a, b, u) {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * u;
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    if (typeof a[0] !== 'number' || !isTurn(a)) return a.map((v, i) => between(v, b[i], u));
    const s = a.reduce((n, v, i) => n + v * b[i], 0) < 0 ? -1 : 1,
      q = a.map((v, i) => v + (s * b[i] - v) * u),
      l = Math.hypot(...q);
    return q.map(v => v / l);
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a))
    return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, between(v, b[k], u)]));
  return a;
}
function place(sk, ex, t, x = {}) {
  const out = solveSides(sk, ex, t, x);
  if (x.cycle != null) out.info.cycle = x.cycle;
  out.info.toss = x.toss && [x.toss[0] * sk.size, x.toss[1] * sk.size, x.spin || 0];
  const by = ex.roll && at(ex.roll, t),
    late = by?.yaw !== undefined,
    sway = () => x.sway && swayed(sk, out, x.sway, ex.position === 'hanging');
  if (!late) sway();
  if (x.mirror) mirrored(sk, out);
  if (by) rolled(sk, out, late && x.mirror ? { ...by, angle: -(by.angle || 0), yaw: -by.yaw, x: -(by.x || 0) } : by);
  if (late) sway();
  return out; // hips turned under hands that hold on: the body swings about the bar only after that
}
function mirrored(sk, out) {
  const q = out.q,
    i = out.info;
  out.q = sk.joints.map(j => {
    const [x, y, z, w] = q[sk.index.get(j.mirror || j.name)];
    return [x, -y, -z, w];
  });
  out.root = [-out.root[0], out.root[1], out.root[2]];
  if (i.other) {
    out.info = { ...i.other, other: { ...i, other: undefined }, toss: i.toss, tip: i.tip };
  }
}
const PLACES = ['hip', 'knee', 'ankle', 'shoulder', 'socket', 'elbow', 'wrist', 'grip', 'pelvis', 'front', 'back'],
  TURNS = ['shin', 'forearm', 'handR', 'chest'];
// The whole body leans as one piece. Standing, the feet stay flat and the ankles take the turn; hanging, it swings about the hands.
function swayed(sk, out, angle, hangs) {
  const R = qaxis(X, rad(angle)),
    i = out.info,
    c = hangs ? i.grip : i.ankle,
    home = sk.p('pelvis'),
    k = sk.index.get('pelvis'),
    go = v => add(c, qrot(R, sub(v, c)));
  if (!hangs)
    for (const [n, m] of [
      ['foot_r', i],
      ['foot_l', i.other || i],
    ]) {
      const j = sk.index.get(n),
        shin = n === 'foot_l' ? [m.shin[0], -m.shin[1], -m.shin[2], m.shin[3]] : m.shin,
        old = qmul(shin, wholeKnee(sk, out, n));
      out.q[j] = qmul(qinv(old), qmul(qinv(R), qmul(old, out.q[j])));
    }
  for (const m of i.other ? [i, i.other] : [i]) {
    for (const n of PLACES) if (m[n]) m[n] = go(m[n]);
    for (const n of TURNS) m[n] = qmul(R, m[n]);
    if (hangs) m.foot = qmul(R, m.foot);
    m.thumb = qrot(R, m.thumb);
  }
  out.q[k] = qmul(R, out.q[k]);
  out.root = sub(go(add(out.root, home)), home);
}
// info.shin is the shin before the knee's own turn; this is that turn
const wholeKnee = (sk, out, foot) => {
  const m = (foot === 'foot_l' && out.info.other) || out.info,
    r = qaxis(sk.j('shin_r').dof.rotation, rad(m.twist));
  return foot === 'foot_l' ? [r[0], -r[1], -r[2], r[3]] : r;
};
// Lying or leaning on one side: the pose is worked out upright and then turned as a whole, plus towards the right side, and moved. yaw: about the upright axis, plus = facing left (a swivel seat turns the hips under a chest that stays).
function rolled(sk, out, by) {
  const s = sk.size,
    flatTurn = qaxis([0, 0, 1], rad(by.angle || 0)),
    turn = by.yaw ? qmul(qaxis(Y, rad(by.yaw)), flatTurn) : flatTurn,
    to = mul([by.x || 0, by.y || 0, by.z || 0], s),
    mirror = ([x, y, z, w]) => [x, -y, -z, w],
    k = sk.index.get('pelvis'),
    home = sk.p('pelvis');
  const move = (i, R, d) => {
    for (const n of ['hip', 'knee', 'ankle', 'shoulder', 'socket', 'elbow', 'wrist', 'grip', 'pelvis', 'front', 'back'])
      if (i[n]) i[n] = add(qrot(R, i[n]), d);
    for (const n of ['shin', 'foot', 'forearm', 'handR', 'chest']) i[n] = qmul(R, i[n]);
    i.thumb = qrot(R, i.thumb);
  };
  out.q[k] = qmul(turn, out.q[k]);
  out.root = sub(add(qrot(turn, add(out.root, home)), to), home);
  move(out.info, turn, to);
  if (out.info.other) move(out.info.other, mirror(turn), [-to[0], to[1], to[2]]);
  return out;
}
// Hands that lie still on the floor while `roll` turns the body: the pose is worked out before that turn, so a place and a direction on the floor are turned back by it. hand -1: the left side, worked out in a mirror.
function floorUnder(by, s, hand) {
  const back = qinv(qaxis([0, 0, 1], rad((by.angle || 0) * hand))),
    moved = mul([(by.x || 0) * hand, by.y || 0, by.z || 0], s);
  return { turned: v => qrot(back, v), place: p => qrot(back, sub(p, moved)) };
}
function solveSides(sk, ex, t, x) {
  const a = solveEven(sk, ex, t, null, x),
    trunk = at(ex.trunk, t);
  if (!ex.arms.other && !ex.legs.other && !trunk.turn && !trunk.side && !trunk.x) return a;
  const b = solveEven(sk, { ...ex, arms: ex.arms.other || ex.arms, legs: ex.legs.other || ex.legs }, t, a.info, x);
  sk.joints.forEach((j, i) => {
    if (j.name.endsWith('_l')) a.q[i] = b.q[i];
  }); // the left arm or leg does something else; the trunk comes from the right side
  a.info.other = b.info;
  return a; // still measured on the right side: mirror x for the left
}
// given: the solved right side, when this call works out the left one in a mirror; the trunk then stays where it is.
function solveEven(sk, ex, t, given, x) {
  const s = sk.size,
    q = sk.joints.map(() => Q0),
    set = (n, r) => {
      q[sk.index.get(n)] = r;
    },
    info = {};
  const ta = x.arms ?? t,
    T = at(ex.trunk, t),
    legs = ex.legs,
    arms = ex.arms,
    L = at(legs, t),
    up = x.lift ? mul(x.lift, s) : [0, 0];
  // spine1 to spine5: each part of the back bends by itself, lowest first, for a back that rolls up bone by bone; `spine` alone shares its degrees out evenly
  const own5 = [1, 2, 3, 4, 5].map(k => T['spine' + k] || 0),
    all5 = own5.reduce((a, b) => a + b, 0);
  T.spine = (T.spine || 0) + all5 - BREATH[0] * (x.breath || 0);
  const bend = i => (T.spine - all5) / 5 + own5[i];
  const p = sk.p,
    hip0 = sub(p('thigh_r'), p('pelvis')),
    spine = ['spine_01', 'spine_02', 'spine_03', 'spine_04', 'spine_05'];
  const hand = given ? -1 : 1;
  let px = (T.x || 0) * s * hand,
    pelvis = add(mul([0, T.y ?? 0, T.z ?? 0], s), [0, ...up]),
    Rp = Q0,
    Rc = Q0,
    spines;
  // The back gives as well as the hips: `curl` degrees of the bend come from the spine, most of them low down. The trunk as a whole, hips to shoulders, keeps the lean `pitch`; the pelvis tips less, the ribs more, and the neck keeps the head where it was.
  const chainOf = curl => {
    let R = Q0,
      P = [0, 0, 0],
      prev = p('thigh_r');
    spine.forEach((n, i) => {
      P = add(P, qrot(R, sub(p(n), prev)));
      R = qmul(R, qaxis(X, rad(bend(i) + curl * CURL[i])));
      prev = p(n);
    });
    P = add(P, qrot(R, sub(p('upper_arm_r'), prev)));
    return deg(Math.atan2(P[2], P[1]));
  };
  const give = T.curl || 0,
    tuck = give ? chainOf(give) - chainOf(0) : 0;
  if (give) T.neck = (T.neck || 0) - (give - tuck);
  const setTrunk = pitch => {
    Rp = qaxis(X, rad(pitch - tuck));
    spines = spine.map((_, i) => {
      const r = qmul(qaxis(Y, rad((T.turn || 0) * sk.share.rotation[i]) * hand), qaxis(X, rad(bend(i) + give * CURL[i])));
      return T.side ? qmul(qaxis([0, 0, 1], rad(T.side * sk.share.side_bend[i]) * hand), r) : r;
    });
    Rc = spines.reduce(qmul, Rp);
    info.pitch = pitch;
  };
  // where a point of the resting chest (or pelvis) is now
  const onChest = c => {
    let R = Rp,
      P = pelvis,
      prev = p('pelvis');
    spine.forEach((n, i) => {
      P = add(P, qrot(R, sub(p(n), prev)));
      R = qmul(R, spines[i]);
      prev = p(n);
    });
    return add(P, qrot(R, sub(c, prev)));
  };
  const hipAt = () => add(pelvis, qrot(Rp, hip0));
  setTrunk(given ? given.pitch : T.pitch || 0);
  pelvis[0] = px;
  if (given) pelvis = [(px = -given.pelvis[0]), given.pelvis[1], given.pelvis[2]];
  if (T.back && !given) {
    const b = mul([0, T.back.y || 0, T.back.z || 0], s),
      now = onChest(bodyPoint(sk, [0, 1.24, -0.03]));
    pelvis = add(pelvis, [0, b[1] - now[1], b[2] - now[2]]);
  } // lying or leaning: the upper back rests on this point
  if (ex.legs.hips && !given) {
    const h = mul(vec(ex.legs.hips, t), s),
      r = qrot(Rp, hip0);
    pelvis = [px, h[1] - r[1], h[2] - r[2]];
  } // the hip joints stay on this point and the trunk turns about them

  // ---- arms: written as a function, because a balanced lift needs the hands to find the trunk
  const wrist0 = p('hand_r'),
    thick = Math.max(0, (at(ex.arms.round ?? FISTFUL, ta) || FISTFUL) - FISTFUL),
    thumb0 = mul(sk.anchors.palm_r.along, -1),
    hand0 = sub(p('middle_01_r'), wrist0),
    palmed = sub(sk.palm, mul(unit(sk.anchors.palm_r.back), thick)),
    hook = arms.fingers ? clamp(at(arms.hook ?? 1, ta), 0, 1) : 0, // 0: the fist holds the bar, 1: it lies on the shoulders and the fingers hook round it
    palm0 = hook
      ? add(palmed, mul(add(mul(unit(hand0), HOOK[0]), mul(unit(sk.anchors.palm_r.back), HOOK[1])), s * hook))
      : palmed;
  const A = at(arms, ta),
    pulley = ex.cable && mul(vec(ex.cable.pulley, t), s),
    ropeLen = (ex.cable?.rope || 0) * s;
  const armLength = arms.fit && len(chain(sk, 'forearm_r', sk.upper, sk.fore, 0, [A.bend, A.bend]).c); // shoulder to wrist at the elbow bend asked for
  if (x.breath) A.elevation = (A.elevation || 0) + BREATH[1] * x.breath;
  const solveArm = (flexion = A.flexion || 0) => {
    const trunk = Rc,
      own = arms.frame === 'chest';
    let S = onChest(p('upper_arm_r')),
      scap,
      out,
      grip,
      knot,
      thumb = arms.thumb && typeof arms.thumb !== 'string' ? unit(vec(arms.thumb, ta)) : X;
    const f0 = rad(flexion),
      f1 = rad(flexion + A.bend),
      across = A.fold === 'across';
    if (across) thumb = unit([0.15, Math.sin(f1), Math.cos(f1)]); // a swinging arm: it bends in the plane it swings in, thumb leading
    const turnIn = v => (own ? qrot(trunk, v) : v),
      laid = arms.on === 'floor' && ex.roll && floorUnder(at(ex.roll, t), s, hand),
      onFloor = v => (laid ? laid.turned(v) : v),
      pole = onFloor(turnIn(vec(A.elbow || { z: -1 }, ta)));
    if (own && arms.thumb && typeof arms.thumb !== 'string') thumb = turnIn(thumb);
    if (arms.rack && hook) for (const v of [pole, thumb]) lerp(v, qrot(trunk, v), hook).forEach((c, i) => (v[i] = c));
    const hold = arms.follow ? qpart(trunk, arms.follow) : Q0; // how much the open hands, and what lies in them, lean with the chest
    let Rh = arms.flat
        ? qmap(
            hand0,
            sk.anchors.palm_r.back,
            onFloor(qrot(hold, unit(vec(arms.flat, ta)))),
            onFloor(qrot(hold, arms.palm ? unit(vec(arms.palm, ta)) : Y)),
          )
        : null,
      gap = 0,
      miss = [0, 0, 0], // how far the handle was fetched to a hand that cannot reach it
      rise = 0,
      turnFold = 0,
      lean = 0, // how slantwise the handle lies in the fist, radians
      lift = 0,
      lastFore;
    const span = len(sk.upper) + len(sk.fore),
      face = unit(cross(hand0, thumb0)),
      oblique = angle(hand0, thumb0);
    for (let i = 0; i < (typeof arms.thumb === 'string' ? 80 : 24); i++) {
      if (arms.mode === 'reach') {
        grip =
          arms.on === 'chest'
            ? onChest(bodyPoint(sk, vec(arms.grip, ta)))
            : arms.on === 'pelvis'
              ? add(pelvis, qrot(Rp, sub(bodyPoint(sk, vec(arms.grip, ta)), p('pelvis'))))
              : laid
                ? laid.place(mul(vec(arms.grip, ta), s))
                : mul(vec(arms.grip, ta), s);
        if (arms.rack) {
          const c = onChest(bodyPoint(sk, vec(arms.rack, ta)));
          grip = [c[0], ...lerp(grip, c, hook).slice(1)];
        } // caught on the shoulders: from there on the bar goes with the chest
        if (arms.lift) grip[2] = arms.rail * s; // lift: the arms move the bar along the rails
        if (!Rh) Rh = qmap(hand0, thumb0, unit(sub(grip, S)), thumb);
        let W = sub(grip, qrot(Rh, palm0));
        const far = len(sub(W, S)),
          most = 0.992 * span;
        gap = far - armLength;
        if (!arms.fit && far > most) {
          const [dx, dy, dz] = sub(W, S),
            k = Math.sqrt(Math.max(0, most ** 2 - dx ** 2)) / Math.hypot(dy, dz);
          miss = [0, dy * (k - 1), dz * (k - 1)];
          W = add(S, [dx, dy * k, dz * k]);
        } else miss = [0, 0, 0]; // out of reach: the handle comes to the hand, which keeps its place along a bar
        out = limb(sk, 'forearm_r', sk.upper, sk.fore, S, W, pole, [0, 150]);
        out.W = W;
      } else {
        const f = rad(flexion),
          b = rad(A.abduction || 0) + lift,
          dir = turnIn([-Math.sin(b), -Math.cos(b) * Math.cos(f), Math.cos(b) * Math.sin(f)]);
        const fold = add(turnIn(across ? [0.2, Math.sin(f0), Math.cos(f0)] : vec(A.fold || { z: 1 }, ta)), [-turnFold, 0, 0]);
        out = swing(sk, 'forearm_r', sk.upper, sk.fore, dir, A.bend, fold);
        out.mid = add(S, qrot(out.upper, sk.upper));
        out.W = add(out.mid, qrot(out.lower, sk.fore));
        grip = Rh ? add(out.W, qrot(Rh, palm0)) : out.W;
      }
      if (A.width && Rh) {
        const miss = A.width * s + grip[0],
          k = Math.sin(rad(A.bend)) ** 2;
        turnFold += k * miss * 3.2;
        lift += (1 - k) * miss * 1.6;
      } // hands keep their place on a bar
      if (ropeLen) {
        const m = [0, grip[1], grip[2]],
          u = unit(sub(pulley, m));
        knot = add(m, mul(u, Math.sqrt(Math.max(1e-6, ropeLen ** 2 - grip[0] ** 2))));
        if (typeof arms.thumb === 'string')
          thumb = unit(add(mul(thumb, i ? 1.5 : 0), mul(unit(sub(knot, grip)), arms.thumb === 'knot' ? 1 : -1)));
      } // 'knot': the fists hold the two ends of the rope the way it hangs, thumbs towards the knot; 'end': thumbs towards the loose ends
      const hooked = () =>
        qmap(
          qrot(qaxis(face, rad(clamp(A.slant ?? 0, -45, 45))), thumb0),
          hand0,
          thumb,
          arms.rack ? qrot(trunk, unit(vec(arms.fingers, ta))) : turnIn(unit(vec(arms.fingers, ta))),
        );
      if (hook === 1) {
        // a hand bent far back under a bar on the shoulders: where it points is given, or arm and hand would each wait for the other
        lean = rad(clamp(A.slant ?? 0, -45, 45));
        Rh = hooked();
      } else if (!arms.flat) {
        const fore = (lastFore = unit(
          add(unit(sub(out.W, out.mid)), typeof arms.thumb === 'string' && i ? mul(lastFore, 2) : [0, 0, 0]),
        )); /* a fist on a loose rope settles slowly, or it would swing between two places */
        let h = unit(flat(fore, thumb));
        h = qrot(qaxis(thumb, rad(A.wrist || 0)), h); // a handle lies slantwise in a fist; the hand may take it up to 22 degrees straighter or more slanted to spare the wrist
        const most = rad(hook || arms.hook ? 22 : (arms.slant ?? 22));
        lean = clamp(angle(fore, thumb) - oblique, -most, most);
        Rh = qmap(qrot(qaxis(face, lean), thumb0), hand0, thumb, h);
        if (hook) Rh = qmul(Rh, qpart(qmul(qinv(Rh), hooked()), hook)); // on the way between fist and hook (clean)
      }
      // the shoulder blade follows a raised arm; the arm keeps its direction
      const local = qmul(qinv(trunk), out.upper),
        d = qrot(local, unit(sk.upper)),
        r = sk.drivers.shoulder_rhythm,
        g = x => clamp((x - r.from) * r.share, 0, r.limit);
      rise = g(deg(angle(sk.upper, d))) - 2 * g(deg(Math.asin(clamp(-d[2], 0, 1))));
      scap = sk.blade({ protraction: A.protraction || 0, elevation: A.elevation || 0 }, rise);
      S = onChest(scap.carry(p('upper_arm_r')));
      if (arms.mode !== 'reach') {
        out.mid = add(S, qrot(out.upper, sk.upper));
        out.W = add(out.mid, qrot(out.lower, sk.fore));
      }
    }
    grip = add(out.W, qrot(Rh, palm0));
    return { ...out, S, Rh, grip, knot, scap, thumb, gap, miss, lean, hold };
  };

  // ---- legs and the place of the pelvis
  const footR = (toeOut, tilt = 0) => {
    const rest = deg(Math.atan2(-sk.toe[0], sk.toe[2])),
      turn = qaxis(Y, -rad(toeOut - rest)),
      side = qrot(qaxis(Y, -rad(toeOut)), X);
    return qmul(qaxis(side, rad(tilt)), turn);
  };
  let leg, Rf, arm;
  const outDir = d => [-Math.sin(rad(d)), 0, Math.cos(rad(d))],
    toe = L.toeOut || 0,
    heel = L.heel || 0,
    flatFoot = footR(toe);
  const sole = legs.ankle && add(mul(vec(legs.ankle, t), s), [0, up[0], up[1]]);
  let ankle = legs.ankle && add(sole, [0, sk.sole, 0]);
  if (heel)
    ankle = add(
      ankle,
      L.tilt
        ? sub(qrot(footR(toe, L.tilt), sk.toe), qrot(footR(toe, heel + L.tilt), sk.toe))
        : sub(qrot(flatFoot, sk.toe), qrot(footR(toe, heel), sk.toe)),
    ); // heel up, turning about the ball of the foot
  if (legs.top) ankle = sub(sole, qrot(footR(toe, L.tilt), add(sk.toe, [0, 0.016 * s, 0]))); // the foot lies on the upper side of its toes: `ankle` is then the place under the toes, and the heel rises and sinks about it
  const legTo = (range, d) =>
    limb(sk, 'shin_r', sk.thigh, sk.shank, hipAt(), ankle, legs.knees ? vec(legs.knees, t) : outDir(L.kneesOut ?? d), range);
  const placeLegs = () => {
    Rf = footR(toe, heel + (L.tilt || 0));
    if (legs.mode === 'stance') {
      // knee bend given; the pelvis is placed so that the load stays over the middle of the foot
      const dist = len(chain(sk, 'shin_r', sk.thigh, sk.shank, 0, [L.knee, L.knee]).c),
        load = ankle[2] + (L.load ?? 0.052) * s;
      const bent = () => {
        leg = legTo([L.knee, L.knee], toe - 14 * (1 - clamp(L.knee / 60, 0, 1)));
      };
      if (given) {
        bent();
        return;
      } // a straight leg's kneecap points less outward than its foot; bent, the knee follows the toes
      const place = lean => {
        const h = qrot(Rp, hip0),
          dx = px + h[0] - ankle[0],
          r = Math.sqrt(dist ** 2 - dx ** 2);
        pelvis = sub([px, ankle[1] + r * Math.cos(lean), ankle[2] - r * Math.sin(lean)], [0, h[1], h[2]]);
        bent();
      };
      const loadZ = () => (arms.on === 'chest' ? onChest(bodyPoint(sk, vec(arms.grip, ta)))[2] : null);
      const other = legs.other?.straight === undefined ? null : at(legs.other, t),
        place2 = () => {
          if (legs.balance === 'pitch') {
            // squat: shins lean by a share of the knee bend, the trunk leans until the bar is over the foot
            const shin = rad(Math.min(L.shinMax ?? 38, L.knee * (L.shin ?? 0.33)));
            const settle = pitch => {
              setTrunk(pitch);
              place(
                root(
                  g => {
                    place(g);
                    return -(leg.mid[2] - ankle[2] - len(sk.shank) * Math.sin(shin) * Math.cos(rad(toe)) ** 0.5);
                  },
                  rad(-15),
                  rad(75),
                  26,
                ),
              );
              return loadZ() - load;
            };
            settle(root(settle, -12, 75, 24));
          } else if (legs.balance === 'shin') {
            // hinge, split squat: trunk lean and shin lean given, the hips go back as far as the knees ask
            const ahead = len(sk.shank) * Math.sin(rad(L.shin || 0));
            place(
              root(
                g => {
                  place(g);
                  return ankle[2] + ahead - leg.mid[2];
                },
                rad(-30),
                rad(60),
                26,
              ),
            );
          } else if (arms.rail !== undefined && !given)
            place(
              root(
                g => {
                  place(g);
                  return loadZ() - arms.rail * s;
                },
                rad(-25),
                rad(25),
                26,
              ),
            );
          else place(rad(L.lean || 0));
        };
      if (!other) return place2(); // else a step to the side: the hips move over the right foot until the left leg has the bend `straight`
      const far = len(chain(sk, 'shin_r', sk.thigh, sk.shank, 0, [other.straight, other.straight]).c),
        foot = add(mul([-other.ankle.x, other.ankle.y || 0, other.ankle.z || 0], s), [0, sk.sole + up[0], up[1]]);
      const miss = x => {
        px = x;
        place2();
        const h = qrot(Rp, hip0);
        return far - len(sub(foot, add(pelvis, [-h[0], h[1], h[2]])));
      };
      const mid = ankle[0] - qrot(Rp, hip0)[0],
        out = 0.97 * dist;
      miss(root(miss, Math.min(foot[0] + qrot(Rp, hip0)[0], mid + out), Math.max(ankle[0] - 0.1 * s, mid - out), 26));
    } else if (legs.mode === 'planted') leg = legTo([-5, 160], toe);
    else if (legs.mode === 'plank') {
      // ankles on the spot, hip bend from the trunk and knee bend given; the pelvis follows
      const f = rad(L.hip || 0),
        b = rad(L.abduction || 0),
        dir = [-Math.sin(b), -Math.cos(b) * Math.cos(f), Math.cos(b) * Math.sin(f)];
      leg = swing(
        sk,
        'shin_r',
        sk.thigh,
        sk.shank,
        qrot(Rp, dir),
        L.knee,
        qrot(Rp, L.turn ? qrot(qaxis(dir, rad(L.turn)), [0, -Math.sin(f), -Math.cos(f)]) : [0, -Math.sin(f), -Math.cos(f)]),
      ); // turn: as for a free leg
      const end = add(qrot(Rp, hip0), add(qrot(leg.upper, sk.thigh), qrot(leg.lower, sk.shank)));
      if (!given) pelvis = [px, ankle[1] - end[1], ankle[2] - end[2]];
      leg.mid = add(hipAt(), qrot(leg.upper, sk.thigh));
    } else {
      // free leg: thigh direction and knee bend given (leg extension, kneeling, hanging)
      const f = rad(L.flexion),
        b = rad(L.abduction || 0),
        dir = [-Math.sin(b), -Math.cos(b) * Math.cos(f), Math.cos(b) * Math.sin(f)],
        fold = legs.kneel ? [0, 0, -1] : [0, -Math.sin(f), -Math.cos(f)];
      leg = swing(sk, 'shin_r', sk.thigh, sk.shank, dir, L.knee, L.turn ? qrot(qaxis(dir, rad(L.turn)), fold) : fold); // turn: the whole leg about its own length, plus = toes out
      if (legs.kneel && !given) {
        const k = mul(vec(legs.kneel, t), s),
          h = sub(k, qrot(leg.upper, sk.thigh)),
          r = qrot(Rp, hip0);
        pelvis = [px, h[1] - r[1], h[2] - r[2]];
      }
      leg.mid = add(hipAt(), qrot(leg.upper, sk.thigh));
      Rf = qmul(
        leg.lower,
        qmul(qaxis(Y, -rad(L.footTurn ?? (legs.kneel ? 0 : FREE_FOOT))), sk.local('foot_r', { dorsiflexion: L.foot || 0 })),
      ); // footTurn: the foot against the shin, plus = toes out
    }
  };
  if (arms.rail !== undefined && legs.mode === 'planted' && arms.on === 'chest' && !arms.lift && !given)
    pelvis = add(pelvis, [0, 0, arms.rail * s - onChest(bodyPoint(sk, vec(arms.grip, ta)))[2]]); // a bar in a rack with rails only goes up and down: the body moves under it
  placeLegs();
  if (arms.fit && !given) {
    // the hands stay on a bar or the floor and the body moves until the elbows have the bend asked for
    const g = mul(vec(arms.grip, ta), s),
      move =
        arms.fit === 'lean'
          ? setTrunk
          : v => {
              pelvis = [px, v, pelvis[2]];
            },
      [lo, hi] = {
        height: [g[1] - 1.5 * s, g[1] - 0.54 * s],
        support: [0.09, 0.6].map(v => g[1] + v * s - onChest(p('upper_arm_r'))[1] + pelvis[1]),
        lean: [T.pitch - 15, T.pitch + 8],
        reach: [pelvis[1], pelvis[1] + 0.12 * s * Math.sign(g[1] - onChest(p('upper_arm_r'))[1])],
      }[arms.fit]; // hanging below the hands, held up by them, leaning, or only drawn to the hands where the arms are too short
    const miss = v => {
        move(v);
        placeLegs();
        return solveArm().gap;
      },
      up = miss(lo) > 0;
    let end = hi;
    if (miss(hi) > 0 === up)
      for (const k of [0.8, 0.6, 0.4, 0.2]) {
        const v = lo + (hi - lo) * k;
        if (miss(v) > 0 !== up) {
          end = v;
          break;
        }
      } // past the hands the arm gets longer again: both ends can miss to the same side
    miss(arms.fit === 'reach' && !up ? lo : root(miss, lo, end, 16));
  }
  if (arms.along) {
    // the bar slides along the front of the legs: find the arm angle that puts it there
    const gap = arms.along,
      hip = hipAt(),
      line = y => {
        if (gap.path) return ankle[2] + at(gap.path, t) * s; // a pull from the floor: the bar goes nearly straight up, the legs make way
        const [lo, hi, a, b] = y < leg.mid[1] ? [ankle, leg.mid, gap.ankle, gap.knee] : [leg.mid, hip, gap.knee, gap.hip],
          k = clamp((y - lo[1]) / (hi[1] - lo[1]), 0, 1);
        return lo[2] + (hi[2] - lo[2]) * k + (a + (b - a) * k) * s;
      };
    arm = solveArm(
      root(
        f => {
          const g = solveArm(f).grip;
          return g[2] - line(g[1]);
        },
        -45,
        40,
        12,
      ),
    );
  } else arm = solveArm();

  // ---- write the local rotations
  const Rpi = qinv(Rp);
  set('pelvis', Rp);
  spine.forEach((n, i) => set(n, spines[i]));
  for (const n of ['neck_01', 'neck_02', 'head']) set(n, qaxis(X, rad((T.neck || 0) / 3)));
  set('thigh_r', qmul(Rpi, leg.upper));
  const knee = qmul(qinv(leg.upper), leg.lower),
    rest = qmul(qinv(leg.lower), Rf);
  // a foot that points beside the knee is met by the bent knee's own turn, as far as it goes, then by the ankle
  const twist = clamp(deg(wrap(qtwist(rest, sk.j('shin_r').dof.rotation))), -28, 38) * clamp(deg(leg.bend) / 60, 0, 1),
    kr = qaxis(sk.j('shin_r').dof.rotation, rad(twist));
  set('shin_r', qmul(knee, kr));
  set('foot_r', qmul(qinv(kr), rest));
  if (heel) set('toes_r', qpart(qmul(qinv(Rf), L.tilt ? footR(toe, L.tilt) : flatFoot), L.toesFlat ?? 1));
  else if (L.toes) set('toes_r', sk.local('toes_r', { extension: L.toes }));
  const Rs = qmul(Rc, arm.scap.whole);
  for (const [n, r] of Object.entries(arm.scap.set)) set(n + '_r', r);
  set('upper_arm_r', qmul(qinv(Rs), arm.upper));
  set('forearm_r', qmul(qinv(arm.upper), arm.lower));
  const axis = sk.j('radius_r').dof.supination,
    need = qmul(qinv(arm.lower), arm.Rh);
  let sup = deg(wrap(qtwist(need, axis)));
  if (sup > 115) sup -= 360; // from palm up past the thumb to palm down and a little further, never the other way round
  const pron = qaxis(axis, rad(sup));
  set('radius_r', pron);
  set('hand_r', qmul(qinv(pron), need));
  const loose = x.loosen || 0,
    ring = ex.props?.find(p => p.kind === 'rings'),
    fist = mix(around(at(arms.round ?? FISTFUL, t) || FISTFUL, arm.lean), ENDWISE, at(arms.cupped ?? 0, t)),
    curl = arms.pinch
      ? PINCH
      : hook
        ? hook < 1
          ? mix(fist, HOOKED, hook)
          : HOOKED
        : arms.flat
          ? arms.curl
            ? { ...FLAT, ...CUPPED(arms.curl) }
            : FLAT
          : arms.open
            ? LOOSE
            : loose
              ? mix(fist, { ...LOOSE, thumb: [...LOOSE.thumb, ...LOOSE.open] }, loose)
              : fist;
  if (ring) {
    const way = dot(strapOf(ring, arm.grip, unit(arm.thumb), s), unit(sub(arm.mid, arm.grip))),
      more = row(ROUND_A_RING, way),
      share = way < 0 ? 1 : 1 - clamp(way * 4, 0, 1) * (1 - clamp((deg(arm.lean) - 9) / (TILT - 9), 0, 1)); // pushing, a fist square to the ring fits as it is
    for (const f in more) curl[f] = curl[f].map((a, i) => a + more[f][i] * share);
  }
  for (const f of ['index', 'middle', 'ring', 'little'])
    curl[f].forEach((a, i) => {
      const n = `${f}_0${i + 1}_r`,
        bend = sk.local(n, { flexion: a });
      set(n, i || !arms.open || arms.flat || !CLOSE[f] ? bend : qmul(qaxis(sk.anchors.palm_r.back, rad(CLOSE[f])), bend));
    });
  const wide = curl.open || curl.thumb.slice(3).concat(15, 11).slice(0, 2), // how far the thumb stands off, and its turn
    T0 = [...curl.thumb.slice(0, 3), ...wide];
  set('thumb_01_r', sk.local('thumb_01_r', { flexion: T0[0], abduction: T0[3], rotation: T0[4] }));
  set('thumb_02_r', sk.local('thumb_02_r', { flexion: T0[1] }));
  set('thumb_03_r', sk.local('thumb_03_r', { flexion: T0[2] }));
  for (const f of sk.drivers.follow) {
    const i = sk.index.get(f.joint + '_r'),
      o = sk.joints[i].pos,
      m = arm.scap.carry(f.point, sk.chain ? 2 : 0),
      a = unit(sub(f.point, o)),
      b = unit(sub(m, o)),
      c = cross(a, b);
    q[i] = len(c) < 1e-9 ? Q0 : qaxis(c, angle(a, b));
  }
  // The forearm can turn half a circle and a little more, so its parts share the angle itself: the shortest way round would throw the muscles to the other side.
  sk.joints.forEach((j, i) => {
    if (j.ease && j.name.endsWith('_r'))
      q[i] = sk.joints[j.ease[0]].name === 'radius_r' ? qaxis(axis, rad(sup * j.ease[1])) : qpart(q[j.ease[0]], j.ease[1]);
  });
  if (sk.chain) {
    const R = [];
    sk.joints.forEach((j, i) => {
      R.push(j.parent < 0 ? q[i] : qmul(R[j.parent], q[i]));
    });
    sk.joints.forEach((j, i) => {
      if (j.keeps !== undefined && j.name.endsWith('_r')) q[i] = qmul(qinv(R[j.parent]), R[j.keeps]);
    });
  } // riders: on their parent's bone, turned like the joint they keep to
  sk.joints.forEach((j, i) => {
    if (j.name.endsWith('_r')) {
      const [a, b, c, d] = q[i];
      q[sk.index.get(j.mirror)] = [a, -b, -c, d];
    }
  });

  const flexOf = (n, r) => dot(qlog(r), unit(sk.j(n).dof.flexion));
  Object.assign(info, {
    hip: hipAt(),
    knee: leg.mid,
    ankle: add(leg.mid, qrot(leg.lower, sk.shank)),
    shoulder: arm.S,
    socket: onChest(p('upper_arm_r')),
    elbow: arm.mid,
    wrist: arm.W,
    grip: arm.grip,
    palm: palm0,
    hold: arm.hold,
    thumb: arm.thumb,
    knot: arm.knot,
    pulley,
    pelvis,
    shin: leg.lower,
    foot: Rf,
    heel,
    front: onChest(bodyPoint(sk, [0, 1.2, 0.2])),
    back: arms.bar && onChest(bodyPoint(sk, vec(arms.bar, ta))),
    forearm: arm.lower,
    handR: arm.Rh,
    chest: Rc,
    kneeBend: deg(leg.bend),
    elbowBend: deg(arm.bend),
    hipBend: deg(angle(qrot(tuck ? qaxis(X, rad(info.pitch)) : Rp, [0, -1, 0]), sub(leg.mid, hipAt()))),
    spine: T.spine || 0,
    neck: T.neck || 0,
    curl: give,
    turn: T.turn || 0,
    side: T.side || 0,
    short: Math.max(Math.abs(arm.short), Math.abs(leg.short)),
    miss: arm.miss,
    lean: arm.lean,
    supination: sup,
    twist,
    tip: arms.tip === undefined ? undefined : at(arms.tip, ta), // how far a kettlebell has turned about its handle: 0 in line with the forearm, beyond the fingers, 90 on the back of the hand
    wristBend: deg(flexOf('hand_r', qmul(qinv(pron), need))),
    shoulderLift: deg(angle(qrot(Rc, [0, -1, 0]), sub(arm.mid, arm.S))),
    flatZ: legs.ankle && sole[2],
    floorY: legs.ankle ? sole[1] : 0,
    heelUp: heel ? dot(sub(qrot(Rf, HEEL(sk)), qrot(flatFoot, HEEL(sk))), Y) + ankle[1] - sole[1] - sk.sole : 0,
    plantar: heel + (L.tilt || 0) - deg(Math.atan2(leg.mid[2] - ankle?.[2], leg.mid[1] - ankle?.[1])),
    kneeUp: leg.mid[1] - 0.058 * s,
    shrug: dot(sub(arm.S, onChest(p('upper_arm_r'))), qrot(Rc, Y)), // heel over the floor or step, kneecap over the floor, shoulder joint over its resting place, metres
    line: deg(angle(side(sub(arm.S, hipAt())), side(sub(hipAt(), add(leg.mid, qrot(leg.lower, sk.shank)))))),
    thigh: deg(Math.atan2(leg.mid[2] - hipAt()[2], hipAt()[1] - leg.mid[1])), // shoulder, hip and ankle seen from the side: 0 is one straight line; thigh: 0 hangs down, 90 is level
  });
  return { q, root: sub(pelvis, p('pelvis')), info, t };
}
// A point on the back of the neck and shoulders is given for the male body; carry it with the shoulder joint on others.
function bodyPoint(sk, c) {
  const m = [-0.161066, 1.315096, 0.075001],
    b = sk.p('upper_arm_r');
  return add(b, mul(sub(c, m), b[1] / m[1]));
}

/** Named angles of the joints with limits, for checks. Only the ones that can be read off exactly or nearly so. */
export function readAngles(sk, pose) {
  const out = {},
    of = n => pose.q[sk.index.get(n)];
  for (const n of ['pelvis', 'spine_01', 'neck_01', 'forearm_r', 'radius_r', 'shin_r', 'foot_r', 'hand_r', 'thigh_r']) {
    const l = qlog(of(n)),
      e = Object.entries(sk.j(n).dof),
      a = e.map(([, v]) => unit(v));
    if (e.length === 1) {
      out[`${n}.${e[0][0]}`] = deg(dot(l, a[0]));
      continue;
    }
    // axes that are not square to each other: least squares on the rotation vector (exact for small second angles)
    const G = a.map(x => a.map(y => dot(x, y))),
      b = a.map(x => dot(x, l)),
      sol = solveSym(G, b);
    e.forEach(([k], i) => {
      out[`${n}.${k}`] = deg(sol[i]);
    });
  }
  return out;
}
function solveSym(G, b) {
  const n = b.length,
    M = G.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    const d = M[i][i] || 1e-9;
    for (let k = i; k <= n; k++) M[i][k] /= d;
    for (let j = 0; j < n; j++)
      if (j !== i) {
        const f = M[j][i];
        for (let k = i; k <= n; k++) M[j][k] -= f * M[i][k];
      }
  }
  return M.map(r => r[n]);
}
