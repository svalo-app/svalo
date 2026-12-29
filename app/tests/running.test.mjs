// Runs beside the lifting. The cases in running-cases.json were written before the rule and are not bent to fit it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { L } from './app.mjs';

const { cases } = JSON.parse(readFileSync(new URL('running-cases.json', import.meta.url), 'utf8'));
const { running: R, runs: A, legs, store, nav, actions } = L;
const HOUR = 36e5;
/** Wednesday, 30 December 2026, 18:00 on this phone. */
const NOW = new Date(2026, 11, 30, 18).getTime();
const on = o => ({ ...R.NOT_RUNNING, on: true, ...o });
const week = o => Object.fromEntries(Object.entries(o).map(([d, kind]) => [d, { kind }]));
const says = (running, runs, now = NOW, sets = 12) => {
  const near = R.timed(R.around(running, runs, now), now);
  const h = R.hint(sets, near, running.matters);
  return h && `${h.why} ${h.run.kind} ${R.dayOf(h.run.at)}`;
};
const at = (day, hour) => new Date(2026, 11, day, hour).getTime();

// How the legs feel is not asked, and every run is tapped with its kind, so those cases have nothing to say yet.
const built = c => !c.feel && !c.runs.some(r => r.kind === 'unknown');
test('the hint says what the cases written before it say', () => {
  const list = cases.filter(built);
  assert.equal(list.length, 22);
  for (const c of list) {
    const got = R.hint(c.sets, c.runs, c.matters === 'strength' ? 'lifting' : (c.matters ?? 'both'));
    assert.equal(got?.why ?? null, c.want, c.name);
  }
});
test('with running first the note comes from two days before a hard run', () => {
  const runs = [{ kind: 'long', h: 38 }];
  assert.equal(R.hint(12, runs, 'both'), null);
  assert.equal(R.hint(12, runs, 'running').why, 'before');
  assert.equal(R.hint(12, [{ kind: 'easy', h: 5 }], 'running'), null);
});
test('a kind of a newer app says nothing about the legs', () => {
  for (const kind of ['trail', 'none', 'constructor', '']) assert.equal(R.hint(12, [{ kind, h: -1 }], 'both'), null, kind);
});

// A usual week with three runs.
const USUAL = { week: week({ 2: 'fast', 4: 'easy', 7: 'long' }), matters: 'lifting' };
test('usual week: with lifting first only the long run speaks up, and only right after it', () => {
  const usual = on(USUAL);
  const notes = Array.from({ length: 7 }, (_, k) => says(usual, [], at(21 + k, 18)));
  assert.deepEqual(notes, [null, null, null, null, null, null, 'after long 2026-12-27']);
  assert.deepEqual(R.legDays(usual), { days: ['3', '4', '5', '6'], sure: true });
  assert.deepEqual(R.legDays({ ...usual, matters: 'both' }), { days: ['3', '4', '5'], sure: true });
});
test('usual week: one run or five, moved, dropped or added, and nobody is asked about any of it', () => {
  const usual = on(USUAL);
  const names = runs => R.around(usual, runs, NOW, -3, 4).map(r => `${R.dayOf(r.at).slice(8)} ${r.kind}${r.assumed ? '?' : ''}`);
  assert.deepEqual(names([]), ['27 long?', '29 fast?', '31 easy?', '03 long?']);
  // Dropped.
  const dropped = { id: 'run-2026-12-29', at: at(29, 12), kind: 'none', usual: '2026-12-29' };
  assert.deepEqual(names([dropped]), ['27 long?', '31 easy?', '03 long?']);
  // The long run moves to the day of the easy one, which stays.
  const moved = { id: 'run-2026-12-27', at: at(31, 12), kind: 'long', usual: '2026-12-27' };
  assert.deepEqual(names([moved]), ['29 fast?', '31 long', '31 easy?', '03 long?']);
  // Two more make five.
  const more = [28, 30].map(d => ({ id: `run-x${d}`, at: at(d, 12), kind: 'easy' }));
  assert.deepEqual(names(more), ['27 long?', '28 easy', '29 fast?', '30 easy', '31 easy?', '03 long?']);
  // Something else on a usual day, tapped before the usual week was known.
  assert.deepEqual(names([{ id: 'run-y', at: at(29, 7), kind: 'easy' }]), ['27 long?', '29 easy', '31 easy?', '03 long?']);
  // One run a week: then one day has a note and no more.
  const one = on({ week: week({ 7: 'long' }), matters: 'lifting' });
  assert.equal(Array.from({ length: 7 }, (_, k) => says(one, [], at(21 + k, 18))).filter(Boolean).length, 1);
});
test('usual week: the race date speaks up by itself, and what matters more changes only when asked and answered', () => {
  const race = days => ({ day: R.dayOf(R.noonIn(days, NOW)) });
  assert.equal(R.raceAsks(on(USUAL), NOW), null);
  assert.equal(R.raceAsks(on({ ...USUAL, race: race(43) }), NOW), null);
  assert.equal(R.raceAsks(on({ ...USUAL, race: race(42) }), NOW), 'first');
  assert.equal(R.raceAsks(on({ ...USUAL, race: { ...race(84), far: true } }), NOW), 'first');
  assert.equal(R.raceAsks(on({ ...USUAL, race: { ...race(42), left: true } }), NOW), null);
  assert.equal(R.raceAsks(on({ ...USUAL, matters: 'running', race: race(3) }), NOW), null);
  assert.equal(R.raceAsks(on({ matters: 'running', race: { ...race(-1), back: 'lifting' } }), NOW), 'over');
  assert.equal(R.raceAsks(on({ matters: 'running', race: { ...race(0), back: 'lifting' } }), NOW), null);
  assert.equal(says(on({ ...USUAL, race: race(4) }), []), 'race race 2027-01-03');
  assert.equal(says(on({ race: { ...race(-3), far: true } }), []), 'after race 2026-12-27');
  assert.equal(says(on({ race: race(-3) }), []), null);
});

test('legs may be tired until the run that lasts longest is out of them', () => {
  const runs = [
    { id: 'a', at: at(28, 12), kind: 'long' },
    { id: 'b', at: at(30, 8), kind: 'fast' },
  ];
  assert.deepEqual(R.tiredFrom(runs, NOW), { run: runs[1], until: at(31, 8) });
  assert.equal(R.tiredFrom([{ id: 'c', at: at(30, 8), kind: 'easy' }], NOW), null);
  assert.equal(R.tiredFrom([{ id: 'd', at: at(31, 8), kind: 'long' }], NOW), null, 'not before it was run');
});
test('a day stays that day when the clocks change', () => {
  // 28 March and 25 October 2027 in Europe; where the clocks never change this holds anyway.
  for (const [m, d] of [
    [2, 27],
    [9, 30],
  ])
    for (let k = -3; k <= 3; k++) {
      const start = new Date(2027, m, d, 23, 30).getTime();
      const noon = R.noonIn(k, start);
      assert.equal(new Date(noon).getHours(), 12);
      assert.equal(R.daysTo(noon, start), k);
      assert.equal(R.noonOf(R.dayOf(noon)), noon);
    }
});
test('a week without a free day says so, and a hard one leaves the days that are only maybe', () => {
  const days = w => R.legDays({ week: week(w), matters: 'both' });
  assert.deepEqual(days({ 1: 'sprint', 3: 'sprint', 5: 'sprint', 7: 'long' }).days, []);
  assert.deepEqual(days({ 2: 'fast', 4: 'fast', 5: 'easy', 7: 'long' }), { days: ['5'], sure: true });
  // Saturday evening is 30 hours after the last long run and 42 before the next.
  assert.deepEqual(days({ 1: 'long', 3: 'long', 5: 'long', 7: 'easy' }), { days: ['6'], sure: false });
  assert.equal(days({ 1: 'long', 4: 'long' }).days.length > 0, true);
});

const plan = [
  { ex: 'back-squat', sets: 3 },
  { ex: 'romanian-deadlift', sets: 3 },
  { ex: 'bench-press', sets: 4, ss: 'q' },
  { ex: 'split-squat', sets: 3, ss: 'q' },
  { ex: 'calf-raise', sets: 3 },
];
test('half the leg sets: 12 become 6, the rest stays', () => {
  const half = legs.halfLegs(plan);
  assert.deepEqual(
    half.map(i => i.sets),
    [2, 1, 4, 2, 1],
  );
  assert.equal(plan[0].sets, 3, 'the template is not touched');
  assert.deepEqual(
    legs.halfLegs([1, 1, 1].map(sets => ({ ex: 'back-squat', sets }))).map(i => i.sets),
    [1, 1, 1],
  );
});
test('without the legs a superset of one is none', () => {
  assert.deepEqual(legs.withoutLegs(plan), [{ ex: 'bench-press', sets: 4 }]);
  assert.equal(plan[2].ss, 'q');
});
test('only a workout with hard sets for the legs counts as one', () => {
  assert.ok(legs.legSets(plan) >= 2);
  assert.ok(legs.legSets([{ ex: 'bench-press', sets: 5 }]) < 2);
  assert.ok(legs.legSets([{ ex: 'back-squat', sets: 1 }]) < 2);
  assert.equal(legs.legSets([]), 0);
});

test('what was saved is read without what cannot be right, and words of a newer app stay', () => {
  for (const bad of [null, 5, 'x', [], {}]) assert.equal(R.readRunning(bad).on, false);
  const r = R.readRunning({
    on: true,
    week: { 1: { kind: 'long' }, 9: { kind: 'easy' }, 2: 'easy', 3: { kind: 'trail' }, 4: null },
    matters: 'sleep',
    race: { day: '2026-02-31' },
    later: 1,
  });
  assert.deepEqual(r, {
    on: true,
    week: { 1: { kind: 'long' }, 3: { kind: 'trail' } },
    matters: 'both',
    race: null,
    later: 1,
  });
  assert.ok(R.soundRun({ id: 'run-a', at: 1, kind: 'trail' }));
  for (const b of [null, {}, { id: 'a', at: 'x', kind: 'easy' }, { id: 'a', at: 1e300, kind: 'easy' }, { id: 'a', at: 1 }])
    assert.equal(R.soundRun(b), false);
});
test('runs and the usual week are saved and read again, and an old phone without them opens as before', () => {
  const s = L.fresh();
  assert.equal(L.split(s).filter(p => p.kind === 'run').length, 0);
  s.runs = [{ id: 'run-2026-12-29', at: 5, kind: 'none', usual: '2026-12-29' }];
  s.settings.running = on(USUAL);
  const back = L.join(L.split(s).map(p => ({ ...p, v: 1 })));
  assert.deepEqual(back.runs, s.runs);
  assert.deepEqual(back.settings.running, s.settings.running);
  const { running: _, ...before } = L.fresh().settings;
  const old = L.join([{ kind: 'settings', id: 'me', v: 1, body: before }]);
  assert.deepEqual(old.settings.running, R.NOT_RUNNING);
  assert.ok(L.isSynced('run'));
  assert.notEqual(L.fresh().settings.running, R.NOT_RUNNING, 'nobody writes into the blank one');
});

// ---- in the app itself

const reset = running => {
  store.resetAll();
  store.update(s => {
    s.settings.running = on(running);
  });
};
const squats = { name: 'Legs', regions: [], items: [{ ex: 'back-squat', sets: 5 }] };
const today = (more = 0) => R.dayOf(R.noonIn(more, Date.now()));
/** Without a clock of its own, the weekday of today and its neighbours. */
const wd = (more = 0) => R.weekdayOf(R.noonIn(more, Date.now()));

test('before the store is open there is a book to write into', async () => {
  await store.open();
});
test('switched off, nothing is ever asked', () => {
  reset({ week: week({ [wd(-1)]: 'sprint' }) });
  store.S.settings.running.on = false;
  A.addRun(today(), { kind: 'long' });
  assert.equal(A.askAboutLegs(squats), false);
  assert.equal(A.tiredNow(), null);
  assert.equal(L.periods.tired().size, 0);
});
test('a run from today asks before squats and not before a bench press', () => {
  reset({});
  assert.equal(A.askAboutLegs(squats), false);
  A.addRun(today(), { kind: 'long' });
  assert.equal(A.askAboutLegs(squats), true);
  assert.equal(A.asked.why, 'after');
  assert.equal(A.askAboutLegs({ ...squats, items: [{ ex: 'bench-press', sets: 5 }] }), false);
  assert.ok(L.periods.tired().has('quads'));
  assert.ok(!L.periods.tired().has('chest'));
});
test('on a day with a run that may still come, lifting first is worth a line', () => {
  const day = (kind, matters = 'lifting') => reset({ week: week({ [wd()]: kind }), matters });
  const says = () => A.runLater()?.kind ?? null;
  for (const kind of R.KINDS) {
    day(kind);
    assert.equal(says(), kind);
    day(kind, 'both');
    assert.equal(says(), kind === 'easy' ? kind : null, 'no word against the note before a hard run');
    day(kind, 'running');
    assert.equal(says(), null);
  }
  // Tapped in today it is over, tapped in yesterday it may still come.
  reset({ matters: 'lifting' });
  assert.equal(says(), null);
  A.addRun(today(), { kind: 'easy' });
  assert.equal(says(), null);
  reset({ matters: 'lifting' });
  store.update(s => {
    s.runs = [{ id: 'run-aaaaaa', at: R.noonIn(0, Date.now()), kind: 'easy' }];
  });
  assert.equal(says(), 'easy');
  // A race has a note of its own, a newer app's word means nothing here, and tomorrow is not today.
  reset({ matters: 'lifting', race: { day: today() } });
  assert.equal(says(), null);
  day('trail');
  assert.equal(says(), null);
  reset({ week: week({ [wd(1)]: 'easy' }), matters: 'lifting' });
  assert.equal(says(), null);
  day('easy');
  store.S.settings.running.on = false;
  assert.equal(says(), null);
});
test('once something was lifted today the order is settled', () => {
  const lifted = start => ({
    id: 'w',
    name: 'x',
    start,
    end: start + 60,
    items: [{ id: 'i', ex: 'back-squat', sets: [{ kg: 60, n: 5, done: 1 }] }],
  });
  reset({ week: week({ [wd()]: 'easy' }), matters: 'lifting' });
  store.update(s => {
    s.mine = [lifted(R.noonIn(-1, Date.now()))];
  });
  assert.equal(A.runLater()?.kind, 'easy');
  store.update(s => {
    s.mine = [lifted(Date.now()), ...s.mine];
  });
  assert.equal(A.runLater(), null);
});
test('starting stops at the note once, and goes on with what was picked', () => {
  reset({});
  A.addRun(today(), { kind: 'long' });
  actions.start(squats);
  assert.equal(store.S.live, null);
  assert.equal(nav.top().at, 'legs');
  actions.start({ ...squats, items: legs.halfLegs(squats.items) }, false, true);
  assert.equal(nav.top().at, 'workout');
  assert.equal(store.S.live.workout.items[0].sets.length, 3);
  store.update(s => {
    s.live = null;
  });
  nav.tab('home');
  // Written down afterwards: the legs have done it already.
  actions.start(squats, true);
  assert.ok(store.S.live);
  store.update(s => {
    s.live = null;
  });
  nav.tab('home');
});
test('a clash of the usual week is said every time, until the run is taken away', () => {
  reset({ week: week({ [wd(-1)]: 'sprint' }) });
  assert.equal(A.askAboutLegs(squats), true);
  assert.ok(A.asked.run.assumed);
  for (let k = 0; k < 3; k++) {
    actions.start(squats);
    assert.equal(nav.top().at, 'legs');
    actions.start(squats, false, true);
    store.update(s => {
      s.live = null;
    });
    nav.tab('home');
  }
  A.setUsual(wd(-1), { kind: 'sprint', down: true });
  assert.equal(A.askAboutLegs(squats), true);
});
test('a usual run is dropped with one tap, taken back, moved and changed under one name', () => {
  reset({ week: week({ [wd(-1)]: 'sprint' }) });
  const [r] = A.near(Date.now(), -1, -1);
  assert.equal(r.id, `run-${today(-1)}`);
  A.dropRun(r);
  assert.equal(A.askAboutLegs(squats), false);
  store.toast.undo();
  assert.equal(store.S.runs.length, 0);
  assert.equal(A.askAboutLegs(squats), true);
  A.moveRun(r, today(3));
  assert.deepEqual(
    A.near(Date.now(), -1, 3).map(o => [o.id, R.dayOf(o.at), !!o.assumed]),
    [[r.id, today(3), false]],
  );
  A.changeRun(store.S.runs[0], { kind: 'race', far: true });
  assert.deepEqual([store.S.runs[0].kind, store.S.runs[0].far], ['race', true]);
  A.changeRun(store.S.runs[0], { kind: 'easy' });
  assert.equal('far' in store.S.runs[0], false, 'only a race is a marathon');
  assert.equal('assumed' in store.S.runs[0], false);
  assert.match(r.id, /^run-[a-z0-9-]{6,40}$/);
});
test('a run added on a usual day takes its place, a second one is one more', () => {
  reset({ week: week({ [wd()]: 'long' }) });
  const a = A.addRun(today(), { kind: 'easy' });
  assert.equal(a.usual, today());
  const b = A.addRun(today(), { kind: 'fast' });
  assert.equal(b.usual, undefined);
  assert.match(b.id, /^run-[a-z0-9-]{6,40}$/);
  assert.equal(A.near(Date.now(), 0, 0).length, 2);
});
test('a race: yes puts running first, and afterwards what mattered before comes back only with a tap', () => {
  reset({ matters: 'lifting' });
  A.setRace(today(30), false);
  assert.equal(store.S.settings.running.matters, 'lifting', 'a date changes nothing');
  A.raceFirst(true);
  assert.equal(store.S.settings.running.matters, 'running');
  A.setRace(today(10), true);
  assert.equal(store.S.settings.running.race.back, 'lifting', 'another day keeps what mattered before');
  store.S.settings.running.race.day = today(-1);
  assert.equal(R.raceAsks(store.S.settings.running, Date.now()), 'over');
  assert.equal(store.S.settings.running.matters, 'running');
  A.raceOver(true);
  assert.equal(store.S.settings.running.matters, 'lifting');
  assert.equal(store.S.settings.running.race, null);
  assert.equal(A.askAboutLegs(squats), true, 'the legs still feel the marathon of yesterday');
});
test('left as it is, it does not ask about this race again', () => {
  reset({ matters: 'lifting' });
  A.setRace(today(30), false);
  A.raceFirst(false);
  assert.equal(R.raceAsks(store.S.settings.running, Date.now()), null);
  A.setRace(today(29), false);
  assert.equal(R.raceAsks(store.S.settings.running, Date.now()), 'first', 'another day is another question');
});
test('fewer leg sets because of a run are no change of the template', () => {
  reset({});
  const from = { id: 't', name: 'x', items: plan };
  const did = items => ({
    id: 'w',
    name: 'x',
    start: NOW,
    items: items.map((i, k) => ({
      id: String(k),
      ex: i.ex,
      sets: Array.from({ length: i.sets }, () => ({ kg: 1, n: 5, done: 1 })),
    })),
  });
  assert.equal(L.busy.changed(did(legs.halfLegs(plan)), from), false);
  assert.equal(L.busy.changed(did(legs.withoutLegs(plan)), from), false);
  assert.equal(L.busy.changed(did(plan.slice(1)), from), true);
  store.S.settings.running.on = false;
  assert.equal(L.busy.changed(did(legs.halfLegs(plan)), from), true);
});
test('legs right after a run say nothing about the weight', () => {
  reset({});
  const long = Date.now() - 30 * 24 * HOUR;
  store.update(s => {
    s.runs = [{ id: 'run-aaaaaa', at: long, kind: 'long' }];
  });
  assert.equal(A.tiredThen(long + 5 * HOUR), true);
  assert.equal(A.tiredThen(long + 30 * HOUR), false);
  assert.equal(A.tiredThen(long - 5 * HOUR), false);
});
