// What hurts today, as the person tapped it. It is about health, so it is no record: records go to the server, into both backups and into files that are passed on.
// Only what a coach may see goes into the finished workout, once the server says so (told.ts).
// It lies beside them on this phone under one key, counts until midnight, and is removed when the app is opened on another day.

const KEY = 'svalo-hurts';
const today = () => new Date().toDateString();
interface Kept {
  day: string;
  parts: string[];
  /** By finished workout: what hurt then. It waits here until a coach may see it, or until midnight. */
  after?: Record<string, string[]>;
}
let kept: Kept | null | undefined;
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter(p => typeof p === 'string') : []);

function read(): typeof kept {
  try {
    const got = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (typeof got?.day !== 'string' || !Array.isArray(got.parts)) return null;
    const after = Object.entries(got.after ?? {}).map(([id, parts]) => [id, ids(parts)]);
    return { day: got.day, parts: ids(got.parts), ...(after.length ? { after: Object.fromEntries(after) } : {}) };
  } catch {
    return null; // damaged, or nothing can be stored here
  }
}
function now(): Kept | null {
  if (kept === undefined) kept = read();
  if (kept && kept.day !== today()) forgetHurts();
  return kept ?? null;
}
function keep(k: Kept) {
  kept = k;
  try {
    localStorage.setItem(KEY, JSON.stringify(k));
  } catch {
    // Full or refused: then it is known only while the app is open.
  }
}
/** Joints and muscles, in the order they were tapped. */
export const hurting = (): readonly string[] => now()?.parts ?? [];
export function setHurting(parts: readonly string[]) {
  if (!parts.length) return forgetHurts();
  keep({ ...now(), day: today(), parts: [...parts] });
}
/** What hurt in the workouts finished today that no coach has been told of. */
export const waiting = (): Readonly<Record<string, string[]>> => now()?.after ?? {};
/** Today's own workout was finished while this hurt. */
export function finishedHurting(id: string) {
  const k = now();
  if (k?.parts.length) keep({ ...k, after: { ...k.after, [id]: k.parts } });
}
/** It is in the workout by now, or the person does not want it there. */
export function noLongerWaits(id: string) {
  const k = now();
  if (!k?.after?.[id]) return;
  const { [id]: _, ...after } = k.after;
  keep({ ...k, after });
}
export function stopWaiting() {
  const k = now();
  if (k?.after) keep({ day: k.day, parts: k.parts });
}
export function forgetHurts() {
  kept = null;
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Then nothing could be written either.
  }
}
