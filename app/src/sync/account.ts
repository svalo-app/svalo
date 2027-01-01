// Who is signed in on this device. Without anybody the app works the same, it only does not sync.

import { HOME, OFFICIAL, SHELL } from '../config';
import { chooseCloud } from '../data/backup';
import { emptyCloud, forgetFiles } from '../data/phone';
import { touched } from '../data/state';
import { leaveServer, leftBehind } from '../gym/shared';
import { forgetHurts } from '../hurts/today';
import { day, type Key, t, time } from '../i18n/i18n';
import { go, type Next } from '../shared/nav';
import { book, forgetBeside, onAccount, redraw, resetAll, S, say, update } from '../shared/store';
import { hostOf, serverNow } from './address';
import { ApiError, about, call, nextTurn, onEnded, type Speaker, speakAs, turn } from './api';
import { askMark, forgetMarks, markAt } from './marks';
import { type Asked, credential, passkeys } from './passkey';
import { askForProof, hideKey, type Needs, newKey, showKey, shownTo, valueOf } from './spare';
import type { Client, Friends, Later, Me, Session } from './types';

/** Kept on the device only, as a record of the kind "account". */
interface Account {
  me: Me;
  token?: string;
  /** The server this sign-in came from, in the Android app. */
  at?: string;
  cursor: string | null;
  /** The kinds of records this phone has asked the server for, see KINDS in engine.ts. */
  kinds?: string;
  /** The server takes nothing more from this person, for example because their space is full. */
  stuck?: boolean;
  /** Whoever runs the server has paused the account. It stays signed in, and nothing here is lost. */
  paused?: boolean;
  /** Unread notices and open proposals, for the badge. */
  notices: number;
  proposals: number;
  /** People this person plans for, as last heard. */
  clients?: Client[];
  /** Coaches who see what hurt, by name. Missing until the server was asked. */
  hurtTo?: string[];
  /** Missing while the server does not know friends. */
  friends?: Friends | undefined;
  /** Minutes from UTC the server was told last, so that days are counted in the person's own time. */
  offset?: number | undefined;
  /** The server can talk to Hevy. */
  hevy?: boolean;
  /** When the last sync finished. */
  synced?: number;
  /** What was answered on this device alone: "This was me", and questions that were closed. */
  known?: string[];
  /** When the spare key was made that this device showed and nobody said to have. The key itself is never kept. */
  open?: number | undefined;
  /** The sign-in ran out. Everything stays here until the person signs in again. */
  out?: true;
  /** The account was to be deleted and no answer came: it may be gone. */
  ending?: true | undefined;
}
let account: Account | null = null;

export { turn };

/** Called when somebody else is signed in, or nobody: what a screen keeps in memory was theirs. */
const forgetters: (() => void)[] = [];
export const onNewPerson = (f: () => void) => {
  forgetters.push(f);
};
function newPerson() {
  nextTurn();
  for (const f of forgetters) f();
}
/** Called when the person here leaves this phone, or somebody else takes over: their sign-ins at other services end. */
const goers: (() => void)[] = [];
export const onGone = (f: () => void) => {
  goers.push(f);
};
const gone = () => {
  for (const f of goers) f();
};
/** Signed in on the server, but this device holds the data of somebody else. Nothing is sent before the person has chosen. */
let waiting: { session: Session; at: string; whose: string; cloud: boolean } | null = null;
/** from, to: only when it is another server than before. The numbers are what that one never got, or what only it knows. */
export const undecided = () => {
  if (!waiting) return null;
  const { session, whose, at } = waiting;
  const from = serverNow();
  const moves = at === from ? null : { from, to: at, ...leftBehind(), messages: outbox().length };
  return { name: session.me.name, whose, moves };
};
const outbox = () => (book.get('account', 'outbox') as { list: unknown[] } | null)?.list ?? [];
let arrived = () => {};
/** Called after signing in. */
export const onSignedIn = (f: () => void) => {
  arrived = f;
};
export function openAccount() {
  account = kept();
  speak();
  // Another tab signed in or out.
  onAccount(() => {
    const now = kept();
    if (now?.me.id !== account?.me.id) newPerson();
    account = now;
    speak();
  });
}
/** The app would not know where to send a sign-in without an address, so it sends it nowhere: the person signs in again. */
function kept(): Account | null {
  const a = book.get('account', 'me') as Account | null;
  if (!SHELL || !a || hostOf(a.at)) return a;
  const { token: _, ...rest } = a;
  return { ...rest, out: true };
}
/** Requests go out as the person shown here, and only to the server that knows them. */
const speak = () => speakAs(account && { at: SHELL ? serverNow() : '', token: account.token, whose: account.me.id });
/** Whose workouts were left here by signing out, and where their sync goes on when they come back. */
interface Left {
  id: string;
  name: string;
  /** Their server, in the Android app. */
  at?: string | undefined;
  cursor?: string | null;
  kinds?: string | undefined;
}
export const signedIn = () => account;
/** For a screen that needs an account: signing in, and then on to it. */
export const signInFor = (next: Next) => go({ at: 'account', next });
export const me = () => account?.me;
/** Until when this device counts as new, after it came in with a spare key or a link. 0: it does not. */
export function newUntil(): number {
  const until = Math.max(0, ...(me()?.returns ?? []).filter(r => r.mine).map(r => r.until));
  return until > Date.now() ? until : 0;
}
export const news = () => (account ? account.notices + account.proposals : 0);
export function note(change: Partial<Account>) {
  if (!account) return;
  account = { ...account, ...change };
  book.put('account', 'me', account);
  redraw();
}

onEnded(() => note({ out: true }));

/** What the server finds wrong with a new password. */
const WEAK = ['short', 'long', 'leaked', 'repeated', 'keyboard', 'address', 'name', 'svalo'] as const;
/** Says what went wrong in the person's words. A cancelled passkey needs no words. */
export function tell(e: unknown) {
  if (!(e instanceof ApiError)) throw e;
  if (e.code === 'cancelled') return;
  // The Android app has no passkey, so this one is done on the website.
  if (e.code === 'confirm' && e.why === 'passkey') return say(t('error.confirm_strong'));
  // A step waits, and this would take the last device away that could stop it. The account shows the step, with Stop.
  if (e.code === 'confirm' && e.why === 'own') return say(t('error.confirm_own'), () => go({ at: 'account' }), t('account'));
  const weak = e.code === 'weak_password' && WEAK.find(w => w === e.why);
  if (weak) return say(t(`weak.${weak}`));
  if (e.code === 'confirm' && SHELL) return say(t('error.confirm'), () => void open(serverNow(), '_blank'), t('account.website'));
  if (e.when && (e.code === 'new_sign_in' || e.code === 'not_yet'))
    return say(t(`error.${e.code}_when`, { when: moment(e.when) }));
  say(t(`error.${e.code}` as Key));
}
export const moment = (at: number) => `${day(at)} ${time(at)}`;
/** Runs something that needs the server and says what went wrong. True when it worked. */
export async function attempt(f: () => Promise<unknown>): Promise<boolean> {
  try {
    await f();
    return true;
  } catch (e) {
    tell(e);
    return false;
  }
}

export const device = () => {
  const a = navigator.userAgent;
  const kind = /Android/.test(a)
    ? 'Android'
    : /iPhone|iPad/.test(a)
      ? 'iPhone'
      : /Windows/.test(a)
        ? 'Windows'
        : /Mac/.test(a)
          ? 'Mac'
          : 'Linux';
  return SHELL ? `${kind}, ${OFFICIAL ? 'app' : 'own build'}` : kind;
};
interface Flow {
  flow: string;
  options: Asked;
}
/** Anything here that somebody typed or picked, or a report that waits. */
const somethingLeft = () => touched(S).length > 0 || outbox().length > 0;
/** A yes to Google's backup was the other person's, and so is the file. It ends before anything is asked: the phone is in somebody else's hands. */
function endCloud() {
  update(o => {
    o.settings.cloud = '';
  });
  void emptyCloud();
}
/** at: the server that knows them, '' on the website. */
export function enter(s: Session, at = '') {
  const last = account ? { ...account.me, at: account.at } : (book.get('account', 'last') as Left | null);
  // The same id at another server is somebody else.
  const other = last && (last.id !== s.me.id || (last.at ?? '') !== at);
  const from = leftBehind();
  const loses = at !== serverNow() && (from.gyms > 0 || from.changes > 0 || outbox().length > 0);
  const cloud = S.settings.cloud === 'yes';
  if (other) endCloud();
  if ((other && (account || somethingLeft())) || loses) {
    // Whatever is sent from now on would go to the new person.
    if (account) note({ out: true });
    newPerson(); // a sync that still runs would already speak for them
    waiting = { session: s, at, whose: last?.name ?? '', cloud };
    redraw();
    return;
  }
  if (other) {
    gone();
    book.forgetServer();
    forgetHurts(); // about the last person's body, and no reason to ask
  }
  settleIn(s, at);
}
/** From now on this phone is with another server. What was for the last one never goes to it. */
function moveTo(at: string) {
  if (at === serverNow()) return;
  leaveServer();
  book.forgetServer();
  // Also one written while nobody was signed in: the screen named this server's owner as the one who reads it
  book.put('account', 'outbox', null);
  book.put('account', 'asked', null);
  book.put('account', 'nameless', null);
  book.put('account', 'server', { at });
}
/** The answer to undecided(): what is here goes along to the new person, or is cleared first. */
export function decide(what: 'keep' | 'clear') {
  if (!waiting) return;
  const { session, at, whose } = waiting;
  waiting = null;
  gone();
  book.forgetServer(); // none of it has been sent to this account
  account = null;
  if (whose) forgetHurts(); // the training may go along, what hurts the other person never
  if (what === 'clear') clearAll();
  settleIn(session, at);
}
/** Not after all: the new sign-in ends, and everything stays as it was. */
export async function undecide() {
  const { session: s, at = '' } = waiting ?? {};
  // The answer to Google's backup was not theirs to change.
  if (waiting?.cloud) void chooseCloud(true);
  waiting = null;
  redraw();
  if (!s) return;
  try {
    await call('POST', '/signout', {}, s.token ? { as: { at, token: s.token } } : {});
  } catch (e) {
    if (unheard(e)) owe(s.token, at);
  }
}
function settleIn(s: Session, at: string) {
  newPerson();
  if (movedFrom()) void endMove(); // on to a third server, or back
  moveTo(at);
  const left = book.get('account', 'last') as Left | null;
  book.put('account', 'last', null);
  const mine = (o: { at?: string | undefined }) => (o.at ?? '') === at;
  const same = account && mine(account) && account.me.id === s.me.id ? account : null;
  // The same person again: it goes on where it stopped, so what was deleted meanwhile, here or elsewhere, stays deleted.
  const { cursor = null, kinds } = left && mine(left) && left.id === s.me.id ? left : {};
  account = {
    cursor,
    ...(kinds ? { kinds } : {}),
    notices: 0,
    proposals: 0,
    ...same,
    me: s.me,
    ...(s.token ? { token: s.token } : {}),
    ...(at ? { at } : {}),
    ...(shownTo(s.me.id) ? { open: s.me.spareKey?.created } : {}),
  };
  delete account.out;
  delete account.ending;
  book.put('account', 'me', account);
  speak();
  redraw();
  arrived();
}
export async function join(invite: string, name: string) {
  const f = await call<Flow>('POST', '/join/start', { invite, name });
  const made = await credential('create', f.options);
  enter(await about('passkey', call<Session>('POST', '/join/finish', { flow: f.flow, credential: made, device: device() })));
}
export async function signIn() {
  const f = await call<Flow>('POST', '/signin/start', {});
  const shown = await credential('get', f.options);
  enter(await about('passkey', call<Session>('POST', '/signin/finish', { flow: f.flow, credential: shown, device: device() })));
}
/** at: another server than before, in the Android app and only while nobody is signed in. Nothing changes here until the code was right. */
export async function pair(code: string, at = serverNow()) {
  if (at !== serverNow() && (!SHELL || account || hostOf(at) !== at)) throw new ApiError('invalid');
  const what = { code: code.trim().toUpperCase(), device: device(), ...(SHELL ? { token: true } : {}) };
  enter(await about('code', call<Session>('POST', '/pair/finish', what, { as: { at } })), at);
}
/** Back from the browser, see browser.ts. as: the person here has only confirmed, and stays signed in as before. */
export async function backWith(shown: { code: string; secret: string }, at: string, as?: string) {
  const what = { ...shown, device: device(), token: true, ...(as ? { as } : {}) };
  enter(await about('back', call<Session>('POST', '/app/finish', what, as ? {} : { as: { at } })), at);
  if (as) justCame();
}
const lost = (e: unknown) => e instanceof ApiError && ['offline', 'server'].includes(e.code);
/** A request whose answer got lost. Its repeat has the same name, so the server lets the person in once more instead of refusing a key that is used up. */
let unanswered: { words: string; once: string } | null = null;
export async function repeatable(path: string, body: object, as?: Speaker): Promise<Session> {
  const words = path + JSON.stringify(body);
  const once = unanswered?.words === words ? unanswered.once : crypto.randomUUID();
  unanswered = null;
  try {
    return await call<Session>('POST', path, body, { once, ...(as ? { as } : {}) });
  } catch (e) {
    if (lost(e)) unanswered = { words, once };
    throw e;
  }
}
/** Signs in with the spare key. For whoever is signed in already it is a confirmation, like a passkey. */
export async function useKey(key: string, domain: string, at = serverNow()) {
  const value = await valueOf(key, domain);
  const what = { value, ...asDevice(at) };
  enter(await about('key', repeatable('/signin/key', what, account ? undefined : { at })), at);
  justCame();
}
/** Which device signs in, and the mark by which the server may know it. */
export function asDevice(at: string) {
  const known = markAt(at, (account?.me ?? (book.get('account', 'last') as Left | null))?.id);
  return { device: device(), ...(known ? { known } : {}), ...(SHELL ? { token: true } : {}) };
}
/** The key that was sent last. Without an answer nobody knows whether it counts, so the next try sends the same one. */
let made: { key: string; sent: boolean } | null = null;
async function withKey<T>(f: (key: string, again: boolean) => Promise<T>): Promise<T> {
  made ??= { key: newKey(), sent: false };
  const { key, sent } = made;
  try {
    const a = await f(key, sent);
    made = null;
    return a;
  } catch (e) {
    if (made && lost(e)) made.sent = true;
    throw e;
  }
}
/** Joins, or comes back with a link, where no passkey can be made. */
export const joinByKey = (invite: string, name: string, domain: string) =>
  withKey(async (key, again) => {
    const value = await valueOf(key, domain);
    const what = { invite, name, value, device: device(), ...(SHELL ? { token: true } : {}) };
    let s: Session;
    try {
      s = await about('link', repeatable('/join/key', what));
    } catch (e) {
      // The first try had worked, only its answer was lost: the link is used up, and the key is good.
      if (!again || !(e instanceof ApiError) || !['link', 'not_found', 'invalid'].includes(e.code)) throw e;
      s = await call<Session>('POST', '/signin/key', { value, device: device() }).catch(() => {
        throw e;
      });
    }
    showKey(key, s.me.id);
    enter(s);
  });
/** Makes a spare key, or a new one in place of the last. */
export const makeKey = (domain: string) =>
  withKey(async key => {
    const value = await valueOf(key, domain);
    const now = await confirmed(() => call<Me>('POST', '/spare-key', { value }));
    showKey(key, now.id);
    note({ me: now, open: now.spareKey?.created });
    redraw();
  });
export const changeMe = async (method: 'POST' | 'DELETE', path: string, body: object = {}) => {
  note({ me: await confirmed(() => call<Me>(method, path, method === 'POST' ? body : undefined)) });
};
/** The person says that they have the key on screen. */
export function haveKey() {
  hideKey();
  note({ open: undefined });
}
/** The app was closed before anybody said so: the key can't be shown again, and nobody may have it. */
export const neverWritten = () => {
  const made = account?.me.spareKey?.created;
  return made !== undefined && account?.open === made && !shownTo(account.me.id);
};
export const dropKey = () => changeMe('DELETE', '/spare-key');
/** "This wasn't me": ends that sign-in and all that came of it. */
export const refuse = (id: string) => changeMe('POST', `/returns/${encodeURIComponent(id)}/refuse`);
/** What a refused sign-in changed goes back to what it was before. */
export const putBack = (id: string) => changeMe('POST', `/returns/${encodeURIComponent(id)}/records`);
export const stopLink = () => changeMe('POST', '/recover/stop');
/** The steps that wait. A replaced password stands apart from the others in what the server sends. */
export function steps(): Later[] {
  const mine = me();
  if (!mine || account?.out) return [];
  const before = mine.password?.before;
  return [...(mine.later ?? []), ...(before ? [{ ...before, what: 'password', arg: 'replaced' }] : [])];
}
export async function stopLater(l: Later) {
  await changeMe('POST', `/later/${encodeURIComponent(l.id)}/stop`);
  if (l.what === 'spare' && l.arg === 'replaced') haveKey(); // the one that may still be on the screen opens nothing any more
}
export const known = (what: string) => !!account?.known?.includes(what);
/** Not asked again on this device. */
export const nowKnown = (what: string) => note({ known: [...(account?.known ?? []).slice(-50), what] });
/** Without any passkey the spare key is the usual way in, and confirms as one. */
export const byKey = () => !!account?.me.spareKey && !account.me.passkeys.length;
/** Without a passkey, but with a key, a password or a mailbox: they confirm by typing. */
const typing = () => !!account && !account.me.passkeys.length && (!!account.me.spareKey || !!account.me.email);
/** When something typed last let somebody in here. For ten minutes the server takes that as a confirmation. */
let came = 0;
export const justCame = () => {
  came = Date.now();
};
const TEN = 9.5 * 6e4;
/** Set by browser.ts. The app has no passkeys of its own, the website in the browser has. confirm: false when this server does not know the way. */
let browser = { can: () => false, confirm: async () => false };
export const throughBrowser = (b: typeof browser) => {
  browser = b;
};
/** The password is typed on the website only: in the app a password manager would not know the page. */
const canTypeOwn = () => !!account?.me.spareKey || (!!account?.me.password && !SHELL);
/** A fresh passkey, or what else the person has. */
export async function prove(needs?: Needs) {
  if (typing() ? needs !== 'strong' || byKey() : !passkeys() && needs !== 'strong' && account?.me.email) await askForProof(needs);
  else await signIn();
}
/** Whether this device can do what needs a confirmation. */
export const canConfirm = () =>
  typing() ||
  !!account?.me.email ||
  browser.can() ||
  (passkeys() && !!account?.me.passkeys.length) ||
  Math.abs(Date.now() - came) < TEN;

/** Repeats a request after a fresh passkey when the server wants one, or after the spare key. */
export async function confirmed<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'confirm') throw e;
    const who = me()?.id;
    const needs = e.why === 'passkey' ? 'strong' : e.why === 'own' ? 'own' : undefined;
    const typed = needs !== 'own' || canTypeOwn();
    if (needs === 'strong' && !account?.me.passkeys.length && !byKey()) throw e;
    if (typing() ? typed : passkeys()) await prove(needs);
    else if (await browser.confirm()) {
      // It goes on below.
    } else if (account?.me.email && needs !== 'strong' && typed) await prove(needs);
    else throw e;
    // Somebody else's passkey: what was asked for must not happen to them.
    if (waiting || me()?.id !== who) throw new ApiError('cancelled');
    return f();
  }
}
function clearAll() {
  resetAll();
  book.put('account', 'outbox', null);
  forgetBeside();
  void forgetFiles();
}
/** ended: the account is no more, so nothing here belongs to a sync that could go on. */
function leave(clear: boolean, ended = false) {
  const who = account;
  if (movedFrom()) void endMove();
  void stayHere();
  newPerson();
  gone();
  hideKey();
  made = null;
  came = 0;
  waiting = null;
  account = null;
  speak();
  book.put('account', 'me', null);
  // Forgotten first, so that clearing this phone is never sent as deleting everything.
  if (clear || ended) book.forgetServer();
  if (clear) {
    clearAll();
    forgetMarks(); // this phone goes to somebody else
  }
  const left: Left | null = who && {
    id: who.me.id,
    name: who.me.name,
    ...(who.at ? { at: who.at } : {}),
    ...(ended ? {} : { cursor: who.cursor, kinds: who.kinds }),
  };
  book.put('account', 'last', clear ? null : left);
  redraw();
}
/** Everything here is about to be deleted by somebody who signed out before. Signing in again must not delete it in the account as well. */
export function forgetSignIn() {
  book.forgetServer();
  const left = book.get('account', 'last') as Left | null;
  if (left) book.put('account', 'last', { id: left.id, name: left.name, ...(left.at ? { at: left.at } : {}) });
}
/** The server has not heard it: no connection, trouble there, or too many requests from here for now. */
const unheard = (e: unknown) => e instanceof ApiError && ['offline', 'server', 'too_many'].includes(e.code);
/** A sign-out the server has not heard of. The website's sign-in is a cookie, so there is no token to keep. */
interface Owed {
  token?: string;
  at?: string;
}
/** One for each sign-in: somebody may leave a second server before the first was reached. */
function owes(): Owed[] {
  const o = book.get('account', 'owed') as (Owed & { list?: Owed[] }) | null;
  return o ? (o.list ?? [o]) : []; // an early form kept a single one
}
const keepOwed = (list: Owed[]) => book.put('account', 'owed', list.length ? { list } : null);
const owe = (token?: string, at?: string) => keepOwed([...owes(), { ...(token ? { token } : {}), ...(at ? { at } : {}) }]);
export async function signOut(clear: boolean) {
  const { token, at } = account ?? {};
  let told = true;
  try {
    await call('POST', '/signout', {});
  } catch (e) {
    told = e instanceof ApiError && !unheard(e);
  }
  leave(clear);
  if (told) return;
  owe(token, at);
  say(t('account.out_later'));
}
/** Tells each server about it as soon as it can be reached. */
export async function finishSignOut() {
  for (const owed of owes()) {
    const { token } = owed;
    const at = hostOf(owed.at);
    // Signed in on the website again: the old cookie is gone, and this would end the new sign-in. In the app one without an address is sent nowhere.
    const over = token ? SHELL && !at : SHELL || (account && !account.out) || waiting;
    if (!over)
      try {
        await call('POST', '/signout', {}, token ? { as: { at: at ?? '', token } } : {});
      } catch (e) {
        // Somebody signed in or out meanwhile: it was sent, but nobody knows the answer.
        if (!(e instanceof ApiError) || unheard(e) || e.code === 'cancelled') continue;
      }
    const same = JSON.stringify(owed);
    keepOwed(owes().filter(o => JSON.stringify(o) !== same));
  }
}
/** The sign-in at the server somebody moved away from. It is kept until everything has arrived and they said what becomes of the copy there. */
const moved = () => book.get('account', 'moved') as (Owed & { cursor?: string }) | null;
export const movedFrom = () => (SHELL ? hostOf(moved()?.at) : null);
/** Who speaks to that server, and up to where this phone had heard it. */
export const oldSignIn = () => {
  const at = movedFrom();
  const { token, cursor } = moved() ?? {};
  return at && token ? { as: { at, token }, cursor } : null;
};
/** From one's own server to the official one. The website belongs to one address and can't. */
export const canMove = () => OFFICIAL && SHELL && !!HOME && !!account && !account.out && !movedFrom() && serverNow() !== HOME;
/** What only this phone has for the server of now, and what would be lost by leaving it. */
export const unheardAt = () => ({ ...leftBehind(), messages: outbox().length });
/** Signed in at the official server, but nothing has gone there yet: the browser may have been signed in as somebody else at home, and then all of it would land with them. */
let arriving: Session | null = null;
/** The name of the account that everything would go to. */
export const arrivingAs = () => arriving?.me.name;
/** code: from the official website, where the person is signed in already. Nothing changes here until it was right and they said yes to the name. */
export async function move(code: string) {
  if (!canMove()) throw new ApiError('invalid');
  await stayHere();
  const what = { code: code.trim().toUpperCase(), device: device(), token: true };
  arriving = await about('code', call<Session>('POST', '/pair/finish', what, { as: { at: HOME } }));
  redraw();
}
/** The answer to arrivingAs(): yes, that is them. */
export function moveOn() {
  const s = arriving;
  if (!s) return;
  if (!canMove()) return void stayHere();
  arriving = null;
  const { token, cursor } = account!;
  const old = { at: serverNow(), ...(token ? { token } : {}), ...(cursor ? { cursor } : {}) };
  gone();
  book.forgetServer(); // the new server has none of it
  account = null;
  settleIn(s, HOME);
  book.put('account', 'moved', old);
  redraw();
}
/** No, or the screen was left: the new sign-in ends, and everything stays as it was. */
export async function stayHere() {
  const s = arriving;
  if (!s) return;
  arriving = null;
  redraw();
  keepOwed([...owes(), { at: HOME, ...(s.token ? { token: s.token } : {}) }]);
  await finishSignOut();
}
/** This phone signs out at the old server. The copy there stays as it is. */
export function endMove() {
  const old = moved();
  book.put('account', 'moved', null);
  if (old) owe(old.token, old.at);
  redraw();
  return finishSignOut();
}
export async function deleteAccount() {
  try {
    const a = await confirmed(() => call<{ waits?: boolean }>('DELETE', '/me'));
    // Only a mailbox confirmed it: it waits seven days, and every device shows that.
    if (a.waits) return await refreshMe();
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    if (e.code === 'offline' || e.code === 'server') note({ ending: true });
    // The answer to an earlier try was lost, and now the server does not know this sign-in: the screen says what that means.
    if (!account?.ending || e.code !== 'signed_out') throw e;
    note({ out: true });
    redraw();
    return;
  }
  leave(false, true);
}
export async function refreshMe() {
  const now = await call<Me>('GET', '/me');
  note({ me: now, paused: now.paused === true, ending: undefined });
}
/** So that this device is known here the next time, also after signing out. An older server has no marks. */
export async function beKnown() {
  if (!account || account.out) return;
  const { at = '', me } = account;
  await askMark(at, me.id, me.devices?.find(d => d.current)?.id ?? '').catch(() => {});
}
export async function rename(name: string) {
  note({ me: await call<Me>('PATCH', '/me', { name }) });
}
export async function addPasskey() {
  await confirmed(async () => {
    const f = await call<Flow>('POST', '/passkeys/start', {});
    const made = await credential('create', f.options);
    await about('passkey', call('POST', '/passkeys/finish', { flow: f.flow, credential: made, name: device() }));
  });
  await refreshMe();
}
export async function drop(what: 'passkeys' | 'devices', id: string) {
  await confirmed(() => call('DELETE', `/${what}/${encodeURIComponent(id)}`));
  await refreshMe();
}
/** Who may invite others. Older servers let only the owner. */
export const mayInvite = () => account?.me.mayInvite ?? account?.me.owner ?? false;
export const invite = () => confirmed(() => call<{ link: string; expires: number }>('POST', '/invites', {}));
export const pairCode = () => confirmed(() => call<{ code: string; expires: number }>('POST', '/pair', {}));
export type Invited = 'join' | 'recover' | 'coach';
export const look = (code: string) =>
  // joins: whoever has no account here can make one with it. From server 0.3.1 also a coach's link can. free: for so many days, where the new account has an end.
  call<{
    kind: Invited;
    history: boolean;
    weight?: boolean;
    expires: number;
    from: string | null;
    joins?: boolean;
    free?: number | null;
  }>('POST', '/invites/look', { code });
