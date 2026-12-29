// Facts about muscles that the body file does not hold. Right side, resting pose; the left is mirrored.
// Fans: the fibres run together at a tendon. Slants: wide muscles whose fibres run one known way.
import { add, sub, mul, len } from './math.js';
export const FAN = {
  pectoralis_major_clavicular: 'arm',
  pectoralis_major_sternocostal: 'arm',
  pectoralis_major_abdominal: 'arm',
  latissimus_dorsi: 'arm',
  teres_major: 'arm',
  trapezius_upper: 'acromion',
  trapezius_middle: 'acromion',
  trapezius_lower: 'acromion',
  deltoid_anterior: 'deltoid',
  deltoid_lateral: 'deltoid',
  deltoid_posterior: 'deltoid',
  infraspinatus: 'acromion',
  gluteus_medius: 'hip',
  gluteus_minimus: 'hip',
};
export const SLANT = {
  external_oblique: [0.55, -0.8, 0.2],
  internal_oblique: [-0.6, -0.75, 0],
  gluteus_maximus: [-0.72, -0.68, 0],
  serratus_anterior: [0.1, -0.35, 0.93],
  rectus_abdominis: [0, 1, 0],
  erector_spinae: [0, 1, 0],
};
export function pivots(model) {
  const P = n => model.joints.find(j => j.name === n).pos,
    arm = P('upper_arm_r'),
    low = sub(P('forearm_r'), arm),
    s = len(low) / 0.27;
  return {
    arm: add(arm, mul(low, 0.22)),
    deltoid: add(arm, mul(low, 0.5)),
    acromion: add(arm, [-0.01 * s, 0.035 * s, 0]),
    hip: add(P('thigh_r'), [-0.05 * s, 0.01 * s, 0]),
  };
}
