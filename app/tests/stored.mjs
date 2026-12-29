// What a phone has saved, written the short way: one object for everything, as the records the app keeps. For phones without a database, which the app reads at its first start.
import { readFileSync } from 'node:fs';

/** Settings that stay on the phone. */
const DEVICE = /const DEVICE = \[([^\]]*)\]/
  .exec(readFileSync(new URL('../src/data/state.ts', import.meta.url), 'utf8'))[1]
  .match(/(?<=')\w+(?=',)/g);
/** Kinds that go to a server. Until they were sent they carry a mark, as in the app: without it an account made later never gets them. */
const SYNCED = /const SYNCED = \[([^\]]*)\]/
  .exec(readFileSync(new URL('../src/data/records.ts', import.meta.url), 'utf8'))[1]
  .match(/(?<=')\w+(?=')/g);
export function stored({
  settings = {},
  gymId,
  sampleFrom = null,
  mine = [],
  templates = [],
  favourites = [],
  notes = {},
  gyms = [],
  ...one
}) {
  const of = (is, body) => Object.fromEntries(Object.entries(body).filter(([k]) => DEVICE.includes(k) === is));
  const records = [
    ['settings', 'me', { ...of(false, settings), gymId: gymId ?? '' }],
    ['device', 'me', { ...of(true, settings), sampleFrom }],
    ...mine.map(w => ['workout', w.id, w]),
    ...templates.map((t, k) => ['template', t.id, { made: k + 1, ...t }]),
    ...favourites.map(id => ['favourite', id, {}]),
    ...Object.entries(notes).map(([id, text]) => ['note', id, { text }]),
    ...gyms.map(g => [g.private ? 'gym' : 'shared_gym', g.id, g]),
    ...['live', 'draft'].filter(k => one[k]).map(k => [k, 'me', one[k]]),
  ];
  const mark = kind => (SYNCED.includes(kind) ? { unsent: true } : {});
  return Object.fromEntries(
    records.map(([kind, id, body]) => [`svalo:${kind}/${id}`, JSON.stringify({ kind, id, v: 1, body, ...mark(kind) })]),
  );
}
