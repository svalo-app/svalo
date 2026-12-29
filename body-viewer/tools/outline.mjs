// Where a taut band touches the body: the front of trunk, head and right leg, and the waist all round, measured on the resting body: node tools/outline.mjs
// Writes src/outline.js. src/props.js moves the points with their joints and pulls the band tight over them. Run it again when a body changes.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel, skin } from '../src/model.js';
import { Skeleton } from '../src/solver.js';
import { Q0 } from '../src/math.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  out = {},
  mm = v => Math.round(v * 1000) / 1000,
  TRUNK = /^(pelvis|spine|neck|head)/,
  LEG = /^(thigh|shin)/;
for (const body of ['male', 'female']) {
  const b = readFileSync(join(root, `assets/body-${body}.bin`)),
    m = readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)),
    sk = new Skeleton(m),
    rest = { q: sk.joints.map(() => Q0), root: [0, 0, 0] },
    W = sk.world(rest.q, rest.root),
    V = m.parts.filter(p => p.lod !== 'lite').flatMap(p => skin(m, p, rest, W)),
    hip = sk.p('thigh_r'),
    foot = sk.p('foot_r'),
    s = sk.size;
  const main = (list, name) => list.map(q => q.joint).reduce((n, j) => (name.test(j) && (n[j] = (n[j] || 0) + 1), n), {}),
    most = n =>
      Object.entries(n)
        .sort((a, b) => b[1] - a[1])[0]?.[0]
        .replace(/_ease\d/, '');
  const front = (from, to, mid, half, name) => {
    const rows = [];
    for (let y = from; y > to; y -= 0.03 * s) {
      const row = V.filter(q => Math.abs(q.p[1] - y) < 0.015 * s && Math.abs(q.p[0] - mid(y)) < half);
      if (!row.length) continue;
      const z = Math.max(...row.map(q => q.p[2])),
        at = row.find(q => q.p[2] === z),
        joint = most(
          main(
            row.filter(q => q.p[2] > z - 0.03),
            name,
          ),
        );
      if (joint) rows.push([joint, mm(at.p[1]), mm(z)]);
    }
    return rows;
  };
  const top = Math.max(...V.map(q => q.p[1])),
    crotch = hip[1] - 0.07 * s,
    legX = y => foot[0] + (hip[0] - foot[0]) * Math.max(0, (y - foot[1]) / (hip[1] - foot[1])) * 0.8,
    waistY = sk.p('pelvis')[1] + 0.05 * s,
    slice = V.filter(q => Math.abs(q.p[1] - waistY) < 0.02 * s && /^(pelvis|spine|thigh)/.test(q.joint)),
    waist = [];
  for (let a = 0; a <= 180; a += 15) {
    const n = [-Math.sin((a * Math.PI) / 180), -Math.cos((a * Math.PI) / 180)],
      far = Math.max(...slice.map(q => q.p[0] * n[0] + q.p[2] * n[1])),
      at = slice.find(q => q.p[0] * n[0] + q.p[2] * n[1] === far);
    waist.push([mm(at.p[0]), mm(at.p[2]), mm(n[0]), mm(n[1])]);
  } // from the back round the right side to the front: point and the way the skin faces
  out[body] = {
    trunk: front(top, crotch, () => 0, 0.062 * s, TRUNK),
    leg: front(crotch, foot[1] + 0.06 * s, legX, 0.055 * s, LEG),
    waistY: mm(waistY),
    waist,
  };
}
writeFileSync(
  join(root, 'src/outline.js'),
  `// Made by tools/outline.mjs from the resting bodies: do not edit. trunk and leg: [joint, height, front of the skin]; waist: [x, z, way the skin faces x, z] from the back round the right side to the front.\nexport const OUTLINE = ${JSON.stringify(out)};\n`,
);
for (const [b, o] of Object.entries(out)) console.log(b, 'trunk', o.trunk.length, 'leg', o.leg.length, 'waist', o.waist.length);
