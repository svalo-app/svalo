// The path to a first pull-up. 80 kg body.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { L } from './app.mjs';

const DAY = 864e5;
const NOW = Date.UTC(2026, 11, 24);
const path = { ex: 'pull-up', from: NOW - 300 * DAY };
const set = (n, rir, more = {}) => ({ kg: 0, n, done: 1, ...(rir == null ? {} : { rir }), ...more });
const item = (ex, ...sets) => ({ id: ex, ex, sets });
const workout = (ago, ...items) => ({
  id: `w${ago}`,
  name: '',
  start: NOW - ago * DAY,
  end: NOW - ago * DAY + 36e5,
  bodyKg: 80,
  items,
});
const machine = (kg, n = 8, rir = 1) => item('pull-up~help:machine', set(n, rir, { kg }));
const band = (id, n = 8, rir = 1) => item('pull-up~help:band', set(n, rir, { band: { id, name: id } }));
const negatives = (n = 5, rir = 1) => item('pull-up', ...[1, 2, 3].map(() => set(n, rir, { down: true })));
const twice = i => [workout(2, i), workout(5, i)];
const stand = (log, p = path, notToday = 0) => L.standing(p, log, 80, NOW, notToday);

test('2 to 6: help from the machine leads on by the best single it stands for', () => {
  assert.deepEqual(stand(twice(machine(35))), { step: 1 });
  assert.deepEqual(stand(twice(machine(30))), { step: 2, offer: { kind: 'negatives', by: 'help' } });
  assert.deepEqual(stand([workout(2, machine(30))]), { step: 1 });
  assert.deepEqual(stand(twice(machine(15))), { step: 3, offer: { kind: 'try', by: 'help' } });
  const light = twice(machine(10)).map(w => ({ ...w, bodyKg: 60 }));
  assert.equal(stand(light).offer.kind, 'try');
});
test('7 and 8: a band goes by reps, and only the same band counts', () => {
  assert.equal(stand(twice(band('thick'))).offer.kind, 'negatives');
  assert.deepEqual(stand([workout(2, band('thin')), workout(5, band('thick'))]), { step: 1 });
});
test('9: five negatives with one left, twice, lead to the first try', () => {
  assert.deepEqual(stand(twice(negatives())), { step: 3, offer: { kind: 'try', by: 'negatives' } });
  assert.deepEqual(stand(twice(negatives(4))), { step: 2 });
});
test('10, 19: neither the pulldown nor a set without a rating counts', () => {
  assert.deepEqual(stand(twice(item('lat-pulldown', set(10, 1, { kg: 80 })))), { step: 1 });
  assert.deepEqual(stand(twice(machine(15, 8, null))), { step: 1 });
  assert.deepEqual(stand(twice(band('thick', 8, null))), { step: 1 });
});
test('4: one workout with the same help in two grips is not two in a row', () => {
  const wide = item('pull-up~grip:wide~help:machine', set(8, 1, { kg: 15 }));
  assert.deepEqual(stand([workout(2, machine(15), wide)]), { step: 1 });
});
test('more than 21 days apart is not in a row, and a worse day takes nothing back', () => {
  assert.deepEqual(stand([workout(2, machine(15)), workout(24, machine(15))]), { step: 1 });
  assert.equal(stand([workout(1, machine(40)), ...twice(machine(15))]).step, 3);
});
test('11: a try that was put off comes back after two more good workouts', () => {
  const put = NOW - 1.5 * DAY;
  assert.deepEqual(stand(twice(machine(15)), path, put), { step: 3 });
  const more = [workout(1, machine(15)), ...twice(machine(15))];
  assert.deepEqual(stand(more, path, put), { step: 3 });
  assert.equal(stand([workout(0.5, machine(15)), ...more], path, put).offer.kind, 'try');
  const own = { ...path, step: 3, at: NOW - 3 * DAY };
  assert.deepEqual(stand([], own).offer, { kind: 'try', by: 'you' });
  assert.deepEqual(stand([], own, put), { step: 3 });
});
test('12 to 14: a free pull-up ends it, one that is deleted or older does not', () => {
  const free = workout(3, item('pull-up~grip:wide', set(1)));
  assert.equal(L.isOn(path, [free]), false);
  assert.equal(L.firstFree('pull-up', [free]), free);
  assert.equal(L.isOn(path, []), true);
  assert.equal(L.isOn(path, [workout(700, item('pull-up', set(3)))]), true);
  assert.equal(L.isOn({ ...path, off: true }, []), false);
  for (const no of [
    item('pull-up~help:band', set(3)),
    item('pull-up~rep:hold still', set(20)),
    item('pull-up~sides:one side', set(1)),
    negatives(),
    item('pull-up', { kg: 0, n: 1 }),
  ])
    assert.equal(L.isOn(path, [workout(3, no)]), true, no.ex);
});
test('15: after nine weeks more help comes first and the step stays', () => {
  assert.deepEqual(stand([workout(65, machine(15)), workout(68, machine(15))]), { step: 3, weeks: 9 });
});
test('18: a step picked by hand stays until two new good workouts', () => {
  const p = { ...path, step: 1, at: NOW - 1.5 * DAY };
  const old = [...twice(machine(30)), workout(9, negatives())];
  assert.deepEqual(stand(old, p), { step: 1 });
  assert.deepEqual(stand([workout(1, machine(30)), ...old], p), { step: 1 });
  assert.equal(stand([workout(0.5, machine(30)), workout(1, machine(30)), ...old], p).step, 2);
});

const part = (here, s = { step: 1 }, log = [], bands = []) => L.partOf(path, s, log, here, bands);
const names = o => o.parts.map(p => `${p.ex} ${p.sets}`);
const without = (...gone) => ({ ...L.anything(), ...Object.fromEntries(gone.map(id => [id, 'gone'])) });
test('16, 17: today’s part takes the help this gym has', () => {
  assert.deepEqual(names(part(L.anything())), ['pull-up~help:machine 3', 'dead-hang 2', 'scapular-pull-up 2']);
  assert.deepEqual(names(part(L.anything(), { step: 2 })), ['pull-up 3', 'pull-up~help:machine 2', 'scapular-pull-up 2']);
  assert.equal(part(L.anything(), { step: 2 }).parts[0].first, undefined);
  assert.equal(part(L.anything(), { step: 3, offer: { kind: 'try', by: 'help' } }).parts[0].first, true);
  const own = [{ id: 'g', name: 'Green' }];
  const banded = part(without('assist-machine', 'box', 'bench', 'band'), { step: 1 }, [], own).parts[0];
  assert.deepEqual([banded.ex, banded.band.id], ['pull-up~help:band', 'g']);
  const used = part(L.anything(), { step: 1 }, [workout(3, item('pull-up~help:feet on a box', set(8, 1)))]);
  assert.equal(used.parts[0].ex, 'pull-up~help:feet on a box');
  const bare = part(without('pull-up-bar', 'assist-machine'), { step: 2 });
  assert.equal(bare.noBar, true);
  assert.deepEqual(names(bare), ['inverted-row 3']);
});
test('the sets stay within what the path suggests, also after a long day', () => {
  const [low, help] = part(L.anything(), { step: 3, offer: { kind: 'try', by: 'help' } }).parts;
  const i = L.makeItem('pull-up', negatives(9), 3);
  L.fitTo(i, low);
  assert.deepEqual(
    i.sets.map(s => [s.n, !!s.down]),
    [
      [1, false],
      [5, true],
      [5, true],
      [5, true],
    ],
  );
  const new_ = L.makeItem('pull-up', undefined, 3);
  L.fitTo(new_, { ...low, first: undefined });
  assert.deepEqual(
    new_.sets,
    [1, 2, 3].map(() => ({ kg: 0, n: 3, down: true })),
  );
  const h = L.makeItem(help.ex, machine(20, 12), 2);
  L.fitTo(h, help);
  assert.deepEqual(
    h.sets,
    [1, 2].map(() => ({ kg: 20, n: 8 })),
  );
});
const over = { ...path, via: 'chin-up' };
const chinHelp = kg => item('chin-up~help:machine', set(8, 1, { kg }));
const chins = (n, rir = 1) => item('chin-up', set(n, rir), set(n, rir));
test('23, 24: a path without the chin-up stays as it was, and one that gets it keeps its step', () => {
  const logs = [
    [],
    twice(machine(35)),
    twice(machine(30)),
    twice(machine(15)),
    twice(band('thick')),
    twice(negatives()),
    [workout(65, machine(15)), workout(68, machine(15))],
  ];
  for (const log of logs) {
    assert.equal(L.goalOf(path, log), 'pull-up');
    assert.deepEqual(stand(log, L.withChin(path, true, log, 80, NOW)), stand(log));
  }
  const byHand = { ...path, step: 3, at: NOW - DAY };
  assert.deepEqual(L.withChin(byHand, true, [], 80, NOW), { ...byHand, via: 'chin-up' });
});
test('25, 26: chin-ups with help lead to the first chin-up, not to a pull-up', () => {
  assert.deepEqual(stand(twice(chinHelp(15)), over), { step: 3, offer: { kind: 'try', by: 'help' } });
  assert.deepEqual(stand(twice(chinHelp(15))), { step: 1 });
  // One workout with each grip is two in a row, and both grips in one workout are one.
  assert.equal(stand([workout(2, chinHelp(15)), workout(5, machine(15))], over).step, 3);
  assert.equal(stand([workout(2, chinHelp(15), machine(15))], over).step, 1);
  const { parts } = L.partOf(over, stand(twice(machine(15)), over), twice(machine(15)), L.anything(), []);
  assert.deepEqual(names({ parts }), ['chin-up 3', 'chin-up~help:machine 2', 'scapular-pull-up 2']);
  assert.equal(parts[0].first, true);
});
test('27, 28: after the first chin-up the pull-up is next, tried after 3 chin-ups with 1 left, twice', () => {
  const one = [workout(3, chins(1, 0)), ...twice(chinHelp(15)).map(w => ({ ...w, start: w.start - 9 * DAY }))];
  assert.equal(L.goalOf(over, one), 'pull-up');
  assert.equal(L.isOn(over, one), true);
  assert.deepEqual(stand(one, over), { step: 3 });
  assert.deepEqual(names(L.partOf(over, stand(one, over), one, L.anything(), [])), [
    'chin-up 3',
    'pull-up 3',
    'pull-up~help:machine 2',
  ]);
  assert.deepEqual(stand(twice(chins(2)), over), { step: 3 });
  const three = twice(chins(3));
  assert.deepEqual(stand(three, over), { step: 3, offer: { kind: 'try', by: 'chins' } });
  assert.deepEqual(names(L.partOf(over, stand(three, over), three, L.anything(), [])).slice(0, 2), ['pull-up 3', 'chin-up 3']);
  // Chin-ups say the same to somebody whose path leads straight to the pull-up.
  assert.deepEqual(stand(three), { step: 3, offer: { kind: 'try', by: 'chins' } });
  assert.deepEqual(stand(twice(chins(2))), { step: 2, offer: { kind: 'negatives', by: 'chins' } });
  assert.deepEqual(stand(twice(chins(3, null))), { step: 1 });
  // A step picked on the way to the chin-up is over with it, one picked later holds.
  assert.deepEqual(stand(one, { ...over, step: 3, at: NOW - 20 * DAY }), { step: 3 });
  assert.deepEqual(stand(one, { ...over, step: 1, at: NOW - DAY }), { step: 1 });
});
test('29 to 31: a free pull-up ends it from anywhere, an old or deleted chin-up is none', () => {
  assert.equal(L.isOn(over, [workout(3, item('pull-up', set(1)))]), false);
  assert.equal(L.goalOf(over, [workout(700, chins(3))]), 'chin-up');
  assert.equal(L.goalOf(over, []), 'chin-up');
  assert.equal(L.goalOf(over, [workout(3, item('chin-up', set(5, 1, { down: true })))]), 'chin-up');
});
test('32: leaving the chin-up out loses no step', () => {
  const log = twice(chinHelp(30));
  assert.equal(stand(log, over).step, 2);
  const bare = L.withChin(over, false, log, 80, NOW);
  assert.deepEqual(bare, { ...path, step: 2, at: NOW });
  assert.equal(stand(log, bare).step, 2);
  assert.deepEqual(L.withChin(over, false, twice(machine(30)), 80, NOW), path);
});
test('33: free chin-ups are not filled in from negatives', () => {
  const i = L.makeItem('chin-up', item('chin-up', set(5, 1, { down: true })), 3);
  L.fitTo(i, { ex: 'chin-up', sets: 3, n: [1, 3], kind: 'free' });
  assert.deepEqual(
    i.sets,
    [1, 2, 3].map(() => ({ kg: 0, n: 1 })),
  );
});
test('22: only the pull-up has a path, and a damaged one is left out', () => {
  assert.deepEqual(L.PATHS, ['pull-up']);
  assert.equal(L.readPath({ ex: 'biceps-curl', from: 1 }), null);
  assert.equal(L.readPath('x'), null);
  assert.deepEqual(L.readPath({ ex: 'pull-up', from: 1, step: 7, at: 2, later: 'x' }), { ex: 'pull-up', from: 1, later: 'x' });
  assert.deepEqual(L.readPath({ ex: 'pull-up', from: 1, step: 2, at: 2, via: 'chin-up' }), {
    ex: 'pull-up',
    from: 1,
    step: 2,
    at: 2,
    via: 'chin-up',
  });
  assert.deepEqual(L.readPath({ ex: 'pull-up', from: 1, via: 'dip' }), { ex: 'pull-up', from: 1 });
  const kept = L.join(
    L.split({ ...L.fresh(), settings: { ...L.fresh().settings, path } }).map(p => ({ ...p, v: L.VERSION, at: 1 })),
  );
  assert.deepEqual(kept.settings.path, path);
});
test('21: the texts never judge, promise a date or count percent', () => {
  const never = {
    en: /fail|behind|\bonly\b|\bstill\b|percent|%|should(?!er)|weight loss|lose/i,
    cs: /selha|nezvlá|pozad|\bjen\b|pořád|stále|procent|%|zhubn|měl bys|měla bys/i,
  };
  for (const [l, re] of Object.entries(never)) {
    const all = JSON.parse(readFileSync(new URL(`../src/i18n/${l}.json`, import.meta.url), 'utf8'));
    const mine = Object.entries(all).filter(([k]) => k.startsWith('path.'));
    assert.ok(mine.length > 30);
    for (const [k, v] of mine) for (const s of typeof v === 'string' ? [v] : Object.values(v)) assert.doesNotMatch(s, re, k);
  }
});

// ---- found by breaking the code on purpose, 28 December 2026

test('other exercises with help, and what stands beside a chin-up, say nothing about a pull-up', () => {
  assert.deepEqual(stand(twice(item('dip~help:machine', set(8, 1, { kg: 15 })))), { step: 1 });
  const lowered = item('chin-up', set(3, 1), set(4, 1, { down: true }));
  assert.equal(stand(twice(lowered)).step, 3, 'the free set counts, not the lowering after it');
  assert.equal(stand(twice(item('chin-up', set(3, 1), set(0, 1)))).step, 3, 'a set without a rep is none');
});
test('who already lowers is not offered to begin with it', () => {
  assert.equal(stand(twice(machine(30))).offer.kind, 'negatives');
  assert.deepEqual(stand([workout(1, negatives(3)), ...twice(machine(30))]), { step: 2 });
});
test('the help last used is the one of this path, and stays the same when the grip changes', () => {
  const first = (p, s, log) => L.partOf(p, s, log, L.anything(), []).parts.find(o => o.kind === 'help').ex;
  const box = ex => item(`${ex}~help:feet on a box`, set(8, 1));
  assert.equal(
    first(path, { step: 1 }, [workout(1, item('dip~help:machine', set(8, 1, { kg: 20 }))), workout(3, box('pull-up'))]),
    'pull-up~help:feet on a box',
  );
  const undone = { ...box('pull-up'), sets: [{ kg: 0, n: 8 }] };
  assert.equal(first(path, { step: 1 }, [workout(1, undone)]), 'pull-up~help:machine', 'planned is not used');
  const log = [workout(2, chins(1, 0)), workout(3, box('chin-up'))];
  assert.equal(first(over, stand(log, over), log), 'pull-up~help:feet on a box');
});
test('with nothing but a pulldown the grip is that of the goal', () => {
  const only = without('assist-machine', 'box', 'bench', 'band', 'barbell', 'rack', 'smith', 'rings', 'suspension', 'low-bar');
  const help = p => L.partOf(p, { step: 1 }, [], only, []).parts.find(o => o.kind === 'help').ex;
  assert.deepEqual([help(path), help(over)], ['lat-pulldown', 'lat-pulldown~grip:underhand']);
});
test('free chin-ups are part of the day only on the last step and where there is a bar', () => {
  const one = [workout(3, chins(1, 0))];
  const day = (step, here = L.anything()) => names(L.partOf(over, { step }, one, here, []));
  assert.ok(day(3).includes('chin-up 3'));
  assert.ok(!day(2).includes('chin-up 3'));
  assert.ok(!day(3, without('pull-up-bar')).includes('chin-up 3'));
});
test('free sets are filled in from free ones, and a hang without a last time is 30 seconds', () => {
  const i = L.makeItem('chin-up', item('chin-up', set(3, 1), set(2, 1, { down: true })), 2);
  L.fitTo(i, { ex: 'chin-up', sets: 2, n: [1, 3], kind: 'free' });
  assert.deepEqual(
    i.sets,
    [1, 2].map(() => ({ kg: 0, n: 3 })),
  );
  const hang = { id: 'h', ex: 'dead-hang', sets: [] };
  L.fitTo(hang, { ex: 'dead-hang', sets: 2, kind: 'hang' });
  assert.deepEqual(
    hang.sets.map(s => s.n),
    [30, 30],
  );
});
test('a step without the day it was picked is left out', () => {
  assert.deepEqual(L.readPath({ ex: 'pull-up', from: 1, step: 2 }), { ex: 'pull-up', from: 1 });
  assert.deepEqual(L.readPath({ ex: 'pull-up', from: 1, step: 4, at: 2 }), { ex: 'pull-up', from: 1 });
});
