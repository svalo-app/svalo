import type { Target, WorkSet } from './types';
export interface Suggestion {
  kind: 'up' | 'rep' | 'same' | 'down' | 'lighter';
  kg: number;
  from: number;
  reps?: number;
  left?: number;
  jump?: number;
  /** The weight after the suggested one, for whoever feels up to it. reps: what to expect now. needs: reps at `from` that would earn it. */
  bigger?: { kg: number; reps: number; needs: number | null; jump: number };
  /** The next step and the reps that earn it, done twice in a row with 1 more left. */
  goal?: { kg: number; reps: number };
  /** The reps go over the planned range, because the next step is large. */
  beyond?: true;
  why:
    | 'room twice'
    | 'enough reps for the step'
    | 'step too large'
    | 'room for a rep'
    | 'enough reps'
    | 'nothing left'
    | 'bad day'
    | 'too heavy twice'
    | 'break';
}
export const suggest: (
  thing: { load: string; step: number; least: number; weights?: number[]; body?: number; timed?: boolean; legPress?: boolean },
  history: { daysAgo: number; sets: WorkSet[] }[],
  target?: Target,
) => Suggestion | null;
