// Where the weight of the body and of what it holds is. Shares of body weight and places along each segment: de Leva 1996, men.
import { add, sub, mul, lerp, len, unit } from './math.js';
const flip = v => [-v[0], v[1], v[2]];
export const BODY = 80; // kg, for the male figure
const PARTS = [
  ['upper_arm', 'forearm', 0.0271, 0.5772],
  ['forearm', 'hand', 0.0162, 0.4574],
  ['hand', 'middle_01', 0.0061, 0.79],
  ['thigh', 'shin', 0.1416, 0.4095],
  ['shin', 'foot', 0.0433, 0.4459],
  ['foot', 'toes', 0.0137, 0.6],
];
/** Points with weight: [kg, place]. load: { kg, at } where at is hands, hand (the right one), back, ankles or none. */
export function weights(sk, pose, load) {
  const W = sk.world(pose.q, pose.root),
    P = n => W.P[sk.index.get(n)],
    out = [],
    i = pose.info;
  for (const s of ['_r', '_l']) for (const [a, b, m, k] of PARTS) out.push([m * BODY, lerp(P(a + s), P(b + s), k)]);
  const mid = (a, b) => mul(add(P(a), P(b)), 0.5),
    hips = mid('thigh_r', 'thigh_l'),
    chest = mid('upper_arm_r', 'upper_arm_l');
  out.push(
    [0.1117 * BODY, lerp(hips, P('spine_02'), 0.35)],
    [0.1633 * BODY, lerp(P('spine_02'), P('spine_04'), 0.4)],
    [0.1596 * BODY, lerp(P('spine_04'), chest, 0.55)],
    [0.0694 * BODY, add(P('head'), mul(unit(sub(P('head'), P('neck_01'))), 0.06 * sk.size))],
  );
  if (load?.kg) {
    const l = i.other ? flip(i.other.grip) : flip(i.grip);
    if (load.at === 'back') out.push([load.kg, [i.pelvis[0], i.back[1], i.back[2]]]);
    else if (load.at === 'hand') out.push([load.kg, i.grip]);
    else if (load.at === 'ankles') out.push([load.kg / 2, i.ankle], [load.kg / 2, flip((i.other || i).ankle)]);
    else if (load.at === 'left ankle') out.push([load.kg, flip((i.other || i).ankle)]);
    else out.push([load.kg / 2, i.grip], [load.kg / 2, l]);
  }
  return out;
}
export const centre = list => {
  let m = 0,
    c = [0, 0, 0];
  for (const [k, p] of list) {
    m += k;
    c = add(c, mul(p, k));
  }
  return mul(c, 1 / m);
};
