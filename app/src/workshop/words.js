import { decimal, T } from './lang.js';
// Plain words for what the check found, for equipment and for paces. No page code.
export const GEAR_NAME = {
  barbell: 'barbell',
  dumbbells: 'dumbbells',
  safetybar: 'safety bar',
  trapbar: 'trap bar',
  kettlebell: 'kettlebell',
  goblet: 'weight in both hands',
  ball: 'ball',
  footbell: 'kettlebell on the foot',
  wheel: 'ab wheel',
  landmine: 'landmine bar',
  tbar: 'T-bar',
  seat: 'seat',
  backrest: 'backrest',
  bench: 'bench',
  flatbench: 'flat bench',
  slant: 'sloping pad',
  slab: 'bench',
  box: 'box',
  step: 'step',
  mat: 'mat',
  wedge: 'heel wedge',
  wall: 'wall',
  post: 'post',
  cables: 'cables',
  tower: 'cable tower',
  lowtower: 'low cable tower',
  backtower: 'cable tower behind',
  latbar: 'wide bar',
  cablebar: 'cable bar',
  vhandle: 'V handle',
  anchor: 'band post',
  rings: 'rings',
  highbar: 'pull-up bar',
  rackbar: 'bar in a rack',
  dipbars: 'dip bars',
  sidegrips: 'side grips',
  grips: 'grips',
  grabbar: 'bar to hold',
  support: 'support',
  smith: 'Smith machine',
  slide: 'sliding pad',
  captain: "captain's chair",
  levers: 'machine arms',
  leglever: 'leg pad',
  backlever: 'back pad',
  hiplever: 'hip pad',
  footplate: 'foot plate',
  curlarm: 'curl machine arm',
  calfarm: 'calf machine arm',
  armpads: 'arm pads',
  shoulderpads: 'shoulder pads',
  preacher: 'preacher pad',
  rowbench: 'row bench',
  kneepads: 'knee pads',
  kneebar: 'knee bar',
  thighpads: 'thigh pads',
  rollers: 'ankle rollers',
  ghd: 'hip pad',
  anklepivot: 'ankle plate',
  kneeband: 'band behind the knees',
  footband: 'band under the foot',
  kneelband: 'band under the knee',
  hipband: 'band under the hips',
  assist: 'assist platform',
  platehold: 'weight plate',
  rackbell: 'kettlebell on the forearm',
  rackbells: 'kettlebells on the forearms',
  bells: 'two kettlebells',
  sidebell: 'kettlebell beside the leg',
  hammerbell: 'dumbbell held at one end',
  dumbbellends: 'dumbbell held by both ends',
  hipbell: 'dumbbell on the hips',
  pinchplates: 'plates between the fingers',
  landminearc: 'landmine bar, side to side',
  handle: 'cable handle',
  parallelbar: 'parallel handles',
  pressarm: 'triceps machine arms',
  pullover: 'pullover machine arms',
  sliders: 'sliders under the heels',
  chair: 'chair',
  ghr: 'glute-ham bench',
  ghdup: 'glute-ham bench, face up',
  sidebench: 'side bend bench',
  calfplate: 'plate under the toes',
  calfslide: 'sliding pad with a toe plate',
  palmplate: 'plate between the palms',
  platecarry: 'weight plate in both hands',
  backplate: 'weight plate on the back',
  gobletside: 'dumbbell at the chest',
  topbell: 'dumbbell in the left hand',
  turnbar: 'barbell that turns with the body',
  wristroller: 'wrist roller',
  smithside: 'Smith machine from the side',
  incline: 'sloping bench',
  donkey: 'donkey calf raise machine',
  kickback: 'glute kickback machine',
  swivel: 'torso rotation machine',
  beltsquat: 'belt squat machine',
  bands: 'bands in the hands',
  bandline: 'band in one hand',
  handband: 'band between the hands',
  ankleband: 'band at the ankle',
  footpull: 'band under both feet',
  footloop: 'loop band round the feet',
  thighloop: 'loop band round the thighs',
  onekneeband: 'band behind one knee',
  toeslide: 'slider under the toes',
  footstraps: 'straps for the feet',
  footrings: 'rings for the feet',
  rower: 'rowing machine',
  skierg: 'ski erg',
  skiprope: 'skipping rope',
  backband: 'band round the back',
  station: 'machine frame',
};
export const PACE_NAME = {
  squat: 'Squat',
  hinge: 'Hip hinge',
  'floor-pull': 'Lift from the floor',
  'press-down': 'Bench press',
  'press-up': 'Overhead press',
  row: 'Row',
  pulldown: 'Pulldown',
  'pull-up': 'Pull-up',
  curl: 'Curl',
  'curl-long': 'Curl, slow way back',
  raise: 'Side raise',
  open: 'Fly',
  'leg-machine': 'Leg extension',
  'leg-press': 'Leg press',
  calf: 'Calf raise',
  bridge: 'Hip thrust',
  trunk: 'Crunch',
  small: 'Short movement',
  reach: 'Slow and even',
  'sway-to-side': 'From side to side',
  kick: 'Quick kicks',
  lunge: 'Lunge',
  'step-up': 'Step-up',
  'slow-down': 'Slow lowering',
  hold: 'Hold',
  drive: 'Push press',
  swing: 'Kettlebell swing',
  clean: 'Clean',
  jump: 'Jump',
  throw: 'Throw',
};
const cap = s => s[0].toLocaleUpperCase() + s.slice(1);
const part = s => {
  const pad = s.endsWith(' pad');
  const k = pad ? s.slice(0, -4) : s;
  if (Object.hasOwn(GEAR_NAME, k))
    return pad && !/pad/.test(GEAR_NAME[k]) ? T('{what} pad', { what: T(GEAR_NAME[k]) }) : T(GEAR_NAME[k]);
  return T(s === 'trunk' ? 'upper body' : s);
};
const JOINT = {
  pelvis: 'hips',
  spine_01: 'back',
  neck_01: 'neck',
  forearm_r: 'elbow',
  radius_r: 'forearm',
  shin_r: 'knee',
  foot_r: 'ankle',
  hand_r: 'wrist',
  thigh_r: 'hip',
};
const joint = s =>
  T(
    JOINT[s.split(/[.\s]/)[0]] ||
      s
        .replace(/_0?\d+/g, '')
        .replace(/_[rl]\b/g, '')
        .replace(/_/g, ' '),
  );
/** By the name of the measurement in form.js. */
const FORM = {
  short: 'A hand or foot cannot reach its place ({mm})',
  hand: 'The hand comes off the handle ({mm})',
  foot: 'A foot slides on the floor ({mm})',
  knee: 'The knee points away from the toes ({deg})',
  floor: 'The body goes into the floor ({mm})',
  jump: 'The {joint} turns too fast ({deg} in a thirtieth of a second)',
  over: 'The {joint} goes past its range (by {deg})',
  width: 'The hands slide along the bar ({mm})',
  bar: 'A bar, rope or cable goes into the {joint} ({mm})',
  seat: 'The {joint} sinks into a pad ({mm})',
};
/** One sentence for a finding of the worker, with its size. */
export function say(f) {
  // 8.3 of 8 allowed must not read "8, allowed 8".
  const n = Math.round(f.value) > f.most ? Math.round(f.value) : Math.ceil(f.value * 10) / 10;
  const size = unit => T('{n}{unit}, allowed {most}', { n: decimal(n), unit, most: decimal(f.most) });
  const mm = size(' mm');
  if (f.form)
    return FORM[f.form] ? T(FORM[f.form], { mm, deg: size('°'), joint: f.joint ? joint(f.joint) : '' }) : `${f.form} (${mm})`;
  const like = (shape, words) => {
    const m = f.what.match(shape);
    return m && cap(T(words, { a: part(m[1]), b: m[2] ? part(m[2]) : '', A: cap(part(m[1])), mm }));
  };
  return (
    like(/^(.*) never touched$/, 'Nothing touches the {a} ({mm} gap)') ||
    like(/^off the (.*)$/, 'The body comes off the {a} ({mm})') ||
    like(/^(.*) stand moves$/, 'The stand of the {a} moves ({mm})') ||
    like(/^(.*) in the other (.*)$/, '{A} goes into the other {b} ({mm})') ||
    like(/^(.*) in (.*)$/, '{A} goes into the {b} ({mm})') ||
    `${f.what} (${mm})`
  );
}
/** What a person could try, where it is not plain from the sentence itself. */
export const tip = f =>
  f.form === 'over' && /^radius/.test(f.joint || '')
    ? 'Hold the hands closer to shoulder width, or turn the thumb side another way.'
    : f.form === 'over'
      ? 'Try a smaller bend or a wider stance.'
      : f.form === 'short' || f.form === 'hand'
        ? 'Bring the hands or feet closer to the body.'
        : f.form === 'foot'
          ? 'Hold the numbers of that foot still.'
          : f.form === 'jump'
            ? 'Give that part of the movement more seconds.'
            : f.form === 'floor'
              ? 'Raise the hips, or the hands.'
              : / in the other dumbbells$/.test(f.what || '')
                ? 'Hold the hands further apart.'
                : /arm|hand/i.test(f.what || '') && / in trunk$/.test(f.what || '')
                  ? 'Move the elbows or the hands a little further out.'
                  : /^trunk in (dumbbells|barbell)$/.test(f.what || '')
                    ? 'Stop the hands a little further from the body.'
                    : /^trunk in /.test(f.what || '')
                      ? 'Lean a little less, or the other way.'
                      : '';
