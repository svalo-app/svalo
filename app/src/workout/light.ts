// Weeks with lighter weights. What was lifted in them says nothing about what somebody can lift, so no weight and no verdict starts from it.
import type { Exercise } from '../exercises/exercises';

/** What gets less in an easier week. Without one it is the sets. */
export type Easier = 'sets' | 'kg' | 'both';
export interface Span {
  from: number;
  until: number;
}
/** Bell 2022, coaches: a third to a half fewer sets, or about a tenth less weight with the same reps. Both together, each by half, is our own choice. */
const LESS = { kg: 0.1, both: 0.05 };
let weeks: (Span & { how?: Easier })[] = [];
export const setLight = (list: typeof weeks) => {
  weeks = list;
};
const weekOf = (at: number) => weeks.find(w => at >= w.from && at < w.until);
export const inLight = (at: number) => !!weekOf(at);
/** Has a weight that can be made lighter. With a band, a helping machine or only the body there are fewer sets instead. */
export const canBeLighter = (e: Exercise) => !e.helped && !e.aided && e.load !== 'body' && e.load !== 'band';
/** How much lighter this exercise is at that moment, as a share, or 0. */
export const lessAt = (e: Exercise, at: number) => {
  const how = weekOf(at)?.how;
  return canBeLighter(e) && (how === 'kg' || how === 'both') ? LESS[how] : 0;
};
