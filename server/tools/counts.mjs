// Invented people and what the app itself says about their training, so that a server test can compare the two:
//   node server/tools/counts.mjs [path to the app, default app]
// Writes tests/counts-cases.json. Needs the app's packages (npm ci), because it runs the app's own code.
import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const server = fileURLToPath(new URL('..', import.meta.url));
const app = resolve(process.argv[2] ?? join(server, '../app'));
if (!existsSync(join(app, 'tests/app.mjs'))) throw new Error(`no app in ${app}`);
const { L } = await import(pathToFileURL(join(app, 'tests/app.mjs')));
const { store, periods, strength } = L;
await store.open();

const DAY = 864e5;
// The same people every time
let seed = 20261228;
const dice = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (a, b) => a + Math.floor(dice() * (b - a + 1));
const pick = a => a[int(0, a.length - 1)];
const often = p => dice() < p;

/** Everything that counts in a way of its own, and any version of any exercise. */
const SPECIAL = ['back-squat', 'bench-press', 'leg-press', 'pull-up', 'pull-up~grip:wide', 'pull-up~help:band', 'pull-up~help:machine', 'pull-up~rep:hold still', 'dip', 'weighted-dip', 'plank', 'farmers-hold', 'leg-extension', 'seated-calf-raise', 'lying-leg-curl', 'nordic-curl', 'jumping-jack', 'pallof-press', 'spanish-squat', 'inverted-row~help:feet on a box', 'split-squat~load:on the back', 'dumbbell-bench-press~sides:one side', 'bench-press~grip:close', 'hack-squat', 'lat-pulldown~grip:close', 'own-press1', 'own-joined', 'own-nothing', 'own-pullup', 'own-unknown', 'from-a-newer-app'];
const OWN = [
  { id: 'own-press1', name: 'Invented press', load: 'stack', needs: [], muscles: { chest: 0.9, triceps: 0.4, tail: 1 } },
  { id: 'own-joined', name: 'Invented squat', load: 'barbell', needs: [], muscles: { quads: 1 }, now: 'back-squat' },
  { id: 'own-nothing', name: 'Invented stretch', load: 'body', needs: [], muscles: { tail: 1 } },
  { id: 'own-pullup', name: 'Invented climb', load: 'body', lifts: true, needs: [], muscles: { lats: 0.7, biceps: 0.3 } },
];
const BANDS = [{ id: 'b1', name: 'Red', kg: 20 }, { id: 'b2', name: 'Black' }];
const anyVersion = () => {
  const e = pick(L.EXERCISES);
  const c = {};
  for (const g of L.choices(e)) if (often(0.4)) c[g.id] = pick(g.values);
  return L.versionId(e, c);
};
const KG = { barbell: 60, pair: 16, single: 20, plates: 80, stack: 45, body: 0, band: 2 };

function person(now, k) {
  const known = k % 3 !== 2;
  const settings = known
    ? { bodyKg: 70 + k, bodyAt: now - 40 * DAY, restKg: k % 2 ? 66 : 0, guessedKg: k % 4 ? now - 60 * DAY : 0, lightWeeks: [{ from: now - 30 * DAY, until: now - 23 * DAY }] }
    : { bodyKg: 80, bodyAt: 0, restKg: 0, guessedKg: 0, lightWeeks: [] };
  const usual = [...Array.from({ length: 7 }, () => pick(SPECIAL)), ...Array.from({ length: 3 }, anyVersion)];
  const trend = (dice() - 0.4) * 1.2;
  const gap = [2, 3, 5, 9, 24][k % 5];
  const workouts = [];
  for (let back = dice() * 2; back < 380 && workouts.length < 44; back += gap * (0.5 + dice())) {
    const start = Math.round(now - back * DAY);
    const items = Array.from({ length: int(1, 5) }, (_, n) => {
      const ex = often(0.9) ? pick(usual) : anyVersion();
      const e = L.exercise(ex);
      const base = KG[e.load] * (1 - (trend * back) / 380) * (1 + 0.04 * (dice() - 0.5));
      return {
        id: `i${n}`,
        ex,
        sets: Array.from({ length: int(1, 5) }, (_, j) => ({
          kg: often(0.05) ? null : e.load === 'body' ? pick([0, 0, 5, 10]) : Math.round(base * (j ? 1 : 0.6) * 2) / 2,
          n: e.timed ? int(10, 90) : often(0.05) ? int(50, 125) : int(3, 14),
          ...(often(0.96) ? { done: start + 6e4 * (j + 1) } : {}),
          ...(often(k % 4 === 1 ? 1 : 0.5) ? { rir: int(0, 5) } : {}),
          ...(often(0.05) ? { drop: true } : {}),
          ...(often(0.05) ? { down: true } : {}),
          ...(e.banded && often(0.8) ? { band: pick(BANDS) } : {}),
        })),
      };
    });
    workouts.push({ id: `w${workouts.length}`, name: 'Invented', start, end: start + 36e5, ...(often(0.8) ? { gym: pick(['hall', 'hall', 'other']) } : {}), ...(often(0.8) ? { bodyKg: often(0.2) ? 80 : 72 + int(0, 8) / 2 } : {}), items });
  }
  return { settings, workouts };
}

const Real = Date;
const cases = [];
[
  ['Europe/Prague', '2026-12-26T06:30:00Z'],
  ['America/New_York', '2026-11-02T03:30:00Z'], // the evening after their clocks went back
  ['Asia/Kathmandu', '2026-12-31T19:00:00Z'], // already the next year there
  ['Europe/Prague', '2026-10-25T00:30:00Z'], // the hour that comes twice
].forEach(([zone, day], z) => {
  process.env.TZ = zone;
  const now = Real.parse(day);
  globalThis.Date = class extends Real {
    constructor(...a) {
      super(...(a.length ? a : [now]));
    }
    static now() {
      return now;
    }
  };
  for (let k = 0; k < 5; k++) {
    const { settings, workouts } = person(now, z * 5 + k);
    store.update(s => {
      s.sampleFrom = null;
      s.settings = { ...s.settings, ...settings };
      s.own = OWN;
      s.mine = workouts;
    });
    const past = store.history();
    const week = periods.period('week');
    const year = periods.period('year');
    const month = more => {
      const { from, hard, sets, colours, workouts: w } = periods.month(periods.monthStart(now, more));
      return { from, workouts: w.length, hard, sets, colours };
    };
    const plain = l => ({ ex: l.ex, band: l.band ?? '', gym: l.gym ?? '', held: l.held ?? 0, unit: l.unit, says: l.says, percent: l.percent, points: l.points.map(p => [p.at, p.v]), early: [l.early.at, l.early.set.n, l.early.set.kg], late: [l.late.at, l.late.set.n, l.late.set.kg] });
    const all = strength.together(past, now);
    cases.push({
      zone, now, settings, workouts,
      app: {
        week: { sets: week.sets, colours: week.colours },
        year: { sets: year.sets, colours: year.colours, quads: Object.fromEntries(periods.sources(year.workouts, 'quads')) },
        months: [month(0), month(-1)],
        work: Object.fromEntries(workouts.map(w => [w.id, store.workIn(w).map(o => [o.ex, o.hard])])),
        lifts: strength.lifts(past, now).map(plain),
        together: all && { exercises: all.exercises, from: all.from, long: all.long, month: all.month },
      },
    });
  }
  globalThis.Date = Real;
});
// How the app reads every version: the load, if it counts in seconds, how it is helped, the id its records go by, and its muscles
const facts = L.EXERCISES.flatMap(e => {
  const one = L.choices(e).flatMap(c => c.values.map(v => ({ [c.id]: v })));
  const ids = new Set([...one, ...one.flatMap((a, i) => one.slice(i + 1).map(b => ({ ...a, ...b })))].map(c => L.versionId(e, c)));
  return [...ids, e.id].map(id => {
    const v = L.exercise(id);
    const marks = ['timed', 'lifts', 'helped', 'aided', 'banded', 'light'].filter(m => v[m]).join(' ');
    return [id, v.load, marks, L.record(id), id !== e.id && JSON.stringify(v.muscles) !== JSON.stringify(e.muscles) ? v.muscles : null];
  });
});
const short = (_, v) => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(11)) : v);
const unique = [...new Map(facts.map(f => [f[0], f])).values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
writeFileSync(join(server, 'tests/counts-cases.json'), JSON.stringify({ own: OWN, facts: unique, cases }, short) + '\n');
const n = f => cases.reduce((a, c) => a + f(c), 0);
console.log(`${unique.length} versions, ${cases.length} people, ${n(c => c.workouts.length)} workouts, ${n(c => c.app.lifts.length)} rows of strength: ${JSON.stringify(cases.flatMap(c => c.app.lifts).reduce((a, l) => ({ ...a, [l.says]: (a[l.says] ?? 0) + 1 }), {}))}, together ${n(c => (c.app.together ? 1 : 0))}, months ${n(c => (c.app.together?.month ? 1 : 0))}`);
process.exit(0);
