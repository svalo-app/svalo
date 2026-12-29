// Muscles that work under others: which of them show, through what, and which muscle a colour belongs to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodies, json } from './common.mjs';
import { pick, all as list } from '../src/exercises.js';
import { muscleMap } from '../src/muscles.js';
const D = json('data/exercises.json');
for (const { name, model } of bodies) {
  const map = muscleMap(model, json('data/muscles.json')),
    id = c => model.structures.find(s => s.cell === c)?.id || model.patches.find(p => p.cell === c)?.covering,
    ids = s => [...s].map(id).sort(),
    show = (load, o) => {
      const h = map.hidden(map.cells(load), o);
      return h && { deep: ids(h.deep.keys()), tops: ids(h.tops.keys()) };
    };
  test(`a muscle on top never takes the colour of the one under it, ${name}`, () => {
    for (const g of Object.keys(map.cellsOf))
      for (const c of map.cells({ [g]: 1 }).keys()) assert.equal(map.groupOf(c), g, `${id(c)} is coloured as ${g}`);
  });
  test(`a hidden muscle shows when it works harder than the one on top, ${name}`, () => {
    assert.ok(show({ upper_back: 0.8, traps: 0.3 }).deep.includes('rhomboids_r'));
    assert.ok(show({ upper_back: 0.8, traps: 0.3 }).tops.includes('trapezius_middle_r'));
    assert.equal(show({ upper_back: 0.3, traps: 0.8 }), null);
    assert.equal(show({ upper_back: 0.5, traps: 0.5 }), null);
    assert.equal(show({ chest: 1, biceps: 1 }), null);
  });
  test(`the window for the rhomboids goes on in the latissimus, but only once the trapezius is open, ${name}`, () => {
    assert.ok(show({ upper_back: 0.8, traps: 0.3 }).tops.includes('latissimus_dorsi_r')); // band-reverse-fly: their lower end was cut off
    assert.ok(!show({ upper_back: 0.8, traps: 0.3, lats: 0.4 }).tops.includes('latissimus_dorsi_r'));
    assert.equal(show({ upper_back: 0.6, traps: 0.8 }), null);
  });
  test(`colours that don't mean work never open a muscle that has one, ${name}`, () => {
    assert.equal(show({ upper_back: 0.8, traps: 0.3 }, { rest: true }), null);
    assert.ok(show({ upper_back: 0.8 }, { rest: true }));
  });
  test(`a selected muscle always shows, ${name}`, () => {
    for (const g of ['upper_back', 'rotator_cuff', 'lower_back', 'hip_flexors', 'deep_core', 'hip_abductors', 'neck']) {
      const h = map.hidden(map.cells({ traps: 1, lats: 1 }), { group: g });
      assert.ok(h, g);
      for (const c of h.deep.keys()) assert.equal(map.groupOf(c), g);
      for (const c of h.tops.keys()) assert.notEqual(map.groupOf(c), g);
      for (const c of h.tops.keys()) assert.ok(!h.deep.has(c));
    }
    assert.equal(map.hidden(map.cells({}), { group: 'biceps' }), null);
  });
  test(`only the working side opens, ${name}`, () => {
    const h = map.hidden(map.cells({ rotator_cuff: 0.6 }, 'r', {}));
    assert.ok(h.deep.size);
    for (const c of [...h.deep.keys(), ...h.tops.keys()]) assert.match(id(c), /_r$/);
  });
  test(`the muscle under another one is found from every part of the one on top, ${name}`, () => {
    const traps = model.structures.find(s => s.id === 'trapezius_middle_r'),
      patch = model.patches.find(p => p.covering === 'trapezius_middle_r');
    assert.ok(ids(map.under(traps.cell)).includes('rhomboids_r'));
    assert.deepEqual(ids(map.under(patch.cell)), ids(map.under(traps.cell)));
    assert.equal(map.under(model.structures.find(s => s.id === 'vastus_lateralis_r').cell), null);
  });
}
test('hidden muscles show in many exercises', () => {
  const { model } = bodies[0],
    map = muscleMap(model, json('data/muscles.json')),
    n = list(D).filter(([id, v]) => {
      const ex = pick(D, id, v);
      return map.hidden(map.cells(ex.load, ex.side, ex.loadOther));
    }).length;
  assert.ok(n > 250 && n < 400, `${n} exercises and versions`);
});
