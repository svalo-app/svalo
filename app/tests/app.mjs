// The app's modules for the tests, bundled once: import { L } from './app.mjs'.
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { scratch } from './scratch.mjs';

// A timer the app set for later must not keep a finished test file open for minutes. Not `--test-force-exit` instead:
// it ends a file before its last results are out, and the lost tests are missing without a word.
const LONG = 5000;
for (const name of ['setTimeout', 'setInterval']) {
  const real = globalThis[name];
  globalThis[name] = (f, ms, ...more) => {
    const timer = real(f, ms, ...more);
    if (ms >= LONG) timer.unref();
    return timer;
  };
}

const src = f => fileURLToPath(new URL(`../src/${f}`, import.meta.url)).replaceAll('\\', '/');
const MODULES = [
  'exercises/exercises.ts',
  'exercises/versions.ts',
  'exercises/origins.ts',
  'exercises/compared.ts',
  'exercises/howto.ts',
  'exercises/drawn.ts',
  'exercises/search.ts',
  'exercises/kinds.ts',
  'body/motion.ts',
  'body/look.ts',
  'body/colours.ts',
  'gym/gym.ts',
  'gym/edits.ts',
  'workout/weight.ts',
  'workout/light.ts',
  'workout/suggest.ts',
  'workout/tip.ts',
  'workout/plan.ts',
  'workout/next-template.ts',
  'workout/plates.ts',
  'workout/score.ts',
  'workout/bands.ts',
  'workout/easier.ts',
  'workout/path.ts',
  'workout/complement.ts',
  'workout/defaults.ts',
  'exercises/halves.ts',
  'shared/panes.ts',
  'exercises/own.ts',
  'history/sample.ts',
  'data/records.ts',
  'data/disk.ts',
  'data/keeper.ts',
  'data/book.ts',
  'data/state.ts',
  'data/backup.ts',
  'exchange/table.ts',
  'exchange/csv.ts',
  'exchange/fit.ts',
  'exchange/zip.ts',
  'exchange/save.ts',
  'exchange/strava.ts',
  'body/closeup.ts',
  'sync/passkey.ts',
  'settings/newest.ts',
  'data/web-part.ts',
  'settings/news.ts',
  'settings/credits.ts',
  'shared/older.ts',
  'face/draw.ts',
  'face/follow.ts',
  'map/style.ts',
];
/** Modules with names that others use too. */
const APART = {
  store: 'shared/store.ts',
  places: 'face/places.ts',
  nav: 'shared/nav.ts',
  actions: 'workout/actions.ts',
  words: 'shared/words.ts',
  frames: 'shared/frames.ts',
  chart: 'exercises/Progress.tsx',
  i18n: 'i18n/i18n.ts',
  languages: 'i18n/languages.ts',
  names: 'i18n/names.ts',
  known: 'i18n/known.ts',
  engine: 'sync/engine.ts',
  moved: 'sync/moved.ts',
  asides: 'sync/asides.ts',
  account: 'sync/account.ts',
  machine: 'sync/machine.ts',
  made: 'exercises/made.ts',
  api: 'sync/api.ts',
  spare: 'sync/spare.ts',
  mail: 'sync/mail.ts',
  ways: 'sync/ways.ts',
  marks: 'sync/marks.ts',
  spareKey: 'sync/SpareKey.tsx',
  effort: 'workout/effort.js',
  rule: 'workout/suggest-rule.js',
  match: 'exchange/match.ts',
  load: 'exchange/load.ts',
  hevy: 'exchange/hevy.ts',
  hevyScreen: 'exchange/hevy-link.ts',
  coach: 'sync/coach.tsx',
  coaching: 'sync/coaching.ts',
  clientPast: 'sync/ClientPast.tsx',
  sees: 'sync/Sees.tsx',
  madeup: 'history/madeup.ts',
  ready: 'library/ready.ts',
  plans: 'plans/build.ts',
  goals: 'plans/goals.ts',
  fit: 'plans/fit.ts',
  focus: 'focus/focus.ts',
  week: 'focus/week.ts',
  link: 'library/link.ts',
  plain: 'library/plain.ts',
  days: 'library/days.ts',
  checker: 'library/checker.ts',
  two: 'workout/two-weights.ts',
  hand: 'together/hand.ts',
  periods: 'history/periods.ts',
  strength: 'history/strength.ts',
  busy: 'workout/busy-week.ts',
  running: 'running/rule.ts',
  runs: 'running/runs.ts',
  legs: 'running/legs.ts',
  camera: 'body/camera.ts',
  parts: 'hurts/parts.ts',
  hurts: 'hurts/today.ts',
  told: 'hurts/told.ts',
  weigh: 'workout/weigh.ts',
  try: 'workout/try.ts',
  trail: 'feedback/trail.ts',
  seen: 'feedback/seen.ts',
  outbox: 'feedback/outbox.ts',
  pictures: 'settings/pictures.tsx',
  update: 'sync/update.ts',
  links: 'sync/links.ts',
  lock: 'workout/lock.ts',
  firstWeight: 'workout/first-weight.ts',
  sound: 'workout/sound.ts',
  turns: 'together/turns.ts',
  bar: 'together/bar.ts',
  accent: 'shared/accent.ts',
  buddies: 'together/buddies.ts',
  platesRule: 'together/plates-rule.js',
  colors: '../../body-viewer/src/colors.js',
  viewer: '../../body-viewer/src/renderer.js',
  shared: 'together/registers.ts',
  seal: 'together/seal.ts',
  room: 'together/room.ts',
  received: 'library/received.ts',
  shareSheets: 'library/ShareSheets.tsx',
  sharedGym: 'gym/shared.ts',
  begin: 'workout/begin.ts',
  against: 'history/against.ts',
  gymNotes: 'gym/SharedGym.tsx',
  gymEdits: 'gym/edits.ts',
  gymList: 'gym/list.ts',
  gymRules: 'gym/rules.ts',
  gymPlaces: 'gym/places.ts',
  gymWall: 'gym/wall.ts',
  gymUsed: 'gym/used.ts',
  gymKnown: 'gym/known.ts',
  gymWords: 'gym/words.ts',
  copy: 'shared/copy.ts',
  mapAddress: 'map/address.ts',
  mapFind: 'map/find.ts',
  mapTowns: 'map/towns.ts',
};

// What the browser has and Node does not.
export function smallStorage(start = {}) {
  const memory = new Map(Object.entries(start));
  return {
    getItem: k => memory.get(k) ?? null,
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: k => memory.delete(k),
    key: k => [...memory.keys()][k] ?? null,
    get length() {
      return memory.size;
    },
  };
}
globalThis.localStorage = smallStorage();
globalThis.window ??= { history: { pushState() {}, replaceState() {}, go() {}, state: null }, addEventListener() {} };
// One tab only; an open channel would keep the tests running.
delete globalThis.BroadcastChannel;

const dir = scratch();
const out = join(dir, 'app.mjs');
await build({
  stdin: {
    contents: [
      ...MODULES.map(f => `export * from ${JSON.stringify(src(f))};`),
      ...Object.entries(APART).map(([n, f]) => `export * as ${n} from ${JSON.stringify(src(f))};`),
    ].join('\n'),
    resolveDir: '/',
  },
  bundle: true,
  format: 'esm',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  define: { __SHELL__: 'false', __WORKSHOP__: 'false' },
  outfile: out,
  logLevel: 'error',
});
export const L = await import(pathToFileURL(out));
/** Another copy of the whole app, as on a second phone. */
export const another = name => import(`${pathToFileURL(out)}?${name}`);
export const done = (kg, n, rir) => ({ kg, n, done: 1, ...(rir == null ? {} : { rir }) });
export const item = (ex, ...sets) => ({ id: ex, ex, sets });
/** A shared gym with what a big gym has, and a private one at home. */
export const twoGyms = () => [
  {
    ...L.oldHome(),
    id: 'hall',
    name: 'Iron Hall',
    place: 'Main Street 1',
    private: false,
    answers: L.STARTS.find(s => s[0] === 'big')[1](),
  },
  L.oldHome(),
];
/** A phone of an early version, with both gyms still there. */
export const olderPhone = app =>
  app.store.update(s => {
    if (!s.gyms.length) s.gyms = twoGyms();
  });
