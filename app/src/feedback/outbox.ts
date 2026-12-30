// Messages to the owner of the server, kept on the device until the server has them.
import { APP_NAME, APPLE, CONTACT, SHELL } from '../config';
import { isOwn, type Movement } from '../exercises/own';
import { book } from '../shared/store';
import { androidNow, systemNow, versionNow } from '../shared/version';
import { me, onNewPerson } from '../sync/account';
import { serverNow } from '../sync/address';
import { ApiError, call } from '../sync/api';
import { receivers, report, reportWaits, sendReports, signedNow } from './makers';
import type { Seen } from './seen';

export const ABOUT = {
  exercise: ['movement', 'muscles', 'equipment', 'text', 'other'],
  app: ['idea', 'broken', 'other'],
} as const;
/** missing: a movement for an exercise the person made, asked for on its own screen. */
export type About = (typeof ABOUT)['exercise' | 'app'][number] | 'missing';
export type Where = Partial<
  Record<'version' | 'platform' | 'system' | 'language' | 'screen', string> &
    Record<'width' | 'height' | 'pixelRatio' | 'fps', number>
>;
/** As the server takes it, docs/api.md. */
export interface Message {
  kind: 'exercise' | 'app';
  about?: About;
  exercise?: string;
  moment?: number;
  text: string;
  app?: Where;
  /** One the person made, with about: missing. */
  movement?: Movement;
  /** The owner of the server does not see who sent it. Null in what the server gives back. */
  nameless?: boolean | null;
  /** Only what the person left switched on. */
  seen?: Seen;
}
export interface Sent extends Message {
  id: string;
  at: number;
  done: boolean;
}
export interface Waiting {
  id: string;
  at: number;
  /** Whose message it is. Null: written before signing in, it goes with whoever signs in first, at the server this phone was with. */
  by: string | null;
  message: Message;
}
const box = () => (book.get('account', 'outbox') as { list: Waiting[] } | null)?.list ?? [];
const keep = (list: Waiting[]) => book.put('account', 'outbox', list.length ? { list } : null);
const mine = (w: Waiting) => !w.by || w.by === me()?.id;
/** Whether this server can keep a name from its owner, as it said last, and what the person chose. For one person, and only on this device. */
interface Named {
  by: string;
  may: boolean;
  hide: boolean;
}
function named(): Named {
  const by = me()?.id ?? '';
  const kept = book.get('account', 'nameless') as Named | null;
  return kept && kept.by === by ? kept : { by, may: false, hide: false };
}
export const mayHide = () => named().may;
/** Never without the word of the server: then the owner sees the name, and the screen says so. */
export const hidesName = () => named().may && named().hide;
/** Kept for the next message as well, so that nobody gives their name because they forgot the switch. */
export const hideName = (hide: boolean) => book.put('account', 'nameless', { ...named(), hide });
/** What the server has of this person, newest first. */
export async function askSent(): Promise<Sent[]> {
  const by = me()?.id;
  const a = await call<{ feedback: Sent[]; mayBeNameless?: unknown }>('GET', '/feedback');
  const may = a.mayBeNameless === true;
  if (by && by === me()?.id && may !== mayHide()) book.put('account', 'nameless', { ...named(), may });
  return a.feedback;
}
/** What this person wrote and the server does not have yet. */
export const waiting = () => box().filter(mine);
export function write(message: Message): string {
  const id = crypto.randomUUID();
  const to = receivers();
  if (to.includes('makers')) report(id, message);
  if (!to.includes('owner')) return id;
  const whole = hidesName() ? { ...message, nameless: true } : message;
  keep([...box(), { id, at: Date.now(), by: me()?.id ?? null, message: whole }]);
  return id;
}
/** Whether somebody who should get it does not have it yet. */
export const stillHere = (id: string) => reportWaits(id) || box().some(w => w.id === id);
/** What to say about a message after a try to send it: that it is there, or what it waits for. */
export function howItWent(id: string, code?: string): 'thanks' | 'kept' | 'kept_offline' | 'kept_sign_in' | 'kept_owner' {
  const theirs = reportWaits(id);
  if (!stillHere(id)) return 'thanks';
  if (!theirs && !signedNow()) return receivers().includes('makers') ? 'kept_owner' : 'kept_sign_in';
  return code === 'offline' ? 'kept_offline' : 'kept';
}
export const drop = (id: string) => keep(box().filter(w => w.id !== id));
/** One that waits for a sign-in goes without one instead, because the person asked for it: without a name, and without the picture, which was made for somebody who may see the name. */
export function sendWithout(id: string) {
  const w = box().find(o => o.id === id);
  if (!w) return;
  const { picture: _, ...seen } = w.message.seen ?? {};
  const { seen: __, ...message } = w.message;
  report(id, Object.keys(seen).length ? { ...message, seen } : message);
  drop(id);
}

// What the screen showed does not wait on this device for a person who is gone. Their words do.
onNewPerson(() =>
  keep(
    box().map(w => {
      const { seen, ...message } = w.message;
      return w.by && seen ? { ...w, message } : w;
    }),
  ),
);

/** Everything that waits, to whomever it is for. asked: somebody tapped. One receiver who can't be reached does not hold up the other. */
export async function sendAll(asked = true) {
  let failed: unknown = null;
  const theirs = await sendReports(asked).catch(e => {
    failed = e;
    return true;
  });
  const mine = await sendMine();
  if (failed) throw failed;
  return theirs && mine;
}
/** Sends what waits for the owner of the server. Repeating it is safe, the server knows each one by its id. One that is refused does not hold up the others. Throws when something stays behind. False: the server had no room for a picture. */
async function sendMine() {
  let whole = true;
  let refused: ApiError | null = null;
  if (!signedNow()) return whole;
  for (const w of waiting()) {
    if (!box().some(o => o.id === w.id)) continue; // taken back while another one was on its way
    // Whoever is signed in from now on is the one who sent it.
    if (!w.by) keep(box().map(o => (o.id === w.id ? { ...o, by: me()!.id } : o)));
    const send = (m: Message) => call<Sent>('PUT', `/feedback/${w.id}`, m);
    const got = await send(w.message)
      .catch(e => {
        // An older server does not know this part, and the words matter most. A wish to stay nameless is never dropped: then the message waits here.
        if (!w.message.seen || !(e instanceof ApiError) || e.code !== 'invalid') throw e;
        const { seen: _, ...rest } = w.message;
        return send(rest);
      })
      .catch(e => {
        if (!(e instanceof ApiError) || e.code !== 'invalid') throw e;
        refused = e;
        return null;
      });
    if (!got) continue;
    if (w.message.seen?.picture && !got.seen?.picture) whole = false;
    drop(w.id);
  }
  if (refused) throw refused;
  return whole;
}
/** Tried after every sync; what does not go now goes later. The code of what went wrong, if something did. */
export async function sendQuietly(): Promise<string | undefined> {
  try {
    await sendAll(false);
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return e.code;
  }
}
const BROWSERS: Record<string, string> = {
  FxiOS: 'Firefox',
  CriOS: 'Chrome',
  SamsungBrowser: 'Samsung Internet',
  Version: 'Safari',
};
/** "Android 16, Chrome 143". Browsers name a made-up version of the system (every Android is 10), so only the installed app, which asks the phone, gives one. */
export function systemOf(agent: string, android = '') {
  const os = android
    ? `Android ${android}`
    : ['Android', 'iPhone', 'iPad', 'Windows', 'Mac', 'Linux'].find(o => agent.includes(o));
  const browser = /(Firefox|FxiOS|SamsungBrowser|Chrome|CriOS)\/(\d+)/.exec(agent) ?? /(Version)\/([\d.]+).*Safari/.exec(agent);
  return [os, browser && `${BROWSERS[browser[1]!] ?? browser[1]} ${browser[2]}`].filter(Boolean).join(', ');
}
/** What goes along with a message, so that nobody has to describe their phone. Nothing about workouts. */
export function whereNow(language: string, screen: string, fps: number | null): Where {
  const where: Where = {
    version: versionNow(),
    platform: APPLE ? 'ios' : SHELL ? 'android' : 'web',
    system: APPLE ? systemNow() : systemOf(navigator.userAgent, androidNow()),
    language,
    screen: screen.slice(0, 60),
    width: innerWidth,
    height: innerHeight,
    pixelRatio: Math.round(devicePixelRatio * 100) / 100,
    ...(fps == null ? {} : { fps: Math.round(fps) }),
  };
  return Object.fromEntries(Object.entries(where).filter(([, v]) => v !== ''));
}
/** For somebody without an account, or to send it another way. */
export const asText = (m: Message, exercise: string, about: string) =>
  [[exercise, about].filter(Boolean).join(': '), m.text, inWords(m), serverNow()].filter(Boolean).join('\n');
/** A mail that somebody without an account sends with their own mail app. `more`: faults and steps, if they go along. A cut may leave half an emoji, which no address can hold. */
export const asMail = (text: string, more: string[] = []) =>
  `mailto:${CONTACT}?subject=${encodeURIComponent(APP_NAME)}&body=${encodeURIComponent(
    [text, ...more]
      .join('\n')
      .slice(0, 6000)
      .replace(/\p{Surrogate}/gu, ''),
  )}`;
/** The same for the eyes: exactly what is sent, without names of fields. */
export function inWords(m: Message): string {
  const { width, height, pixelRatio, fps, ...rest } = m.app ?? {};
  return [
    // The random id of an own exercise says nothing to anybody.
    m.exercise && !isOwn(m.exercise) ? m.exercise : '',
    m.moment == null ? '' : `${Math.round(m.moment * 100)} %`,
    ...Object.values(rest),
    width ? `${width} × ${height} × ${pixelRatio}` : '',
    fps ? `${fps} FPS` : '',
  ]
    .filter(Boolean)
    .join(', ');
}
