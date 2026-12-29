// What a workout is still missing, and which exercise would round it off. Only a suggestion; the person adds it.
import { type Exercise, exercise, REGIONS } from '../exercises/exercises';
import { type Focus, isSet, markFor } from '../focus/focus';
import type { Planned } from './types';

const UPPER = ['chest', 'back', 'shoulders', 'biceps', 'triceps'],
  LOWER = ['quads', 'hamstrings', 'glutes', 'calves'];
/** Muscles that must each get work before the area counts as trained. Elsewhere the first one stands for the area. */
const KEYS: Record<string, string[]> = {
  shoulders: ['shoulders_side', 'shoulders_front', 'shoulders_rear'],
  back: ['lats', 'upper_back'],
};
export interface Area {
  region: string;
  /** Planned sets, helping muscles count half, averaged over the key muscles. */
  sets: number /** the key muscle with the least work */;
  weak: { muscle: string; sets: number } /** belongs to the kind of workout this already is */;
  fits: boolean;
  /** Its weakest muscle was trained so lately that others come first. */
  tired: boolean;
  /** The planned sets beside what a week should bring. Without a focus the marks are all the same, and this is the sets. */
  done: number;
  /** It matters little to this person, so nothing is missing there. */
  little: boolean;
}
const average = (all: number[]) => all.reduce((a, b) => a + b, 0) / all.length;
const share = (e: Exercise, muscle: string) => {
  const v = e.muscles[muscle] ?? 0;
  return v >= 0.7 ? 1 : v >= 0.3 ? 0.5 : 0;
};
/** All areas, the most missing first. An upper or lower body workout is completed within itself (and core) before anything else. */
export function areas(
  plan: Pick<Planned, 'ex' | 'sets'>[],
  week: Record<string, number>,
  tired = new Set<string>(),
  focus: Focus | null = null,
): Area[] {
  const mark = markFor(focus, 1);
  const recent = (m: string) => (week[m] ?? 0) / (mark(m) || 1);
  /** With a focus, the muscles of the area that have a mark stand for it. */
  const keys = (id: string) => {
    const { muscles } = REGIONS.find(r => r.id === id)!;
    const wanted = isSet(focus) ? muscles.filter(mark) : [];
    return wanted.length ? wanted : (KEYS[id] ?? [muscles[0]!]);
  };
  const mainly = (ids: string[]) => plan.some(p => ids.some(id => keys(id).some(m => share(exercise(p.ex), m) === 1))),
    up = mainly(UPPER),
    low = mainly(LOWER);
  return REGIONS.map((r): Area => {
    const each = keys(r.id).map(muscle => {
      const sets = plan.reduce((a, p) => a + p.sets * share(exercise(p.ex), muscle), 0);
      return { muscle, sets, part: sets / (mark(muscle) || 1) };
    });
    const [weak] = [...each].sort((a, b) => a.part - b.part || recent(a.muscle) - recent(b.muscle));
    return {
      region: r.id,
      sets: average(each.map(k => k.sets)),
      done: average(each.map(k => k.part)),
      weak: { muscle: weak!.muscle, sets: weak!.sets },
      little: !mark(weak!.muscle),
      tired: tired.has(weak!.muscle),
      fits: up === low || r.id === 'core' || (up ? UPPER : LOWER).includes(r.id),
    };
  }).sort(
    (a, b) =>
      Number(b.fits) - Number(a.fits) ||
      Number(a.little) - Number(b.little) ||
      Number(a.tired) - Number(b.tired) ||
      a.done - b.done ||
      recent(a.weak.muscle) - recent(b.weak.muscle),
  );
}
/** One exercise for each of the most missing areas, never for the one that already gets the most. choices must be in order of preference. */
export function recommend(list: Area[], choices: (area: Area) => Exercise[], count = 3): { area: Area; ex: Exercise }[] {
  const fits = list.filter(a => a.fits && !a.little),
    most = Math.max(...fits.map(a => a.done)),
    out: { area: Area; ex: Exercise }[] = [];
  for (const area of fits.filter(a => a.done < most)) {
    const ex = choices(area).find(e => !out.some(o => o.ex.id === e.id));
    if (ex) out.push({ area, ex });
    if (out.length === count) break;
  }
  return out;
}
