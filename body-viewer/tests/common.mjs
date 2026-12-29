import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel } from '../src/model.js';
import { Skeleton } from '../src/solver.js';
export const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  json = f => JSON.parse(readFileSync(join(root, f), 'utf8'));
const bytes = f => {
  const b = readFileSync(join(root, f));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};
/** Every body in assets/, so a new one is tested as soon as its file is there. */
export const bodies = readdirSync(join(root, 'assets'))
  .filter(f => /^body-.+\.bin$/.test(f))
  .map(f => {
    const name = f.slice(5, -4),
      fib = `assets/fibres-${name}.bin`,
      model = readModel(bytes('assets/' + f), existsSync(join(root, fib)) ? bytes(fib) : undefined);
    return { name, model, sk: new Skeleton(model) };
  });
export const baseline = name => {
  const f = join(root, 'tests/baseline', name);
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
};
