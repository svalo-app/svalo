// When legs may still be tired from a run, and when a leg workout comes close to the next one.
// The hours are averages from studies of mostly young men, or our own judgement where nothing was measured. People differ a lot, so this is a note and never a lock.

export type Matters = 'lifting' | 'both' | 'running';
export const MATTERS: Matters[] = ['lifting', 'both', 'running'];
/** Runs that can be in a usual week. */
export const KINDS = ['easy', 'fast', 'long', 'sprint'] as const;
export type Kind = (typeof KINDS)[number] | 'race';

/** A run the person tapped in. */
export interface Run {
  id: string;
  /** Noon when only the day is known. */
  at: number;
  /** Kind, 'none' for a usual run that did not happen, or a word of a newer app, which says nothing about the legs. */
  kind: string;
  /** Much downhill. */
  down?: true;
  /** A race of marathon length or more. */
  far?: true;
  /** The day of the usual run it stands in for, 2026-12-28. */
  usual?: string;
}
export interface Usual {
  kind: string;
  down?: true;
}
interface Race {
  day: string;
  far?: true;
  /** The person was asked whether running matters more until then, and left it. */
  left?: true;
  /** What mattered before the person let running come first for this race. */
  back?: Matters;
}
/** Saved with the settings. */
export interface Running {
  on: boolean;
  /** By weekday, "1" is Monday. */
  week: Record<string, Usual>;
  matters: Matters;
  race: Race | null;
}
export const NOT_RUNNING: Running = { on: false, week: {}, matters: 'both', race: null };

const HOUR = 36e5;
const DAY = 24 * HOUR;
/** Hours after a run. soon: a note before a leg workout. maybe: legs may still be tired. */
interface Hours {
  soon: number;
  maybe: number;
}
const AFTER: Record<Kind, Hours> = {
  easy: { soon: 0, maybe: 0 },
  fast: { soon: 6, maybe: 24 },
  long: { soon: 24, maybe: 48 },
  sprint: { soon: 48, maybe: 72 },
  race: { soon: 48, maybe: 96 },
};
const DOWNHILL: Hours = { soon: 48, maybe: 96 };
const FAR_RACE: Hours = { soon: 96, maybe: 168 };
/** Hours before a hard run in which a leg workout gets a note, by what matters more. */
const BEFORE: Record<Matters, number> = { lifting: 0, both: 24, running: 48 };
const BEFORE_RACE = 168;
const HARD = ['fast', 'long', 'sprint'];
/** Hard leg sets from which a workout counts as one for the legs. */
export const ENOUGH = 2;

export type Marks = Pick<Run, 'kind' | 'down' | 'far'>;
export function hoursAfter({ kind, down, far }: Marks): Hours {
  const base = kind === 'race' && far ? FAR_RACE : Object.hasOwn(AFTER, kind) ? AFTER[kind as Kind] : AFTER.easy;
  return down ? { soon: Math.max(base.soon, DOWNHILL.soon), maybe: Math.max(base.maybe, DOWNHILL.maybe) } : base;
}
/** h: hours from now, negative for a run that is over. */
type Timed = Marks & { h: number };
export type Why = 'after' | 'before' | 'race';
/** The one thing worth saying before a workout with this many hard leg sets, or nothing. */
export function hint<T extends Timed>(sets: number, runs: T[], matters: Matters): { why: Why; run: T } | null {
  if (sets < ENOUGH) return null;
  const next = runs.filter(r => r.h > 0).sort((a, b) => a.h - b.h);
  const race = next.find(r => r.kind === 'race' && r.h < BEFORE_RACE);
  if (race) return { why: 'race', run: race };
  const left = (r: T) => hoursAfter(r).soon + r.h;
  const past = runs.filter(r => r.h <= 0 && left(r) > 0).sort((a, b) => left(b) - left(a))[0];
  if (past) return { why: 'after', run: past };
  const soon = next.find(r => HARD.includes(r.kind) && r.h < BEFORE[matters]);
  return soon ? { why: 'before', run: soon } : null;
}

/** A run of today that may still be ahead, where lifting before it is worth a word: back to back, that order gave more leg strength (Eddens 2017). A run tapped in today is over; one with only a day may not be. Where a hard run counts as well, the note before legs says the opposite, so nothing here. */
export const liftFirst = (runs: Near[], matters: Matters, now: number): Near | null =>
  runs.find(
    r =>
      r.at === noonIn(0, now) &&
      (matters === 'lifting' ? (KINDS as readonly string[]).includes(r.kind) : matters === 'both' && r.kind === 'easy'),
  ) ?? null;

// ---- days, always in the time of the phone

const two = (n: number) => String(n).padStart(2, '0');
export const dayOf = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
export const noonOf = (day: string) => new Date(`${day}T12:00`).getTime();
/** Noon so many days after a moment. */
export const noonIn = (days: number, from: number) => {
  const d = new Date(from);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12).getTime();
};
/** "1" is Monday. */
export const weekdayOf = (at: number) => String(((new Date(at).getDay() + 6) % 7) + 1);
/** Calendar days from now. */
export const daysTo = (at: number, now: number) => Math.round((noonIn(0, at) - noonIn(0, now)) / DAY);

/** A run near today. assumed: from the usual week or the race date, nobody tapped it. */
export interface Near extends Run {
  assumed?: true;
}
/** The longest effect of a run, in days. */
export const REACH = 7;
/** What was tapped, and the usual runs of the days on which nothing else was said. The earliest first. */
export function around(running: Running, runs: Run[], now: number, from = -REACH, to = REACH): Near[] {
  const out: Near[] = [];
  for (let k = from; k <= to; k++) {
    const at = noonIn(k, now);
    const day = dayOf(at);
    const there = runs.filter(r => r.kind !== 'none' && dayOf(r.at) === day);
    out.push(...there);
    // Said otherwise: moved to another day, changed, or dropped.
    if (runs.some(r => r.usual === day)) continue;
    const id = standIn(day);
    const { race } = running;
    if (race?.day === day) {
      if (!there.some(r => r.kind === 'race'))
        out.push({ id, at, kind: 'race', usual: day, assumed: true, ...(race.far ? { far: true } : {}) });
      continue;
    }
    const usual = running.week[weekdayOf(at)];
    // One that was moved here from another day leaves the usual one in place.
    if (usual && !there.some(r => !r.usual)) out.push({ id, at, usual: day, assumed: true, ...usual });
  }
  return out.sort((a, b) => a.at - b.at);
}
/** The same name on every phone, so that two of them never make two runs out of one. */
export const standIn = (day: string) => `run-${day}`;
export const timed = (runs: Near[], now: number) => runs.map(r => ({ ...r, h: (r.at - now) / HOUR }));

/** Until when legs may be tired, and from which run. */
export function tiredFrom(runs: Near[], now: number): { run: Near; until: number } | null {
  const all = runs.filter(r => r.at <= now).map(run => ({ run, until: run.at + hoursAfter(run).maybe * HOUR }));
  const last = all.sort((a, b) => b.until - a.until)[0];
  return last && last.until > now ? last : null;
}

/** Weekdays on which an evening leg workout keeps away from the usual runs. sure: legs are not even maybe tired. */
export function legDays({ week, matters }: Running): { days: string[]; sure: boolean } {
  const all = Array.from({ length: 7 }, (_, k) => {
    const runs = Object.entries(week).flatMap(([wd, u]) =>
      [-14, -7, 0, 7, 14].map(more => ({ ...u, h: (Number(wd) - 1 + more - k) * 24 - 6 })),
    );
    const free = !hint(ENOUGH, runs, matters);
    return { day: String(k + 1), free, sure: free && !runs.some(r => r.h <= 0 && hoursAfter(r).maybe + r.h > 0) };
  });
  const sure = all.some(d => d.sure);
  return { days: all.filter(d => (sure ? d.sure : d.free)).map(d => d.day), sure };
}

/** Days before a race from which the app asks whether running matters more. Our own choice, after the length of common plans. */
const ASK_DAYS = { far: 84, near: 42 };
/** What to ask about the race: whether running comes first from now on, or whether what mattered before comes back. Only the person changes it. */
export function raceAsks({ race, matters }: Running, now: number): 'first' | 'over' | null {
  if (!race) return null;
  const days = daysTo(noonOf(race.day), now);
  if (days < 0) return race.back && matters === 'running' ? 'over' : null;
  return matters !== 'running' && !race.left && days > 0 && days <= (race.far ? ASK_DAYS.far : ASK_DAYS.near) ? 'first' : null;
}

// ---- reading what was saved

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const soundRun = (b: Record<string, unknown> | null | undefined): boolean =>
  !!b &&
  typeof b.id === 'string' &&
  Number.isFinite(b.at) &&
  (b.at as number) >= 0 &&
  (b.at as number) < 8e15 &&
  typeof b.kind === 'string';
const soundDay = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(noonOf(v)) && dayOf(noonOf(v)) === v;
/** Without what cannot be right. Words of a newer app stay. */
export function readRunning(v: unknown): Running {
  if (!object(v)) return NOT_RUNNING;
  const { week, matters, race } = v;
  const days = object(week) ? Object.entries(week) : [];
  return {
    ...v,
    on: v.on === true,
    week: Object.fromEntries(
      days.filter(([k, u]) => /^[1-7]$/.test(k) && object(u) && typeof u.kind === 'string'),
    ) as Running['week'],
    matters: MATTERS.includes(matters as Matters) ? (matters as Matters) : 'both',
    race: object(race) && soundDay(race.day) ? (race as unknown as Race) : null,
  };
}
