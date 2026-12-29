// A finished workout as text for Strava, whose app reads pasted text into the exercises of an activity. Nothing is sent from here.
import { exercise } from '../exercises/exercises';
import { baseId, choiceOf, SAY } from '../exercises/versions';
import { upper } from '../i18n/i18n';
import type { Workout, WorkSet } from '../workout/types';
import { kgOf } from './intervals';

/** A comma would start another exercise there, and nobody knows what is read out of a degree sign. */
const plain = (text: string) =>
  text
    .replace(/\s*°/g, ' degree')
    .replace(/[\s,;]+/g, ' ')
    .trim();
const large = (words: string) => words.replace(/(^|[\s-])[a-z]/g, c => c.toUpperCase());
/** Always English, whatever language the app speaks: these are the names Strava knows. What the name leaves out stands in front of it. */
export function nameThere(ex: string, down = false, weighted = false): string {
  const e = exercise(ex);
  const { help, ...rest } = choiceOf(ex);
  const base = exercise(baseId(ex));
  const name = plain(base.name);
  const said = Object.values(rest).map(v => SAY[v] ?? v);
  const isGrip = (v: string) => / grip$/.test(v);
  const bodyLoad = () => {
    if (help === 'band') return 'Band Assisted';
    if (e.helped) return 'Machine Assisted';
    if (e.aided) return 'Assisted';
    // Strava saved "Weighted Pull-up" as unknown; its own list has only these two with the word.
    return e.load === 'body' && weighted && /^(chin-up|dip)$/i.test(name) ? 'Weighted' : '';
  };
  const equipment = () => {
    if (e.load === 'barbell') return /bar\b|barbell/i.test(name) ? '' : 'Barbell';
    const dumbbells = (e.load === 'pair' || e.load === 'single') && e.needs.some(n => n[0] === 'dumbbells');
    return dumbbells && !/dumbbell|kettlebell|plate|goblet/i.test(name) ? 'Dumbbell' : '';
  };
  return [
    down && 'Negative',
    !e.own && bodyLoad(),
    ...said.filter(isGrip).map(large),
    !e.own && equipment(),
    upper(name),
    ...said.filter(v => !isGrip(v)).map(plain),
  ]
    .filter(Boolean)
    .join(' ');
}
/** "3x8 Barbell Bench press 60 kg": the form that Strava understood when it was tried. */
const lineOf = (ex: string, s: WorkSet, times: number) => {
  // The help of a machine is no load: with it 8 reps would count as so many kilos lifted.
  const kg = exercise(ex).helped ? 0 : kgOf(ex, s);
  return `${times}x${Math.round(s.n)}${exercise(ex).timed ? ' seconds' : ''} ${nameThere(ex, !!s.down, kg > 0)}${kg ? ` ${kg} kg` : ''}`;
};
/** One line for sets in a row that are the same, in the order they were done. No body weight, no notes and no gym. */
export function stravaText(w: Workout): string {
  const lines: string[] = [];
  for (const i of w.items) {
    const done = i.sets.filter(s => s.done && Math.round(s.n) > 0);
    for (let k = 0; k < done.length; ) {
      const one = lineOf(i.ex, done[k]!, 1);
      let times = 1;
      while (done[k + times] && lineOf(i.ex, done[k + times]!, 1) === one) times++;
      lines.push(lineOf(i.ex, done[k]!, times));
      k += times;
    }
  }
  return lines.join('\n');
}
