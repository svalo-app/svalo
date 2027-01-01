import { MORE, RARER } from './more';
import { valuesOf } from './origins';
import { asExercise, isOwn, type OwnExercise, otherPart } from './own';
import { baseId, recordId, setJoined, versionOf } from './versions';
// Muscle values here are our own estimates. Where body-viewer/data/muscle-sources.json has better ones, those are used.
export type Load = 'barbell' | 'pair' | 'single' | 'plates' | 'stack' | 'body' | 'band';
export interface Exercise {
  id: string;
  name: string;
  load: Load;
  /** What it needs: every group must be met by one of its parts (ids from gym/gym.ts). */
  needs: string[][];
  muscles: Record<string, number>;
  timed?: boolean;
  /** Lifts the whole body, so body weight is added to what is typed. */
  lifts?: boolean;
  /** A machine takes over part of the body weight: what is typed is taken off it. */
  helped?: boolean;
  /** A band or a box takes off a part of the body weight that nobody knows. Only the reps count, a weight never does. */
  aided?: boolean;
  /** One of the person's own bands helps, and each set can say which. */
  banded?: boolean;
  /** Only the way down can be trained: own body weight, a way to the top without the lift, and a safe end at the bottom. */
  negatives?: boolean;
  /** Skill comes before strength here. */
  practice?: 'fast' | 'balance' | 'bar';
  /** Done one side at a time; the reps are for each side. */
  sides?: boolean;
  /** Moves the body but trains no muscle hard, like jumping jacks. Never counts on the body map and is never offered instead of another. */
  light?: boolean;
  /** Less common. It stands after the others where both fit about as well. */
  rare?: boolean;
  /** Done with dumbbells or with nothing in the hands, which is 0 kg. So they are not among its needs. */
  bare?: boolean;
  /** No longer offered. Workouts and templates that have it keep it. */
  retired?: boolean;
  /** Not in this app's list. */
  unknown?: boolean;
  /** Made by the person, or by whoever sent a template or is coached. */
  own?: OwnExercise;
  /** Animated movement in body-viewer: exercise and variant. Not needed when it has the same id there. */
  motion?: [string, string?];
}
const x = (
  id: string,
  name: string,
  load: Load,
  needs: string[][],
  muscles: Record<string, number>,
  more: Partial<Exercise> = {},
): Exercise => ({ id, name, load, needs, muscles, ...more });

export const EXERCISES: Exercise[] = [
  x(
    'back-squat',
    'Back squat',
    'barbell',
    [['barbell'], ['rack']],
    { quads: 0.95, glutes: 0.9, adductors: 0.8, hamstrings: 0.25, lower_back: 0.45 },
    { motion: ['back-squat', 'full'] },
  ),
  x(
    'barbell-curl',
    'Barbell curl',
    'barbell',
    [['barbell', 'ez-bar']],
    { biceps: 0.95, forearm_extensors: 0.45, forearm_flexors: 0.4 },
    { motion: ['biceps-curl', 'barbell'] },
  ),
  x('barbell-row', 'Bent-over barbell row', 'barbell', [['barbell']], {
    lats: 0.85,
    upper_back: 0.85,
    biceps: 0.5,
    shoulders_rear: 0.5,
    traps: 0.5,
    forearm_flexors: 0.4,
    lower_back: 0.4,
  }),
  x(
    'bear-hold',
    'Bear hold',
    'body',
    [],
    { abs: 0.75, deep_core: 0.8, shoulders_front: 0.5, quads: 0.45, serratus: 0.4 },
    { timed: true },
  ),
  x('bench-press', 'Bench press', 'barbell', [['barbell'], ['flat-rack']], {
    chest: 0.95,
    triceps: 0.6,
    shoulders_front: 0.6,
    serratus: 0.2,
  }),
  x('cable-fly', 'Cable fly', 'stack', [['cable'], ['single-handle']], { chest: 0.9, shoulders_front: 0.4, serratus: 0.2 }),
  x(
    'chest-supported-row',
    'Chest-supported row',
    'plates',
    [['supported-row']],
    { upper_back: 0.95, lats: 0.8, biceps: 0.5, traps: 0.55, shoulders_rear: 0.55, forearm_flexors: 0.35 },
    { motion: ['chest-supported-row', 'machine'] },
  ),
  x(
    'chin-up',
    'Chin-up',
    'body',
    [['pull-up-bar']],
    { lats: 0.9, biceps: 0.75, upper_back: 0.6, traps: 0.35, forearm_flexors: 0.5 },
    { lifts: true },
  ),
  x(
    'concentration-curl',
    'Dumbbell concentration curl',
    'single',
    [['dumbbells'], ['bench']],
    { biceps: 0.95, forearm_extensors: 0.4, forearm_flexors: 0.3 },
    { sides: true },
  ),
  x('deadlift', 'Deadlift', 'barbell', [['barbell']], {
    glutes: 0.85,
    hamstrings: 0.7,
    lower_back: 0.8,
    quads: 0.5,
    traps: 0.55,
    upper_back: 0.5,
    forearm_flexors: 0.6,
    lats: 0.35,
    adductors: 0.45,
  }),
  x(
    'decline-bench-press',
    'Decline bench press',
    'barbell',
    [['barbell'], ['decline-bench']],
    {
      chest: 0.95,
      triceps: 0.6,
      shoulders_front: 0.4,
    },
    { motion: ['bench-press', 'decline'] },
  ),
  x(
    'delts-machine',
    'Delts machine',
    'stack',
    [['delts-machine']],
    { shoulders_side: 0.95, traps: 0.35, shoulders_front: 0.3 },
    { motion: ['lateral-raise', 'machine'] },
  ),
  x('dip', 'Dip', 'body', [['dip-stand']], { triceps: 0.85, chest: 0.75, shoulders_front: 0.6 }, { lifts: true }),
  x('dumbbell-bench-press', 'Flat dumbbell press', 'pair', [['dumbbells'], ['bench']], {
    chest: 0.95,
    triceps: 0.5,
    shoulders_front: 0.55,
    serratus: 0.2,
  }),
  x(
    'dumbbell-curl',
    'Dumbbell curl',
    'pair',
    [['dumbbells']],
    { biceps: 0.95, forearm_extensors: 0.45, forearm_flexors: 0.4 },
    { motion: ['biceps-curl', 'dumbbells'] },
  ),
  x('dumbbell-fly', 'Dumbbell chest fly', 'pair', [['dumbbells'], ['bench']], {
    chest: 0.95,
    shoulders_front: 0.4,
    biceps: 0.2,
  }),
  x('dumbbell-romanian-deadlift', 'Dumbbell Romanian deadlift', 'pair', [['dumbbells']], {
    hamstrings: 0.95,
    glutes: 0.85,
    lower_back: 0.5,
    adductors: 0.45,
    forearm_flexors: 0.5,
    traps: 0.3,
  }),
  x(
    'forward-lunge',
    'Alternating forward lunge',
    'pair',
    [],
    { quads: 0.9, glutes: 0.8, adductors: 0.5, hamstrings: 0.3, hip_abductors: 0.3 },
    { sides: true, bare: true },
  ),
  x('ghd-hip-extension', 'Hip extension on a GHD', 'body', [['ghd']], { glutes: 0.85, hamstrings: 0.8, lower_back: 0.65 }),
  x('goblet-squat', 'Goblet squat, heels raised', 'single', [['dumbbells', 'kettlebells'], ['barbell']], {
    quads: 0.95,
    glutes: 0.55,
    adductors: 0.5,
    abs: 0.25,
  }),
  x('hack-squat', 'Hack squat', 'plates', [['hack-squat']], { quads: 0.95, glutes: 0.6, adductors: 0.45 }),
  x(
    'hammer-curl',
    'Hammer curl',
    'pair',
    [['dumbbells']],
    { biceps: 0.85, forearm_extensors: 0.6, forearm_flexors: 0.35 },
    { motion: ['biceps-curl', 'hammer'] },
  ),
  x('hamstring-walkout', 'Hamstring walkout', 'body', [], { hamstrings: 0.85, glutes: 0.65, lower_back: 0.3 }),
  x(
    'hanging-knee-raise', // the id is older than the name; the one on a bar is 'bar-knee-raise'
    'Knee raise on the stand',
    'body',
    [['dip-stand']],
    { abs: 0.8, hip_flexors: 0.8, obliques: 0.55 },
    { motion: ['captains-chair'] },
  ),
  x('hanging-leg-raise', 'Hanging leg raise', 'body', [['pull-up-bar']], {
    abs: 0.9,
    hip_flexors: 0.85,
    obliques: 0.5,
    forearm_flexors: 0.4,
  }),
  x('hip-abduction', 'Hip abduction', 'stack', [['hip-abduction']], { hip_abductors: 0.95, glutes: 0.5 }),
  x(
    'hip-thrust',
    'Hip thrust machine',
    'plates',
    [['hip-thrust']],
    { glutes: 0.95, hamstrings: 0.45, adductors: 0.35 },
    { motion: ['hip-thrust', 'machine'] },
  ),
  x(
    'incline-dumbbell-press',
    'Incline dumbbell press',
    'pair',
    [['dumbbells'], ['bench']],
    { chest: 0.85, shoulders_front: 0.7, triceps: 0.5, serratus: 0.2 },
    { motion: ['dumbbell-bench-press', 'incline'] },
  ),
  x('inverted-row', 'Australian pull-up', 'body', [['rack', 'rings']], {
    upper_back: 0.9,
    lats: 0.75,
    biceps: 0.55,
    shoulders_rear: 0.55,
    traps: 0.5,
    forearm_flexors: 0.35,
  }),
  x(
    'kneeling-rope-crunch',
    'Kneeling cable crunch',
    'stack',
    [['cable'], ['rope']],
    { abs: 0.95, obliques: 0.6, deep_core: 0.35 },
    { motion: ['kneeling-rope-crunch'] },
  ),
  x(
    'landmine-throw',
    'Half-kneeling landmine throw',
    'single',
    [['t-bar'], ['barbell']],
    { shoulders_front: 0.85, triceps: 0.6, chest: 0.5, serratus: 0.5, obliques: 0.4 },
    { sides: true },
  ),
  x(
    'lat-pulldown',
    'Lat pulldown',
    'stack',
    [['lat-seat'], ['wide-bar']],
    { lats: 0.95, upper_back: 0.6, biceps: 0.55, traps: 0.4, shoulders_rear: 0.4, forearm_flexors: 0.35 },
    { motion: ['lat-pulldown'] },
  ),
  x('lateral-raise', 'Dumbbell lateral raise', 'pair', [['dumbbells']], {
    shoulders_side: 0.95,
    traps: 0.4,
    shoulders_front: 0.3,
  }),
  x(
    'leg-extension',
    'Leg extension',
    'stack',
    [['leg-extension']],
    { quads: 0.95, hip_flexors: 0.2 },
    { motion: ['leg-extension'] },
  ),
  x('leg-press', 'Leg press', 'stack', [['leg-press']], { quads: 0.95, glutes: 0.7, adductors: 0.55, hamstrings: 0.2 }),
  x('lying-leg-curl', 'Lying leg curl', 'stack', [['lying-leg-curl']], { hamstrings: 0.95, calves: 0.35 }),
  x('machine-chest-press', 'Machine chest press', 'plates', [['chest-press']], {
    chest: 0.9,
    triceps: 0.55,
    shoulders_front: 0.55,
  }),
  x(
    'one-arm-dumbbell-row',
    'One-arm dumbbell row',
    'single',
    [['dumbbells'], ['bench']],
    { lats: 0.9, upper_back: 0.75, biceps: 0.5, shoulders_rear: 0.45, traps: 0.4, forearm_flexors: 0.4 },
    { sides: true },
  ),
  x('overhead-press', 'Barbell overhead press', 'barbell', [['barbell'], ['rack']], {
    shoulders_front: 0.95,
    shoulders_side: 0.7,
    triceps: 0.65,
    traps: 0.4,
    serratus: 0.4,
    abs: 0.25,
  }),
  x(
    'overhead-rope-extension',
    'Overhead rope extension',
    'stack',
    [['cable'], ['rope']],
    {
      triceps: 0.95,
      shoulders_front: 0.2,
    },
    { motion: ['overhead-triceps-extension', 'rope'] },
  ),
  x(
    'pallof-press',
    'Pallof press',
    'band',
    [['band'], ['rack', 'cable']],
    { obliques: 0.85, deep_core: 0.7, abs: 0.5 },
    { sides: true },
  ),
  x(
    'patrick-step-up',
    'Patrick step-up',
    'pair',
    [['box']],
    { quads: 0.9, glutes: 0.4, calves: 0.3 },
    { sides: true, bare: true },
  ),
  x('pec-deck', 'Pec deck', 'stack', [['pec-deck']], { chest: 0.95, shoulders_front: 0.35 }),
  x('plank', 'Plank', 'body', [], { abs: 0.8, deep_core: 0.85, obliques: 0.5, shoulders_front: 0.3 }, { timed: true }),
  x('pogo-jump', 'Pogo jump', 'body', [], { calves: 0.75, shins: 0.3, peroneals: 0.3 }),
  x('preacher-curl', 'Preacher curl', 'barbell', [['preacher'], ['ez-bar', 'barbell']], {
    biceps: 0.95,
    forearm_extensors: 0.4,
    forearm_flexors: 0.4,
  }),
  x(
    'pull-up',
    'Pull-up',
    'body',
    [['pull-up-bar']],
    { lats: 0.95, upper_back: 0.65, biceps: 0.6, traps: 0.4, shoulders_rear: 0.35, forearm_flexors: 0.5, abs: 0.2 },
    { lifts: true },
  ),
  x('push-up', 'Push-up', 'body', [], { chest: 0.9, triceps: 0.65, shoulders_front: 0.6, serratus: 0.4, abs: 0.3 }),
  x(
    'romanian-deadlift',
    'Romanian deadlift',
    'barbell',
    [['barbell']],
    { hamstrings: 0.95, glutes: 0.85, lower_back: 0.6, adductors: 0.45, forearm_flexors: 0.5, upper_back: 0.3, traps: 0.35 },
    { motion: ['romanian-deadlift'] },
  ),
  x(
    'rope-face-pull',
    'Rope face pull',
    'stack',
    [['cable'], ['rope']],
    { shoulders_rear: 0.95, traps: 0.65, upper_back: 0.65, rotator_cuff: 0.6, shoulders_side: 0.3, biceps: 0.35 },
    { motion: ['rope-face-pull'] },
  ),
  x(
    'rope-pushdown',
    'Rope pushdown',
    'stack',
    [['cable'], ['rope']],
    { triceps: 0.95, forearm_extensors: 0.3 },
    { motion: ['rope-pushdown'] },
  ),
  x('rotary-calf', 'Rotary calf machine', 'stack', [['rotary-calf']], { calves: 0.95, peroneals: 0.3 }),
  x(
    'scapular-pull-up',
    'Scapular pull-up',
    'body',
    [['pull-up-bar']],
    { traps: 0.7, lats: 0.55, upper_back: 0.4, forearm_flexors: 0.4 },
    { lifts: true },
  ),
  x('scapular-push-up', 'Scapular push-up', 'body', [], { serratus: 0.9, chest: 0.3, shoulders_front: 0.3 }),
  x('seated-cable-row', 'Seated cable row', 'stack', [['row-seat'], ['v-bar']], {
    upper_back: 0.9,
    lats: 0.85,
    biceps: 0.5,
    traps: 0.55,
    shoulders_rear: 0.5,
    forearm_flexors: 0.35,
  }),
  x('seated-calf-raise', 'Seated calf raise', 'plates', [['seated-calf']], { calves: 0.9, peroneals: 0.3 }),
  x(
    'seated-dumbbell-press',
    'Seated dumbbell press',
    'pair',
    [['dumbbells'], ['bench']],
    { shoulders_front: 0.95, shoulders_side: 0.75, triceps: 0.65, traps: 0.35, serratus: 0.35, rotator_cuff: 0.3 },
    { motion: ['seated-dumbbell-press'] },
  ),
  x('seated-leg-curl', 'Seated hamstring curl', 'stack', [['seated-leg-curl']], { hamstrings: 0.95, calves: 0.3 }),
  x('single-leg-calf-raise', 'Single-leg calf raise', 'body', [], { calves: 0.95, peroneals: 0.4 }, { sides: true }),
  x('spanish-squat', 'Spanish squat', 'band', [['band'], ['rack']], { quads: 0.95, glutes: 0.3 }, { timed: true }),
  x(
    'split-squat',
    'Bulgarian split squat',
    'pair',
    [['bench']],
    { quads: 0.9, glutes: 0.85, adductors: 0.5, hamstrings: 0.3, hip_abductors: 0.35 },
    { sides: true, bare: true },
  ),
  x('t-bar-row', 'T-bar row', 'single', [['t-bar'], ['barbell']], {
    upper_back: 0.95,
    lats: 0.85,
    biceps: 0.5,
    traps: 0.55,
    shoulders_rear: 0.5,
    lower_back: 0.45,
    forearm_flexors: 0.4,
  }),
  x(
    'trap-bar-deadlift',
    'Trap bar deadlift',
    'barbell',
    [['trap-bar']],
    {
      quads: 0.75,
      glutes: 0.85,
      hamstrings: 0.55,
      lower_back: 0.6,
      traps: 0.55,
      forearm_flexors: 0.6,
      adductors: 0.45,
    },
    { motion: ['deadlift', 'trap-bar'] },
  ),
  x(
    'weighted-dip',
    'Dip with a belt',
    'body',
    [['dip-stand'], ['dip-belt']],
    { triceps: 0.85, chest: 0.8, shoulders_front: 0.6 },
    { lifts: true, motion: ['dip'] },
  ),
  ...MORE.map(([id, name, load, needs, more]) => x(id, name, load, needs, {}, more)),
  ...RARER.map(([id, name, load, needs, more]) => x(id, name, load, needs, {}, { ...more, rare: true })),
];
/** The exercises to pick from. EXERCISES also knows those that were offered once. */
export const OFFERED = EXERCISES.filter(e => !e.retired);
/** An exercise that is not here offers nothing, so no biceps curl. */
const NEGATIVES = ['pull-up', 'chin-up', 'dip', 'push-up', 'inverted-row', 'ring-row', 'nordic-curl', 'pistol-squat'];
/** A new exercise belongs here when it is fast, needs balance under load, or has back and hips hold a heavy bar. */
const PRACTICE: Record<NonNullable<Exercise['practice']>, string[]> = {
  fast: [
    'kettlebell-swing',
    'one-arm-kettlebell-swing',
    'push-press',
    'dumbbell-push-press',
    'thruster',
    'kettlebell-thruster',
    'dumbbell-thruster',
    'power-clean',
    'hang-power-clean',
    'clean',
    'power-snatch',
    'snatch',
    'push-jerk',
    'split-jerk',
    'clean-and-jerk',
    'hang-power-snatch',
    'kettlebell-clean',
    'kettlebell-snatch',
    'tuck-jump',
    'jump-squat',
    'dumbbell-snatch',
    'bar-muscle-up',
    'barbell-sumo-deadlift-high-pull',
    'kettlebell-sumo-high-pull',
    'depth-jump',
    'box-jump',
    'jump-lunge',
  ],
  balance: [
    'overhead-squat',
    'kettlebell-windmill',
    'turkish-get-up',
    'kettlebell-bottoms-up-press',
    'handstand-push-up',
    'pistol-squat',
    'dumbbell-pistol-squat',
    'shrimp-squat',
    'barbell-single-leg-deadlift',
    'ring-dip',
    'ring-push-up',
    'ring-support-hold',
    'ring-chest-fly',
  ],
  bar: [
    'back-squat',
    'box-squat',
    'zercher-squat',
    'deadlift',
    'sumo-deadlift',
    'romanian-deadlift',
    'stiff-leg-deadlift',
    'snatch-grip-deadlift',
    'deficit-deadlift',
    'good-morning',
    'seated-good-morning',
    'barbell-jefferson-curl',
  ],
};
const practice = new Map(
  Object.entries(PRACTICE).flatMap(([why, l]) => l.map(id => [id, why as keyof typeof PRACTICE] as const)),
);
for (const e of EXERCISES) {
  const why = practice.get(e.id);
  if (why) e.practice = why;
  // Looked up when first asked for: the values of all 512 at the start took time before the first picture.
  const ours = e.muscles;
  const is = (more: PropertyDescriptor) => Object.defineProperty(e, 'muscles', { enumerable: true, configurable: true, ...more });
  is({
    get() {
      const value = valuesOf(e.id) ?? ours;
      is({ value });
      return value;
    },
  });
  if (NEGATIVES.includes(e.id)) e.negatives = true;
}
const byId = new Map(EXERCISES.map(e => [e.id, e]));
/** By id. A version, "pull-up~grip:wide", is made from its exercise the first time it is asked for. */
export const exercise = (id: string): Exercise => {
  const e = byId.get(id);
  if (e) return e;
  const base = byId.get(baseId(id)) ?? strange(baseId(id));
  const v = id === base.id ? base : { ...versionOf(base, id), muscles: valuesOf(id) ?? base.muscles };
  byId.set(id, v);
  return v;
};
let made: OwnExercise[] = [];
const theirs: Record<'link' | 'client' | 'turns', OwnExercise[]> = { link: [], client: [], turns: [] };
const guests = () => [...theirs.client, ...theirs.link, ...theirs.turns];
function know() {
  for (const id of byId.keys()) if (isOwn(id)) byId.delete(id);
  for (const o of [...guests(), ...made]) byId.set(o.id, asExercise(o));
  // Joined only to one that this version of the app has.
  const now = made.filter(o => o.now && EXERCISES.some(e => e.id === o.now));
  setJoined(now.map(o => [o.id, o.now!]));
  for (const o of now) byId.set(o.id, byId.get(o.now!)!);
}
/** The person's own exercises, after every change of them. */
export function setOwn(list: OwnExercise[]) {
  if (list === made) return;
  made = list;
  know();
}
/** Exercises of somebody else that are on a screen now: of a template that came by link, of a client, or of somebody whose phone is in sync. They are only shown, never offered. */
export function setGuests(from: 'link' | 'client' | 'turns', list: OwnExercise[]) {
  theirs[from] = list;
  know();
}
/** What strangers and clients called theirs. */
export const guestNames = () => guests().flatMap(o => [o.name, o.other?.name ?? '']);
/** The person's own exercises that are still offered. */
export const ownOffered = (): Exercise[] => made.map(o => exercise(o.id)).filter(e => e.own && !e.retired);
/** Those of the client whose gym is on the screen. */
export const guestsOffered = (): Exercise[] => theirs.client.map(o => exercise(o.id)).filter(e => e.own && !e.retired);
/** Equipment outside our list that this gym has, as parts. Without a gym: all there is. */
export const otherParts = (gym?: string) =>
  [...guests(), ...made].filter(o => o.other && (!gym || o.other.gyms.includes(gym))).map(otherPart);
/** What the person called such equipment. */
export const otherName = (part: string) => [...guests(), ...made].find(o => o.other && otherPart(o) === part)?.other?.name;
/** Everything to pick from: ours, then the person's own. */
export const offered = (): Exercise[] => (made.length ? [...OFFERED, ...ownOffered()] : OFFERED);
/** An id this app does not know, from a newer app or another device. Shown by its id, so the workout it is in still opens. The id of somebody's own exercise says nothing. */
const strange = (id: string): Exercise => ({
  id,
  name: isOwn(id) ? 'Custom exercise' : id.replaceAll('-', ' '),
  load: 'single',
  needs: [],
  muscles: {},
  unknown: true,
});
export const record = (id: string) => recordId(exercise(baseId(id)), id);

/** The coarse groups people pick by, made of the finer muscles the body map uses. */
export const REGIONS: { id: string; name: string; muscles: string[] }[] = [
  { id: 'chest', name: 'Chest', muscles: ['chest', 'serratus'] },
  { id: 'back', name: 'Back', muscles: ['lats', 'upper_back', 'traps', 'lower_back'] },
  { id: 'shoulders', name: 'Shoulders', muscles: ['shoulders_side', 'shoulders_front', 'shoulders_rear', 'rotator_cuff'] },
  { id: 'biceps', name: 'Biceps', muscles: ['biceps', 'forearm_flexors', 'forearm_extensors'] },
  { id: 'triceps', name: 'Triceps', muscles: ['triceps'] },
  { id: 'quads', name: 'Quads', muscles: ['quads'] },
  { id: 'hamstrings', name: 'Hamstrings', muscles: ['hamstrings'] },
  { id: 'glutes', name: 'Glutes', muscles: ['glutes', 'hip_abductors', 'adductors'] },
  { id: 'calves', name: 'Calves', muscles: ['calves', 'peroneals', 'shins'] },
  { id: 'core', name: 'Core', muscles: ['abs', 'obliques', 'deep_core', 'hip_flexors'] },
];
export const region = (id: string) => REGIONS.find(r => r.id === id)!;
export const regionOf = (muscle: string) => REGIONS.find(r => r.muscles.includes(muscle));
/** Trains a region when one of its muscles is a main muscle (0.7 or more, as in the effort model). */
export const trains = (e: Exercise, regionId: string) => region(regionId).muscles.some(m => (e.muscles[m] ?? 0) >= 0.7);
export const mainMuscle = (e: Exercise) => Object.entries(e.muscles).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
