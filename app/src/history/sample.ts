// Made-up year of training, so that prefilled weights, the body map and the calendar have something to show.
import { exercise } from '../exercises/exercises';
import { t } from '../i18n/i18n';
import type { Planned, Workout } from '../workout/types';
import { step } from '../workout/weight';

const PLANS: { id: 'upper' | 'legs' | 'mixed' | 'short'; items: Planned[] }[] = [
  {
    id: 'upper',
    items: [
      { ex: 'pull-up', sets: 4 },
      { ex: 'dumbbell-bench-press', sets: 3 },
      { ex: 'barbell-row', sets: 3 },
      { ex: 'dip', sets: 3 },
      { ex: 'hanging-leg-raise', sets: 3 },
    ],
  },
  {
    id: 'legs',
    items: [
      { ex: 'back-squat', sets: 4 },
      { ex: 'dumbbell-romanian-deadlift', sets: 3 },
      { ex: 'split-squat', sets: 3 },
      { ex: 'single-leg-calf-raise', sets: 3 },
    ],
  },
  {
    id: 'mixed',
    items: [
      { ex: 'chin-up', sets: 3 },
      { ex: 'overhead-press', sets: 3 },
      { ex: 'forward-lunge', sets: 3 },
      { ex: 'kneeling-rope-crunch', sets: 3 },
    ],
  },
  {
    id: 'short',
    items: [
      { ex: 'goblet-squat', sets: 3 },
      { ex: 'push-up', sets: 3, ss: 'a' },
      { ex: 'inverted-row', sets: 3, ss: 'a' },
      { ex: 'bear-hold', sets: 2 },
    ],
  },
];
const BASE: Record<string, [number, number]> = {
  // weight now, reps in the first set
  'pull-up': [0, 9],
  'dumbbell-bench-press': [30, 10],
  'barbell-row': [70, 10],
  dip: [0, 12],
  'hanging-leg-raise': [0, 12],
  'back-squat': [100, 8],
  'dumbbell-romanian-deadlift': [32, 10],
  'split-squat': [20, 10],
  'single-leg-calf-raise': [0, 15],
  'chin-up': [0, 9],
  'overhead-press': [45, 8],
  'forward-lunge': [16, 10],
  'kneeling-rope-crunch': [35, 15],
  'goblet-squat': [28, 12],
  'push-up': [0, 20],
  'inverted-row': [0, 12],
  'bear-hold': [0, 40],
};
/** Fixed pseudo-random number 0..1, so the sample is the same every time. */
const dice = (a: number, b: number, c = 0) => {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
export function sampleHistory(from: number): Workout[] {
  const midnight = new Date(from).setHours(0, 0, 0, 0),
    out: Workout[] = [];
  for (let week = 0; week < 52; week++) {
    if ([14, 15, 31, 46].includes(week)) continue; // holidays
    const days: [string, number][] = [15, 27, 36].includes(week)
      ? [['short', 3]]
      : week % 4 === 3
        ? [
            ['upper', 6],
            ['legs', 4],
            ['mixed', 2],
            ['short', 1],
          ]
        : [
            ['upper', 6],
            ['legs', 4],
            ['mixed', 2],
          ];
    for (const [which, ago] of days) {
      const d = new Date(midnight);
      d.setDate(d.getDate() - week * 7 - ago);
      d.setHours(17, 20 + Math.floor(dice(week, ago) * 50));
      const start = d.getTime(),
        plan = PLANS.find(q => q.id === which)!;
      let at = start + 6e5;
      out.push({
        id: `sample-${week}-${ago}`,
        name: t(`sample.${plan.id}`),

        start,
        warmup: 5,
        sample: true,
        items: plan.items.map((i, k) => {
          const e = exercise(i.ex),
            [kg, n] = BASE[i.ex]!,
            s = step(e.load),
            now = kg && Math.round((kg * (1 - (0.22 * week) / 52)) / s) * s,
            left = Math.floor(dice(week, ago, k) * 4);
          return {
            id: `s${week}-${ago}-${k}`,
            ex: i.ex,
            ...(i.ss ? { ss: i.ss } : {}),
            sets: Array.from({ length: i.sets }, (_, j) => ({
              kg: now,
              n: n - (e.timed ? 5 : 1) * Math.floor(j * 0.5 + dice(week, k, j) * 0.9),
              done: (at += 15e4),
              ...(j === i.sets - 1 && !e.timed ? { rir: left } : {}),
            })),
          };
        }),
        end: at + 12e4,
      });
    }
  }
  return out.sort((a, b) => b.start - a.start);
}
