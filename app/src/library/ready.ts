// Ready-made templates. Common ways to split a week, put together by us and not taken from a study.
import { t } from '../i18n/i18n';
import type { Planned, Template } from '../workout/types';

type Kind =
  | 'for_health'
  | 'for_muscle_upper'
  | 'for_muscle_lower'
  | 'for_lifts_squat'
  | 'for_lifts_bench'
  | 'for_lifts_deadlift'
  | 'for_skills'
  | 'for_running'
  | 'for_cycling'
  | 'for_swimming'
  | 'for_climbing'
  | 'full_a'
  | 'full_b'
  | 'upper'
  | 'lower'
  | 'push'
  | 'pull'
  | 'legs'
  | 'dumbbells'
  | 'body';
type Group = 'goal' | 'full' | 'halves' | 'thirds' | 'little';
interface Ready {
  id: Kind;
  group: Group;
  /** Times a week that reach what the goal asks for. */
  times?: number;
  items: Planned[];
}
/** "back-squat:3:5-6": exercise, sets, and where they matter the reps, or seconds of a hold. */
const plan = (text: string): Planned[] =>
  text.split(' ').map(p => {
    const [ex, sets, reps] = p.split(':');
    const [from, to] = (reps ?? '').split('-').map(Number);
    return { ex: ex!, sets: Number(sets), ...(from ? { target: { n: [from, to ?? from] } } : {}) };
  });
export const READY: Ready[] = [
  // One goal each. A test adds up what each week trains.
  {
    id: 'for_health',
    group: 'goal',
    times: 2,
    items: plan(
      'back-squat:2:8-12 bench-press:2:8-12 barbell-row:2:8-12 romanian-deadlift:2:8-12 seated-dumbbell-press:2:8-12 kneeling-rope-crunch:2:8-15',
    ),
  },
  {
    id: 'for_muscle_upper',
    group: 'goal',
    times: 2,
    items: plan(
      'bench-press:4:6-10 barbell-row:3:8-12 incline-dumbbell-press:2:8-12 lat-pulldown:3:8-12 lateral-raise:4:12-20 dumbbell-curl:2:8-15 rope-pushdown:3:8-15',
    ),
  },
  {
    id: 'for_muscle_lower',
    group: 'goal',
    times: 2,
    items: plan(
      'back-squat:4:6-10 romanian-deadlift:3:6-10 leg-press:2:8-12 lying-leg-curl:2:8-15 single-leg-calf-raise:4:10-15 kneeling-rope-crunch:4:8-15',
    ),
  },
  {
    id: 'for_lifts_squat',
    group: 'goal',
    times: 1,
    items: plan('back-squat:3:3-5 bench-press:3:6-8 romanian-deadlift:3:6-8 barbell-row:3:6-10'),
  },
  {
    id: 'for_lifts_bench',
    group: 'goal',
    times: 1,
    items: plan('bench-press:4:3-5 seated-dumbbell-press:2:6-10 lat-pulldown:3:8-12 rope-pushdown:2:8-12'),
  },
  {
    id: 'for_lifts_deadlift',
    group: 'goal',
    times: 1,
    items: plan('deadlift:3:3-5 back-squat:2:6-8 bench-press:3:3-5 barbell-row:3:6-10'),
  },
  {
    id: 'for_skills',
    group: 'goal',
    times: 2,
    items: plan(
      'l-sit:4:10-20 pike-push-up:3:5-8 pull-up:3:4-8 dip:3:5-8 inverted-row:3:6-12 scapular-push-up:2:8-15 cable-rotation:2:12-15',
    ),
  },
  {
    id: 'for_running',
    group: 'goal',
    times: 2,
    items: plan(
      'pogo-jump:3:10 back-squat:3:5-6 romanian-deadlift:3:6-8 split-squat:2:8 single-leg-calf-raise:3:8-12 kneeling-rope-crunch:2:8-15',
    ),
  },
  {
    id: 'for_cycling',
    group: 'goal',
    times: 2,
    items: plan(
      'back-squat:3:4-8 romanian-deadlift:2:6-8 single-leg-press:3:4-8 hanging-knee-raise:3:6-10 single-leg-calf-raise:3:6-10',
    ),
  },
  {
    id: 'for_swimming',
    group: 'goal',
    times: 2,
    items: plan(
      'box-jump:3:5 pull-up:3:4-8 bench-press:3:4-8 back-squat:2:4-6 rope-face-pull:2:12-15 rope-pushdown:2:8-12 cable-rotation:2:12-15 kneeling-rope-crunch:2:8-15',
    ),
  },
  {
    id: 'for_climbing',
    group: 'goal',
    times: 2,
    items: plan(
      'pull-up:3:3-6 dead-hang:3:10-30 barbell-row:3:6-10 bench-press:3:6-12 reverse-wrist-curl:2:12-20 kneeling-rope-crunch:2:8-15',
    ),
  },
  { id: 'full_a', group: 'full', items: plan('back-squat:3 bench-press:3 barbell-row:3 lateral-raise:2 plank:3') },
  { id: 'full_b', group: 'full', items: plan('romanian-deadlift:3 overhead-press:3 lat-pulldown:3 split-squat:2 crunch:3') },
  {
    id: 'upper',
    group: 'halves',
    items: plan('bench-press:3 barbell-row:3 seated-dumbbell-press:3 lat-pulldown:3 dumbbell-curl:2 rope-pushdown:2'),
  },
  {
    id: 'lower',
    group: 'halves',
    items: plan('back-squat:3 romanian-deadlift:3 leg-press:3 lying-leg-curl:3 calf-raise:3 hanging-leg-raise:3'),
  },
  {
    id: 'push',
    group: 'thirds',
    items: plan('bench-press:3 incline-dumbbell-press:3 overhead-press:3 lateral-raise:3 rope-pushdown:3'),
  },
  { id: 'pull', group: 'thirds', items: plan('pull-up:3 barbell-row:3 one-arm-dumbbell-row:3 rope-face-pull:3 dumbbell-curl:3') },
  { id: 'legs', group: 'thirds', items: plan('back-squat:3 romanian-deadlift:3 split-squat:3 lying-leg-curl:3 calf-raise:4') },
  {
    id: 'dumbbells',
    group: 'little',
    items: plan(
      'goblet-squat:3 dumbbell-bench-press:3 one-arm-dumbbell-row:3 dumbbell-romanian-deadlift:3 seated-dumbbell-press:3',
    ),
  },
  {
    id: 'body',
    group: 'little',
    items: plan('bodyweight-squat:3 push-up:3 reverse-lunge:3 glute-bridge:3 dead-bug:3 side-plank:2'),
  },
];
export const GROUPS: Group[] = ['goal', 'full', 'halves', 'thirds', 'little'];
/** The same on every device, so that adding one twice gives one template. */
export const idOf = (r: Ready) => `ready-${r.id.replaceAll('_', '-')}`;
export const readyName = (r: Ready) => t(`ready.${r.id}`);
export const templateOf = (r: Ready): Template => ({
  id: idOf(r),
  name: readyName(r),
  items: r.items.map(i => ({ ...i })),
  made: Date.now(),
});
