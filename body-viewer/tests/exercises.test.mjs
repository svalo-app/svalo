// Every movement against rules that hold for any exercise, whatever its numbers are. tools/check.mjs covers joints, floor and pads; tools/audit.mjs the angles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { bodies, json, root } from './common.mjs';
import { solve } from '../src/solver.js';
import { pick, all as list } from '../src/exercises.js';
import { props } from '../src/props.js';
import { len, sub } from '../src/math.js';
const D = json('data/exercises.json'),
  R = json('data/references.json'),
  M = json('data/muscles.json').groups,
  U = json('data/muscle-uses.json');
const all = list(D).map(([id, v]) => ({ id, name: v ? `${id} ${v}` : id, ex: pick(D, id, v) })),
  TEMPO = json('data/tempo.json').exercises,
  T = [0, 0.25, 0.5, 0.75, 1];
const pose = (sk, ex, t) => {
  const p = solve(sk, ex, t);
  return { p, w: sk.world(p.q, p.root).P };
};
const report = bad => assert.equal(bad.length, 0, '\n' + bad.join('\n'));
test('names and ids are unique', () => {
  for (const k of ['id', 'name']) {
    const l = D.exercises.map(e => e[k]);
    assert.deepEqual(
      l.filter((x, i) => l.indexOf(x) !== i),
      [],
    );
  }
});
test('two exercises never claim the same dataset entry', () => {
  const seen = {},
    bad = [];
  for (const e of D.exercises)
    for (const s of new Set([e, ...Object.values(e.variants || {})].flatMap(x => x.same || []))) {
      if (seen[s]) bad.push(`${s}: ${seen[s]} and ${e.id}`);
      seen[s] = e.id;
    }
  report(bad);
});
test('texts are filled in', () =>
  report(
    D.exercises
      .filter(e => !(e.cues?.length >= 3 && e.phases.every(Boolean) && e.show?.length && e.equipment?.length && e.view))
      .map(e => e.id),
  ));
test('every number an exercise shows has a line in the viewer', () => {
  const line = readFileSync(join(root, 'src/app.js'), 'utf8').match(/NUM = \{(.*?)\],?\s*\}/s)[1],
    known = new Set([...line.matchAll(/(\w+): i =>/g)].map(m => m[1]));
  assert.ok(known.has('knee'));
  report(all.flatMap(({ name, ex }) => ex.show.filter(k => !known.has(k)).map(k => `${name}: ${k}`)));
});
test('every exercise trains something and every muscle group is known', () => {
  const bad = [];
  for (const { name, ex } of all) {
    const l = Object.values(ex.load);
    if (!l.some(x => x >= 0.3)) bad.push(`${name}: nothing counts`);
    for (const m of Object.keys({ ...ex.load, ...ex.loadOther })) if (!M[m]) bad.push(`${name}: ${m}`);
  }
  for (const m of Object.keys(M)) if (!U.groups[m]) bad.push(`${m}: no line on what it is for`);
  report(bad);
});
test('muscle values and origins are up to date', () => {
  const r = spawnSync(process.execPath, [join(root, 'tools/origins.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
test('references name a known source', () => {
  const bad = [];
  for (const [id, rows] of Object.entries(R.exercises)) {
    if (!D.exercises.some(e => e.id === id)) bad.push(`${id}: no such exercise`);
    for (const r of rows) if (!R.sources[r.source] && !/^Our rule/.test(r.says)) bad.push(`${id}: ${r.source}`);
  }
  report(bad);
});
test('every source can be opened', () => {
  const bad = Object.entries(R.sources)
    .filter(([, [name, url]]) => !name || /\.md\b/.test(name) || !/^https:\/\//.test(url))
    .map(([k]) => k);
  for (const [id, rows] of Object.entries(R.exercises))
    if (rows.some(r => r.source === 'oed') && !R.pages[id]) bad.push(`${id}: no entry of the dataset named`);
  report(bad);
});
for (const { name: body, sk } of bodies)
  test(`${body}: movements are finite, move or hold as named, and are even on both sides`, () => {
    const bad = [];
    for (const { id, name, ex } of all) {
      const poses = T.map(t => pose(sk, ex, t));
      if (!poses.every(({ p, w }) => [p.root, ...p.q, ...w].flat().every(Number.isFinite))) {
        bad.push(`${name}: not a number`);
        continue;
      }
      const travel = Math.max(...poses[0].w.map((a, i) => Math.max(...poses.map(q => len(sub(q.w[i], a)))))),
        hold = TEMPO[id].kind === 'hold' || id === 'bear-hold'; // the knees of the bear hold lift a little
      if (hold ? travel > 0.06 : travel < 0.02)
        bad.push(`${name}: ${hold ? 'a hold' : 'a rep'} that moves ${(100 * travel).toFixed(1)} cm`);
      if (!ex.arms.other && !ex.legs.other && !ex.trunk.turn && !ex.trunk.side && !ex.arms.turn && !ex.roll)
        for (const { w } of poses)
          for (const j of ['hand', 'forearm', 'thigh', 'shin', 'foot']) {
            const a = w[sk.index.get(j + '_r')],
              b = w[sk.index.get(j + '_l')],
              d = Math.hypot(a[0] + b[0], a[1] - b[1], a[2] - b[2]);
            if (d > 0.004) {
              bad.push(`${name}: ${j} left and right differ by ${(1000 * d).toFixed(0)} mm`);
              break;
            }
          }
      for (const { p } of [poses[0], poses[4]])
        for (const q of props(sk, ex, p))
          if (![q.a, q.b, q.c, q.s, q.q].filter(Boolean).flat().every(Number.isFinite)) {
            bad.push(`${name}: broken equipment`);
            break;
          }
    }
    report(bad);
  });
