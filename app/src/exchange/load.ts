// From a file of another app to workouts of ours. Nothing is saved before the person has seen what was understood.
import { exercise } from '../exercises/exercises';
import { baseId, withMachine } from '../exercises/versions';
import { S, type State, update } from '../shared/store';
import { hasDisplay, setDisplay } from '../workout/plan';
import type { Item, Workout, WorkSet } from '../workout/types';
import { readCsv } from './csv';
import { isFit, readFit } from './fit';
import { match } from './match';
import type { Other, OtherSet, OtherWorkout, Unit } from './other';
import { printHere } from './prints';
import { NEGATIVES } from './save';
import { isZip, MOST_BYTES, type Room, unzip } from './zip';

const LB = 0.45359237;
const NAMES = /\.(fit|csv|zip)$/i;

/** Garmin packs zips in a zip. More layers than this, or more than this altogether, is no export of anybody. */
const DEEPEST = 3;
const MOST_ALTOGETHER = 512 << 20;
async function each(name: string, b: Uint8Array, take: (o: Other) => void, room: Room, deep = 0) {
  if (isZip(b)) {
    if (deep === DEEPEST) return;
    for await (const f of unzip(b, n => NAMES.test(n), MOST_BYTES, room)) {
      await each(f.name, f.bytes, take, room, deep + 1);
    }
  } else if (isFit(b)) {
    const w = readFit(b);
    if (w) take({ app: 'garmin', unit: 'kg', workouts: [w], warm: 0, unread: 0 });
  } else if (!/\.fit$/i.test(name)) {
    const o = readCsv(new TextDecoder().decode(b));
    if (o) take(o);
  }
}
/** Each workout keeps the unit of its file, so a file in kg, one in lb and one that doesn't say may be opened together. */
const marked = ({ unit, workouts }: Other): OtherWorkout[] => workouts.map(w => (unit && !w.unit ? { ...w, unit } : w));
/** Everything readable in the files, as one. Null when there is nothing. */
export async function readFiles(files: File[]): Promise<Other | null> {
  let all: Other | null = null;
  const room = { bytes: MOST_ALTOGETHER };
  for (const f of files) {
    try {
      await each(
        f.name,
        new Uint8Array(await f.arrayBuffer()),
        o => {
          if (!all) all = o;
          else
            all = {
              ...all,
              unit: all.unit && o.unit && all.unit,
              workouts: [...marked(all), ...marked(o)],
              warm: all.warm + o.warm,
              unread: all.unread + o.unread,
            };
        },
        room,
      );
    } catch {
      // Damaged; the others may be fine.
    }
  }
  return (all as Other | null)?.workouts.length ? all : null;
}

/** Every exercise in the files with its number of sets, the most used first. */
export function exercisesIn(o: Other): { name: string; sets: number }[] {
  const n = new Map<string, number>();
  for (const w of o.workouts) for (const i of w.items) n.set(i.name, (n.get(i.name) ?? 0) + i.sets.length);
  return [...n].map(([name, sets]) => ({ name, sets })).sort((a, b) => b.sets - a.sets);
}
/** Our exercise for each name, or '' to leave it out. */
export type Links = Record<string, string>;
/** Our own files say "Pull-up, negatives". */
const isDown = (name: string, ex: string) => name.toLowerCase().endsWith(NEGATIVES) && !!exercise(ex).negatives;
const found = (name: string) => {
  const plain = name.slice(0, -NEGATIVES.length);
  const ex = name.toLowerCase().endsWith(NEGATIVES) ? match(plain) : null;
  return ex && isDown(name, ex) ? ex : match(name);
};
const known = (id: string) => !exercise(baseId(id)).unknown;
/** What the person answered for earlier files goes first. */
export const link = (o: Other, answered: Links = {}): Links =>
  Object.fromEntries(
    exercisesIn(o).map(({ name }) => {
      const mine = Object.hasOwn(answered, name) ? answered[name]! : null;
      return [name, mine === '' || (mine && known(mine)) ? mine : (found(name) ?? '')];
    }),
  );
/** Only the answers that differ from what is found without asking. */
export const byHand = (links: Links): Links =>
  Object.fromEntries(Object.entries(links).filter(([name, ex]) => ex !== (found(name) ?? '')));

/** More than this is a broken file: nobody lifts it or does it in one set. Such a set is left out and counted as left out. */
const MOST = { kg: 2000, reps: 10_000, seconds: 86_400 };
function setOf(ex: string, s: OtherSet, unit: Unit, down = false): WorkSet | null {
  const e = exercise(ex);
  const n = Math.round((e.timed ? s.seconds : s.reps) ?? 0);
  if (n <= 0 || n > (e.timed ? MOST.seconds : MOST.reps)) return null;
  const read = s.weight == null ? null : Math.round(s.weight * (unit === 'lb' ? LB : 1) * 10) / 10;
  if (Math.abs(read ?? 0) > MOST.kg) return null;
  // A minus is help. Bands have no weight here, only a colour, which nobody else knows.
  const less = (read ?? 0) < 0;
  const body = e.helped ? Math.abs(read ?? 0) : e.aided || less ? 0 : (read ?? 0);
  const kg = e.load === 'body' ? body : e.load === 'band' || less ? null : read;
  const out: WorkSet = {
    kg,
    n,
    done: 1,
    ...(s.rir == null ? {} : { rir: s.rir }),
    ...(s.drop ? { drop: true } : {}),
    ...(down ? { down: true } : {}),
  };
  if (hasDisplay(ex)) setDisplay(out, s);
  return out;
}
/** Where sets with a minus go: the version with help from a machine. null: there is none, and they are loaded without a weight. */
export const helpOf = (ex: string) => (exercise(ex).load === 'body' ? withMachine(exercise(baseId(ex)), ex) : null);
/** Has sets with a minus that the picked exercise itself does not say. */
export const minus = (o: Other, name: string, ex: string) =>
  !exercise(ex).helped && o.workouts.some(w => w.items.some(i => i.name === name && i.sets.some(s => (s.weight ?? 0) < 0)));
/** One exercise of a file in runs of the same version, in the order it was done. */
function runs(ex: string, sets: OtherSet[]): { ex: string; sets: OtherSet[] }[] {
  const help = helpOf(ex);
  const out: { ex: string; sets: OtherSet[] }[] = [];
  for (const s of sets) {
    const to = help && (s.weight ?? 0) < 0 ? help : ex;
    if (out.at(-1)?.ex === to) out.at(-1)!.sets.push(s);
    else out.push({ ex: to, sets: [s] });
  }
  return out;
}
export interface Plan {
  workouts: Workout[];
  /** How many of them are here already and only get the exercises they lacked. */
  more: number;
  /** Workouts that are in the app already. */
  here: number;
  sets: number;
  /** Sets that stay in the file: exercises left out, cardio, sets without reps. */
  out: number;
}
/** Puts each new exercise where the file has it. The ids of loaded ones end with their place. */
function weave(here: Item[], extra: Item[]): Item[] {
  const at = (i: Item) => Number(/^from-.*-(\d+)$/.exec(i.id)?.[1] ?? Number.NaN);
  const out = [...here];
  for (const i of extra) {
    const next = out.findIndex(o => at(o) > at(i));
    out.splice(next < 0 ? out.length : next, 0, i);
  }
  return out;
}
/** The workouts as they would be saved. The same file always gives the same ids, so loading it twice changes nothing. */
export function plan(o: Other, links: Links, unit: Unit, gym: string, mine = S.mine): Plan {
  const p: Plan = { workouts: [], more: 0, here: 0, sets: 0, out: 0 };
  const taken = new Set<string>();
  const old = new Map(mine.map(w => [w.id, w]));
  const ids = new Set(o.workouts.map(w => `from-${o.app}-${w.start}`));
  // Loaded from the same app in another way, the times may differ by seconds. Two trainings right after each other are still two.
  const spans = mine
    .filter(w => !ids.has(w.id))
    .map(w => [w.start, w.end ?? w.start, w.id.startsWith(`from-${o.app}-`) ? -1 : 6e4] as const);
  // The table holds the time on the clock, without a zone. Read on a phone in another one, each training would be here a second time.
  const elsewhere = mine.filter(w => w.id.startsWith(`from-${o.app}-`) && !ids.has(w.id));
  const reps = (l: Item[]) => l.flatMap(i => [i.ex, ...i.sets.map(s => s.n)]).join();
  // Not by the name, that can be changed here.
  const moved = (w: OtherWorkout, items: Item[]) =>
    !w.hevy &&
    elsewhere.some(m => {
      const by = Math.abs(m.start - w.start);
      return by <= 26 * 36e5 && by % 9e5 === 0 && reps(m.items) === reps(items);
    });
  const count = (l: Item[]) => l.reduce((n, i) => n + i.sets.length, 0);
  // A name that was loaded before and is gone from one workout was removed there by the person: it stays away.
  const loaded = new Set<string>();
  for (const w of o.workouts) {
    const id = `from-${o.app}-${w.start}`;
    const here = new Set(old.get(id)?.items.map(i => i.id));
    w.items.forEach((i, k) => {
      if ([...here].some(o => o === `${id}-${k}` || (o.startsWith(`${id}-run`) && o.endsWith(`-${k}`)))) loaded.add(i.name);
    });
  }
  for (const w of o.workouts) {
    const id = `from-${o.app}-${w.start}`;
    const end = w.end ?? w.start;
    if (taken.has(id) || spans.some(([a, b, near]) => (a <= end + near && b >= w.start - near) || Math.abs(a - w.start) < 6e4)) {
      p.here++;
      continue;
    }
    const before = old.get(id);
    const items: Item[] = [];
    let out = 0;
    w.items.forEach((i, k) => {
      const ex = links[i.name];
      if (!ex) out += i.sets.length;
      else
        runs(ex, i.sets).forEach((r, part) => {
          const sets = r.sets.map(s => setOf(r.ex, s, w.unit ?? unit, isDown(i.name, r.ex))).filter(s => s !== null);
          out += r.sets.length - sets.length;
          const own = part ? `${id}-run${part}-${k}` : `${id}-${k}`;
          // Loaded before: what is here stays as it is, corrected or not. Only exercises that were left out are added.
          if (sets.length && !(before && loaded.has(i.name)))
            items.push({ id: own, ex: r.ex, sets, ...(i.ss ? { ss: `${id}-${i.ss}` } : {}) });
        });
    });
    if (before ? !items.length : moved(w, items)) {
      p.here++;
      continue;
    }
    p.out += out;
    if (!items.length) continue;
    taken.add(id);
    p.sets += count(items);
    if (before) p.more++;
    const made: Workout = before
      ? { ...before, items: weave(before.items, items) }
      : { id, name: w.name, start: w.start, end, gym, items };
    p.workouts.push(w.hevy ? { ...made, hevy: { ...w.hevy, mine: printHere(made) } } : made);
  }
  return p;
}
/** Saves them. Returns how to take it back. */
export function keep(list: Workout[]): () => void {
  const ids = new Set(list.map(w => w.id));
  const replaced = S.mine.filter(w => ids.has(w.id));
  const examples = S.sampleFrom;
  const swap = (s: State, by: Workout[]) => {
    s.mine = [...by, ...s.mine.filter(w => !ids.has(w.id))].sort((a, b) => b.start - a.start);
  };
  update(s => {
    swap(s, list);
    s.sampleFrom = null;
  });
  return () =>
    update(s => {
      swap(s, replaced);
      if (!s.mine.length) s.sampleFrom = examples;
    });
}
