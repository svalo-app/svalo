// Keeps tests/kept-ids.json: the names by which people's workouts, gyms and own exercises know our exercises, equipment and muscles.
//   node tools/ids.mjs     adds what is new. It never changes or drops what is in there: that is what people have saved.
// tests/kept-ids.test.mjs says when something is missing here, or when a change would give old workouts another meaning.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FILE = new URL('../tests/kept-ids.json', import.meta.url);
export const kept = () => JSON.parse(readFileSync(FILE, 'utf8'));

/** What counts today. L: the app's modules, table: BODY and GEAR of the workshop. */
export function today(L, { BODY, GEAR, POSITIONS }) {
  // An exercise in one line: what its weight means, then for each kind of version the usual one first, which is the plain id.
  const line = e => {
    const says = ['timed', 'sides', 'lifts'].filter(k => e[k]);
    return [[e.load, ...says].join(' '), ...L.choices(e).map(g => `${g.id}: ${g.values.join(' | ')}`)];
  };
  const entries = (o, path) =>
    Object.entries(o).flatMap(([k, v]) =>
      v && typeof v === 'object' && !Array.isArray(v) ? entries(v, `${path}${k}.`) : [`${path}${k}`],
    );
  return {
    exercises: Object.fromEntries(L.EXERCISES.map(e => [e.id, line(e)])),
    parts: L.PARTS.map(p => p.id),
    muscles: Object.keys(L.muscles),
    movement: [
      ...POSITIONS.map(p => `position ${p}`),
      ...entries(BODY, 'body.').filter(p => !p.includes('.other.')),
      ...Object.entries(GEAR).flatMap(([k, v]) => [`prop ${k}`, ...entries(v, `prop ${k}.`)]),
    ],
  };
}

/** What is wrong with today's list for somebody who saved something under the old one, in words. */
export function broken(old, now) {
  const out = [];
  for (const [id, [means, ...groups]] of Object.entries(old.exercises)) {
    const e = now.exercises[id];
    if (!e) {
      out.push(`${id} is gone. Workouts have it: keep it with "retired: true"`);
      continue;
    }
    if (e[0] !== means)
      out.push(`${id} was "${means}" and is "${e[0]}": old weights and reps would mean something else. Make it a new exercise`);
    for (const g of groups) {
      const [name, list] = g.split(': ');
      const was = list.split(' | ');
      const is =
        e
          .find(o => o.startsWith(`${name}: `))
          ?.slice(name.length + 2)
          .split(' | ') ?? [];
      if (is[0] !== was[0])
        out.push(`${id}, ${name}: the usual one was "${was[0]}" and is "${is[0]}", so workouts with the plain name change`);
      for (const v of was) if (!is.includes(v)) out.push(`${id}, ${name}: "${v}" is gone. Workouts may have it`);
    }
  }
  for (const k of ['parts', 'muscles', 'movement'])
    for (const id of old[k])
      if (!now[k].includes(id)) out.push(`${k}: ${id} is gone. Gyms, own exercises or own movements have it`);
  return out;
}
/** The old list with everything new, and how much that is. */
export function added(old, now) {
  let n = 0;
  const exercises = { ...old.exercises };
  for (const [id, line] of Object.entries(now.exercises))
    if (JSON.stringify(exercises[id]) !== JSON.stringify(line)) {
      n++;
      exercises[id] = line;
    }
  const more = k => {
    const list = now[k].filter(id => !old[k].includes(id));
    n += list.length;
    return [...old[k], ...list];
  };
  return { n, list: { exercises, parts: more('parts'), muscles: more('muscles'), movement: more('movement') } };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { L } = await import('../tests/app.mjs');
  const table = await import('../src/workshop/file.js');
  const now = today(
    { ...L, muscles: JSON.parse(readFileSync(new URL('../../body-viewer/data/muscles.json', import.meta.url), 'utf8')).groups },
    table,
  );
  const old = kept();
  const wrong = broken(old, now);
  if (wrong.length) {
    console.error(`Nothing was written, because people's saved workouts would change:\n${wrong.map(w => `- ${w}`).join('\n')}`);
    process.exit(1);
  }
  const { n, list } = added(old, now);
  writeFileSync(FILE, `${JSON.stringify(list, null, 1)}\n`);
  console.log(n ? `${n} new in ${fileURLToPath(FILE)}` : 'Nothing new');
}
