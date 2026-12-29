// The reader of workouts for whoever writes them, an AI for example: what the app would understand, without the app and without a server.
// It becomes one file, check.mjs, see tools/for-ai.mjs. English only: it is for the page for-ai.txt.
import { exercise } from '../exercises/exercises';
import { readPlain } from './plain';

const span = ([a, b]: [number, number]) => (a === b ? `${a}` : `${a}-${b}`);
/** What the app would say to it, as lines, and whether it would take all of it without a question. */
export function checked(text: string): { good: boolean; lines: string[] } {
  const r = readPlain(text);
  if (!r) return { good: false, lines: ['No workout found. It needs exercises with sets x reps, up to 8,000 characters.'] };
  const unclear = r.unclear ?? [];
  const lost = r.lost ?? [];
  const groups = [...new Set(r.items.flatMap(p => p.ss ?? []))];
  const lines = [
    `Name: ${r.name || '(none, the app makes one)'}`,
    ...r.items.map((p, k) => {
      const e = exercise(p.ex);
      const { n, kg } = p.target ?? {};
      return [
        `${k + 1}) ${p.ex}: ${p.sets} x ${n ? span(n) : '?'} ${e.timed ? 'seconds' : 'reps'}`,
        kg && `${span(kg)} kg`,
        p.ss && `in turns, group ${groups.indexOf(p.ss) + 1}`,
        r.said?.[p.ex.split('~')[0]!] && `hint: ${r.said[p.ex.split('~')[0]!]}`,
        r.usual.includes(p.ex) && 'version not known, the usual one is taken',
      ]
        .filter(Boolean)
        .join(', ');
    }),
    ...unclear.map(u => `UNCLEAR: "${u.name}". Closest: ${u.options.join(', ') || 'none'}`),
    ...lost.map(s => `NOT READ: ${s}`),
  ];
  const good = !unclear.length && !lost.length && !r.usual.length;
  return {
    good,
    lines: [...lines, good ? 'OK: the app takes all of it.' : 'The app would ask the person or leave something out.'],
  };
}
