// Sends what changed here and takes in what changed elsewhere. The rules are in docs/api.md, "Sync".
import { type Change, unhurt } from '../data/book';
import { keyOf, type Rec, SYNCED, sound, text } from '../data/records';
import { START_RECORDS } from '../data/state';
import { answered } from '../gym/edits';
import type { Address, Gym, GymEdit } from '../gym/gym';
import { addressLine } from '../gym/places';
import { arrive, followed, sorted, unsure, wanted } from '../gym/shared';
import { t } from '../i18n/i18n';
import { book, onNews, S, say, settle, settled, take, update } from '../shared/store';
import { joined } from '../workout/bands';
import { newId } from '../workout/plan';
import { finishSignOut, me, newUntil, note, onNewPerson, onSignedIn, refreshMe, signedIn, turn } from './account';
import { ApiError, call, part } from './api';
import type { EditResult, ServerEdit, ServerRec, SharedGym, SyncAnswer } from './types';
import { serverRefuses } from './update';

/** The server takes 4 MB in one request. */
const MOST_BYTES = 3e6;
/** More rounds than this means that something keeps going back and forth. */
const MOST_ROUNDS = 40;

/** The server takes so many ids of gyms in one request. */
const MOST_FOLLOWED = 100;

const bytes = new TextEncoder();
/** The kinds this version takes in. A version that knew fewer left the others out and went on, so after an update everything is asked for once. */
const KINDS = SYNCED.join();

/** As many of the unsent changes as fit into one request. */
export function batch(all: { changes: Change[]; sent: Rec[] }, most = MOST_BYTES): { changes: Change[]; sent: Rec[] } {
  let size = 0;
  let n = 0;
  for (const c of all.changes) {
    size += bytes.encode(JSON.stringify(c)).length;
    if (n && size > most) break;
    n++;
  }
  return { changes: all.changes.slice(0, n), sent: all.sent.slice(0, n) };
}
/** The server takes no more changes at once. */
const MOST_CHANGES = 500;
/** Of the unsent changes the deletions alone, as many as fit into one request. */
export const onlyGone = (all: { changes: Change[]; sent: Rec[] }): { changes: Change[]; sent: Rec[] } => {
  const gone = (_: unknown, k: number) => !all.changes[k]!.body;
  return { changes: all.changes.filter(gone).slice(0, MOST_CHANGES), sent: all.sent.filter(gone).slice(0, MOST_CHANGES) };
};
/** What this phone has sent of workouts and templates, by record. After a cut connection the server may answer with it as if it were somebody else's. */
const went = new Map<string, Set<string>>();
const twoSided = (kind: string) => kind === 'workout' || kind === 'template';
/** What every phone starts with. On a phone that is new to an account none of it is anybody's choice, so it never replaces what the account has. */
const start = new Map(START_RECORDS.map(p => [keyOf(p), p.body]));
/** The settings somebody chose here before signing in stay, the rest comes from the account. */
function rest(mine: object, theirs: object) {
  const untouched = Object.entries(start.get('settings/me')!).filter(
    ([k, v]) => k in theirs && text({ v: (mine as Record<string, unknown>)[k] }) === text({ v }),
  );
  return Object.fromEntries(untouched.map(([k]) => [k, (theirs as Record<string, unknown>)[k]]));
}
/**
 * Takes in a version from the server. False when this phone's own version stays. If both were changed, the other one is set aside for the person to choose.
 * now: this is what the server has at this moment, not only news on the way.
 * back: the server went back to an older copy of itself. Its numbers count from there, so they no longer tell which version is newer.
 */
export function takeIn({ kind, id, rev, body }: ServerRec, now = false, back = false): boolean {
  const mine = book.get(kind, id);
  const bands = kind === 'settings' && book.changedHere(kind, id) ? S.settings.bands : [];
  const news = rev > book.rev(kind, id);
  const met = book.rev(kind, id) > 0;
  const untouched = !met && !!mine && text(mine) === text(start.get(`${kind}/${id}`) ?? null);
  // A backup leaves out what hurt. Nobody changed anything then, so nobody is asked.
  const bare = !met && kind === 'workout' && !!mine && !!body && !('hurt' in mine) && text(unhurt(body)) === text(mine);
  const older = !met && book.copied(kind, id) && (bare || !(body && twoSided(kind)));
  const taken = book.arrived(kind, id, rev, body, untouched || older, now);
  take(taken);
  if (!taken && !met && mine && kind === 'settings' && body && sound(kind, body)) take({ kind, id, body: rest(mine, body) });
  // All settings are one record. Bands added on two phones are kept from both.
  if (kind === 'settings' && body && (!taken || bands.length)) {
    S.settings.bands = joined(taken ? bands : S.settings.bands, (body as { bands?: unknown }).bands);
  }
  if ((taken ? back : news || back) && mine && body && twoSided(kind) && sound(kind, body)) {
    const other = taken ? mine : body;
    const theirs = text(other);
    const known = bare || (!taken && went.get(`${kind}/${id}`)?.has(theirs)) || S.asides.some(a => text(a.other) === theirs);
    const aside = newId();
    if (text(body) !== text(mine) && !known) take({ kind: 'aside', id: aside, body: { id: aside, at: Date.now(), kind, other } });
  }
  return !!taken;
}
/** Works an answer into the records and the state. Returns how many changes have to go again. back: as in takeIn, for every page of such an answer. */
export function digest(sent: Rec[], a: SyncAnswer, back = a.resend): number {
  let again = 0;
  for (const [k, r] of a.results.entries()) {
    const mine = sent[k];
    if (!mine) continue;
    if (r.ok) book.accepted(mine, r.rev);
    else if (r.code === 'invalid') book.refused(mine, r.message);
    else {
      if (!takeIn(r.current, true, back)) again++;
    }
  }
  for (const r of a.records) takeIn(r, back, back);
  for (const g of a.gyms) takeGym(g);
  settled();
  return again;
}
/** A shared gym as the server has it, with the changes made here that it has not seen yet. sure: as in arrive(). */
export function takeGym(g: SharedGym, sure = false) {
  if (g.removed) return take({ kind: 'shared_gym', id: g.id, body: null });
  const { removed: _, ...rest } = g;
  const was = S.gyms.find(o => o.id === g.id && !o.private);
  // The server deleted the address of a home from its history. It goes from this phone too.
  const of = (e: GymEdit) => e.gym === g.id && !!e.sent && ['address', 'at', 'place'].includes(e.field);
  if (g.home && S.edits.some(of))
    update(s => {
      s.edits = s.edits.filter(e => !of(e));
    });
  take({ kind: 'shared_gym', id: g.id, body: arrive(was, { ...rest, private: false, ratio: g.ratio ?? {} }, S.edits, sure) });
}

/** Whether this person's changes may go to others: this server has no rules, or they said yes to them. */
export const mayTell = () => me()?.gymCare?.rules?.accepted !== false;
async function sendGyms() {
  const waiting = S.edits.filter(e => !e.sent && !(e.later && e.later > Date.now()));
  // Rules may be new here, or accepted on another phone. Without a yes the changes stay on this one, and everything else goes on.
  if (waiting.length && !me()?.gymCare?.rules?.accepted) await refreshMe().catch(() => {});
  if (!mayTell()) return;
  for (const id of new Set(waiting.map(e => e.gym))) {
    const mine = waiting.filter(e => e.gym === id);
    const edits = mine.map(({ gym: _, sent: __, by: ___, undone: ____, at: _____, later: ______, ...e }) => e);
    try {
      const a = await call<{ results: EditResult[]; gym: SharedGym }>('POST', `/gyms/${part(id)}/edits`, { edits });
      const went = new Map(mine.map(e => [e.id, e]));
      const waits = new Set(mine.filter((_, k) => a.results[k]?.state === 'waits').map(e => e.id));
      const lost = new Set(mine.filter((_, k) => !a.results[k]?.ok).map(e => e.id));
      update(s => {
        const here = new Set(s.edits.map(e => e.id));
        s.edits = s.edits
          .filter(e => !lost.has(e.id))
          .flatMap(e => {
            const sent = went.get(e.id);
            if (!sent) return [e];
            // Typed on while it was under way: what the server has now, and the rest as a change of its own.
            return sent === e
              ? [{ ...e, sent: true }]
              : [
                  { ...sent, sent: true },
                  { ...e, id: newId(), from: sent.to },
                ];
          });
        // Taken back while it was under way.
        for (const e of mine)
          if (!here.has(e.id) && !lost.has(e.id))
            s.edits = [...s.edits, { ...e, sent: true }, { ...e, id: newId(), from: e.to, to: e.from, at: Date.now() }];
        s.edits = s.edits.map(e => (waits.has(e.id) ? { ...e, state: 'waits' as const } : e));
      });
      takeGym(a.gym);
      settled();
      // Calling a gym a home has rules of its own: nobody else changed anything, and the address is simply back.
      const home = mine.findIndex((e, k) => e.field === 'home' && e.to === true && lost.has(e.id) && a.results[k]?.code);
      if (home >= 0) {
        update(s => {
          const back = (g: Gym) => (['home', 'address', 'at', 'place'] as const).reduce((o, field) => answered(o, { field }), g);
          s.gyms = s.gyms.map(g => (g.id === id ? back(g) : g));
        });
        say(t(a.results[home]?.code === 'forbidden' ? 'gym.home_too_new' : 'gym.home_too_many'));
      } else if (lost.size) say(t('gym.others_changed', { gym: a.gym.name, n: lost.size }));
    } catch (e) {
      // A gym the server does not have, or an edit it cannot read, must not hold up the rest.
      if (!(e instanceof ApiError) || !['not_found', 'invalid'].includes(e.code)) throw e;
      update(s => {
        s.edits = s.edits.map(o => (o.gym === id ? { ...o, sent: true } : o));
      });
    }
  }
}
/** What the server hears of a gym that is shared for the first time. */
const outside = ({ name, answers, bars, empty, ratio }: Gym, address: Address | 'home', at?: Gym['at']) => ({
  name,
  answers,
  bars,
  empty,
  ratio,
  private: false,
  // The line is for older apps.
  ...(address === 'home'
    ? { home: true }
    : { address, place: [...addressLine(address)].slice(0, MOST_LINE).join(''), ...(at ? { at } : {}) }),
});
const MOST_LINE = 120;
/** Makes a private gym one that everyone on the server sees. address: 'home' for one at somebody's home, which has none. anyway: although there is one at this address. */
export async function shareGym(g: Gym, address: Address | 'home', anyway = false, at?: Gym['at']) {
  // An id of its own: "home" is on every phone.
  const id = newId();
  const shared = await call<SharedGym>('POST', '/gyms', {
    gym: { ...outside(g, address, at), id },
    ...(anyway ? { anyway } : {}),
  });
  const moved = <T extends { gym?: string }>(o: T): T => (o.gym === g.id ? { ...o, gym: id } : o);
  update(s => {
    s.gyms = s.gyms.map(o => (o.id === g.id ? { ...o, id, private: false } : o));
    if (s.gymId === g.id) s.gymId = id;
    const { [g.id]: plates, ...kinds } = s.settings.plates.kinds;
    if (plates) s.settings.plates = { ...s.settings.plates, kinds: { ...kinds, [id]: plates } };
    // Workouts done there go on naming the same gym; a machine's history hangs on it.
    s.mine = s.mine.map(moved);
    s.trash = s.trash.map(o => ({ ...o, workout: moved(o.workout) }));
    s.buddies = s.buddies.map(b => ({ ...b, past: b.past.map(moved) }));
    if (s.live) s.live = { ...s.live, workout: moved(s.live.workout) };
    const at = (id: string) => (id === g.id ? shared.id : id);
    s.own = s.own.map(o => (o.other?.gyms.includes(g.id) ? { ...o, other: { ...o.other, gyms: o.other.gyms.map(at) } } : o));
    s.edits = s.edits.map(e => (e.gym === g.id ? { ...e, gym: id, sent: true } : e));
  });
  takeGym(shared);
  settled();
}
/** Changes to a shared gym made by others, for its history. */
export async function fetchEdits(gym: string) {
  if (!signedIn()) return;
  const { edits } = await call<{ edits: ServerEdit[] }>('GET', `/gyms/${part(gym)}/edits`);
  const known = new Set(edits.map(e => e.id));
  update(s => {
    const theirs = edits.map(({ by, mine, state, ...e }): GymEdit => {
      const own = mine ?? (!!by && by === me()?.name);
      return { ...e, gym, sent: true, ...(own ? {} : { by: by ?? '' }), ...(state && state !== 'done' ? { state } : {}) };
    });
    s.edits = [...s.edits.filter(e => e.gym !== gym || (!e.sent && !known.has(e.id))), ...theirs].sort((a, b) => a.at - b.at);
  });
}

/** Asks for one shared gym. False when the server does not have it. */
export async function fetchGym(id: string): Promise<boolean> {
  try {
    const g = await call<SharedGym>('GET', `/gyms/${part(id)}`);
    if (g.id !== id) return false;
    takeGym(g);
    settled();
    return true;
  } catch (e) {
    if (e instanceof ApiError && ['not_found', 'invalid'].includes(e.code)) return false;
    throw e;
  }
}
/** Not on this server, or on one that cannot be asked for a single gym. Asked once while the app is open. */
const nowhere = new Set<string>();
onNewPerson(() => nowhere.clear()); // perhaps at another server
const MOST_ASKED = 20;
async function missingGyms() {
  const ids = wanted().filter(id => !nowhere.has(id));
  for (const id of ids.slice(0, MOST_ASKED)) if (!(await fetchGym(id))) nowhere.add(id);
}
/** What changed in the gym on screen is told only once it is clear that it was somebody else. */
async function sortNews() {
  const mine = turn();
  for (const { id } of S.gyms.filter(g => !g.private && unsure(g))) {
    await fetchEdits(id);
    if (turn() !== mine) return;
    update(s => {
      s.gyms = s.gyms.map(g => (g.id === id ? sorted(g, s.edits) : g));
    });
  }
}

let running: Promise<void> | null = null;
let again = false;
/** After a failure it tries again on its own, each time a bit later. */
let failed = 0;
let later: ReturnType<typeof setTimeout> | undefined;
function retry() {
  clearTimeout(later);
  if (failed < 5) later = setTimeout(() => void sync(), 5000 * 2 ** failed++);
}
/** The copy on the server rests: it takes nothing but deletions. What else is new stays here until it goes on. */
const rests = () => me()?.plan?.state === 'ended';
/** While it rests the deletions alone. */
const toSend = () => (rests() ? onlyGone(book.unsent(Number.POSITIVE_INFINITY)) : book.unsent());
export const syncing = () => running !== null;
/** When a paused account, or one that moved away, was last tried. It is asked at a start, after a tap, and once an hour, not after every change. */
let rested = 0;
/** This device counted as new at the last try. The server takes only so much from a new one and refuses the rest until then. */
let wasNew = false;
onNewPerson(() => {
  rested = 0;
  wasNew = false;
});
const HOUR = 36e5;
/** Never throws: without a connection it simply tries again later. */
export function sync(tapped = false): Promise<void> {
  void finishSignOut();
  if (!signedIn() || signedIn()!.out) return Promise.resolve();
  if (!tapped && (signedIn()!.paused || me()?.moved) && Math.abs(Date.now() - rested) < HOUR) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  const isNew = newUntil() > 0;
  if (wasNew && !isNew) book.retry();
  wasNew = isNew;
  running = (me()?.moved ? stillAway().then(rounds) : rounds())
    .then(() => {
      failed = 0;
      serverRefuses(false);
      if (signedIn()?.stuck || signedIn()?.paused) note({ stuck: false, paused: false });
    })
    .catch((e: unknown) => {
      if (!(e instanceof ApiError)) throw e;
      if (e.code === 'cancelled') return; // somebody else is here now, and their sync follows
      if (e.code === 'signed_out') note({ out: true });
      else if (e.code === 'update_app') serverRefuses(true);
      else if (e.code === 'paused') {
        rested = Date.now();
        if (!signedIn()?.paused && !S.live) say(t('error.paused'));
        note({ paused: true });
      } else if (e.code === 'moved') {
        // Hearing where to is part of refreshMe. From then on this device only reads there.
        if (!S.live) say(t('error.moved'));
        return refreshMe().catch(() => {});
      } else if (e.code === 'ended') {
        // The time ran out just now. The next round leaves out what it does not take.
        if (!rests()) {
          if (!S.live) say(t('error.ended'));
          void refreshMe().then(
            () => {
              if (rests()) void sync();
            },
            () => {},
          );
        }
      } else if (e.code === 'invalid') {
        if (!signedIn()?.stuck) say(t('account.stuck'));
        note({ stuck: true }); // tried again every few minutes and after every change
      } else retry();
    })
    .finally(() => {
      running = null;
      if (again) void sync();
    });
  return running;
}
/** This phone began from a copy of itself. What was deleted in the account since then would be new to the server, and come back on every phone. */
async function leaveDeleted(mine: number) {
  let before: number | null = null;
  for (let k = 0; k < MOST_ROUNDS; k++) {
    const q: string = before ? `?before=${before}` : '';
    const a: { deleted: ServerRec[]; more: boolean } = await call('GET', `/records/deleted${q}`);
    if (turn() !== mine) return;
    for (const r of a.deleted)
      if (book.copied(r.kind, r.id) && !book.rev(r.kind, r.id)) take(book.arrived(r.kind, r.id, r.rev, null, true));
    before = a.deleted.at(-1)?.rev ?? null;
    if (!a.more || !before) break;
  }
  settled();
}
/** Somebody who went to another server may have come back, on any of their devices. */
async function stillAway() {
  rested = Date.now();
  await refreshMe();
}
const NOTHING = { changes: [], sent: [] };
async function rounds() {
  again = false;
  const mine = turn();
  // Perhaps it was paid for on another device
  if (rests()) await refreshMe();
  if (turn() !== mine) return;
  /** Locked, because the person went to another server: it still tells, but takes nothing. What is new here waits. */
  const locked = !!me()?.moved;
  let cursor = signedIn()?.cursor ?? null;
  let whole = !cursor;
  if (whole && book.anyCopied()) {
    await leaveDeleted(mine).catch(e => {
      // A server from before this list.
      if (!(e instanceof ApiError) || !['not_found', 'invalid'].includes(e.code)) throw e;
    });
    if (turn() !== mine) return;
  }
  /** While the server is getting back what it lost: the records it still had. */
  let had: Set<string> | null = null;
  for (let k = 0; k < MOST_ROUNDS; k++) {
    const { changes, sent } = locked ? NOTHING : batch(toSend());
    for (const r of sent) if (r.body && twoSided(r.kind)) went.set(keyOf(r), (went.get(keyOf(r)) ?? new Set()).add(text(r.body)));
    const a = await call<SyncAnswer>('POST', '/sync', { v: 1, cursor, changes, gyms: followed().slice(0, MOST_FOLLOWED) });
    if (turn() !== mine) return; // signed out meanwhile, or somebody else is here now
    if (a.resend) had ??= new Set();
    const open = digest(sent, a, !!had);
    for (const r of a.records) had?.add(keyOf(r));
    cursor = a.cursor;
    if (had && a.more) continue; // cut off here, it has to start again from the old place
    if (had) book.resend(had);
    had = null;
    // The place to go on from is kept only once everything up to it is on the disk.
    await settle();
    if (turn() !== mine) return;
    if (a.notices !== signedIn()?.notices) asked = 0; // perhaps somebody came into the account
    note({ cursor, notices: a.notices, proposals: a.proposals, synced: Date.now() });
    if (a.more || open || (!locked && (rests() ? toSend() : book.unsent(1)).changes.length)) continue;
    if (!whole && signedIn()?.kinds !== KINDS) {
      // Only now that the deletions are in: an answer from the start leaves them out.
      whole = true;
      cursor = null;
      continue;
    }
    if (signedIn()?.kinds !== KINDS) note({ kinds: KINDS });
    break;
  }
  if (!locked && !rests()) await sendGyms();
  await missingGyms();
  await sortNews();
  if (locked || Date.now() - asked < OFTEN) return;
  await after();
  asked = Date.now();
}

/** Asked after a sync, at most every few minutes. */
let after = async () => {};
let asked = 0;
export const onSynced = (f: () => Promise<void>) => {
  after = f;
};
const SOON = 3000;
const OFTEN = 3 * 6e4;
/** Syncs at the start, soon after a change, when the connection or the app comes back, and every few minutes. */
export function startSync() {
  let soon: ReturnType<typeof setTimeout> | undefined;
  onNews(() => {
    clearTimeout(soon);
    soon = setTimeout(() => void sync(), SOON);
  });
  onSignedIn(() => {
    asked = 0;
    void sync();
  });
  addEventListener('online', () => void sync());
  document.addEventListener('visibilitychange', () => {
    void sync();
  });
  setInterval(() => {
    if (!document.hidden) void sync();
  }, OFTEN);
  void sync();
}
