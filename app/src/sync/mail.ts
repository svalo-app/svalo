// Signing in with an address: a code by e-mail, or a password. See "Password, Google, and the Android app" in docs/api.md.
import { SHELL } from '../config';
import { book, redraw } from '../shared/store';
import { asDevice, changeMe, confirmed, enter, justCame, note, onNewPerson, repeatable, signedIn } from './account';
import { ApiError, call } from './api';
import { type Link, linkAgain, linkNow } from './links';
import type { Me, Session } from './types';
import { askWays } from './ways';

/** What a code is for. */
export type Why = 'signin' | 'join' | 'forgot' | 'email';
/** A code that is on its way. `flow` is one half and the code the other, each is worth nothing alone. */
interface OpenCode {
  why: Why;
  at: string;
  address: string;
  flow: string;
  sent: number;
  expires: number;
  /** The name somebody joins with. */
  name?: string | undefined;
  /** What the page was opened for. The browser may throw the page away while somebody reads their mail. */
  link?: Link | null;
}
const CODE = 'code';
/** No code lives shorter. */
const LIFE = 10 * 6e4;
const TAB = 'svalo-code';
/** A website may be on a computer that others use as well, so there it lives only as long as the tab. */
const keep = (o: OpenCode | null) => {
  if (SHELL) {
    if (o || book.get('account', CODE)) book.put('account', CODE, o);
  } else if (o) sessionStorage.setItem(TAB, JSON.stringify(o));
  else sessionStorage.removeItem(TAB);
};
let memory: OpenCode | null | undefined;
function kept(): OpenCode | null {
  try {
    if (SHELL) return book.get('account', CODE) as OpenCode | null;
    return JSON.parse(sessionStorage.getItem(TAB) ?? 'null') as OpenCode | null;
  } catch {
    return null; // a browser without storage: the page has to stay open
  }
}
/** The code that somebody was asked for last, if it can still be typed. */
export function openCode(why?: Why, at?: string): OpenCode | null {
  if (memory === undefined) memory = kept();
  const o = memory;
  if (!o || (why && o.why !== why) || (at !== undefined && o.at !== at)) return null;
  return o.expires > Date.now() ? o : null;
}
const set = (o: OpenCode | null) => {
  memory = o;
  try {
    keep(o);
  } catch {
    // Full, or not allowed: `memory` has it.
  }
  redraw();
};
export const dropCode = () => set(null);
onNewPerson(() => {
  openCode();
  if (memory) dropCode(); // also one that is too old
});
/** The page was thrown away while somebody read their mail. True: the screen that waits for the code is the one to show. */
export function codeWaits(): boolean {
  const o = openCode();
  if (o?.link) linkAgain(o.link);
  if (!o && memory) dropCode(); // too old, and an address has no business staying here
  return !!o;
}

/** Only plain letters, as the server takes it: two addresses that look the same could belong to two people. */
export const wholeAddress = (typed: string) => /^[\w.!#$%&'*+/=?^`{|}~-]+@[a-z\d-]+(\.[a-z\d-]+)+$/i.test(typed.trim());

const PATHS: Record<Why, string> = {
  signin: '/signin/mail',
  join: '/join/mail',
  forgot: '/password/forgot',
  email: '/email',
};
/** Tries are counted until the full hour, not for a minute. */
const plainly = <T>(what: 'mail_code' | 'password' | 'link', asked: Promise<T>): Promise<T> =>
  asked.catch(e => {
    if (!(e instanceof ApiError)) throw e;
    if (e.code === 'forbidden') throw new ApiError(what, e.message);
    throw e.code === 'too_many' ? new ApiError('too_many_mail', e.message) : e;
  });
/** Somebody who is signed in speaks as themselves: then it confirms. All others say nothing about who was here. */
const speaker = (at: string) => (signedIn() ? undefined : { at });
/**
 * Only the newest code fits, so asking again forgets the one before.
 * terms: the version that somebody new without an invite has just agreed to, with their yes to what says something about health. Only the
 * screen that asked both may say so.
 */
export async function askCode(why: Why, at: string, address: string, name?: string, terms?: string) {
  const link = linkNow();
  const invite = link && link.kind !== 'app' ? link.code : '';
  if (why === 'join' && !invite && !terms) throw new ApiError('link');
  const known = why === 'signin' ? asDevice(at).known : undefined;
  const body = {
    address: address.trim(),
    ...(known ? { known } : {}),
    ...(why !== 'join' ? {} : invite ? { invite } : { terms, health: true }),
  };
  const as = why === 'email' ? undefined : speaker(at);
  const ask = () => call<{ flow: string; expires: number }>('POST', PATHS[why], body, as ? { as } : {});
  const asked = why === 'email' ? confirmed(ask) : ask();
  const { flow, expires } = await plainly(invite && why === 'join' ? 'link' : 'mail_code', asked).catch(e => {
    if (e instanceof ApiError && e.code === 'terms') void askWays(at).catch(() => {}); // the new version
    throw e;
  });
  const sent = Date.now();
  // A phone whose clock runs ahead would take a new code for an old one, and ask for the address again without a word.
  set({ why, at, address: body.address, flow, expires: Math.max(expires, sent + LIFE), sent, name, link });
}
/** The code from the mail. password: the new one, where it was forgotten. */
export async function typeCode(o: OpenCode, code: string, password?: string) {
  const path = `${PATHS[o.why]}/finish`;
  const what = { flow: o.flow, code: code.trim() };
  if (o.why === 'email') {
    note({ me: await plainly('mail_code', call<Me>('POST', path, what)) });
    return dropCode();
  }
  const { known, ...here } = asDevice(o.at);
  const body = {
    ...what,
    ...here,
    ...(o.why === 'signin' && known ? { known } : {}),
    ...(o.why === 'join' ? { name: o.name ?? '' } : {}),
    ...(password === undefined ? {} : { password }),
  };
  const s: Session = await plainly('mail_code', repeatable(path, body, speaker(o.at)));
  dropCode();
  enter(s, o.at);
  if (o.why !== 'forgot') justCame();
}
export async function byPassword(at: string, address: string, password: string) {
  const what = { address: address.trim(), password, ...asDevice(at) };
  const as = speaker(at);
  enter(await plainly('password', call<Session>('POST', '/signin/password', what, as ? { as } : {})), at);
  justCame();
}
export const setPassword = (password: string) => changeMe('POST', '/password', { password });
export const dropAddress = () => changeMe('DELETE', '/email');
/** Somebody changed or removed the address, and the mail about it has a code that takes that back. */
export const addressBack = (at: string, address: string, code: string) =>
  plainly('mail_code', call('POST', '/email/undo', { address: address.trim(), code: code.trim() }, { as: { at } }));
