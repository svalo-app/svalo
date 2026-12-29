// Angles and distances that lifting guides talk about, read off a solved pose. Used to compare movements with references.
import { sub, unit, deg, qrot } from './math.js';
export const MEASURES = {
  knee: ['Knee bend', '°'],
  hip: ['Hip bend', '°'],
  shin: ['Shin lean, forward is plus', '°'],
  lean: ['Pelvis lean, forward is plus', '°'],
  spine: ['Spine bend', '°'],
  ribs: ['Trunk lean, forward is plus', '°'],
  curl: ['Back bends out of its hollow', '°'],
  elbow: ['Elbow bend', '°'],
  upperArm: ['Upper arm from the trunk, forward', '°'],
  armLift: ['Upper arm from the trunk', '°'],
  forearmTilt: ['Forearm from upright', '°'],
  barOverFoot: ['Bar in front of mid-foot', 'cm'],
  barToLeg: ['Middle of the bar in front of the leg bone', 'cm'],
  barDownShin: ['Bar below the knee, share of the shin', '%'],
  gripWidth: ['Hand distance, times shoulder width', '×'],
  gripBelowShoulder: ['Hands below the shoulder joint', 'cm'],
  thigh: ['Thigh from hanging down, forward', '°'],
  plantar: ['Foot pointed down from a right angle', '°'],
  chinOverBar: ['Chin above the bar', 'cm'],
  heelUp: ['Heel height', 'cm'],
  kneeUp: ['Knee off the floor', 'cm'],
  line: ['Bend in the line shoulder, hip, ankle', '°'],
  blade: ['Shoulder joint above its resting place', 'cm'],
  step: ['Step length, share of leg length', '%'],
  rearKneeUp: ['Rear knee off the floor', 'cm'],
  turn: ['Ribs turned', '°'],
  side: ['Spine bent to the side', '°'],
  thighOut: ['Thigh out to the side', '°'],
  jump: ['Feet off the floor', 'cm'],
  kneeGap: ['Distance between the knees', 'cm'],
  shoulderFlex: ['Upper arm forward from hanging down', '°'],
  wrist: ['Wrist bend', '°'],
  handsUnderShoulders: ['Hands in front of the shoulders', 'cm'],
  kneesUnderHips: ['Knees in front of the hips', 'cm'],
};
export function measure(sk, ex, pose) {
  const i = pose.info,
    g = i.grip,
    cm = 100 / sk.size,
    k = (g[1] - i.ankle[1]) / (i.knee[1] - i.ankle[1]),
    shin = sub(i.knee, i.ankle),
    fore = unit(sub(i.wrist, i.elbow)),
    arm = qrot([-i.chest[0], -i.chest[1], -i.chest[2], i.chest[3]], unit(sub(i.elbow, i.shoulder))),
    hip = i.hip;
  const [a, b, f] = k < 1 ? [i.ankle, i.knee, k] : [i.knee, hip, (g[1] - i.knee[1]) / (hip[1] - i.knee[1])],
    legZ = a[2] + (b[2] - a[2]) * f,
    wide = 2 * Math.abs(sk.p('upper_arm_r')[0]) + 0.08 * sk.size; // outer edge of the shoulder blades, about 4 cm outside each joint
  const W = sk.world(pose.q, pose.root),
    H = sk.index.get('head'),
    chin = W.P[H][1] + qrot(W.R[H], [0, -0.052 * sk.size, 0.101 * sk.size])[1],
    o = i.other,
    legLength = sk.p('thigh_r')[1] - sk.p('foot_r')[1];
  return {
    knee: i.kneeBend,
    hip: i.hipBend,
    shin: deg(Math.atan2(shin[2], shin[1])),
    lean: i.pitch,
    spine: i.spine,
    curl: i.curl,
    ribs: i.pitch + i.spine,
    elbow: i.elbowBend,
    upperArm: deg(Math.atan2(arm[2], -arm[1])),
    armLift: i.shoulderLift,
    forearmTilt: deg(Math.acos(Math.min(1, Math.abs(fore[1])))),
    barOverFoot: (g[2] - i.ankle[2]) * cm - 5.2,
    barToLeg: (g[2] - legZ) * cm,
    barDownShin: 100 * (1 - k),
    gripWidth: (2 * Math.abs(g[0])) / wide,
    gripBelowShoulder: (i.shoulder[1] - g[1]) * cm,
    chinOverBar: (chin - g[1]) * cm,
    heelUp: i.heelUp * cm,
    kneeUp: i.kneeUp * cm,
    line: i.line,
    thigh: i.thigh,
    plantar: i.plantar,
    blade: i.shrug * cm,
    step: o?.ankle ? (100 * (i.ankle[2] - (o.flatZ ?? o.ankle[2]))) / legLength : 0,
    rearKneeUp: o ? o.kneeUp * cm : 0,
    turn: i.turn,
    side: i.side,
    thighOut: deg(Math.atan2(Math.abs(i.knee[0] - i.hip[0]), i.hip[1] - i.knee[1])),
    jump: i.floorY * cm,
    kneeGap: 2 * Math.abs(i.knee[0]) * cm,
    shoulderFlex: deg(Math.atan2(i.elbow[2] - i.shoulder[2], i.shoulder[1] - i.elbow[1])),
    wrist: i.wristBend,
    handsUnderShoulders: (g[2] - i.shoulder[2]) * cm,
    kneesUnderHips: (i.knee[2] - i.hip[2]) * cm,
  };
}
/** Value of a reference row over the rep, from measure() at each frame: [lowest, highest]. list.turn is the frame at the turning point. */
export function over(list, { measure: m, at }) {
  const v = list.map(x => x[m]),
    lo = Math.min(...v),
    hi = Math.max(...v);
  if (at === 'change' && MEASURES[m][1] === '°') {
    const w = v.map(x => ((((x - v[0]) % 360) + 540) % 360) - 180); /* an arm straight up may read 179 or -179 */
    return Array(2).fill(Math.max(...w) - Math.min(...w));
  }
  const e = list.turn === undefined ? v.at(-1) : v[list.turn];
  return at === 'start'
    ? [v[0], v[0]]
    : at === 'end'
      ? [e, e]
      : at === 'most'
        ? [hi, hi]
        : at === 'least'
          ? [lo, lo]
          : at === 'change'
            ? [hi - lo, hi - lo]
            : [lo, hi];
}
