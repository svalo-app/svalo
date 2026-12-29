// What the Body tab shows. It stays while the app is open.
import type { Period } from '../history/periods';
import { date, upper } from '../i18n/i18n';
import { isoDay, isoTime } from '../shared/days';
import { go } from '../shared/nav';
import { redraw } from '../shared/store';
import type { Words } from './share';

export type Side = 'trained' | 'stronger';
export const SIDES: Side[] = ['trained', 'stronger'];
interface Look {
  side: Side;
  period: Period;
  /** The first moment of the month, null for the latest one with a workout. */
  month: number | null;
  /** The muscle pointed at. */
  muscle: string | null;
}
export const look: Look = { side: 'trained', period: 'month', month: null, muscle: null };
/** Changes what is shown, on the tab and on the full screen alike. */
export function show(what: Partial<Look>) {
  Object.assign(look, what);
  redraw();
}
/** Points at a muscle. The same one again, or null, points at none. */
export const point = (muscle: string | null) => show({ muscle: muscle === look.muscle ? null : muscle });

/** A month the way it stands inside a sentence: English writes it large, Czech small. */
export const monthWord = (at: number) =>
  date(at, { month: 'long', ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
export const monthName = (at: number) => upper(monthWord(at));
/** What the sheet for sharing starts with: the bodies as they stood on the screen. */
export let toShare: { figure: HTMLCanvasElement; words: Words; percent: [string, string][] } | null = null;
/** With the side and the second it was made, so that a second picture of the same day never replaces the first. */
export function pictureName(side: Side | 'workout', at: number) {
  const d = new Date(at);
  return `svalo-${side}-${isoDay(d)}-${isoTime(d).replaceAll(':', '')}.jpg`;
}
export function sharePicture(what: NonNullable<typeof toShare>) {
  toShare = what;
  go({ at: 'picture' });
}
