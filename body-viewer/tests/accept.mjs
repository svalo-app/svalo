// Saves the present numbers as the ones to compare with: npm run accept. Look at the pictures first.
// By name, like data/timing.json and data/frames.json: a new exercise then adds its lines and moves no other.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { root, bodies } from './common.mjs';
import { shape, motion, map } from './snapshot.mjs';
const dir = join(root, 'tests/baseline'),
  put = (f, o) => writeFileSync(join(dir, f), JSON.stringify(o, null, 1) + '\n');
mkdirSync(dir, { recursive: true });
put('shape.json', Object.fromEntries(bodies.map(b => [b.name, shape(b)])));
put(
  'motion.json',
  Object.fromEntries(
    bodies.map(b => [b.name, Object.fromEntries(Object.entries(motion(b)).sort(([a], [b]) => (a < b ? -1 : 1)))]),
  ),
);
put('map.json', map());
console.log('saved for', bodies.map(b => b.name).join(', '));
