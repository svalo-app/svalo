// The sets of somebody who trained along, as a link or a code for their own Svalo: https://<server>/t#w1<text><check>, packed like a template.
// The text: name | id | start | minutes | gym, a line for each band, then a line for each exercise: exercise with version | superset | sets.
// A set is <kg>x<reps>, then @<bar> when it changes, r<reps left>, d for a drop set, v for a negative, b<which band>, *<how often in a row>.

import { exercise } from '../exercises/exercises';
import { joinedId } from '../exercises/versions';
import { address, cut, ID, known, LONGEST, line, numbers, READ, type Refused, unwrap, wrap } from '../library/link';
import { S } from '../shared/store';
import { newId, tidy } from '../workout/plan';
import type { Item, Workout, WorkSet } from '../workout/types';

const FORMAT = 'w1';
const MOST = { exercises: 40, sets: 300, name: 80, bands: 20, band: 60, reps: 3600, kg: 1000, minutes: 1440 } as const;
const MINUTE = 6e4;
/** Nobody trained with Svalo before 2020. */
const FIRST = Date.UTC(2020, 0, 1);

export interface Handed {
  workout: Workout;
  /** Exercises this version of the app does not know. They are left out. */
  unknown: number;
  /** Exercises that come as the usual version, because theirs is not known. */
  usual: string[];
}
export const isHanded = (code: string) => /^w\d/.test(code);

const round = (n: number) => String(Math.round(n * 100) / 100);
function text(w: Workout): string {
  const bands: NonNullable<WorkSet['band']>[] = [];
  const bandAt = (b: NonNullable<WorkSet['band']>) => {
    const k = bands.findIndex(o => o.id === b.id);
    return k < 0 ? bands.push(b) - 1 : k;
  };
  const letters = new Map<string, string>();
  const items = w.items.map(i => {
    if (i.ss && !letters.has(i.ss)) letters.set(i.ss, String.fromCharCode(97 + letters.size));
    let bar: number | undefined;
    const runs: { text: string; n: number }[] = [];
    for (const s of i.sets.filter(q => q.done)) {
      const one = [
        `${s.kg == null ? '' : round(s.kg)}x${s.n}`,
        s.bar != null && s.bar !== bar ? `@${round(s.bar)}` : '',
        s.rir == null ? '' : `r${s.rir}`,
        s.drop ? 'd' : '',
        s.down ? 'v' : '',
        s.band ? `b${bandAt(s.band)}` : '',
      ].join('');
      bar = s.bar;
      const last = runs.at(-1);
      if (last?.text === one) last.n++;
      else runs.push({ text: one, n: 1 });
    }
    // One that this person made is not known anywhere else. It is counted as left out there, and its id stays here.
    const ex = exercise(i.ex).own ? 'own' : joinedId(i.ex);
    return `${ex}|${i.ss ? letters.get(i.ss)! : ''}|${runs.map(r => r.text + (r.n > 1 ? `*${r.n}` : '')).join(';')}`;
  });
  // A private gym is nobody else's business.
  const gym = S.gyms.some(g => g.id === w.gym && !g.private) ? w.gym! : '';
  // One that was left open overnight is longer than a day. Its sets are what the friend wants.
  const minutes = Math.min(MOST.minutes, Math.max(1, Math.round(((w.end ?? w.start) - w.start) / MINUTE)));
  return [
    [cut(w.name, MOST.name), w.id, Math.floor(w.start / MINUTE).toString(36), minutes, gym].join('|'),
    ...bands.map(b => `=${cut(b.name, MOST.band)}|${b.kg == null ? '' : round(b.kg)}`),
    ...items,
  ].join('\n');
}
/** The link, or null when it does not fit into one. */
export function handLink(w: Workout): string | null {
  const code = wrap(FORMAT, text(w));
  const link = address(code);
  return !link || link.length > LONGEST || typeof readHanded(code) === 'string' ? null : link;
}

const SET =
  /^(\d{1,4}(?:\.\d{1,2})?)?x(\d{1,4})(?:@(\d{1,3}(?:\.\d{1,2})?))?(?:r([0-5]))?(d)?(v)?(?:b(\d{1,2}))?(?:\*([1-9]\d?))?$/;
function setsOf(all: string, bands: NonNullable<WorkSet['band']>[]): WorkSet[] | null {
  const out: WorkSet[] = [];
  let bar: number | undefined;
  for (const one of all.split(';')) {
    const m = SET.exec(one);
    if (!m) return null;
    const [, kg, reps, at, rir, drop, down, band, times] = m;
    const n = Number(reps);
    if (at != null) bar = Number(at);
    if (n < 1 || n > MOST.reps || Number(kg ?? 0) > MOST.kg || (band != null && !bands[Number(band)])) return null;
    for (let k = 0; k < Number(times ?? 1); k++)
      out.push({
        kg: kg == null ? null : Number(kg),
        n,
        ...(bar == null ? {} : { bar }),
        ...(rir == null ? {} : { rir: Number(rir) }),
        ...(drop ? { drop: true } : {}),
        ...(down ? { down: true as const } : {}),
        ...(band == null ? {} : { band: bands[Number(band)]! }),
      });
  }
  return out;
}
/** Reads what a stranger may have written. One wrong value refuses all of it, and nothing here is kept. */
export function readHanded(code: string): Handed | Refused {
  if (!isHanded(code)) return 'none';
  if (!code.startsWith(FORMAT)) return 'newer';
  if (code.length > READ) return 'wrong';
  const text = unwrap(FORMAT, code);
  if (text == null) return 'broken';
  const [head = '', ...rows] = text.split('\n');
  const [title = '', id = '', from = '', long = '', gym = '', ...rest] = head.split('|');
  const name = line(title);
  const start = /^[a-z0-9]{1,8}$/.test(from) ? Number.parseInt(from, 36) * MINUTE : 0;
  const minutes = numbers(long, 1, MOST.minutes, true);
  if (rest.length || [...name].length > MOST.name || !/^[a-z0-9]{8,40}$/.test(id) || !/^[a-z0-9-]{0,60}$/.test(gym))
    return 'wrong';
  if (!minutes || minutes[0] !== minutes[1] || start < FIRST || start > Date.now() + 864e5) return 'wrong';
  const bands: NonNullable<WorkSet['band']>[] = [];
  while (rows[0]?.startsWith('=')) {
    const [word = '', kg = '', ...more] = rows.shift()!.slice(1).split('|');
    const n = kg ? numbers(kg, 0, MOST.kg, false) : null;
    if (more.length || !line(word) || [...word].length > MOST.band || (kg && !n) || bands.length === MOST.bands) return 'wrong';
    bands.push({ id: `${id}-${bands.length}`, name: line(word), ...(n ? { kg: n[0] } : {}) });
  }
  if (!rows.length || rows.length > MOST.exercises) return 'wrong';
  const items: Item[] = [];
  const usual: string[] = [];
  const groups = new Map<string, string>();
  let unknown = 0;
  let count = 0;
  for (const row of rows) {
    const [ex = '', ss = '', all = '', ...more] = row.split('|');
    const sets = setsOf(all, bands);
    if (more.length || !sets?.length || !ID.test(ex) || !/^[a-z]?$/.test(ss) || (count += sets.length) > MOST.sets)
      return 'wrong';
    const e = known(ex);
    if (!e) {
      unknown++;
      continue;
    }
    if (e.usual) usual.push(e.ex);
    if (ss && !groups.has(ss)) groups.set(ss, newId());
    items.push({ id: newId(), ex: e.ex, sets, ...(ss ? { ss: groups.get(ss)! } : {}) });
  }
  tidy(items);
  // Only the order of the sets is known, so they are spread over the time.
  const end = start + minutes[0] * MINUTE;
  const all = items.flatMap(i => i.sets);
  for (const [k, s] of all.entries()) s.done = Math.round(start + ((k + 1) / all.length) * (end - start));
  return { workout: { id, name, start, end, ...(gym ? { gym } : {}), items }, unknown, usual };
}
/** What was done, without the times and ids that differ after every reading. */
const facts = (w: Workout) => JSON.stringify(w.items.map(i => [i.ex, i.sets.map(({ done: _, band, ...s }) => [s, band?.name])]));
export const sameSets = (a: Workout, b: Workout) => facts(a) === facts(b);
/** A workout of the person's own from about the same time, which may be the same training. */
export const overlapping = (w: Workout) => S.mine.find(o => o.id !== w.id && o.start < w.end! && (o.end ?? o.start) > w.start);
