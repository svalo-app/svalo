// What each goal brings to a training week: exercises, sets, reps and the muscles it asks for.
export type Kind = 'health' | 'muscle' | 'lifts' | 'skills' | 'running' | 'cycling' | 'swimming' | 'climbing';
export const KINDS: Kind[] = ['health', 'muscle', 'lifts', 'skills', 'running', 'cycling', 'swimming', 'climbing'];

const LEGS = ['quads', 'hamstrings', 'glutes'];
const ARMS = ['biceps', 'triceps'];
const SHOULDERS = ['shoulders_front', 'shoulders_side', 'shoulders_rear'];
/** Hard sets a week. Building muscle needs more than getting stronger or staying well. */
const MORE = 10;
const NORMAL = 4;
/** The muscles a goal speaks about. Health leaves out arms and the other parts of the shoulders: every press and pull trains them a little. */
const MUSCLES: Record<Kind, string[]> = {
  health: ['chest', 'lats', 'upper_back', 'lower_back', 'shoulders_front', ...LEGS, 'abs'],
  muscle: ['chest', 'lats', 'upper_back', 'lower_back', ...SHOULDERS, ...ARMS, ...LEGS, 'calves', 'abs'],
  lifts: [...LEGS, 'lower_back', 'chest', 'triceps', 'shoulders_front', 'lats', 'upper_back'],
  skills: ['chest', 'lats', 'upper_back', 'shoulders_front', ...ARMS, 'abs', 'serratus', 'rotator_cuff'],
  running: [...LEGS, 'calves', 'abs'],
  cycling: [...LEGS, 'calves', 'lower_back', 'abs'],
  swimming: ['lats', 'chest', 'upper_back', 'triceps', 'shoulders_rear', 'rotator_cuff', 'quads', 'glutes', 'abs'],
  climbing: ['lats', 'upper_back', 'biceps', 'forearm_flexors', 'forearm_extensors', 'chest', 'abs'],
};
/** Hard sets a week to reach, per muscle. Of several goals the higher number counts. */
export function marksOf(kinds: Kind[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of kinds) for (const m of MUSCLES[k]) out[m] = Math.max(out[m] ?? 0, k === 'muscle' ? MORE : NORMAL);
  return out;
}

export interface Slot {
  part: 'upper' | 'lower' | 'core';
  /** Place in the workout, the lowest first. */
  order: number;
  /** The same movement as another slot. Two goals that share it do it once. */
  as?: string;
  /** The exercises that do it, the best first. The gym decides which one it becomes. */
  from: string[];
}
const slot = (part: Slot['part'], order: number, from: string, as?: string): Slot => ({
  part,
  order,
  from: from.split(' '),
  ...(as ? { as } : {}),
});
export const SLOTS = {
  jumps: slot('lower', 0, 'pogo-jump'),
  power: slot('lower', 0, 'box-jump vertical-jump'),
  hold: slot('upper', 1, 'l-sit hollow-hold'),
  handstand: slot('upper', 1, 'pike-push-up seated-dumbbell-press'),
  squat: slot('lower', 2, 'back-squat leg-press hack-squat flat-goblet-squat goblet-squat split-squat bodyweight-squat'),
  deadlift: slot('lower', 2, 'deadlift trap-bar-deadlift romanian-deadlift dumbbell-romanian-deadlift single-leg-glute-bridge'),
  press: slot('upper', 2, 'bench-press dumbbell-bench-press machine-chest-press dumbbell-floor-press push-up'),
  pullup: slot('upper', 2, 'pull-up lat-pulldown inverted-row dumbbell-row dumbbell-pullover band-row', 'pull'),
  pull: slot('upper', 3, 'lat-pulldown pull-up inverted-row dumbbell-row dumbbell-pullover band-row'),
  row: slot('upper', 3, 'seated-cable-row barbell-row one-arm-dumbbell-row inverted-row ring-row dumbbell-row band-seated-row'),
  bodyrow: slot('upper', 3, 'inverted-row ring-row one-arm-dumbbell-row dumbbell-row band-seated-row', 'row'),
  hinge: slot(
    'lower',
    3,
    'romanian-deadlift dumbbell-romanian-deadlift trap-bar-deadlift hip-thrust barbell-hip-thrust single-leg-glute-bridge glute-bridge',
  ),
  overhead: slot('upper', 3, 'seated-dumbbell-press overhead-press machine-shoulder-press standing-dumbbell-press pike-push-up'),
  dip: slot('upper', 3, 'dip bench-dip push-up'),
  oneleg: slot('lower', 4, 'split-squat reverse-lunge bodyweight-step-up'),
  onelegpress: slot('lower', 4, 'single-leg-press split-squat reverse-lunge', 'oneleg'),
  hang: slot('upper', 4, 'dead-hang'),
  incline: slot('upper', 4, 'incline-dumbbell-press dumbbell-fly cable-fly push-up'),
  legcurl: slot('lower', 5, 'lying-leg-curl seated-leg-curl hamstring-walkout'),
  legext: slot('lower', 5, 'leg-extension reverse-lunge bodyweight-squat'),
  glute: slot('lower', 5, 'hip-thrust barbell-hip-thrust single-leg-glute-bridge glute-bridge'),
  back: slot('lower', 5, 'back-extension ghd-hip-extension machine-back-extension superman'),
  calf: slot('lower', 6, 'single-leg-calf-raise calf-raise'),
  side: slot('upper', 6, 'lateral-raise cable-lateral-raise upright-row'),
  rear: slot('upper', 6, 'rope-face-pull reverse-fly cable-reverse-fly band-face-pull band-pull-apart barbell-rear-delt-row'),
  curl: slot('upper', 6, 'dumbbell-curl barbell-curl cable-curl chin-up'),
  triceps: slot('upper', 6, 'rope-pushdown dumbbell-overhead-extension bench-dip push-up diamond-push-up'),
  cuff: slot('upper', 7, 'cable-rotation side-lying-external-rotation band-external-rotation'),
  serratus: slot('upper', 7, 'scapular-push-up'),
  gripin: slot('upper', 7, 'wrist-curl barbell-wrist-curl'),
  gripout: slot('upper', 7, 'reverse-wrist-curl reverse-curl dumbbell-reverse-curl'),
  hipflexor: slot('core', 7, 'hanging-knee-raise lying-leg-raise'),
  abs: slot('core', 8, 'kneeling-rope-crunch hanging-leg-raise crunch'),
};
export type SlotId = keyof typeof SLOTS;
/** What fills up a muscle that is still below its mark. */
export const FILL: Record<string, SlotId> = {
  chest: 'incline',
  lats: 'pull',
  upper_back: 'row',
  lower_back: 'back',
  shoulders_front: 'overhead',
  shoulders_side: 'side',
  shoulders_rear: 'rear',
  biceps: 'curl',
  triceps: 'triceps',
  quads: 'legext',
  hamstrings: 'legcurl',
  glutes: 'glute',
  calves: 'calf',
  abs: 'abs',
  serratus: 'serratus',
  rotator_cuff: 'cuff',
  forearm_flexors: 'gripin',
  forearm_extensors: 'gripout',
};

/** From and to: reps, or seconds of a hold. */
export type Range = [number, number];
export interface Entry {
  slot: SlotId;
  sets: number;
  n: Range;
  /** Times a week at most. */
  times: number;
}
/** "squat 3 8-12 2": slot, sets, reps, times a week. What matters most comes first. */
const week = (...lines: string[]): Entry[] =>
  lines.map(line => {
    const [id, sets, reps, times] = line.split(' ') as [SlotId, string, string, string];
    const [from, to] = reps.split('-').map(Number) as [number, number?];
    return { slot: id, sets: Number(sets), n: [from, to ?? from], times: Number(times) };
  });
export const GOALS: Record<Kind, { days: number; week: Entry[] }> = {
  // days: more than this brings nothing for this goal alone.
  health: {
    days: 3,
    week: week(
      'squat 3 8-12 2',
      'press 3 8-12 2',
      'row 3 8-12 2',
      'hinge 3 8-12 2',
      'pull 2 8-12 2',
      'overhead 2 8-12 2',
      'abs 2 8-15 2',
    ),
  },
  muscle: {
    days: 4,
    week: week(
      'squat 3 6-10 2',
      'press 3 6-10 2',
      'row 3 8-12 2',
      'hinge 3 6-10 2',
      'pull 3 8-12 2',
      'overhead 2 8-12 1',
      'side 3 12-20 2',
      'curl 2 8-15 2',
      'triceps 2 8-15 2',
      'legcurl 2 8-15 1',
      'calf 3 10-15 2',
      'abs 2 8-15 2',
    ),
  },
  lifts: {
    days: 4,
    week: week(
      'squat 3 3-5 2',
      'press 3 3-5 3',
      'deadlift 3 3-5 1',
      'row 3 6-10 2',
      'hinge 2 6-8 1',
      'pull 2 8-12 1',
      'overhead 2 6-10 1',
      'triceps 2 8-12 2',
    ),
  },
  skills: {
    days: 3,
    week: week(
      'hold 4 10-20 3',
      'handstand 3 5-8 3',
      'pullup 3 4-8 3',
      'dip 3 5-8 2',
      'bodyrow 3 6-12 2',
      'cuff 2 12-15 2',
      'serratus 2 8-15 2',
    ),
  },
  running: {
    days: 2,
    week: week('jumps 3 10 2', 'squat 3 5-6 2', 'hinge 3 6-8 2', 'oneleg 2 8 2', 'calf 3 8-12 2'),
  },
  cycling: {
    days: 2,
    week: week('squat 3 4-8 2', 'onelegpress 3 4-8 2', 'hipflexor 3 6-10 2', 'calf 3 6-10 2', 'hinge 2 6-8 2'),
  },
  swimming: {
    days: 3,
    week: week(
      'pullup 3 4-8 2',
      'press 3 4-8 2',
      'power 3 5 2',
      'squat 3 4-6 2',
      'cuff 2 12-15 2',
      'row 2 8-12 1',
      'rear 2 12-15 2',
      'triceps 2 8-12 1',
      'abs 2 8-15 2',
    ),
  },
  climbing: {
    days: 2,
    week: week(
      'pullup 3 3-6 2',
      'hang 3 10-30 2',
      'row 3 6-10 2',
      'press 3 6-12 2',
      'gripout 2 12-20 2',
      'curl 2 6-10 1',
      'abs 2 8-15 2',
    ),
  },
};
/** They tire the legs outside the gym: at most two leg days a week beside them. */
export const LEG_SPORTS: Kind[] = ['running', 'cycling'];

/** Where two goals get in each other's way, and whether studies say so or only we. */
const CLASHES: { of: [Kind, Kind]; text: Clash; studies?: true }[] = [
  { of: ['running', 'muscle'], text: 'legs', studies: true },
  { of: ['cycling', 'muscle'], text: 'legs', studies: true },
  { of: ['running', 'lifts'], text: 'strength', studies: true },
  { of: ['cycling', 'lifts'], text: 'strength', studies: true },
  { of: ['skills', 'muscle'], text: 'holds' },
  { of: ['climbing', 'muscle'], text: 'climb' },
  { of: ['skills', 'climbing'], text: 'shoulders' },
  { of: ['skills', 'swimming'], text: 'shoulders' },
  { of: ['climbing', 'swimming'], text: 'shoulders' },
  { of: ['running', 'cycling'], text: 'two' },
];
type Clash = 'legs' | 'strength' | 'holds' | 'climb' | 'shoulders' | 'two';
/** Each text once, also when two pairs of goals have the same one. */
export const clashesOf = (kinds: Kind[]) =>
  CLASHES.filter(c => c.of.every(k => kinds.includes(k))).filter((c, k, all) => all.findIndex(o => o.text === c.text) === k);
