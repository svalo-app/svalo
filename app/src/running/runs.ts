// Runs in the state of the app: what is near today, and what the buttons change.
import { t } from '../i18n/i18n';
import { type Draft, logged, S, say, update } from '../shared/store';
import { newId } from '../workout/plan';
import { legSets } from './legs';
import {
  around,
  dayOf,
  daysTo,
  hint,
  hoursAfter,
  liftFirst,
  type Matters,
  type Near,
  noonOf,
  type Run,
  type Running,
  standIn,
  timed,
  tiredFrom,
  type Usual,
  type Why,
} from './rule';

const NOTHING: Near[] = [];
export const isRunning = () => S.settings.running.on;
export const near = (now = Date.now(), from?: number, to?: number) =>
  isRunning() ? around(S.settings.running, S.runs, now, from, to) : NOTHING;
export const tiredNow = (now = Date.now()) => tiredFrom(near(now), now);
/** The run of today that lifting could still come before. Nothing once something was lifted today. */
export const runLater = (now = Date.now()) =>
  S.live || logged().some(w => daysTo(w.start, now) === 0) ? null : liftFirst(near(now), S.settings.running.matters, now);
/** Whether a run had just been in the legs at some moment. */
export const tiredThen = (at: number) => near(at, -4, 0).some(r => r.at <= at && r.at + hoursAfter(r).soon * 36e5 > at);

export const setRunning = (f: (r: Running) => void) => update(s => f(s.settings.running));
export function setUsual(day: string, usual: Usual | null) {
  setRunning(r => {
    const { [day]: _, ...rest } = r.week;
    r.week = usual ? { ...rest, [day]: usual } : rest;
  });
}
/** Chosen by hand: then nothing comes back by itself after a race. */
export const setMatters = (m: Matters) =>
  setRunning(r => {
    r.matters = m;
    if (r.race) delete r.race.back;
  });

/** Without the mark that says nobody tapped it. */
const plain = ({ assumed: _, ...r }: Near): Run => r;
const putRun = (r: Run) =>
  update(s => {
    s.runs = s.runs.some(o => o.id === r.id) ? s.runs.map(o => (o.id === r.id ? r : o)) : [...s.runs, r];
  });
/** Takes back one change to a run. */
const undoRun = (id: string, old: Run | undefined) => () => {
  update(s => {
    s.runs = [...s.runs.filter(o => o.id !== id), ...(old ? [old] : [])];
  });
};
/** Today it was just now, on another day only the day is known. */
const momentOf = (day: string, now = Date.now()) => (day === dayOf(now) ? now : noonOf(day));
/** On a day with a usual run it takes its place, otherwise it is one more. */
export function addRun(day: string, what: Pick<Run, 'kind' | 'down' | 'far'>): Run {
  const usual = near(noonOf(day), 0, 0).find(r => r.assumed);
  const r: Run = { ...(usual ? { id: usual.id, usual: day } : { id: `run-${newId()}` }), at: momentOf(day), ...what };
  putRun(r);
  return r;
}
export const changeRun = (r: Near, change: Partial<Pick<Run, 'kind' | 'at'>> & { down?: boolean; far?: boolean }) => {
  const { down = !!r.down, far = !!r.far, ...rest } = change;
  const { down: _, far: __, ...kept } = plain(r);
  const next = { ...kept, ...rest };
  putRun({ ...next, ...(down ? { down: true } : {}), ...(far && next.kind === 'race' ? { far: true } : {}) });
};
export const moveRun = (r: Near, day: string) => changeRun(r, { at: momentOf(day) });
/** One of the usual ones is remembered as not run, or it would be assumed again. */
export function dropRun(r: Near) {
  const old = S.runs.find(o => o.id === r.id);
  if (r.usual) putRun({ id: r.id, at: noonOf(r.usual), kind: 'none', usual: r.usual });
  else
    update(s => {
      s.runs = s.runs.filter(o => o.id !== r.id);
    });
  say(t(r.at > Date.now() ? 'running.dropped' : 'running.not_run'), undoRun(r.id, old));
}

export const setRace = (day: string | null, far: boolean) =>
  setRunning(r => {
    if (!day) {
      r.race = null;
      return;
    }
    // Another day is another question; what mattered before stays known.
    const { left, back } = r.race ?? {};
    const same = r.race?.day === day;
    r.race = { day, ...(far ? { far: true } : {}), ...(left && same ? { left } : {}), ...(back ? { back } : {}) };
  });
/** Running comes first until the race, and what mattered before is remembered. */
export const raceFirst = (yes: boolean) =>
  setRunning(r => {
    if (!r.race) return;
    if (!yes) r.race = { ...r.race, left: true };
    else {
      r.race = { ...r.race, back: r.matters };
      r.matters = 'running';
    }
  });
/** After the race. The race itself stays as a run for as long as the legs feel it. */
export function raceOver(goBack: boolean) {
  update(s => {
    const r = s.settings.running;
    if (!r.race) return;
    const { day, far, back } = r.race;
    if (!s.runs.some(o => o.usual === day))
      s.runs = [...s.runs, { id: standIn(day), at: noonOf(day), kind: 'race', usual: day, ...(far ? { far: true } : {}) }];
    if (goBack && back) r.matters = back;
    r.race = null;
  });
}

/** The workout that waits while the note about a run is open. Never saved: closing the app forgets it. */
export interface Asked {
  draft: Draft;
  why: Why;
  run: Near;
}
export let asked: Asked | null = null;
/** True when there is something to say before this workout starts. */
export function askAboutLegs(d: Draft): boolean {
  asked = null;
  if (!isRunning() || !d.items.length) return false;
  const now = Date.now();
  const { matters } = S.settings.running;
  const h = hint(legSets(d.items), timed(near(now), now), matters);
  if (!h) return false;
  const run = near(now).find(r => r.id === h.run.id)!;
  asked = { draft: d, why: h.why, run };
  return true;
}
