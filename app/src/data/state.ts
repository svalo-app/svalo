// The whole state of the app as the screens see it, and how it is cut into records and put together again.
import { SHOWN, type Shown } from '../body/closeup';
import { BODY_KG } from '../config';
import type { OwnExercise } from '../exercises/own';
import { type Focus, readFocus } from '../focus/focus';
import { type Gym, type GymEdit, oldHome, usualBars } from '../gym/gym';
import type { ExerciseLanguageId, Language } from '../i18n/languages';
import { NOT_RUNNING, type Run, type Running, readRunning } from '../running/rule';
import { fits } from '../together/turns';
import type { Buddy, Together } from '../together/types';
import { whole as wholeBands } from '../workout/bands';
import type { Easier, Span } from '../workout/light';
import { type Path, readPath } from '../workout/path';
import type { Begin, OwnBand, Place, Planned, Template, Workout } from '../workout/types';
import { type BodySettings, WEIGHT_MODES, type WeightMode } from '../workout/weight';
import { type Kind, type Rec, readable, text } from './records';

/** Follows the person to other devices. */
interface OwnSettings extends BodySettings {
  /** When the body weight was last typed. 0: never, or by a version that did not save it. */
  bodyAt: number;
  /** For workouts without a body weight of their own. 0: the present one. */
  restKg: number;
  /** When a weight was first typed over the 80 kg that were only assumed, or 0. */
  guessedKg: number;
  /** Gyms where the person weighs themselves, by id: asked at the start or at the end of every workout there. */
  weighAt: Record<string, 'start' | 'end'>;
  /** Asks elsewhere too, when an exercise needs a weight that is old. */
  weighAsk: boolean;
  weight: WeightMode;
  ask: 'last' | 'every' | 'never';
  /** Automatic, started by hand, or off. */
  rest: 'auto' | 'hand' | 'off';
  /** 0 = what suits the exercise. */
  restSeconds: number;
  /** Names in files of other apps that the person matched by hand: our exercise, or '' to leave it out. */
  matched: Record<string, string>;
  /** Workouts that look like the made-up ones, but are the person's own. */
  real: string[];
  /** Hevy: read up to this moment, whether to send there too, and which of its exercises the person picked for ours. The key is on the server. */
  /** open: friends in Hevy may see what is sent. Only there when somebody switched it on. */
  hevy: { since: string | null; send: boolean; picked: Record<string, string>; unsure: Record<string, number> };
  /** A week with fewer sets, which only the person starts. */
  easier: (Span & { how?: Easier }) | null;
  /** Easier weeks with lighter weights: what was lifted then is no starting point. */
  lightWeeks: (Span & { how?: Easier })[];
  /** Barbell lifts whose line about safety was seen. */
  careful: string[];
  /** The person's own bands, the most help first, removed ones included. */
  bands: OwnBand[];
  /** The bands come along, so they count in every gym. */
  myBands?: boolean;
  /** Whether the plates for each side are shown, and which ones a gym has, by its id. Missing: the usual ones. */
  plates: { on: boolean; kinds: Record<string, number[]> };
  /** The path to a first pull-up, once somebody switched it on. */
  path: Path | null;
  /** The usual week of runs, what matters more and a race, once somebody switched it on. */
  running: Running;
  /** Which muscles matter more, by goal and by hand, once somebody picked. */
  focus: Focus | null;
  /** Easier goals, in words and as an average, for whoever trains once or twice a week. */
  easyGoals?: boolean;
}
/** Stays on this device. */
interface DeviceSettings {
  sound: boolean;
  theme: 'auto' | 'light' | 'dark';
  /** One of OFFERS in shared/accent.ts, or any colour as #rrggbb. Missing: gold. */
  accent?: string;
  scale: string;
  /** What more work looks like on the scales that can run both ways. theme: brighter on dark, redder on light. */
  more: 'redder' | 'brighter' | 'theme';
  /** The shade of a muscle that got stronger, a key in body-viewer. */
  up: string;
  /** Also colours the muscles whose lifts went lower. */
  lower: boolean;
  /** How muscles are drawn, a key of STYLES in body-viewer. */
  /** '' until the person picks one: then STYLE in config.ts counts. */
  style: string;
  /** Missing where the first style was saved without anybody picking it. */
  newStyle: boolean;
  /** Which body is drawn, and whether as muscles, bones or lines. */
  figure: 'male' | 'female';
  look: 'muscle' | 'xray' | 'wire';
  /** Google's backup on this phone. '' = not asked yet, which means no. */
  cloud: '' | 'yes' | 'no';
  /** Lines round the muscles in the comic style, a key of INKS in body-viewer. */
  outline: 'double' | 'white' | 'black';
  /** How a muscle shows that works under another one, a key of HIDDEN in body-viewer. */
  under: 'window' | 'whole' | 'stripes';
  /** The line about the app for the phone was closed. */
  appSeen: boolean;
  /** The version whose news were last seen. '' = from before this was kept. */
  newsSeen: string;
  /** The newer version whose notice was closed. */
  updateClosed: string;
  /** Newer pages that did not start on this phone, "1.2.18-2". They are not offered again. */
  pagesFailed?: string;
  legend: boolean;
  language: 'auto' | Language;
  /** Names and steps of exercises. "app" = the language of the app. */
  exerciseLanguage: 'app' | ExerciseLanguageId;
  /** The button for a report on every screen. */
  tell: boolean;
  /** Logging from the lock screen of the Android app: with exercise and weight, without them, or not at all. */
  lock: 'off' | 'full' | 'quiet';
  /** When a first try was put off. */
  notToday: number;
  /** Frames per second: beside the 3D figure while the app is being tested, on every screen, or not at all. */
  counter: 'off' | 'figure' | 'all';
  /** Taking Turns: how much is said about the plates, and whether the fewest moves come before big plates inside. */
  hints: 'full' | 'goal' | 'off';
  fewest: boolean;
  /** Friends in Hevy can see what this phone sends there. Only here, so that no other phone can bring back a yes that was taken back. */
  hevyOpen: boolean;
  /** The first question about the body weight was put away. */
  weighSeen: boolean;
  /** The made-up set for somebody new was tried or put away. */
  trySeen: boolean;
  /** The workout in which nobody wants to be asked again. */
  weighSkip: string;
  /** Which glasses the kettlebell wears. Missing: the ones on the icon. */
  glasses?: 'own' | 'big' | 'eight';
  /** What the picture of a workout shows, once somebody chose. Missing: both sides of the body. */
  picture?: Shown;
  /** Yes to maps, whose pieces come from OpenFreeMap. Missing: not asked yet, or taken back. */
  maps?: boolean;
  /** The Android app doesn't look for newer versions of itself. Java keeps it too (WebParts.java), because it looks without the page. */
  noLook?: boolean;
}
export type Settings = OwnSettings & DeviceSettings;
export interface Draft {
  name: string;
  template?: string;
  regions: string[];
  items: Planned[];
  /** Start of a past training that gets written down now. */
  on?: number;
  /** What the plan editor saves to. None: it starts a workout. */
  goal?: Goal;
  /** The template as it was when it was opened. */
  was?: Template;
  /** What the sender wrote beside an exercise, as in a template. */
  said?: Record<string, string>;
  /** Typed weights and reps, as in a template. */
  begin?: Record<string, Begin>;
}
export type Goal =
  /** A new template without an id. */
  | { kind: 'template'; id?: string }
  /** A template of somebody this person coaches. */
  | { kind: 'client'; person: string; id: string; base: number };
/** What the logging screen is doing now, saved too, so closing the app loses nothing. */
export interface Live extends Place {
  /** The last tap on the lock screen that is in here. */
  heard?: number;
  /** What the sender of the plan wrote beside an exercise, where no template holds it. */
  said?: Record<string, string>;
  /** Others who train along. The workout above stays the owner's alone. */
  together?: Together;
  /** Equipment the gym's list lacks and that is there today all the same. It ends with the workout. */
  got?: string[];
}
/** A workout that was deleted or thrown away. It can be brought back for 30 days. */
interface Trashed {
  at: number;
  workout: Workout;
}
/** The version of another device, when the same thing was changed here as well. Kept until the person chooses. */
export type Aside = { id: string; at: number } & ({ kind: 'workout'; other: Workout } | { kind: 'template'; other: Template });
export interface State {
  settings: Settings;
  /** Day the made-up workouts end on, or null without them. */
  sampleFrom: number | null;
  mine: Workout[];
  templates: Template[];
  favourites: string[];
  notes: Record<string, string>;
  /** What a newer app wrote into a favourite or a note beside the above, by key. It goes back unchanged. Apps up to 1.2.21-2 drop it, so neither kind gets a new field before July 2027 (README.md, "How data is kept safe"). */
  beside: Record<string, object>;
  /** Exercises the person made, removed ones included. */
  own: OwnExercise[];
  /** Runs the person tapped in: a note about the legs, no training. */
  runs: Run[];
  gyms: Gym[];
  /** Changes made here to shared gyms, the newest last. */
  edits: GymEdit[];
  /** Empty until the person says where they train. */
  gymId: string;
  /** The workout being planned. */
  draft: Draft | null;
  /** The template being edited, kept apart from the plan for today. */
  edit: Draft | null;
  live: Live | null;
  trash: Trashed[];
  asides: Aside[];
  /** People who trained along on this phone. Their sets never mix with the owner's. */
  buddies: Buddy[];
}
export const TRASH_DAYS = 30;
/** What the drawing of the body knows, as in body-viewer (a test compares the styles). The first one stands in for anything else. */
const KNOWN_LOOKS: Partial<Record<keyof Settings, readonly string[]>> = {
  // A third way, all together, may still stand in saved workouts: it reads as the first one.
  weight: WEIGHT_MODES,
  style: ['', '0', '4', '5', '6'],
  figure: ['male', 'female'],
  look: ['muscle', 'xray', 'wire'],
  outline: ['double', 'white', 'black'],
  under: ['window', 'whole', 'stripes'],
  picture: SHOWN,
};
/** Every other setting follows the person, also one that only a newer app knows. */
const DEVICE = [
  'sound',
  'theme',
  'accent',
  'scale',
  'more',
  'up',
  'lower',
  'style',
  'outline',
  'under',
  'legend',
  'language',
  'exerciseLanguage',
  'fps',
  'counter',
  'tell',
  'lock',
  'notToday',
  'appSeen',
  'newsSeen',
  'updateClosed',
  'pagesFailed',
  'newStyle',
  'cloud',
  'figure',
  'look',
  'hints',
  'fewest',
  'strava', // gone, old phones may still hold it
  'shareSeen', // gone since 1.2.27, as above
  'hevyOpen',
  'weighSeen',
  'trySeen',
  'weighSkip',
  'glasses',
  'picture',
  'maps',
  'noLook',
] as const;
/** The compiler stops here when a setting of this device is missing above: it would follow the person to the server. */
type Within<A extends B, B> = A;
const staysHere = (k: string): k is Within<keyof DeviceSettings, (typeof DEVICE)[number]> =>
  (DEVICE as readonly string[]).includes(k);

export const fresh = (): State => ({
  settings: {
    bodyKg: BODY_KG,
    bodyAt: 0,
    restKg: 0,
    guessedKg: 0,
    weighAt: {},
    weighAsk: true,
    weight: 'read',
    ask: 'last',
    rest: 'auto',
    restSeconds: 0,
    matched: {},
    real: [],
    hevy: { since: null, send: false, picked: {}, unsure: {} },
    easier: null,
    lightWeeks: [],
    careful: [],
    bands: [],
    plates: { on: false, kinds: {} },
    path: null,
    running: structuredClone(NOT_RUNNING),
    focus: null,
    sound: true,
    theme: 'auto',
    scale: 'heat',
    more: 'redder',
    up: 'mint',
    lower: false,
    style: '',
    newStyle: true,
    cloud: '',
    figure: 'male',
    look: 'muscle',
    outline: 'double',
    under: 'window',
    appSeen: false,
    newsSeen: '',
    updateClosed: '',
    legend: true,
    language: 'auto',
    exerciseLanguage: 'app',
    tell: true,
    notToday: 0,
    counter: 'off',
    lock: 'off',
    hints: 'full',
    fewest: false,
    hevyOpen: false,
    weighSeen: false,
    trySeen: false,
    weighSkip: '',
  },
  sampleFrom: null,
  mine: [],
  templates: [],
  favourites: [],
  notes: {},
  beside: {},
  own: [],
  runs: [],
  gyms: [],
  edits: [],
  gymId: '',
  draft: null,
  edit: null,
  live: null,
  trash: [],
  asides: [],
  buddies: [],
});

export interface Piece {
  kind: Kind;
  id: string;
  body: object;
}
/** The state as records. Finished workouts are passed on as they are, and are never changed in place anywhere. */
export function split(s: State): Piece[] {
  const own: Record<string, unknown> = { gymId: s.gymId };
  const device: Record<string, unknown> = { sampleFrom: s.sampleFrom };
  for (const [k, v] of Object.entries(s.settings)) (staysHere(k) ? device : own)[k] = v;
  return [
    { kind: 'settings', id: 'me', body: own },
    { kind: 'device', id: 'me', body: device },
    ...s.mine.map((w): Piece => ({ kind: 'workout', id: w.id, body: w })),
    ...s.templates.map((t): Piece => ({ kind: 'template', id: t.id, body: t })),
    ...s.favourites.map((f): Piece => ({ kind: 'favourite', id: f, body: { ...s.beside[`favourite/${f}`] } })),
    ...Object.entries(s.notes).map(([id, text]): Piece => ({ kind: 'note', id, body: { ...s.beside[`note/${id}`], text } })),
    ...s.own.map((o): Piece => ({ kind: 'own', id: o.id, body: o })),
    ...s.runs.map((r): Piece => ({ kind: 'run', id: r.id, body: r })),
    ...s.gyms.map((g): Piece => ({ kind: g.private ? 'gym' : 'shared_gym', id: g.id, body: g })),
    ...s.edits.map((e): Piece => ({ kind: 'gym_edit', id: e.id, body: e })),
    ...s.trash.map((t): Piece => ({ kind: 'trash', id: t.workout.id, body: t })),
    ...s.asides.map((a): Piece => ({ kind: 'aside', id: a.id, body: a })),
    ...s.buddies.map((b): Piece => ({ kind: 'buddy', id: b.id, body: b })),
    ...(s.live ? [{ kind: 'live', id: 'me', body: s.live } as Piece] : []),
    ...(s.draft ? [{ kind: 'draft', id: 'me', body: s.draft } as Piece] : []),
    ...(s.edit ? [{ kind: 'draft', id: 'edit', body: s.edit } as Piece] : []),
  ];
}

/** What a phone has before anybody did something on it, older phones included. */
export const START_RECORDS = split({ ...fresh(), gyms: [oldHome()] });
const START = new Map(
  START_RECORDS.map(p => [`${p.kind}/${p.id}`, text(p.kind === 'settings' ? { ...p.body, gymId: '' } : p.body)]),
);
/** What somebody typed or picked here: everything that a new phone does not have. Not the gym they train in, which nearly everybody picks, nor what belongs to the device or to all. */
export const touched = (s: State): Piece[] =>
  split(s).filter(
    p =>
      !['device', 'shared_gym', 'gym_edit'].includes(p.kind) &&
      START.get(`${p.kind}/${p.id}`) !== text(p.kind === 'settings' ? { ...p.body, gymId: '' } : p.body),
  );

const FIRST = split(fresh())[0]!.body;
/** Settings with the usual value for each one an older version did not have. That is no change of the person, so it must not go to the server. */
export const filled = (body: object): object => ({ ...FIRST, ...body });

function setBeside(s: State, r: Pick<Rec, 'kind' | 'id'>, more: object | null) {
  const { [`${r.kind}/${r.id}`]: _, ...rest } = s.beside;
  s.beside = more && Object.keys(more).length ? { ...rest, [`${r.kind}/${r.id}`]: more } : rest;
}
/** Puts one record into the state, or takes it out when its body is null. */
export function place(s: State, r: Pick<Rec, 'kind' | 'id' | 'body'>) {
  const { kind, id } = r;
  const swap = <T extends { id: string }>(list: T[], body: T | null) => {
    const k = list.findIndex(o => o.id === id);
    if (!body) return list.filter(o => o.id !== id);
    return k < 0 ? [...list, body] : list.with(k, body);
  };
  switch (kind) {
    case 'workout':
      s.mine = swap(s.mine, r.body as Workout | null);
      break;
    case 'template':
      s.templates = swap(s.templates, r.body as Template | null).sort((a, b) => (a.made ?? 0) - (b.made ?? 0));
      break;
    case 'favourite':
      setBeside(s, r, r.body);
      s.favourites = r.body ? [...new Set([...s.favourites, id])] : s.favourites.filter(f => f !== id);
      break;
    case 'note': {
      const { [id]: _, ...rest } = s.notes;
      const { text, ...more } = (r.body ?? {}) as { text: string };
      setBeside(s, r, more);
      s.notes = r.body ? { ...rest, [id]: text } : rest;
      break;
    }
    case 'own':
      s.own = swap(s.own, r.body as OwnExercise | null);
      break;
    case 'run':
      s.runs = swap(s.runs, r.body as Run | null);
      break;
    case 'settings':
    case 'device': {
      const { gymId, sampleFrom, ...rest } = (r.body ?? {}) as Partial<Settings & Pick<State, 'gymId' | 'sampleFrom'>>;
      // What belongs to one phone is only taken from this phone's own record, never from a file or the account.
      if (kind === 'settings') for (const k of DEVICE) delete (rest as Record<string, unknown>)[k];
      // The first style could be saved without anybody picking it. Any other one was picked and stays.
      if (kind === 'device' && !rest.newStyle && rest.style === '5') rest.style = '';
      looksToday(rest);
      // Whoever saw the counter so far keeps it; only new people start without.
      if (kind === 'device') rest.counter ??= 'figure';
      s.settings = { ...s.settings, ...sane(rest) };
      if (gymId) s.gymId = gymId;
      if (sampleFrom !== undefined) s.sampleFrom = sampleFrom;
      break;
    }
    case 'gym':
    case 'shared_gym':
      // Every phone once had a private gym called "home": somebody else's must never take its place.
      if (kind === 'shared_gym' && s.gyms.some(g => g.id === id && g.private)) break;
      s.gyms = swap(s.gyms, r.body && whole(r.body as Gym));
      break;
    case 'gym_edit':
      s.edits = swap(s.edits, r.body as GymEdit | null).sort((a, b) => a.at - b.at);
      break;
    case 'live':
      s.live = r.body as Live | null;
      break;
    case 'draft':
      s[id === 'edit' ? 'edit' : 'draft'] = r.body as Draft | null;
      break;
    case 'trash':
      s.trash = [...s.trash.filter(t => t.workout.id !== id), ...(r.body ? [r.body as Trashed] : [])].sort((a, b) => b.at - a.at);
      break;
    case 'aside':
      s.asides = swap(s.asides, r.body as Aside | null).sort((a, b) => a.at - b.at);
      break;
    case 'buddy':
      s.buddies = swap(s.buddies, r.body as Buddy | null).sort((a, b) => b.at - a.at);
      break;
    case 'account':
      break; // the account module reads its own
  }
}
/** Styles and a colour scale that are no longer offered, and what a saved one becomes. */
function looksToday(s: Partial<Settings>) {
  for (const [k, known] of Object.entries(KNOWN_LOOKS))
    if (k in s && !known.includes(String(s[k as keyof Settings]))) Object.assign(s, { [k]: known[0] });
  if (s.scale === 'ember') Object.assign(s, { scale: 'heat', more: 'brighter' });
}
const shape = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'list' : typeof v);
const USUAL = fresh().settings;
/** Settings without the values that cannot be right, so that a damaged file never keeps a screen from opening. Keys of a newer app stay. */
function sane(got: Partial<Settings>): Partial<Settings> {
  const out: Partial<Settings> = { ...got };
  for (const k of Object.keys(got) as (keyof Settings)[])
    if (k in USUAL && !['easier', 'path', 'focus'].includes(k) && shape(got[k]) !== shape(USUAL[k])) delete out[k];
  if (out.bands) out.bands = wholeBands(out.bands);
  if (out.easyGoals !== undefined && typeof out.easyGoals !== 'boolean') delete out.easyGoals;
  if (out.myBands !== undefined && typeof out.myBands !== 'boolean') delete out.myBands;
  if (out.real) out.real = out.real.filter(v => typeof v === 'string');
  if (out.careful) out.careful = out.careful.filter(v => typeof v === 'string');
  if (out.weighAt) out.weighAt = Object.fromEntries(Object.entries(out.weighAt).filter(([, v]) => v === 'start' || v === 'end'));
  if (out.running) out.running = readRunning(out.running);
  if (out.path !== undefined) out.path = readPath(out.path);
  if (out.focus !== undefined) out.focus = readFocus(out.focus);
  if (out.plates) {
    const kinds = Object.entries(out.plates.kinds ?? {}).filter(
      ([, l]) => Array.isArray(l) && l.every(n => Number.isFinite(n) && n > 0),
    );
    out.plates = { on: out.plates.on === true, kinds: Object.fromEntries(kinds) };
  }
  if (out.hevy) {
    // Build 41 had the switch for friends in here (hevyOpen). Off is the safe side.
    const { open: _, ...h } = { ...USUAL.hevy, ...out.hevy } as Settings['hevy'] & { open?: unknown };
    if (shape(h.picked) === 'object' && shape(h.unsure) === 'object') out.hevy = h;
    else delete out.hevy;
  }
  const isSpan = (v: Span | null) => Number.isFinite(v?.from) && Number.isFinite(v?.until);
  if (out.easier && !isSpan(out.easier)) delete out.easier;
  if (out.lightWeeks) out.lightWeeks = out.lightWeeks.filter(isSpan);
  return out;
}
/** A gym with every list it may lack, because an older app or the server left it out. */
const whole = (g: Gym): Gym => ({
  ...g,
  answers: g.answers ?? {},
  bars: g.bars ?? usualBars(),
  empty: g.empty ?? {},
  ratio: g.ratio ?? {},
});

/** On an exercise and a set that are there. */
function settled<T extends Place>(p: T): T {
  if (p.item !== 'warm' && !p.workout.items.some(i => i.id === p.item)) return { ...p, item: 'warm', set: 0 };
  const i = p.workout.items.find(o => o.id === p.item);
  return i && !i.sets[p.set] ? { ...p, set: Math.max(0, i.sets.length - 1) } : p;
}
/** Fixes what no longer fits together, for example a gym that was deleted on another device. */
export function mend(s: State) {
  s.asides = s.asides.filter(a => (a.kind === 'workout' ? s.mine : s.templates).some(o => o.id === a.other.id));
  s.trash = s.trash.filter(t => t.at > Date.now() - TRASH_DAYS * 864e5);
  if (s.live) s.live = settled(s.live);
  const t = s.live?.together;
  if (t && !fits(t)) delete s.live!.together;
  else if (t) t.people = t.people.map(settled);
}

export function join(records: Rec[]): State {
  const s = fresh();
  // With anything saved, the gyms are what was saved. Otherwise a deleted Home would come back.
  if (records.some(r => r.kind === 'shared_gym' || r.kind === 'gym')) s.gyms = [];
  // Lists are built in one go, a year of workouts is several hundred records.
  const mine: Workout[] = [];
  for (const raw of records) {
    const r = readable(raw);
    if (!r?.body) continue;
    if (r.kind === 'workout') mine.push(r.body as Workout);
    else place(s, r);
  }
  s.mine = mine;
  mend(s);
  return s;
}
