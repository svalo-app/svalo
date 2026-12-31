// How the list of a gym grows from training there: what a finished set needed must have been there. The app only offers it, a person adds it.
import { exercise } from '../exercises/exercises';
import { S } from '../shared/store';
import type { Workout } from '../workout/types';
import { edit, takeBack } from './edits';
import { type Gym, isOpen, PARTS } from './gym';

const KNOWN = new Set(PARTS.map(p => p.id));
/** People bring these along, so a set with one says little about the gym. They are offered, but not chosen. */
export const CARRIED = ['band', 'dip-belt', 'ab-wheel', 'wrist-roller'];
const DAY = 864e5;

/** What was used in these workouts and nobody has said anything about yet. Only what an exercise cannot be done without: of two ways nobody knows which one it was. */
export function used(g: Gym, workouts: Workout[]): string[] {
  if (!isOpen(g)) return [];
  const all = new Set<string>();
  for (const w of workouts)
    if (w.gym === g.id && !w.sample)
      for (const i of w.items)
        if (i.sets.some(s => s.done))
          for (const n of exercise(i.ex).needs) if (n.length === 1 && KNOWN.has(n[0]!) && !g.answers[n[0]!]) all.add(n[0]!);
  if (S.settings.myBands) all.delete('band');
  return PARTS.map(p => p.id).filter(id => all.has(id));
}
/** When others hear of it: one to four days later, at any hour, so that nobody reads from it who trained when. */
const later = (now: number, chance = Math.random()) => now + DAY * (1 + 3 * chance);
/** Puts them on the list of this gym, and gives back the way back. */
export function learn(gym: string, parts: string[], now = Date.now()): () => void {
  const at = later(now);
  for (const p of parts) edit(gym, 'part', p, 'here', at);
  return () => {
    // Only a shared gym keeps a list of changes, and there nobody has heard of it yet.
    const own = S.gyms.find(g => g.id === gym)?.private;
    for (const p of parts) own ? edit(gym, 'part', p, null) : takeBack(gym, { field: 'part', key: p });
  };
}
