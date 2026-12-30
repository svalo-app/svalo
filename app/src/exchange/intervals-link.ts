// The connection of this one phone to intervals.icu. The token is a record of the kind "account": never synced, never in a file, a copy or Google's backup.
// Nothing is sent without a tap. Every address that can be asked is in ASKED.
import { HOME, INTERVALS } from '../config';
import { openToSignIn, requestOutside } from '../data/phone';
import { book, redraw, S, settle } from '../shared/store';
import { me, onGone, undecided } from '../sync/account';
import { serverNow } from '../sync/address';
import { ApiError, turn } from '../sync/api';
import type { Workout } from '../workout/types';
import {
  type Activity,
  type Back,
  backIn,
  countSets,
  FIELDS,
  type Fitting,
  fitting,
  local,
  newActivity,
  newTry,
  printOf,
  readActivity,
  readToken,
  type Strength,
  signInAddress,
  strengthOf,
  THERE,
  TRY_LASTS,
  type Try,
} from './intervals';

/** Where the sets of a workout are. */
export interface Sent {
  /** The activity there. */
  id: string;
  name: string;
  start: number;
  sets: number;
  print: string;
}
interface Link {
  token: string;
  athlete: string;
  name: string;
  /** Workouts from here on are asked about by themselves. */
  since: number;
  /** By the id of our workout. */
  sent: Record<string, Sent>;
  /** "Not this one". It can still be sent from the history. */
  no: string[];
  /** intervals.icu refused the token. */
  out?: true;
}
const [LINK, TRY, OWED] = ['intervals', 'intervals-try', 'intervals-owed'];
const DAY = 864e5;

/** Whether this app is registered there at all. Without that nobody hears of it. */
export const offered = () => !!INTERVALS;
/** Who may connect: it comes with an account on the official Svalo, and everybody there has it until there is a subscription. The sets still go straight from the phone. */
export const mayConnect = (): 'yes' | 'sign_in' | 'elsewhere' => (serverNow() !== HOME ? 'elsewhere' : me() ? 'yes' : 'sign_in');
export const link = () => book.get('account', LINK) as Link | null;
/** Ready to send. Not while it is open whose data this is. */
export const connected = () => {
  const l = offered() && !undecided() ? link() : null;
  return l && !l.out ? l : null;
};
function note(change: Partial<Link>) {
  const l = link();
  if (l) book.put('account', LINK, { ...l, ...change });
  redraw();
}

// ---- requests

const LIST = '/api/v1/athlete/0/activities';
const ONE = '/api/v1/activity/';
/** Nothing else is ever asked, and nothing is ever deleted there. */
const ASKED = [
  /^POST \/api\/oauth\/token$/,
  /^DELETE \/api\/v1\/disconnect-app$/,
  /^GET \/api\/v1\/athlete\/0\/activities\?[\w=&%.,-]+$/,
  /^POST \/api\/v1\/athlete\/0\/activities\/manual\/bulk$/,
  /^(GET|PUT) \/api\/v1\/activity\/[\w-]{1,64}$/,
];
/** Until then nothing is asked, because intervals.icu said to wait. */
let waitUntil = 0;
const MINUTE = 6e4;
type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
async function ask(method: Method, path: string, o: { token?: string; form?: object; json?: object }): Promise<unknown> {
  if (!ASKED.some(r => r.test(`${method} ${path}`))) throw new Error('not an agreed address');
  if (Date.now() < waitUntil) throw new ApiError('intervals_busy');
  const type = o.form ? 'application/x-www-form-urlencoded' : 'application/json';
  let r: Awaited<ReturnType<typeof requestOutside>>;
  try {
    r = await requestOutside({
      url: `${THERE}${path}`,
      method,
      headers: {
        accept: 'application/json',
        ...(o.form || o.json ? { 'content-type': type } : {}),
        ...(o.token ? { authorization: `Bearer ${o.token}` } : {}),
      },
      ...(o.form || o.json ? { data: o.form ?? o.json } : {}),
    });
  } catch {
    throw new ApiError('intervals_down');
  }
  if (r.status === 429) {
    const s = Number(r.header('retry-after'));
    waitUntil = Date.now() + (s > 0 ? Math.min(s * 1000, DAY) : MINUTE);
    throw new ApiError('intervals_busy');
  }
  // Not allowed even to read the list: the connection was ended there.
  if (r.status === 401 || (r.status === 403 && path.startsWith(`${LIST}?`))) throw new ApiError('intervals_out');
  if (r.status === 404) throw new ApiError('intervals_gone');
  if (r.status >= 400 && r.status < 500) throw new ApiError('intervals_refused');
  // Also an answer that leads somewhere else: it is never followed.
  if (r.status < 200 || r.status >= 300) throw new ApiError('intervals_down');
  return r.data;
}
/** With the token of the connection. An answer that comes after the connection changed is thrown away. */
async function mine(method: Method, path: string, json?: object): Promise<unknown> {
  const token = connected()?.token;
  if (!token) throw new ApiError('intervals_out');
  try {
    const answer = await ask(method, path, { token, ...(json ? { json } : {}) });
    if (connected()?.token !== token) throw new ApiError('cancelled');
    return answer;
  } catch (e) {
    if (e instanceof ApiError && e.code === 'intervals_out' && link()?.token === token) note({ out: true });
    throw e;
  }
}

// ---- connecting

/** Opens their sign-in in the browser. */
export async function connect() {
  if (mayConnect() !== 'yes') throw new ApiError('intervals_refused');
  const t = newTry(Date.now());
  book.put('account', TRY, t);
  const url = await signInAddress(INTERVALS, HOME, t);
  // The app may be closed while the browser is open.
  await settle();
  await openToSignIn(url, `${HOME}/intervals`, redraw);
}
/** Whether an address the app was opened with is the way back from there. done: what became of it. */
export function comesBack(url: string, done: (after: Promise<boolean>) => void): boolean {
  if (!offered()) return false;
  const b = backIn(url, HOME);
  if (b) done(finish(b));
  return !!b;
}
/** False: nobody here asked for it. Any app and any page can open such an address, so it neither says anything nor ends a sign-in that waits. */
async function finish(b: Back): Promise<boolean> {
  const t = book.get('account', TRY) as Try | null;
  if (!t || !b.state || b.state !== t.state) return false;
  book.put('account', TRY, null);
  await settle();
  const age = Date.now() - t.at;
  if (age < 0 || age > TRY_LASTS || undecided() || mayConnect() !== 'yes') throw new ApiError('intervals_late');
  if (!b.code) throw new ApiError('intervals_no');
  const who = turn();
  const got = readToken(
    await ask('POST', '/api/oauth/token', {
      form: { grant_type: 'authorization_code', client_id: INTERVALS, code: b.code, code_verifier: t.verifier },
    }).catch(e => {
      throw e instanceof ApiError && ['intervals_refused', 'intervals_out', 'intervals_gone'].includes(e.code)
        ? new ApiError('intervals_late')
        : e;
    }),
  );
  if (!got) throw new ApiError('intervals_refused');
  if (!got.right || who !== turn()) {
    owe(got.token);
    throw new ApiError(got.right ? 'cancelled' : 'intervals_right');
  }
  const old = link();
  const same = old && old.athlete === got.athlete ? old : null;
  // The same person there: their new token has replaced the old one. Somebody else's has to be ended.
  if (old && !same) owe(old.token);
  const { token, athlete, name } = got;
  book.put('account', LINK, {
    since: Date.now() - DAY,
    sent: {},
    no: [],
    ...(same ? { since: same.since, sent: same.sent, no: same.no } : {}),
    token,
    athlete,
    name,
  } satisfies Link);
  found.clear();
  redraw();
  return true;
}
const owed = () => (book.get('account', OWED) as { tokens: string[] } | null)?.tokens ?? [];
function owe(token: string) {
  book.put('account', OWED, { tokens: [...owed(), token] });
  void finishOwed();
}
/** Ends the tokens that intervals.icu has not heard about yet. */
async function finishOwed() {
  for (const token of owed()) {
    try {
      await ask('DELETE', '/api/v1/disconnect-app', { token });
    } catch (e) {
      // It knows the token no more: done as well.
      if (!(e instanceof ApiError) || !['intervals_out', 'intervals_refused', 'intervals_gone'].includes(e.code)) return;
    }
    const left = owed().filter(o => o !== token);
    book.put('account', OWED, left.length ? { tokens: left } : null);
  }
}
/** Ends the connection. What was sent stays there. */
export function disconnect() {
  const l = link();
  book.put('account', TRY, null);
  book.put('account', LINK, null);
  found.clear();
  if (l) owe(l.token);
  redraw();
}
// Signed out, or somebody else is here now.
onGone(disconnect);

// ---- finding the activity

/** What was found for a workout, as long as the app is open. */
export interface Found extends Fitting {
  at: number;
}
const found = new Map<string, Found>();
export const foundFor = (w: Workout) => found.get(w.id);
export const sentOf = (w: Workout): Sent | undefined => connected()?.sent[w.id];
export const declined = (w: Workout) => !!connected()?.no.includes(w.id);
export const sendable = (w: Workout) => !w.sample && !!w.end && strengthOf(w).exercises.length > 0;
/** The sets were corrected since. */
export const changedSince = (w: Workout) => {
  const s = sentOf(w);
  return !!s && s.print !== printOf(strengthOf(w));
};
/** The watch had a day to bring its activity. */
export const late = (w: Workout) => Date.now() - (w.end ?? w.start) > DAY;

export async function look(w: Workout): Promise<void> {
  // A day more on each side, because their days are those of the athlete's own time zone.
  const q = `oldest=${local(w.start - DAY).slice(0, 10)}&newest=${local((w.end ?? w.start) + DAY).slice(0, 10)}&fields=${FIELDS}`;
  const answer = await mine('GET', `${LIST}?${q}`);
  if (!Array.isArray(answer)) throw new ApiError('intervals_down');
  const all = answer.map(readActivity).filter(a => a !== null);
  const taken = new Set(Object.entries(link()?.sent ?? {}).flatMap(([id, s]) => (id === w.id ? [] : [s.id])));
  found.set(w.id, { ...fitting(w, all, taken), at: Date.now() });
  redraw();
}
/** The last workout nobody has decided about. Older than a week it is left alone. */
export function waiting(): Workout | undefined {
  const l = connected();
  if (!l) return;
  const last = S.mine.reduce<Workout | undefined>((a, w) => (w.end && !w.sample && (!a || w.start > a.start) ? w : a), undefined);
  if (!last || last.start < Math.max(l.since, Date.now() - 7 * DAY) || l.sent[last.id] || l.no.includes(last.id)) return;
  return sendable(last) ? last : undefined;
}
/** What the screen offers right after connecting: the last workouts of two weeks nobody has decided about, also from before. */
const LAST = 5;
export const recent = (): Workout[] => {
  const l = connected();
  return l
    ? S.mine
        .filter(w => w.start > Date.now() - 14 * DAY && !l.sent[w.id] && !l.no.includes(w.id) && sendable(w))
        .sort((a, b) => b.start - a.start)
        .slice(0, LAST)
    : [];
};
/** The newest that surely fits an activity, else one that may, else one that came through Strava, to say why it can't. */
export const best = (all = recent()): Workout | undefined =>
  all.find(w => foundFor(w)?.sure.length) ?? all.find(w => foundFor(w)?.maybe.length) ?? all.find(w => foundFor(w)?.strava);
/** Looks for one after the other until one surely fits. It only reads. */
export async function lookBack(): Promise<void> {
  for (const w of recent()) {
    if (!foundFor(w)?.sure.length) await look(w);
    if (foundFor(w)?.sure.length) return;
  }
}
const AGAIN = 5 * MINUTE;
/** When the app is opened. Without a connection it stays quiet. */
export async function lookQuietly() {
  if (!offered()) return;
  await finishOwed();
  const w = S.live ? undefined : waiting();
  if (!w || Date.now() - (found.get(w.id)?.at ?? 0) < AGAIN) return;
  await look(w).catch(e => {
    if (!(e instanceof ApiError)) throw e;
  });
}

// ---- sending

/** The sets there were written by something else, or changed there. */
export const strange = (a: Activity, s: Sent | undefined) =>
  a.sets > 0 && a.by !== INTERVALS && !(s && s.id === a.id && s.print === a.print);
/** Deleted there: the workout can be sent again, to another one. */
function forgetActivity(id: string) {
  found.clear();
  note({ sent: Object.fromEntries(Object.entries(link()?.sent ?? {}).filter(([, s]) => s.id !== id)) });
}
async function read(id: string): Promise<Activity> {
  const a = readActivity(
    await mine('GET', `${ONE}${id}`).catch(e => {
      if (e instanceof ApiError && e.code === 'intervals_gone') forgetActivity(id);
      throw e;
    }),
  );
  if (!a || a.locked) throw new ApiError('intervals_refused');
  return a;
}
/** Whether the answer holds what was sent; if it says nothing about it, the activity is asked once more. */
async function arrived(answer: unknown, id: string, strength: Strength) {
  const n = countSets(strength);
  const there = countSets((answer as { strength?: unknown } | null)?.strength);
  if (there !== n && (await read(id)).sets !== n) throw new ApiError('intervals_lost');
}
function remember(w: Workout, a: Pick<Activity, 'id' | 'name' | 'start'>, strength: Strength) {
  const l = link()!;
  const s: Sent = { id: a.id, name: a.name, start: a.start, sets: countSets(strength), print: printOf(strength) };
  note({ sent: { ...l.sent, [w.id]: s }, no: l.no.filter(id => id !== w.id) });
}
/** Puts the sets into an activity. False: there are sets of another program, which only over replaces. */
export async function send(w: Workout, to: Pick<Activity, 'id'>, over = false): Promise<boolean> {
  const now = await read(to.id);
  if (!over && strange(now, sentOf(w))) {
    // What was found is out of date: shown with the sets that are there now.
    const f = found.get(w.id);
    const fresh = (l: Activity[]) => l.map(a => (a.id === now.id ? now : a));
    if (f) found.set(w.id, { ...f, sure: fresh(f.sure), maybe: fresh(f.maybe) });
    redraw();
    return false;
  }
  const strength = strengthOf(w);
  await arrived(await mine('PUT', `${ONE}${now.id}`, { strength }), now.id, strength);
  remember(w, now, strength);
  return true;
}
/** Makes an activity for a workout without a watch. Sent twice it stays one, by its external_id. */
export async function sendNew(w: Workout) {
  const body = newActivity(w);
  const answer = await mine('POST', `${LIST}/manual/bulk`, [body]);
  const made = readActivity(Array.isArray(answer) ? answer[0] : null);
  if (!made) throw new ApiError('intervals_lost');
  const at = { ...made, name: made.name || w.name };
  if (made.sets !== countSets(body.strength)) {
    // Remembered as empty first: whatever happens next, it is not made a second time.
    remember(w, at, { exercises: [] });
    await arrived(await mine('PUT', `${ONE}${made.id}`, { strength: body.strength }), made.id, body.strength);
  }
  remember(w, at, body.strength);
}
const forgetSent = (w: Workout) => {
  const { [w.id]: _, ...sent } = link()?.sent ?? {};
  note({ sent });
};
/** Empties the sets there. False: those of another program took their place, and stay. The activity itself is never deleted. */
export async function takeBack(w: Workout): Promise<boolean> {
  const s = sentOf(w);
  if (!s) return true;
  const now = await read(s.id);
  const theirs = strange(now, s);
  if (now.sets && !theirs) await mine('PUT', `${ONE}${s.id}`, { strength: { exercises: [] } });
  forgetSent(w);
  decline(w);
  return !theirs;
}
export const decline = (w: Workout) => {
  const l = link();
  if (l && !l.no.includes(w.id)) note({ no: [...l.no, w.id] });
};
export const undecline = (w: Workout) => note({ no: (link()?.no ?? []).filter(id => id !== w.id) });
