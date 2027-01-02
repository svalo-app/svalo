// The movement file: what may stand in it, how it is read safely, and how one is made from an exercise. No page and no Node code here,
// so the workshop, the app, the server's owner and a check in the repository can all use the same reader.
//
// The table below is the whole format. Every number a file may hold has a line; anything else in a file is refused.
// [lowest, highest, unit, label, hint]. Units: m = metres, shown in cm; out = metres to the side, kept negative, shown as positive cm; deg = degrees; dir = part of a direction, no unit; share = 0 to 1.

export const LIMITS = {
  bytes: 8000,
  name: 60,
  note: 500,
  by: 60,
  phase: 40,
  points: 24,
  props: 8,
  seconds: [
    [0.2, 6],
    [0, 5],
    [0.2, 6],
    [0, 5],
  ],
};

const xyz = (label, r = 1.6) => ({
  x: [-r, r, 'dir', `${label}, sideways`, 'Minus is outwards'],
  y: [-r, r, 'dir', `${label}, up or down`, 'Plus is up'],
  z: [-r, r, 'dir', `${label}, to the front`, 'Minus is to the back'],
});
const spot = (label, side = 'out') => ({
  x: [-1.6, 1.6, side, `${label}, from the middle`, 'To the side'],
  y: [-0.2, 2.8, 'm', `${label}, height`, ''],
  z: [-1.6, 2.2, 'm', `${label}, forward`, 'Minus is behind the ankles'],
});
const TRUNK = {
  pitch: [-200, 200, 'deg', 'Lean forward', '0 is upright, 90 lies face down, -90 lies on the back'],
  spine: [-40, 90, 'deg', 'Round the back', 'Minus arches it'],
  curl: [0, 40, 'deg', 'Lower back gives', 'How much rounder the lower back gets'],
  neck: [-60, 60, 'deg', 'Head bends forward', 'Minus looks up'],
  turn: [-60, 60, 'deg', 'Turn to one side', ''],
  side: [-45, 45, 'deg', 'Bend sideways', 'Plus is to the right'],
  x: [-1.2, 1.2, 'm', 'Hips to the side', 'Minus is to the right'],
  y: [-0.1, 2, 'm', 'Hips, height', 'Height of the pelvis'],
  z: [-1.2, 1.4, 'm', 'Hips, forward', 'Minus is further back'],
  back: {
    y: [-0.05, 1, 'm', 'Shoulder blades, height', 'Where the upper back rests'],
    z: [-1, 1, 'm', 'Shoulder blades, forward', ''],
  },
};
const LEG = {
  knee: [-5, 155, 'deg', 'Knee bend', '0 is straight'],
  flexion: [-200, 230, 'deg', 'Thigh forward', '0 hangs down, 90 is level'],
  abduction: [-30, 90, 'deg', 'Leg out to the side', ''],
  hip: [-20, 140, 'deg', 'Hip bend', ''],
  turn: [-90, 90, 'deg', 'Leg turned', 'Plus turns the toes out'],
  ankle: { ...spot('Foot'), y: [-0.05, 1.4, 'm', 'Foot, height', '0 is on the floor'] },
  toeOut: [-30, 60, 'deg', 'Toes point out', ''],
  footTurn: [-40, 40, 'deg', 'Foot of the free leg turned', 'Plus turns the toes out'],
  heel: [-90, 100, 'deg', 'Heel raised', 'Turned about the ball of the foot'],
  foot: [-70, 40, 'deg', 'Toes pulled up', 'Minus points the foot'],
  shin: [-15, 60, 'deg', 'Shin leans forward', 'With balance "pitch" it is a share of the knee bend, about 0.2 to 0.35'],
  shinMax: [0, 60, 'deg', 'Shin leans at most', ''],
  stand: [-10, 20, 'deg', 'Shin lean when standing', ''],
  lean: [-20, 25, 'deg', 'Legs lean', ''],
  load: [-0.1, 0.3, 'm', 'Weight in front of the ankle', ''],
  kneesOut: [-30, 60, 'deg', 'Knees point out', ''],
  knees: xyz('Knees point'),
  kneel: {
    x: [-0.6, 0.6, 'out', 'Knee on the floor, from the middle', ''],
    y: [0, 1, 'm', 'Knee, height', ''],
    z: [-1, 1, 'm', 'Knee, forward', ''],
  },
  hips: {
    x: [-0.5, 0.5, 'm', 'Hip joints, sideways', ''],
    y: [0, 1.6, 'm', 'Hip joints, height', ''],
    z: [-1, 1, 'm', 'Hip joints, forward', ''],
  },
  tilt: [-160, 160, 'deg', 'Foot tilted', ''],
  toes: [-60, 90, 'deg', 'Toes bent', ''],
  toesFlat: [0, 1, 'share', 'Toes stay flat', '1 is flat'],
  straight: [0, 60, 'deg', 'Bend of the straight leg', ''],
  mode: ['stance', 'planted', 'free', 'plank'],
  balance: ['pitch', 'shin'],
  lead: true,
  top: true,
};
const ARM = {
  grip: { ...spot('Hands'), z: [-1.6, 2.2, 'm', 'Hands, forward', 'Minus is further back'] },
  bend: [-5, 155, 'deg', 'Elbow bend', '0 is straight'],
  flexion: [-80, 200, 'deg', 'Arm forward', '0 hangs down, 90 is level, 180 is overhead'],
  abduction: [-90, 185, 'deg', 'Arm out to the side', '0 hangs down, 90 is level'],
  wrist: [-60, 60, 'deg', 'Wrist bend', ''],
  elevation: [-15, 35, 'deg', 'Shoulders up', 'A shrug'],
  protraction: [-30, 30, 'deg', 'Shoulders forward', 'Minus pulls the shoulder blades together'],
  width: [0, 0.8, 'm', 'Hands stay this far from the middle', ''],
  elbow: xyz('Elbows point'),
  fold: { ...xyz('Forearm folds'), words: ['across'] },
  thumb: { ...xyz('Thumb side points'), words: ['knot', 'end'] },
  flat: xyz('Fingers point'),
  palm: xyz('Back of the hand points'),
  bar: {
    x: [-0.5, 0.5, 'm', 'Bar on the back, sideways', ''],
    y: [1, 1.6, 'm', 'Bar on the back, height', ''],
    z: [-0.3, 0.4, 'm', 'Bar on the back, forward', ''],
  },
  along: {
    ankle: [0, 0.3, 'm', 'Bar in front of the ankles', ''],
    knee: [0, 0.3, 'm', 'Bar in front of the knees', ''],
    hip: [0, 0.3, 'm', 'Bar in front of the hips', ''],
  },
  rail: [-1, 1, 'm', 'Rails of the machine, forward', ''],
  round: [0.01, 0.05, 'm', 'Thickness of the handle', ''],
  slant: [0, 45, 'deg', 'How far a handle may lie across the fist', '0 is straight, 22 if left out'],
  curl: [0, 40, 'deg', 'Open hand hollowed', 'Round something big, such as the end of a dumbbell'],
  cupped: [0, 1, 'share', 'Fingers along the end of a bar', '1 clasps the end of a thick bar with both hands'],
  fingers: xyz('Bar hangs in bent fingers, hand points'),
  follow: [0, 1, 'share', 'Open hands lean with the chest', '1 is fully'],
  hook: [0, 1, 'share', 'Bar goes from the fists onto the shoulders', '0 in the fists, 1 on the shoulders'],
  rack: {
    x: [-0.5, 0.5, 'm', 'Bar on the shoulders, sideways', ''],
    y: [1, 1.6, 'm', 'Bar on the shoulders, height', ''],
    z: [-0.3, 0.4, 'm', 'Bar on the shoulders, forward', ''],
  },
  tip: [0, 180, 'deg', 'Kettlebell turned about its handle', '0 hangs under the fist, about 120 lies on the forearm'],
  mode: ['reach', 'swing'],
  fit: ['height', 'lean', 'support', 'reach'],
  on: ['chest', 'pelvis', 'floor'],
  frame: ['chest'],
  ropeSide: ['little', 'thumb'],
  open: true,
  pinch: true,
  lift: true,
};
const at3 = label => ({
    x: [-2.6, 2.6, 'm', `${label}, sideways`, ''],
    y: [0, 2.8, 'm', `${label}, height`, ''],
    z: [-2.6, 2.6, 'm', `${label}, forward`, ''],
  }),
  n = (lo, hi, label, unit = 'm') => [lo, hi, unit, label, ''],
  yes = true;
export const BODY = {
  trunk: TRUNK,
  legs: { ...LEG, other: LEG },
  arms: { ...ARM, other: ARM },
  cable: { pulley: at3('Pulley'), rope: n(0.05, 1, 'Rope length'), end: n(-1, 1, 'Rope end'), to: ['bar', 'hands', 'rope'] },
  roll: {
    angle: n(-180, 180, 'Body turned onto its side', 'deg'),
    yaw: n(-180, 180, 'Body turned to its left', 'deg'),
    x: n(-1.5, 1.5, 'Moved sideways'),
    y: n(-0.5, 1.5, 'Moved up'),
    z: n(-1.5, 1.5, 'Moved forward'),
  },
};
const half = n(0.05, 1.2, 'Half its length'),
  plate = n(0.03, 0.3, 'Radius of the plates'),
  tall = n(0, 1.5, 'Height'),
  z = n(-2.2, 2.2, 'Place, forward'),
  x = n(-1.4, 1.4, 'Place, sideways'),
  width = n(0.1, 2.5, 'Width'),
  depth = n(0.1, 2.5, 'Depth'),
  length = n(0.1, 2.5, 'Length'),
  tilt = n(-180, 180, 'Tilt', 'deg'),
  off = n(-0.3, 0.3, 'Distance from the body');
const HINGE = { y: n(0, 2.8, 'Pivot of the arms, height'), z: n(-2.6, 2.6, 'Pivot of the arms, forward') };
/** Equipment that may be drawn, and what each piece takes. */
export const GEAR = {
  barbell: { half, plate, ez: yes },
  dumbbells: { half, plate, one: yes },
  safetybar: { half, plate },
  trapbar: { rise: n(0, 0.3, 'Raised handles') },
  kettlebell: { mid: yes, swing: yes, horns: yes, more: n(-0.05, 0.1, 'How much further the bell is from the fist') },
  goblet: { plate, cup: yes, over: n(-0.1, 0.1, 'Dumbbell above the palms') },
  ball: { r: n(0.03, 0.4, 'Radius'), over: n(-0.2, 0.3, 'Middle of the ball above the hands') },
  footbell: {},
  wheel: {},
  skiprope: { r: n(0.6, 1.4, 'Radius') },
  backband: {},
  rower: { seat: n(0.2, 0.7, 'Height of the seat'), tail: n(-1.5, 0.2, 'Back end of the rail') },
  landmine: { pivot: at3('Swivel on the floor'), plate, drop: n(-0.2, 0.4, 'Handle above the bar'), front: yes, mid: yes },
  tbar: { pivot: at3('Swivel on the floor'), plate, drop: n(-0.2, 0.5, 'Handle above the bar') },
  seat: { z, depth, width, drop: n(0, 0.4, 'How far under the hips'), base: n(-0.5, 0.5, 'Foot of the seat, forward') },
  backrest: { tilt, height: n(0.1, 1.2, 'Height'), off },
  bench: { y: tall, z, width },
  flatbench: { length },
  slant: {
    tilt,
    from: n(-1, 1, 'Lower end'),
    to: n(-1, 1.2, 'Upper end'),
    off,
    width,
    inset: n(0, 0.6, 'Legs from the end'),
    fork: n(0, 0.4, 'Gap between the legs'),
    front: yes,
    fixed: yes,
    stand: yes,
    legless: yes,
  },
  slab: { x, y: tall, z, length, width },
  box: { x, y: tall, z, depth, width },
  step: { x, y: tall, z, depth, width },
  mat: { z, depth, width },
  wedge: {},
  wall: { z, top: n(1, 4, 'Height') },
  post: { x, z },
  cables: { from: at3('Pulley'), to: ['ankle'], one: yes, left: yes, thin: n(0.01, 0.06, 'Thickness of the post') },
  tower: { z },
  lowtower: { z },
  backtower: { z },
  latbar: { half },
  cablebar: { half },
  vhandle: {},
  anchor: {},
  rings: { x, y: n(1, 3.5, 'Height'), z, out: n(-1, 1, 'Rings pushed aside') },
  footband: {},
  kneelband: { z },
  hipband: { half, y: n(0, 3, 'Height'), z },
  assist: { z }, // bands and the machine that help on a pull-up or dip
  highbar: { half },
  rackbar: { half },
  dipbars: {},
  sidegrips: {},
  grips: {},
  grabbar: {},
  support: {},
  smith: {},
  slide: { tilt },
  captain: {},
  levers: {
    pivot: at3('Pivot of the arms'),
    post: n(-2, 2, 'Post, forward'),
    via: ['none', 'out', 'up'],
    reach: n(-0.5, 0.5, 'Pads, forward'),
    low: n(0, 2, 'Pads, height'),
  },
  leglever: { behind: yes },
  backlever: { x: n(0, 1, 'Arm of the machine, sideways'), y: tall, z, off, reach: n(0.1, 1, 'Length of the arm') },
  hiplever: { x, y: tall, z },
  footplate: { gap: n(0, 0.3, 'Gap to the foot'), length, width, rail: at3('Direction of the rails'), plates: yes },
  curlarm: {},
  calfarm: HINGE,
  armpads: {},
  shoulderpads: {},
  preacher: {},
  rowbench: {},
  kneepads: { sides: yes },
  kneebar: HINGE,
  thighpads: { inside: yes },
  rollers: { behind: yes, leg: yes },
  ghd: { y: n(-0.4, 0.4, 'Pad under the hips'), z },
  anklepivot: {},
  kneeband: { y: n(0, 2, 'Height'), z },
  platehold: {},
  rackbell: { low: n(-2, 2, 'How far the bell hangs down', 'share') },
  rackbells: { lean: n(-90, 90, 'How far the bells hang down', 'deg'), one: yes },
  bells: {},
  sidebell: {},
  hammerbell: { plate },
  dumbbellends: { plate },
  hipbell: { half, plate },
  pinchplates: {
    radius: n(0.05, 0.3, 'Radius of the plates'),
    thick: n(0.005, 0.1, 'Thickness of the plate'),
    off: n(-0.1, 0.2, 'Distance from the hand'),
    drop: n(-0.1, 0.2, 'How far under the hand'),
    z,
  },
  landminearc: { pivot: at3('Swivel on the floor'), plate },
  handle: {},
  parallelbar: { half },
  pressarm: {},
  pullover: { y: n(0, 3, 'Height'), z },
  sliders: {},
  chair: { x, y: tall, z, depth, width },
  ghr: { y: n(-0.4, 0.4, 'Pad under the hips'), z },
  ghdup: { y: n(-0.4, 0.4, 'Pad under the hips'), z },
  sidebench: { off },
  calfplate: { tilt, width, rail: n(-1.5, 1.5, 'Rails of the machine, forward'), plates: yes },
  calfslide: { tilt },
  palmplate: { radius: n(0.05, 0.3, 'Radius of the plates'), thick: n(0.005, 0.1, 'Thickness of the plate') },
  platecarry: {
    thick: n(0.005, 0.1, 'Thickness of the plate'),
    rim: n(-0.1, 0.1, 'Edge inside the hands'),
    r: n(0.05, 0.3, 'Radius of the plates'),
    off: n(-0.1, 0.2, 'Distance from the hand'),
  },
  backplate: { y: n(0, 1, 'Place along the back'), off, r: n(0.05, 0.3, 'Radius of the plates') },
  gobletside: { plate, over: n(-0.1, 0.1, 'Dumbbell above the palms'), bar: n(0.08, 0.25, 'Length of the handle') },
  topbell: { half, plate },
  turnbar: { half, plate },
  wristroller: {},
  smithside: {},
  incline: { y: tall, z, tilt, length, width },
  donkey: {
    y: tall,
    z,
    along: n(-0.5, 0.5, 'Distance along the hips'),
    pad: { y: n(0, 1.5, 'Pad for the forearms, height'), z, depth },
    long: n(0.5, 2.5, 'Length of the machine'),
  },
  beltsquat: { y: tall, z },
  kickback: { y: tall, z, tilt, from: n(-1, 1, 'Lower end'), to: n(-1, 1.2, 'Upper end'), off },
  swivel: {
    drop: n(0, 0.4, 'How far under the hips'),
    knees: n(0, 0.4, 'Pads at the knees, sideways'),
    pad: { y: n(0, 2, 'Pad for the chest, height'), z },
    hand: at3('Handles'),
    mast: n(-2, 2, 'Post, forward'),
  },
  bands: { from: at3('Where the band is fixed'), to: ['post', 'bar', 'feet'], one: yes },
  bandline: { from: at3('Where the band is fixed') },
  handband: {},
  ankleband: { from: at3('Where the band is fixed'), high: n(0, 2, 'Height of the post'), right: yes },
  footpull: {},
  footloop: {},
  thighloop: { r: n(0.03, 0.2, 'Radius') },
  onekneeband: { x, y: n(0, 2, 'Height'), z },
  toeslide: {},
  footstraps: {
    z,
    dz: n(-0.5, 0.5, 'Strap moved forward'),
    dy: n(-0.5, 0.5, 'Strap moved up'),
    w: n(0.02, 0.3, 'Width of the strap'),
    h: n(0.05, 1, 'Height of the strap'),
    under: n(0, 0.2, 'Strap under the foot'),
    left: yes,
  },
  footrings: { top: n(1, 3.5, 'Height'), from: n(0, 1, 'Distance of the ropes'), under: n(0, 0.2, 'Ring under the foot') },
};
GEAR.footplate.rail.y = n(-1, 1, 'Direction of the rails, up');
GEAR.footplate.rail.z = n(-1, 1, 'Direction of the rails, forward');
export const POSITIONS = ['standing', 'seated', 'kneeling', 'hanging', 'lying', 'on a bench', 'on a machine', 'on the floor'];

const own = (o, k) => Object.hasOwn(o, k),
  plain = o => o !== null && typeof o === 'object' && !Array.isArray(o),
  HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\u115f\u1160\u3164\uffa0\u2800]/u;
const shown = v => {
  const t = typeof v === 'string' ? `"${v}"` : (JSON.stringify(v) ?? String(v));
  return t.length > 40 ? `${t.slice(0, 37)}...` : t;
};

/** Reads a file somebody sent. Returns { file, problems }: file only when there is no problem at all. Nothing of the input is kept by reference; every value is copied one by one into fresh objects. */
export function read(text, { kinds, known }) {
  // kinds: names of paces, known: a Map from "exercise" or "exercise:version", what a file may be made from, to the pace of that exercise
  const problems = [],
    bad = (where, what) => {
      if (problems.length < 40) problems.push({ where, what });
    };
  const refuse = what => ({ file: null, problems: [{ where: 'file', what }] });
  if (typeof text !== 'string' || !text.trim()) return refuse('is empty');
  if (new TextEncoder().encode(text).length > LIMITS.bytes) return refuse(`is larger than ${LIMITS.bytes / 1000} KB`);
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return refuse(`is not complete JSON: ${String(e.message).replace(HIDDEN, '').slice(0, 120)}`);
  }
  if (!plain(raw)) return refuse('has to be one { } block');
  if (raw.svalo !== 'movement') return refuse('is not a Svalo movement: "svalo": "movement" is missing');
  if (raw.v !== 1) return refuse('is a version this page does not know');
  const keys = (o, allowed, where) => {
    for (const k of Object.keys(o)) if (!allowed.includes(k)) bad(where, `has an unknown entry ${shown(k)}`);
  };
  const words = (v, where, most, need) => {
    if (v === undefined && !need) return undefined;
    if (typeof v !== 'string' || (need && !v.trim())) return void bad(where, 'has to be a text');
    if (HIDDEN.test(v)) return void bad(where, 'has invisible characters or line breaks');
    const t = v.trim().normalize('NFC');
    if ([...t].length > most) return void bad(where, `is longer than ${most} characters`);
    return t;
  };
  const number = (v, [lo, hi], where) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return void bad(where, `has to be a number, not ${shown(v)}`);
    if (v < lo || v > hi) return void bad(where, `is ${v}, allowed is ${lo} to ${hi}`);
    return Math.round(v * 1e4) / 1e4 + 0;
  };
  const value = (v, rule, where, lists) => {
    if (rule === true) {
      if (typeof v === 'boolean') return v;
      return void bad(where, 'has to be true or false');
    }
    if (Array.isArray(rule) && typeof rule[0] === 'string') {
      if (typeof v === 'string' && rule.includes(v)) return v;
      return void bad(where, `has to be one of: ${rule.join(', ')}`);
    }
    if (Array.isArray(rule)) {
      if (!Array.isArray(v)) return number(v, rule, where);
      if (!lists) return void bad(where, 'cannot change during the movement');
      if (v.length < 2 || v.length > LIMITS.points) return void bad(where, `needs 2 to ${LIMITS.points} numbers`);
      return v.map((q, i) => number(q, rule, `${where}, number ${i + 1}`));
    }
    if (rule.words && typeof v === 'string') return value(v, rule.words, where);
    if (!plain(v)) return void bad(where, 'has to be a { } block');
    const out = {};
    for (const k of Object.keys(v)) {
      if (!own(rule, k) || k === 'words') bad(where, `has an unknown entry ${shown(k)}`);
      else {
        const q = value(v[k], rule[k], where ? `${where}.${k}` : k, lists);
        if (q !== undefined) out[k] = q;
      }
    }
    return out;
  };
  keys(raw, ['svalo', 'v', 'name', 'like', 'position', 'side', 'body', 'props', 'pace', 'phases', 'note', 'by'], 'file');
  const file = { svalo: 'movement', v: 1 };
  file.name = words(raw.name, 'name', LIMITS.name, true);
  if (typeof raw.like === 'string' && known.has(raw.like)) file.like = raw.like;
  else bad('like', 'has to name one of our exercises');
  if (POSITIONS.includes(raw.position)) file.position = raw.position;
  else bad('position', `has to be one of: ${POSITIONS.join(', ')}`);
  if (raw.side !== undefined) {
    if (['r', 'l'].includes(raw.side)) file.side = raw.side;
    else bad('side', 'can be "r" or "l", the working side');
  }
  if (plain(raw.body)) {
    file.body = value(raw.body, BODY, 'body', true);
    for (const k of ['trunk', 'legs', 'arms']) if (!own(raw.body, k)) bad('body', `${k} is missing`);
  } else bad('body', 'is missing');
  if (Array.isArray(raw.props) && raw.props.length <= LIMITS.props)
    file.props = raw.props.map((p, i) => {
      const where = `props, piece ${i + 1}`;
      if (!plain(p) || typeof p.kind !== 'string' || !own(GEAR, p.kind)) return void bad(where, 'is no equipment we can draw');
      const { kind, ...rest } = p;
      return { kind, ...value(rest, GEAR[kind], `${where} (${kind})`, false) };
    });
  else bad('props', `has to be a list of at most ${LIMITS.props} pieces`);
  if (plain(raw.pace)) {
    keys(raw.pace, ['kind', 'seconds'], 'pace');
    file.pace = {};
    if (
      typeof raw.pace.kind === 'string' &&
      (kinds.includes(raw.pace.kind) || (file.like && known.get(file.like) === raw.pace.kind))
    )
      file.pace.kind = raw.pace.kind;
    else bad('pace.kind', `has to be one of: ${kinds.join(', ')}`);
    if (raw.pace.seconds !== undefined) {
      if (Array.isArray(raw.pace.seconds) && raw.pace.seconds.length === 4)
        file.pace.seconds = raw.pace.seconds.map((q, i) => number(q, LIMITS.seconds[i], `pace.seconds, number ${i + 1}`));
      else bad('pace.seconds', 'needs 4 numbers: there, hold, back, rest');
    }
  } else bad('pace', 'is missing');
  if (Array.isArray(raw.phases) && raw.phases.length === 4)
    file.phases = raw.phases.map((q, i) => words(q, `phases, text ${i + 1}`, LIMITS.phase, true));
  else bad('phases', 'needs 4 short texts');
  for (const [k, most] of [
    ['note', LIMITS.note],
    ['by', LIMITS.by],
  ]) {
    const t = words(raw[k], k, most);
    if (t) file[k] = t;
  }
  if (!problems.length) needs(file, bad);
  return problems.length ? { file: null, problems } : { file, problems };
}
// What the solver cannot do without. Everything else has a default there.
function needs(file, bad) {
  const has = (o, path) => path.split('.').reduce((q, k) => q?.[k], o) !== undefined,
    ask = (o, name, list) => {
      for (const k of list) if (!has(o, k)) bad(name, `${k} is missing`);
    };
  const LEGS = {
      stance: ['ankle.x', 'ankle.z', 'knee'],
      planted: ['ankle.x', 'ankle.z'],
      plank: ['ankle.z', 'knee'],
      free: ['flexion', 'knee'],
    },
    ARMS = { reach: ['grip.x', 'grip.y', 'grip.z'], swing: ['bend'] },
    { legs, arms, trunk } = file.body;
  for (const [name, o, by] of [
    ['body.legs', legs, LEGS],
    ['body.legs.other', legs.other, LEGS],
    ['body.arms', arms, ARMS],
    ['body.arms.other', arms.other, ARMS],
  ])
    if (o) o.mode ? ask(o, name, by[o.mode]) : bad(name, 'mode is missing');
  if (arms.fit) ask(arms, 'body.arms', ['grip.y', 'bend']);
  if (arms.fit === 'lean') ask(trunk, 'body.trunk', ['pitch']);
  if (file.body.cable) ask(file.body.cable, 'body.cable', ['pulley.y', 'pulley.z']);
  else if (file.props.some(p => ['tower', 'lowtower', 'latbar', 'cablebar', 'vhandle'].includes(p.kind)))
    bad('props', 'a cable machine needs body.cable');
  for (const p of file.props) {
    const list = {
      barbell: ['half', 'plate'],
      safetybar: ['half', 'plate'],
      dumbbells: ['half', 'plate'],
      goblet: ['plate'],
      ball: ['r'],
      landmine: ['pivot.y', 'pivot.z'],
      tbar: ['pivot.y', 'pivot.z', 'plate', 'drop'],
      seat: ['z', 'depth', 'width'],
      backrest: ['tilt', 'height'],
      bench: ['y', 'z'],
      flatbench: ['length'],
      slant: ['tilt', 'from', 'to'],
      box: ['y', 'z', 'depth', 'width'],
      step: ['y', 'z', 'depth', 'width'],
      cables: ['from.x', 'from.y', 'from.z'],
      levers: ['pivot.x', 'pivot.y', 'pivot.z'],
    }[p.kind];
    if (list) ask(p, `props (${p.kind})`, list);
  }
}

const clean = o =>
  Array.isArray(o)
    ? o.map(clean)
    : plain(o)
      ? Object.fromEntries(
          Object.entries(o)
            .filter(([, v]) => v !== null && v !== undefined)
            .map(([k, v]) => [k, clean(v)]),
        )
      : o;
/** One of our exercises as a file to start from: base and version put together, nothing left out. null for jumps, throws and other movements whose pace is worked out in another way. */
export function start(data, tempo, id, version) {
  const e = data.exercises.find(q => q.id === id),
    v = e.variants?.[version],
    o = { ...e, ...v };
  for (const k of ['trunk', 'legs', 'arms']) if (v?.[k]) o[k] = { ...e[k], ...v[k] };
  const plan = tempo.exercises[id];
  if (['jump', 'throw'].includes(plan.kind) || plan.steps || o.keys || (o.phases || []).length !== 4) return null;
  const body = clean(Object.fromEntries(['trunk', 'legs', 'arms', 'cable', 'roll'].filter(k => o[k]).map(k => [k, o[k]]))),
    // The frame of a machine is made of lines for that one machine, so a copy goes on without it, with the pads and handles that move.
    props = clean((o.props || []).filter(p => p.kind !== 'station').map(({ floor: _, ...p }) => p));
  if (props.some(p => !own(GEAR, p.kind))) return null;
  return {
    svalo: 'movement',
    v: 1,
    name: e.name + (v ? `, ${v.name.toLowerCase()}` : ''),
    like: version ? `${id}:${version}` : id,
    position: o.position,
    ...(o.side ? { side: o.side } : {}),
    body,
    props,
    pace: { kind: plan.kind },
    phases: o.phases.slice(),
  };
}
/** What the reader has to know of our movements: the paces, and those movements that can be a start. One that uses something the table above does not have yet is left out, so that a newer body viewer never brings a start that the reader refuses. */
export function rulesOf(data, tempo) {
  const kinds = Object.keys(tempo.kinds);
  const known = new Map();
  for (const e of data.exercises)
    for (const v of e.variants ? Object.keys(e.variants) : [undefined]) {
      const file = start(data, tempo, e.id, v);
      if (!file) continue;
      const own = new Map([[file.like, file.pace.kind]]);
      if (read(JSON.stringify(file), { kinds, known: own }).file) known.set(file.like, file.pace.kind);
    }
  return { kinds, known };
}
/** Everything the solver and the player need, from a file and our own exercise it was made from. Muscles, camera and pace come from there. */
export function exercise(file, data, tempo) {
  const [id, version] = file.like.split(':'),
    e = data.exercises.find(q => q.id === id),
    v = e.variants?.[version] || {},
    plan = tempo.exercises[id],
    { times, negatives, ...rest } = plan,
    same = file.pace.kind === plan.kind,
    ours = v.props || e.props || [];
  return {
    id: 'own',
    name: file.name,
    position: file.position,
    side: file.side,
    ...file.body,
    // What a piece needs today and an older file does not have comes from our own exercise.
    props: file.props.map(p => {
      if (GEAR[p.kind] !== HINGE || (own(p, 'y') && own(p, 'z'))) return p;
      const { y, z } = ours.find(q => q.kind === p.kind) || { y: 1, z: 1 };
      return { ...p, y: p.y ?? y, z: p.z ?? z };
    }),
    phases: file.phases,
    view: v.view || e.view,
    load: v.load || e.load,
    loadOther: v.loadOther || e.loadOther,
    pace: same
      ? file.pace.seconds
        ? { ...rest, seconds: file.pace.seconds }
        : { ...rest, ...(times ? { times } : {}) }
      : { kind: file.pace.kind, ...(file.pace.seconds ? { seconds: file.pace.seconds } : {}) },
  };
}
