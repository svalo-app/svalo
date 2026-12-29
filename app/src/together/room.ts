// The room where phones in sync meet: opens it, sends this phone's registers and waits for those of the others.
// The training itself never waits for any of this. Without a connection every phone goes on, and the lists are joined later.
import { SHELL } from '../config';
import type { Live } from '../data/state';
import { t } from '../i18n/i18n';
import { routes, tab } from '../shared/nav';
import { random } from '../shared/secret';
import { book, gymNow, lastTime, onEdit, redraw, S, type State, say, update } from '../shared/store';
import { signedIn } from '../sync/account';
import { hereHost, hostOf } from '../sync/address';
import { ApiError, call } from '../sync/api';
import { keepUnheard, make, ticked } from '../workout/actions';
import { newId, nextSet, pending } from '../workout/plan';
import { platesHere } from '../workout/plates';
import type { Item } from '../workout/types';
import { watchScreens } from './pin';
import {
  adopt,
  apply,
  awayIn,
  exercisesOf,
  type Hooks,
  kitHere,
  merge,
  nameIn,
  note,
  peopleIn,
  phoneIn,
  readText,
  restate,
  showMade,
  textOf,
  titleIn,
} from './registers';
import { canSeal, KEY, ROOM, type Seal, sealFor } from './seal';
import { deskId, everybody, keepsHere, MOST, OWNER, passOn, placeOf } from './turns';
import type { Link, Reg } from './types';

/** on: the others see every tap. waiting: no connection, this phone goes on alone. gone: the room was ended. over: its time is up. */
type Status = 'on' | 'waiting' | 'gone' | 'over';
export let status: Status = 'waiting';
/** Somebody has a newer Svalo, whose messages this one cannot read. */
export let newer = false;
const show = (now: Status) => {
  if (now === status) return;
  status = now;
  redraw();
};

// ---- the code

export interface RoomCode {
  host: string;
  room: string;
  key: string;
}
const CODE = new RegExp(`^r1([\\w-]{${ROOM}})([\\w-]{${KEY}})$`);
export const isRoom = (code: string) => /^r\d/.test(code);
/** The room in a code. text: the whole link, which names the server. */
export function readRoom(code: string, text: string): RoomCode | 'newer' | 'wrong' {
  if (!code.startsWith('r1')) return 'newer';
  const m = CODE.exec(code);
  const address = /(https?:\/\/[^\s#]+?)\/t\/?#/.exec(text)?.[1];
  const host = address ? hostOf(address) : hereHost();
  return m && host ? { host, room: m[1]!, key: m[2]! } : 'wrong';
}
export const roomLink = (c: RoomCode) => `${c.host}/t#r1${c.room}${c.key}`;
/** A website may only talk to its own server; the Android app to any. */
export const reaches = (c: RoomCode) => SHELL || c.host === location.origin;

// ---- the server

/** The answer to a waiting request comes after this many seconds at the latest. */
const WAIT = 25;
const PATIENCE = 35_000;
/** Eight messages at their longest, and some room for the rest. */
const MOST_ANSWER = 600_000;
export type Why = 'gone' | 'offline' | 'full';
class RoomError extends Error {
  constructor(readonly why: Why) {
    super(why);
  }
}
interface Answer {
  born?: unknown;
  v?: unknown;
  phones?: unknown;
}
/** Never the usual way to the server: the address came from a scanned code, so nothing of the person's own sign-in goes there. */
async function ask(
  c: RoomCode,
  pass: string,
  method: 'GET' | 'PUT',
  path: string,
  body?: object,
  stop?: AbortSignal,
): Promise<Answer> {
  const time = new AbortController();
  const end = () => time.abort();
  const clock = setTimeout(end, PATIENCE);
  stop?.addEventListener('abort', end);
  if (stop?.aborted) end();
  try {
    const r = await fetch(`${c.host}/api/rooms/${c.room}/phones${path}`, {
      method,
      headers: {
        authorization: `Bearer ${pass}`,
        ...(body ? { 'content-type': 'application/json', 'x-svalo': '1' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: time.signal,
    });
    if (r.status === 404) throw new RoomError('gone');
    if (r.status === 422) throw new RoomError('full');
    if (!r.ok) throw new RoomError('offline');
    const got = JSON.parse(await limited(r)) as unknown;
    if (!got || typeof got !== 'object') throw new RoomError('offline');
    return got as Answer;
  } catch (e) {
    throw e instanceof RoomError ? e : new RoomError('offline');
  } finally {
    clearTimeout(clock);
    stop?.removeEventListener('abort', end);
  }
}
/** A strange server can send without end. */
async function limited(r: Response): Promise<string> {
  const from = r.body?.getReader();
  if (!from) throw new RoomError('offline');
  const text = new TextDecoder();
  let out = '';
  for (;;) {
    const { done, value } = await from.read();
    if (done) return out + text.decode();
    out += text.decode(value, { stream: true });
    if (out.length > MOST_ANSWER) {
      void from.cancel();
      throw new RoomError('offline');
    }
  }
}
interface Slot {
  id: string;
  v: number;
  data?: string;
}
const slotsOf = (a: Answer): Slot[] =>
  (Array.isArray(a.phones) ? a.phones.slice(0, 8) : []).filter(
    (p): p is Slot =>
      !!p &&
      typeof p === 'object' &&
      /^[\w-]{16}$/.test(String(p.id)) &&
      Number.isSafeInteger(p.v) &&
      (p.data === undefined || typeof p.data === 'string'),
  );
/** What the other phones say, opened and checked. */
async function opened(seal: Seal, slots: Slot[], but = ''): Promise<Map<string, Map<string, Reg>>> {
  const out = new Map<string, Map<string, Reg>>();
  for (const { id, data } of slots) {
    if (!data || id === but) continue;
    const text = await seal.open(id, data);
    const got = text == null ? null : readText(text);
    if (got === 'newer') newer = true;
    else if (got) out.set(id, got);
  }
  return out;
}

// ---- in sync

const hooks: Hooks = {
  fill(i: Item) {
    if (!lastTime(i.ex)) return;
    const mine = make(i.ex, Math.max(1, i.sets.filter(q => !q.drop).length)).sets;
    const like = mine.filter(q => !q.drop);
    let k = 0;
    for (const q of i.sets) {
      const from = q.drop ? undefined : (like[k++] ?? like.at(-1));
      if (!from) continue;
      for (const f of ['bar', 'down', 'band'] as const) delete q[f];
      Object.assign(q, from);
    }
  },
  ticked: (p, i, at) => ticked(S, p, i, at),
};
interface Running {
  link: Link;
  live: Live;
  stop: AbortController;
  /** Wakes a pause early. */
  wake: () => void;
  /** Something here is not at the server yet. */
  news: boolean;
  sending: boolean;
  /** Where this phone stands at the server. */
  seen: number;
  born: string;
}
const running = (link: Link, live: Live): Running => ({
  link,
  live,
  stop: new AbortController(),
  wake: () => {},
  news: true,
  sending: false,
  seen: 0,
  born: '',
});
let run: Running | null = null;
const linkNow = () => S.live?.together?.link;
const sleep = (r: Running, ms: number) =>
  new Promise<void>(done => {
    const end = () => {
      clearTimeout(clock);
      done();
    };
    const clock = setTimeout(end, ms);
    r.wake = end;
    r.stop.signal.addEventListener('abort', end, { once: true });
  });
/** 1, 2, 4 seconds and so on, up to half a minute, and not all phones at the same moment. */
const pause = (tries: number) => Math.min(30_000, 1000 * 2 ** Math.min(tries, 5)) * (0.75 + Math.random() / 2);
const passHash = new Map<string, Promise<Seal>>();
const sealOf = (c: RoomCode) => {
  const id = c.room + c.key;
  if (!passHash.has(id)) passHash.set(id, sealFor(c.room, c.key));
  return passHash.get(id)!;
};
/** The server may have been started again and know nothing of the room. Only the phone that opened it can do that once more. */
async function reopen(link: Link): Promise<void> {
  if (!link.starter || Date.now() > link.until || !signedIn() || link.host !== hereHost()) return;
  const { pass } = await sealOf(link);
  await call('PUT', `/rooms/${link.room}`, { pass });
}
/** Sends all registers, always the newest. */
async function push(r: Running) {
  if (r.sending) return;
  r.sending = true;
  for (let tries = 0; r.news && !r.stop.signal.aborted && Date.now() < r.link.until; ) {
    r.news = false;
    try {
      const seal = await sealOf(r.link);
      const data = await seal.close(r.link.phone, textOf(r.link));
      if (!data) break; // too long for the server: this phone goes on alone
      await ask(r.link, seal.pass, 'PUT', `/${r.link.phone}`, { data }, r.stop.signal);
      tries = 0;
    } catch (e) {
      r.news = true;
      if (r.stop.signal.aborted) break;
      if (status === 'on') show('waiting');
      if ((e as RoomError).why === 'gone') await reopen(r.link).catch(() => {});
      await new Promise(done => setTimeout(done, pause(tries++)));
    }
  }
  r.sending = false;
}
/** After so many answers that there is no such room, about half a minute, nobody opens it again: it was ended. It is still asked for. */
const LOST = 6;
async function pull(r: Running) {
  const { link } = r;
  const seal = await sealOf(link);
  let lost = 0;
  for (let tries = 0; !r.stop.signal.aborted; ) {
    if (Date.now() > link.until) return show('over');
    try {
      const wait = status === 'on' ? WAIT : 0;
      const a = await ask(
        link,
        seal.pass,
        'GET',
        `?seen=${r.seen}${r.born && `&born=${r.born}`}&wait=${wait}`,
        undefined,
        r.stop.signal,
      );
      const slots = slotsOf(a);
      const got = await opened(seal, slots, link.phone);
      if (r.stop.signal.aborted) return;
      r.seen = Number.isSafeInteger(a.v) ? (a.v as number) : 0;
      r.born = /^[\w-]{1,64}$/.test(String(a.born)) ? String(a.born) : '';
      const news = take(r, got);
      // After a restart the server has forgotten this phone.
      if (!slots.some(s => s.id === link.phone)) {
        r.news = true;
        void push(r);
      }
      tries = 0;
      lost = 0;
      show('on');
      // A server that answers at once without news must not be asked in a circle.
      if (!news) await sleep(r, 300);
    } catch (e) {
      if (r.stop.signal.aborted) return;
      const gone = (e as RoomError).why === 'gone';
      lost = gone ? lost + 1 : 0;
      show(lost < LOST ? 'waiting' : 'gone');
      if (gone) await reopen(link).catch(() => {});
      await sleep(r, pause(tries++));
    }
  }
}
function take(r: Running, got: Map<string, Map<string, Reg>>): boolean {
  const { link } = r;
  if (linkNow() !== link) return false;
  const changed = new Set<string>();
  for (const regs of got.values()) for (const k of merge(link, regs)) changed.add(k);
  const told = confirmed(link, got);
  if (!changed.size) {
    if (told)
      update(() => {
        link.told = told;
      });
    return false;
  }
  if (told) link.told = told;
  const mine = phoneIn(link, link.me);
  if (mine && mine !== link.phone) {
    displaced(link);
    return false;
  }
  // The others hear that this phone knows of sets they ticked for its owner.
  if ([...changed].some(k => k.startsWith(`d:${link.me}:`))) send(r);
  const old = offer(S.live!);
  update(s => apply(s.live!, changed, hooks));
  if (offer(S.live!) !== old) {
    heard = Date.now();
    setTimeout(redraw, READ);
  }
  return true;
}
/** Which sets of others their own phones know by now. null: as before. */
function confirmed(link: Link, got: Map<string, Map<string, Reg>>): Record<string, number> | null {
  const told = { ...link.told };
  for (const [phone, regs] of got)
    for (const [key, reg] of regs) {
      if (!key.startsWith('d:') || phoneIn(link, key.split(':')[1]!) !== phone) continue;
      if (Array.isArray(reg[3])) told[key] = reg[3][0];
      else delete told[key];
    }
  return JSON.stringify(told) === JSON.stringify(link.told ?? {}) ? null : told;
}
/** Two phones joined as the same person at the same moment, and the other one is it. This one must not save that person's sets as well. */
function displaced(link: Link) {
  const l = S.live!;
  const did = !link.joined || l.workout.items.some(i => i.sets.some(q => (q.done ?? 0) > link.joined!));
  update(s => {
    goAlone(s, l);
    if (!did) s.live = null;
  });
  if (!did && routes.some(o => o.at === 'workout')) tab('home');
  say(t(did ? 'join.twice_alone' : 'join.twice', { name: link.name }));
}
/** What the big button would tick or ask. */
function offer(l: Live) {
  const id = deskId(l);
  const p = placeOf(l, id);
  const q = p.workout.items.find(i => i.id === p.item)?.sets[p.set];
  return [id, p.item, q?.id, !!q?.done, p.ask].join();
}
/** So long nobody can have read a button that another phone has changed. */
const READ = 800;
let heard = 0;
/** Two people tap for the same set at once, and one is a moment later: that tap was not meant for the set that stands there now. */
export const justChanged = () => Math.abs(Date.now() - heard) < READ;
/** Several taps in a row become one message. */
const CALM = 150;
let calm: ReturnType<typeof setTimeout> | undefined;
function edited() {
  const link = linkNow();
  if (!link) return follow();
  if (run?.link === link) run.live = S.live!;
  if (note(S.live!) && run?.link === link) {
    send(run);
  }
  follow();
}
function send(r: Running) {
  r.news = true;
  clearTimeout(calm);
  calm = setTimeout(() => void push(r), CALM);
}
/** Somebody who throws a training away may take that back for this long. */
const REGRET = 9000;
/** So long the others have to read the last message of a room before it goes. */
const HEARD = 3000;
/** Starts and stops with the training that is open. */
function follow() {
  const link = linkNow();
  if (run && run.link !== link) {
    const old = run;
    old.stop.abort();
    run = null;
    status = 'waiting';
    showMade(undefined);
    // Without its link only sharing was ended, and closeRoom() sees to that.
    if (link?.room !== old.link.room && old.live.together?.link === old.link) {
      const saved = S.mine.some(w => w.id === old.live.workout.id);
      leave(old.live, false, saved ? 0 : REGRET);
    }
  }
  if (!link || run || !canSeal() || S.live!.later) return;
  if (Date.now() > link.until) {
    status = 'over';
    return;
  }
  showMade(link);
  run = running(link, S.live!);
  void push(run);
  void pull(run);
}
/** Trainings with others that this person has left, until the others know. They wait for turns otherwise. Kept, because the app may be closed before there is a connection. */
interface Bye {
  live: Live;
  /** Whoever started ends the room for all. */
  end: boolean;
}
const byes = () => (book.get('account', 'byes') as { list: Bye[] } | null)?.list ?? [];
const roomOf = (b: Bye) => b.live.together!.link!.room;
const keepByes = (list: Bye[]) => book.put('account', 'byes', list.length ? { list } : null);
const forgetBye = (room: string) => keepByes(byes().filter(b => roomOf(b) !== room));
function leave(live: Live, end: boolean, regret: number) {
  const bye: Bye = { live: structuredClone(live), end };
  const room = roomOf(bye);
  keepByes([...byes().filter(b => roomOf(b) !== room), bye]);
  saying.add(room);
  // From memory: whoever clears this phone clears what is kept, and the others hear of it all the same.
  setTimeout(() => bid(bye), regret);
}
/** The rooms where that is under way. */
const saying = new Set<string>();
function sayBye() {
  for (const b of byes().filter(o => !saying.has(roomOf(o)))) bid(b);
}
function bid(b: Bye) {
  saying.add(roomOf(b));
  void goodbye(structuredClone(b)).finally(() => saying.delete(roomOf(b)));
}
/** Tells the others that this person has gone, and with an end also those whose sets this phone keeps. */
async function goodbye({ live, end }: Bye) {
  const t = live.together!;
  const link = t.link!;
  const back = () => linkNow()?.room === link.room;
  if (back() || Date.now() > link.until) return forgetBye(link.room);
  const going = t.order.filter(id => id === OWNER || (end && keepsHere(live, placeOf(live, id))));
  t.away = [...new Set([...t.away, ...going])];
  if (t.away.includes(t.turn)) passOn(live, new Set());
  note(live);
  const r = running(link, live);
  setTimeout(() => r.stop.abort(), 10 * 6e4);
  await push(r);
  if (r.news) return; // tried again when somebody looks at the app
  if (end && signedIn()) {
    await new Promise(done => setTimeout(done, HEARD));
    if (back()) return forgetBye(link.room);
    try {
      await call('DELETE', `/rooms/${link.room}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'offline') return;
    }
  }
  forgetBye(link.room);
}
/** Called once at the start: a training that was open goes on in sync. */
export function startRooms() {
  // An early form, where setting the time marked a training in sync as one that is only written down.
  if (linkNow() && everybody(S.live!).some(p => p.later))
    update(s => {
      for (const p of everybody(s.live!)) delete p.later;
    });
  onEdit(edited);
  watchScreens();
  follow();
  sayBye();
  const now = () => {
    if (!document.hidden) sayBye();
    if (document.hidden || !run || status === 'over') return;
    // A connection from before the phone slept is often dead without saying so.
    run.stop.abort();
    run = null;
    follow();
  };
  document.addEventListener('visibilitychange', now);
  addEventListener('online', now);
}

// ---- opening and joining

/** Everybody gets the same training on their own phone. */
export async function openRoom(): Promise<void> {
  const l = S.live;
  if (!l?.together || l.together.link) return;
  const code: RoomCode = { host: hereHost(), room: random(12), key: random(16) };
  const { pass } = await sealOf(code);
  const { until } = await call<{ until: number }>('PUT', `/rooms/${code.room}`, { pass });
  if (S.live !== l || !l.together || l.together.link) return;
  update(() => {
    l.together!.kit = kitHere(platesHere());
    l.together!.link = {
      ...code,
      phone: random(12),
      me: newId(),
      name: signedIn()!.me.name,
      starter: true,
      until: Number.isFinite(until) ? until : Date.now() + 12 * 36e5,
      regs: {},
    };
  });
}
/** This phone goes on alone. Whoever started ends it for all with that, anybody else leaves. For a moment it can be taken back. */
export function closeRoom() {
  const l = S.live;
  const t0 = l?.together;
  const link = t0?.link;
  if (!l || !link) return;
  const last = structuredClone(l);
  const old = S.buddies;
  update(s => {
    s.buddies = keepUnheard(s.buddies, l);
    goAlone(s, l);
  });
  const kept = S.buddies;
  say(t('sync.alone'), () => {
    update(s => {
      if (s.live?.workout.id !== l.workout.id || s.live.together?.link) return;
      s.live.together = t0;
      if (s.buddies === kept) s.buddies = old;
    });
  });
  leave(last, !!link.starter, REGRET);
}
/** Whoever has their own phone keeps their sets there. The others stay with the phone that keeps theirs. */
function goAlone(s: State, l: Live) {
  const { link, kit: _, ...t } = l.together!;
  const here = t.order.filter(id => id === OWNER || keepsHere(l, placeOf(l, id)));
  // Exercises of others that are in use here would have no name without the room.
  s.own = [...s.own, ...adopt(link!, { ...l.workout, items: here.flatMap(id => placeOf(l, id).workout.items) })];
  if (here.length < 2) delete l.together;
  else
    l.together = {
      ...t,
      order: here,
      people: t.people.filter(p => here.includes(p.id)),
      away: t.away.filter(id => here.includes(id)),
      turn: here.includes(t.turn) ? t.turn : OWNER,
    };
}
export interface Peek {
  code: RoomCode;
  link: Link;
  title: string;
  /** Who trains, and whether a phone of their own is there already. */
  people: { id: string; name: string; phone: boolean; away: boolean }[];
  exercises: string[];
}
/** Looks into a room without joining. */
export async function peek(code: RoomCode): Promise<Peek | Why> {
  try {
    const seal = await sealOf(code);
    const a = await ask(code, seal.pass, 'GET', '?seen=0&wait=0');
    newer = false;
    const all = await opened(seal, slotsOf(a));
    const link: Link = { ...code, phone: random(12), me: '', name: '', starter: false, until: Date.now() + 12 * 36e5, regs: {} };
    for (const regs of all.values()) merge(link, regs);
    const people = peopleIn(link).map(id => ({ id, name: nameIn(link, id), phone: !!phoneIn(link, id), away: awayIn(link, id) }));
    if (!people.length) return 'offline';
    showMade(link);
    return {
      code,
      link,
      title: titleIn(link),
      people,
      exercises: exercisesOf(link, people.find(p => p.phone)?.id ?? people[0]!.id),
    };
  } catch (e) {
    return e instanceof RoomError ? e.why : 'offline';
  }
}
/** A room lasts twelve hours. */
const LONGEST = 12 * 36e5;
export const isFull = (p: Peek) => p.people.filter(o => !o.away).length >= MOST;
/** Joins as somebody who is on the list without a phone, or as a new person with the same exercises. */
export function join({ link: from, people, title }: Peek, name: string, as?: string) {
  if (S.live) return;
  const now = Date.now();
  const me = as ?? newId();
  const link: Link = { ...from, me, name, joined: now, regs: { ...from.regs } };
  const like = people.find(p => p.phone) ?? people[0]!;
  update(s => {
    s.live = {
      workout: { id: newId(), name: title, start: now, items: [], gym: gymNow().id },
      item: 'warm',
      set: 0,
      together: { order: [OWNER], people: [], turn: OWNER, away: [], ways: {}, same: {}, own: {}, link },
    };
    const l = s.live;
    apply(l, new Set(Object.keys(link.regs)), hooks, now);
    const t = l.together!;
    t.away = t.away.filter(id => id !== OWNER);
    const theirs = t.people.find(p => p.id === like.id);
    if (!l.workout.items.length && theirs) {
      // The same exercises with the weights this phone knows, each with the id of the others' one.
      l.workout.items = theirs.workout.items.map(i => ({
        ...make(i.ex, Math.max(1, i.sets.filter(q => !q.drop).length), i.ss),
        id: i.id,
      }));
      const at = l.workout.items.find(i => i.id === theirs.item) ?? l.workout.items.find(pending);
      if (at) {
        l.item = at.id;
        l.set = nextSet(at);
      }
    }
    const first = Math.min(...l.workout.items.flatMap(i => i.sets.flatMap(q => q.done ?? [])));
    // Never from before this room: the clock of another phone may be years behind.
    if (first < now && first > now - LONGEST) l.workout.start = first;
    restate(link);
  });
}
