// Reads the sets out of a Garmin activity file (FIT). Only the few fields needed here are known, everything else is skipped.
// The watch counts reps itself and guesses the exercise; the weight is there only if it was typed in.
import type { OtherItem, OtherWorkout } from './other';

/** Garmin counts seconds from the end of 1989. */
const EPOCH = 631065600;
const SPORT = 12;
const SESSION = 18;
const SET = 225;
const ACTIVE = 1;
type Fields = Map<number, number[] | string>;
interface Shape {
  message: number;
  little: boolean;
  fields: { id: number; size: number; type: number }[];
  /** Fields of apps on the watch, not used. */
  extra: number;
}
/** Size and "nothing here" value of the whole-number types that these messages use. */
const WHOLE: Record<number, [size: number, none: number]> = {
  0: [1, 0xff],
  2: [1, 0xff],
  10: [1, 0],
  132: [2, 0xffff],
  139: [2, 0],
  134: [4, 0xffffffff],
  140: [4, 0],
};
export const isFit = (b: Uint8Array) => b.length > 14 && String.fromCharCode(...b.subarray(8, 12)) === '.FIT';

function* messages(b: Uint8Array): Generator<{ message: number; f: Fields }> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = b[0]!;
  const end = Math.min(b.length, at + v.getUint32(4, true));
  const shapes = new Map<number, Shape>();
  while (at < end) {
    const head = b[at++]!;
    const squeezed = head & 0x80; // a header that carries a short time stamp
    const id = squeezed ? (head >> 5) & 3 : head & 15;
    if (!squeezed && head & 0x40) {
      if (at + 5 + 3 * (b[at + 4] ?? 0) > end) return; // cut off
      const little = b[at + 1] === 0;
      const message = v.getUint16(at + 2, little);
      const n = b[at + 4]!;
      at += 5;
      const fields = Array.from({ length: n }, (_, k) => ({
        id: b[at + 3 * k]!,
        size: b[at + 3 * k + 1]!,
        type: b[at + 3 * k + 2]!,
      })).filter(f => f.size); // empty ones cost time and say nothing
      at += 3 * n;
      let extra = 0;
      if (head & 0x20) {
        const more = b[at++]!;
        for (let k = 0; k < more; k++) extra += b[at + 3 * k + 1]!;
        at += 3 * more;
      }
      shapes.set(id, { message, little, fields, extra });
      continue;
    }
    const shape = shapes.get(id);
    if (!shape) return; // damaged
    const f: Fields = new Map();
    for (const { id: field, size, type } of shape.fields) {
      if (type === 7) f.set(field, new TextDecoder().decode(b.subarray(at, at + size)).split('\0')[0]!);
      const whole = WHOLE[type];
      if (whole && at + size <= end) {
        const [step, none] = whole;
        const all: number[] = [];
        for (let k = 0; k + step <= size; k += step) {
          const p = at + k;
          const n = step === 1 ? b[p]! : step === 2 ? v.getUint16(p, shape.little) : v.getUint32(p, shape.little);
          if (n !== none) all.push(n);
        }
        if (all.length) f.set(field, all);
      }
      at += size;
    }
    at += shape.extra;
    yield { message: shape.message, f };
  }
}
/** What the watch guessed, as "category.type", or only the category. */
const exerciseOf = (f: Fields) => {
  const [category] = (f.get(7) as number[] | undefined) ?? [];
  const [type] = (f.get(8) as number[] | undefined) ?? [];
  return category == null ? '' : type == null ? `${category}` : `${category}.${type}`;
};
/** The strength workout in the file, or null when it has no sets. */
export function readFit(b: Uint8Array): OtherWorkout | null {
  let name = '';
  let start = 0;
  let end = 0;
  const sets: { at: number; exercise: string; reps: number | null; weight: number | null; seconds: number | null }[] = [];
  for (const { message, f } of messages(b)) {
    const n = (k: number) => (f.get(k) as number[] | undefined)?.[0];
    if (message === SPORT) name = (f.get(3) as string | undefined) ?? '';
    else if (message === SESSION) {
      start = n(2) ?? 0;
      end = start + (n(7) ?? 0) / 1000;
    } else if (message === SET && n(5) === ACTIVE)
      sets.push({
        at: n(6) ?? n(254) ?? 0,
        exercise: exerciseOf(f),
        reps: n(3) || null,
        weight: (n(4) ?? 0) / 16 || null,
        seconds: Math.round((n(0) ?? 0) / 1000) || null,
      });
  }
  if (!sets.length) return null;
  sets.sort((a, z) => a.at - z.at);
  start ||= sets[0]!.at;
  const items: OtherItem[] = [];
  for (const { exercise, reps, weight, seconds } of sets) {
    if (items.at(-1)?.name !== exercise) items.push({ name: exercise, sets: [] });
    items.at(-1)!.sets.push({ reps, weight, seconds });
  }
  const ms = (s: number) => Math.round(s + EPOCH) * 1000;
  return { name, start: ms(start), ...(end > start ? { end: ms(end) } : {}), items };
}
