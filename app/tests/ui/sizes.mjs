// Every screen and sheet once on each size of phone, and a program looks at it: node tests/ui/sizes.mjs [words of a size], or list for their names.
// It looks for cut off words, what touches or covers something else, what goes off the side, and buttons no finger reaches: under the clock, the camera or Android's own buttons.
// Opens the screens directly, so it is quick and cheap, but it does not press anything. That is what run.mjs is for. SCREENS=plan,keypad looks at these only.
// The app has no door for this, so a copy of it is built that has one. That copy lies in the folder for passing files and is never published.
import { execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hall } from './hall.mjs';
import { cutOff, phone, serve } from './lib.mjs';
import { rec } from './share.mjs';
import { mapFrom } from './tiles.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
/** under: what the clock, the camera and Android's own buttons cover, in the order top, right, bottom, left. */
const SIZES = {
  'ordinary 384x780': { width: 384, height: 780 },
  'large 412x915, three buttons': { width: 412, height: 915, under: [48, 0, 48, 0] },
  'large 430x932, gestures': { width: 430, height: 932, under: [36, 0, 24, 0] },
  'tall 360x840, three buttons, Czech': { width: 360, height: 840, under: [24, 0, 48, 0], locale: 'cs-CZ' },
  'foldable closed 344x882': { width: 344, height: 882, under: [40, 0, 24, 0] },
  'foldable closed 344x882, large letters, Czech': {
    width: 344,
    height: 882,
    under: [40, 0, 24, 0],
    locale: 'cs-CZ',
    letters: 1.3,
  },
  'foldable open 690x830, three buttons': { width: 690, height: 830, under: [36, 0, 48, 0] },
  'foldable open 690x830, large letters, Slovak': {
    width: 690,
    height: 830,
    under: [36, 0, 48, 0],
    locale: 'sk-SK',
    letters: 1.3,
  },
  'split screen 412x430, three buttons': { width: 412, height: 430, under: [0, 0, 48, 0] },
  'split screen 412x430, large letters, Czech': { width: 412, height: 430, under: [0, 0, 24, 0], locale: 'cs-CZ', letters: 1.3 },
  'on its side 915x412, camera and three buttons': { width: 915, height: 412, under: [24, 48, 0, 48] },
};

/** The body or the map needs a moment before it stands. */
const SLOW = [
  'body',
  'figure',
  'large',
  'variant',
  'style',
  'styleHere',
  'gymMap',
  'gymPlace',
  'gymFind',
  'workoutPicture',
  'picture',
];

const DAY = 864e5;
const now = Date.now();
const set = (kg, n, more = {}) => ({ kg, n, done: 1, ...more });
const own = 'own-abcdef123';
const OTHER_GYM = 'made-up-0001';
const ADDRESS = { street: 'Příkladná 12', town: 'Vzorov', country: 'cz' };
const client = { id: 'e1', name: 'Alexandra Maximiliana', history: true, weight: true, hurts: true, since: now - 90 * DAY };
const workouts = Array.from({ length: 12 }, (_, k) => ({
  id: `w${k}`,
  name: ['Upper body and core', 'Legs', 'Pull'][k % 3],
  start: now - (k * 3 + 1) * DAY,
  end: now - (k * 3 + 1) * DAY + 36e5,
  gym: 'house',
  items: [own, 'back-squat', 'pull-up', 'bench-press'].map((ex, i) => ({
    id: `i${k}${i}`,
    ex,
    sets: [set(102.5 - k, 12, { rir: 2 }), set(100 - k, 10), set(97.5 - k, 8)],
  })),
}));
const data = [
  rec('shared_gym', 'hall', hall()),
  rec('shared_gym', OTHER_GYM, {
    ...hall(),
    id: OTHER_GYM,
    name: 'Fitness MadeUp & Spa Dolní Kladkovice',
    address: ADDRESS,
    rev: 1,
  }),
  rec('settings', 'me', {
    focus: { kinds: ['muscle', 'running'], hand: { chest: 'more', calves: 'little' } },
    gymId: 'house',
    bodyKg: 102.5,
    bodyAt: now - DAY,
    running: { on: true, week: { 1: 'easy', 3: 'hard', 6: 'long' }, matters: 'both', race: null },
    path: { ex: 'pull-up', from: now - 20 * DAY },
    bands: [{ id: 'b1', name: 'Red', dot: 'red', kg: 20, from: 'typed' }],
  }),
  rec('gym', 'house', { ...hall({ 'cable-tower': 'here' }), id: 'house', name: 'Garage behind the old brewery', private: true }),
  rec('own', own, {
    id: own,
    name: 'Tyre drag with a very long rope',
    load: 'plates',
    sides: true,
    needs: [['barbell']],
    muscles: { lats: 0.95, biceps: 0.5 },
  }),
  rec('template', 't1', {
    id: 't1',
    name: 'Legs and lower back, heavy',
    made: 1,
    items: [
      { ex: 'back-squat', sets: 4, target: { n: [5, 8], kg: [102.5, 107.5] }, coach: 'Careful with the knee' },
      { ex: own, sets: 2, ss: 'q' },
      { ex: 'push-up', sets: 2, ss: 'q' },
    ],
  }),
  rec('run', 'r1', { id: 'r1', at: now - DAY, minutes: 130, km: 21.1 }),
  rec('buddy', 'bu1', { id: 'bu1', name: 'Bartholomew', at: now, past: [workouts[0]] }),
  rec('draft', 'draft', {
    name: 'Plan',
    regions: [],
    items: [
      { ex: 'back-squat', sets: 3 },
      { ex: 'pull-up', sets: 3 },
      { ex: own, sets: 2 },
    ],
  }),
  rec('draft', 'edit', {
    name: 'Legs',
    regions: [],
    items: [
      { ex: 'back-squat', sets: 4 },
      { ex: 'pull-up~help:band', sets: 2 },
    ],
    goal: { kind: 'template', id: 't1' },
  }),
  ...workouts.map(w => rec('workout', w.id, w)),
  rec('live', 'me', {
    workout: {
      id: 'live1',
      name: 'Upper body and core',
      start: now - 72 * 6e4,
      gym: 'house',
      items: [
        {
          id: 'l1',
          ex: 'pull-up~help:band',
          sets: [set(0, 8, { band: { id: 'b1', name: 'Red', kg: 20 } }), { kg: 0, n: 8 }, { kg: 0, n: 8 }],
        },
        { id: 'l2', ex: own, sets: [set(102.5, 8), { kg: 102.5, n: 8 }] },
        { id: 'l3', ex: 'back-squat', sets: [{ kg: 102.5, n: 8 }] },
      ],
    },
    item: 'l2',
    set: 1,
  }),
];
const me = {
  id: 'u',
  name: 'Maximiliana Alexandra',
  owner: true,
  mail: true,
  passkeys: [{ id: 'k1', name: 'Chrome on Android, Galaxy S26 Ultra', created: now - 9 * DAY, used: now }],
  devices: [{ id: 'd1', name: 'Svalo on Android, Galaxy S26 Ultra', created: now - 9 * DAY, used: now, this: true }],
  gymCare: { rules: { version: '1', accepted: true } },
};
const proposal = {
  id: 'p1',
  from: 'An AI',
  at: now,
  state: 'open',
  kind: 'workout',
  name: 'Light day for the whole body',
  gym: 'house',
  items: [
    { ex: 'bench-press', sets: 3, target: { n: [8, 8], kg: [50, 50] } },
    { ex: 'pull-up', sets: 3, target: { n: [5, 5] } },
  ],
  reason: 'The last three workouts were hard, so this one is light.',
};
const days = [0, 2, 4].map(d => new Date(now - d * DAY).toISOString().slice(0, 10));
const FRIENDS = {
  sharing: true,
  friends: [
    { id: 'f1', name: 'Bartholomew', days },
    { id: 'f2', name: 'Anna', days },
  ],
};
/** A message and a plan in words, as people paste them. */
const PASTED =
  'Monday\nBench press 3x8 60 kg\nBarbell row 3x10\n\nThursday\nBack squat 5x5 102.5 kg\nSomething nobody knows 3x12';
/** What a server answers, as docs/api.md has it. Anything else is not found, which the screens have to bear as well. */
const ANSWERS = {
  'GET /me': me,
  'GET /coach': { coaches: [{ ...client, id: 'c1', name: 'Petra' }], clients: [client] },
  [`GET /coach/clients/${client.id}/templates`]: {
    templates: [
      {
        type: 'template',
        id: 'h1',
        rev: 1,
        body: { id: 'h1', name: 'Her plan for three days', items: [{ ex: 'bench-press', sets: 3 }] },
      },
    ],
    own: [],
    gym: null,
  },
  'GET /proposals': { proposals: [proposal] },
  [`GET /coach/clients/${client.id}/workouts`]: { workouts: workouts.slice(0, 5), more: true },
  'GET /friends': FRIENDS,
  'GET /ai': {
    url: 'https://svalo.example/mcp',
    connections: [{ id: 'k1', name: 'An assistant with a long name', kind: 'key', history: false, created: 1, used: null }],
  },
  'GET /rules': { version: '1', texts: { en: 'Everybody here sees a shared gym.\n\nNot allowed\n- insults\n- advertising' } },
  'GET /gym-list': { countries: { cz: { n: 1, at: 1 } } },
  'GET /gym-list/cz': {
    v: 1,
    country: 'cz',
    at: 1,
    gyms: [{ id: OTHER_GYM, rev: 1, name: 'Fitness MadeUp', address: ADDRESS, here: ['barbell', 'rack', 'dumbbells'] }],
  },
  'GET /gym-hidden': { hidden: [{ id: 'hid1', at: now, gym: 'Fitness MadeUp' }] },
};
const answer = route => {
  const r = route.request();
  const name = `${r.method()} ${new URL(r.url()).pathname.replace('/api', '')}`;
  const json =
    name === 'POST /sync'
      ? {
          v: 1,
          records: [],
          gyms: [],
          cursor: '2',
          more: false,
          resend: false,
          notices: 1,
          proposals: 1,
          results: (r.postDataJSON()?.changes ?? []).map((_, k) => ({ ok: true, rev: k + 1 })),
        }
      : ANSWERS[name];
  return route.fulfill({ status: json ? 200 : 404, json: json ?? { error: { code: 'not_found', message: '' } } });
};
const account = rec('account', 'me', { me, cursor: '1', notices: 1, proposals: 1, clients: [client], friends: FRIENDS });

/** Every screen of src/shared/nav.ts, with what it needs. A sheet is opened over the screen in `on`, and over the workout without it. */
const over = (at, on) => ({ ...at, on });
const SCREENS = [
  ...['home', 'body', 'history', 'library', 'you'].map(at => ({ at })),
  ...'settings language files help try bodyWeight trash gym workout training path running look credits licences changes bands style data madeUp ready plans focus received buddies load hevy intervals intervalsInfo phoneApp feedback hurts muscles gymLog gymFind workoutPicture'
    .split(' ')
    .map(at => ({ at, ...(at === 'workoutPicture' ? { id: 'w0' } : {}) })),
  { at: 'plan', desk: 'draft' },
  { at: 'plan', desk: 'edit' },
  { at: 'ahead', desk: 'draft' },
  { at: 'account' },
  { at: 'devices' },
  { at: 'wayBack' },
  { at: 'spareKey' },
  { at: 'loadPick', name: 'Smith machine something' },
  { at: 'gymMap', id: OTHER_GYM },
  { at: 'gymPlace' },
  { at: 'gymSeen' },
  { at: 'summary', id: 'w0' },
  { at: 'past', id: 'w0' },
  { at: 'exercise', ex: 'back-squat' },
  { at: 'exercise', ex: own },
  { at: 'figure', back: false },
  { at: 'own', id: own },
  { at: 'own' },
  { at: 'ownJoin', id: own },
  { at: 'pick', for: 'workout' },
  { at: 'pick', for: 'draft' },
  { at: 'pick', for: 'new' },
  { at: 'pickReceived', unclear: 0 },
  ...'more order finish join target leave bandPick send turns when weigh variant styleHere paste toBrowser'
    .split(' ')
    .map(at => ({ at })),
  { at: 'keypad', field: 'kg' },
  { at: 'keypad', field: 'n' },
  { at: 'note', ex: 'back-squat' },
  { at: 'display', set: 0 },
  { at: 'nameWorkout' },
  { at: 'instead', item: 'l2' },
  over({ at: 'week' }, { at: 'home' }),
  over({ at: 'gyms' }, { at: 'home' }),
  over({ at: 'nameTemplate', id: 'w0' }, { at: 'past', id: 'w0' }),
  over({ at: 'send', past: 'w0' }, { at: 'past', id: 'w0' }),
  over({ at: 'share', id: 'w0' }, { at: 'past', id: 'w0' }),
  over({ at: 'hand', buddy: 'bu1', id: 'w0' }, { at: 'past', id: 'w0' }),
  over({ at: 'weigh', id: 'w0' }, { at: 'past', id: 'w0' }),
  over({ at: 'picture' }, { at: 'body' }),
  over({ at: 'run', id: 'r1' }, { at: 'running' }),
  over({ at: 'usual', day: '1' }, { at: 'running' }),
  over({ at: 'pathStart', ex: 'pull-up' }, { at: 'path' }),
  over({ at: 'planned', desk: 'draft', k: 2 }, { at: 'plan', desk: 'draft' }),
  over({ at: 'instead', k: 2 }, { at: 'plan', desk: 'draft' }),
  over({ at: 'variant', ex: 'pull-up' }, { at: 'exercise', ex: 'pull-up' }),
  over({ at: 'large', ex: 'pull-up' }, { at: 'exercise', ex: 'pull-up' }),
  over({ at: 'origin', ex: 'back-squat', muscle: 'glutes' }, { at: 'exercise', ex: 'back-squat' }),
  over({ at: 'report', ex: 'back-squat' }, { at: 'exercise', ex: 'back-squat' }),
  over({ at: 'ownAsk', id: own }, { at: 'exercise', ex: own }),
  over({ at: 'band', id: 'b1' }, { at: 'bands' }),
  over({ at: 'bandTest', id: 'b1' }, { at: 'bands' }),
  ...['gymName', 'gymCode'].map(at => over({ at, id: 'house' }, { at: 'gym' })),
  over({ at: 'ratio', part: 'cable-tower' }, { at: 'gym' }),
  over({ at: 'empty', part: 'leg-press' }, { at: 'gym' }),
  over({ at: 'notMe', id: 'x' }, { at: 'account' }),
  // Several people on one phone.
  ...['workout', 'turns', 'loading', 'finish', 'more'].map(at => ({ at, turns: true })),
  // Without an open workout Home has its main buttons, the tabs below them.
  ...['home', 'library', 'body', 'plan'].map(at => ({ at, ...(at === 'plan' ? { desk: 'draft' } : {}), idle: true })),
  // With an account.
  ...[
    'you account devices friends inbox feedback notices ai coach gymFind gymHidden spareKey'.split(' ').map(at => ({ at })),
    { at: 'client', id: client.id },
    { at: 'times', client: client.id, ex: 'back-squat' },
    { at: 'proposal', id: 'p1' },
    over({ at: 'spareConfirm' }, { at: 'account' }),
    over({ at: 'gymRules' }, { at: 'gym' }),
    over({ at: 'gymNews' }, { at: 'gym' }),
    over({ at: 'gymReport', gym: OTHER_GYM, name: 'Fitness MadeUp' }, { at: 'gym' }),
  ]
    .flat()
    .map(r => ({ ...r, signed: true })),
];
const nameOf = ({ on, signed, turns, idle, at, ...more }) =>
  [
    at,
    ...Object.values(more).filter(v => typeof v === 'string' && v.length < 12),
    turns ? 'taking turns' : '',
    idle ? 'no workout' : '',
    signed ? 'signed in' : '',
    on ? `over ${on.at}` : '',
  ]
    .filter(Boolean)
    .join(' ');
/** A new screen that nobody added here would never be looked at. */
/** Only a server or a moment brings them about, so their own walks look at them. `template` is a name without a screen. */
const ELSEWHERE = ['legs', 'aside', 'move', 'template'];
const known = new Set([...SCREENS.map(r => r.at), ...ELSEWHERE]);
const missing = [
  ...readFileSync(join(root, 'src/shared/nav.ts'), 'utf8')
    .split('const SHEETS')[0]
    .matchAll(/\bat: '(\w+)'/g),
]
  .map(m => m[1])
  .filter(at => !known.has(at));
if (missing.length) throw new Error(`screens that are missing in tests/ui/sizes.mjs: ${missing.join(', ')}`);

/** What is wrong with the screen as it stands. Runs in the page. The screen is looked at from its top to its end. */
const faults = async ([top, right, bottom, left]) => {
  const out = new Set();
  const wide = innerWidth;
  const high = innerHeight;
  const said = e =>
    // biome-ignore lint/performance/useDomNodeTextContent: only what is seen counts
    (e.getAttribute('aria-label') ?? e.innerText ?? e.value ?? '').trim().replace(/\s+/g, ' ').slice(0, 40) ||
    e.className ||
    e.tagName;
  const sheets = [...document.querySelectorAll('.sheet, .large')];
  const parts = sheets.length ? [sheets.at(-1)] : [...document.querySelectorAll('.layer:not(.below), footer')];
  const every = q =>
    parts
      .flatMap(p => [...(p.matches(q) ? [p] : []), ...p.querySelectorAll(q)])
      .filter(e => e.checkVisibility?.({ visibilityProperty: true }));
  if (document.documentElement.scrollWidth > wide + 1) out.add('the whole page moves sideways');
  const sideways = '.strip, .one-line, .chips, .tags, .scroll-x, .line-up, svg, pre, canvas';
  const moves = e => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1;
  for (const e of every('*')) {
    const r = e.getBoundingClientRect();
    if (e.closest(sideways)) continue;
    if (r.width && (r.right > wide + 1 || r.left < -1)) out.add(`goes off the side: ${said(e)}`);
    if (/auto|scroll/.test(getComputedStyle(e).overflowY)) {
      if (e.scrollWidth > e.clientWidth + 1) out.add(`moves sideways: ${said(e)}`);
      const seen = Math.min(r.bottom, high - bottom) - Math.max(r.top, top);
      if (moves(e) && seen < 100) out.add(`only ${Math.round(seen)} px of a list are in sight: ${said(e)}`);
    }
  }
  // Whether a finger reaches everything that can be pressed, wherever it has to be moved to first.
  for (const e of every('button, a[href], input, textarea, select, summary, [role=switch]')) {
    // Joints on a small body lie close together. The same ones stand below it as words.
    if (e.disabled || e.closest('.hurts .stage') || e.closest('[inert]') || e.closest('.maplibregl-map')) continue;
    const on = e.matches('input') && e.closest('label') ? e.closest('label') : e;
    on.scrollIntoView({ block: 'center', inline: 'center' });
    const r = on.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const x = (r.left + r.right) / 2;
    const y = (r.top + r.bottom) / 2;
    const hit = document.elementFromPoint(x, y);
    if (!hit) out.add(`out of reach: ${said(on)}`);
    else if (!on.contains(hit) && !hit.contains(on) && !hit.closest('label')?.contains(on))
      out.add(`covered by ${said(hit)}: ${said(on)}`);
    // Where Android's own buttons or the camera are, a finger does something else. Half a letter in there is nothing.
    if (r.top < top - 4) out.add(`under the clock: ${said(on)}`);
    if (r.bottom > high - bottom + 4) out.add(`under Android's buttons: ${said(on)}`);
    if (r.left < left - 4 || r.right > wide - right + 4)
      out.add(`under the camera or Android's buttons at the side: ${said(on)}`);
  }
  // Words over other words.
  const words = [];
  for (const e of every('*')) {
    if (e.closest(`${sideways}, .maplibregl-map`)) continue;
    for (const n of e.childNodes) {
      if (n.nodeType !== 3 || !n.data.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 3) continue;
        // Scrolled away, or something on purpose in front of it, such as the head of a sheet that stays.
        const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        const list = e.closest('.scroll, .sheet')?.getBoundingClientRect();
        if (list && (r.top < list.top - 2 || r.bottom > list.bottom + 2)) continue;
        if (hit && (e.contains(hit) || hit === e.parentElement || hit.closest('button, label')?.contains(e)))
          words.push({ n, r, e });
      }
    }
  }
  for (const [k, a] of words.entries())
    for (const b of words.slice(k + 1)) {
      if (a.n === b.n) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      // Boxes of large letters are higher than what is drawn in them.
      if (w > 4 && h > 0.4 * Math.min(a.r.height, b.r.height))
        out.add(`over each other: ${a.n.data.trim().slice(0, 40)} | ${b.n.data.trim().slice(0, 40)}`);
    }
  // A main button keeps clear of Android's buttons once: above the tabs they do it.
  for (const e of every('.dock')) {
    const last = Math.max(...[...e.children].map(c => c.getBoundingClientRect().bottom));
    const tabs = document.querySelector('footer')?.getBoundingClientRect();
    const end = tabs && tabs.top >= last ? tabs.top : high - bottom;
    if (end - last > 16) out.add(`${Math.round(end - last)} px of nothing under the main button: ${said(e)}`);
  }
  // The last line of what scrolls has to come out from under Android's buttons.
  for (const e of every('*').filter(moves)) {
    e.scrollTop = e.scrollHeight;
    const end = words
      .filter(o => e.contains(o.e))
      .at(-1)
      ?.e.getBoundingClientRect().bottom;
    if (end > high - bottom + 4) out.add(`the end stays under Android's buttons: ${said(e).slice(0, 20)}`);
  }
  return [...out];
};
const scroll = async end => {
  for (const e of document.querySelectorAll('.layer:not(.below) *, .sheet, .sheet *'))
    if (/auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = end ? e.scrollHeight : 0;
};

/** The app with a door to every screen, built in a folder of its own. */
function withDoor() {
  const dir = mkdtempSync(join(tmpdir(), 'svalo-sizes-'));
  const app = join(dir, 'app');
  const leave = /^(node_modules|dist.*|android|ios|tests|\.git)$/;
  for (const e of readdirSync(root)) if (!leave.test(e)) cpSync(join(root, e), join(app, e), { recursive: true });
  symlinkSync(join(root, 'node_modules'), join(app, 'node_modules'), 'junction');
  symlinkSync(join(root, '../body-viewer'), join(dir, 'body-viewer'), 'junction');
  appendFileSync(
    join(app, 'src/main.tsx'),
    "\nimport * as nav from './shared/nav';\nimport * as actions from './workout/actions';\nimport * as store from './shared/store';\nimport { take as receive } from './library/received';\nObject.assign(globalThis, { door: { nav, actions, store, receive } });\n",
  );
  execFileSync(process.execPath, [join(app, 'tools/build.mjs')], { stdio: ['ignore', 'ignore', 'inherit'] });
  return { dir, dist: relative(root, join(app, 'dist')).replaceAll('\\', '/') };
}
/** Goes to this screen from the start. Says where it ended if the app went elsewhere. */
const goTo = async ([{ on, signed, turns, idle, ...to }, pasted]) => {
  const { nav, actions, store, receive } = globalThis.door;
  const wait = () => new Promise(f => setTimeout(f, 15));
  nav.tab('home');
  for (let k = 0; k < 60 && (nav.routes.length > 1 || history.state?.d > 0); k++) await wait();
  await wait();
  if (idle)
    store.update(s => {
      s.live = null;
    });
  if (turns && !globalThis.invited) {
    globalThis.invited = true;
    actions.invite([
      { id: 'p1', name: 'Bartholomew' },
      { id: 'p2', name: 'Anna' },
    ]);
  }
  if (/eceived/.test(to.at)) receive(pasted);
  const below = on ?? (nav.isSheet(to) ? { at: 'workout' } : null);
  for (const r of [below, to]) {
    if (!r) continue;
    if (nav.TABS.includes(r.at)) nav.tab(r.at);
    else nav.go(r);
    await wait();
  }
  for (const d of document.querySelectorAll('.layer:not(.below) details')) d.open = true;
  await wait();
  // biome-ignore lint/performance/useDomNodeTextContent: only what is seen counts
  if (/Something went wrong|Něco se pokazilo|Niečo sa pokazilo/.test(document.body.innerText)) return 'broken';
  if (nav.isSheet(to) && !document.querySelector('.sheet, .large')) return 'nothing';
  return nav.top().at === to.at ? '' : nav.top().at;
};

const asked = process.argv.slice(2).join(' ').toLowerCase();
if (asked === 'list') {
  console.log(Object.keys(SIZES).join('\n'));
  process.exit(0);
}
const only = process.env.SCREENS?.split(',');
const sizes = Object.entries(SIZES).filter(([name]) => name.toLowerCase().includes(asked));
if (!sizes.length) throw new Error('no such size');
const shots = process.env.SHOTS;
const PORT = 8141;
const { dir, dist } = withDoor();
const stop = await serve({ DIST: dist }, PORT);

async function look([name, { under = [0, 0, 0, 0], ...size }]) {
  const began = Date.now();
  const found = [];
  let many = 0;
  for (const signed of [false, true]) {
    const list = SCREENS.filter(r => !!r.signed === signed && (!only || only.includes(r.at)));
    if (!list.length) continue;
    const storage = Object.fromEntries(signed ? [...data, account] : data);
    const x = await phone({
      ...size,
      dots: 1,
      port: PORT,
      storage,
      ways: async c => {
        if (signed) await c.route('**/api/**', answer);
        await mapFrom({ context: () => c });
      },
    });
    const { page, errors } = x;
    /** The screen below a sheet stays in the page: what is wrong there is told once. */
    const told = new Set();
    const [top, right, bottom, left] = under;
    const browser = await page.context().newCDPSession(page);
    await browser.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, right, bottom, left } });
    await page.waitForTimeout(400);
    for (const r of list) {
      many++;
      const what = nameOf(r);
      const else_ = await page.evaluate(goTo, [r, PASTED]);
      await page.waitForTimeout(SLOW.includes(r.at) ? 600 : 60);
      if (else_) found.push(`${what}: shows ${else_} instead`);
      if (shots) {
        mkdirSync(join(shots, name), { recursive: true });
        await page.screenshot({
          path: join(shots, name, `${String(many).padStart(3, '0')} ${what}.jpg`),
          type: 'jpeg',
          quality: 70,
        });
      }
      const seen = new Set();
      for (const end of [false, true]) {
        await page.evaluate(scroll, end);
        for (const f of await page.evaluate(cutOff)) seen.add(f);
      }
      for (const f of await page.evaluate(faults, under)) seen.add(f);
      for (const e of errors.splice(0)) seen.add(`error: ${e.slice(0, 160)}`);
      for (const f of seen) if (!told.has(f)) found.push(`${what}: ${f}`);
      for (const f of seen) told.add(f);
    }
    await x.browser.close();
  }
  console.log(`\n${name}: ${many} screens in ${Math.round((Date.now() - began) / 1000)} s, ${found.length || 'no'} faults`);
  for (const f of found) console.log(`  ${f}`);
  return found.length;
}
let faulty = 0;
const waiting = [...sizes];
const walk = async () => {
  for (let s = waiting.shift(); s; s = waiting.shift()) faulty += await look(s);
};
try {
  await Promise.all(Array.from({ length: Number(process.env.AT_ONCE) || 3 }, walk));
} finally {
  stop();
  rmSync(dir, { recursive: true, force: true });
}
console.log(faulty ? `\n${faulty} faults` : '\nall passed');
process.exitCode = faulty ? 1 : 0;
