// Links people send each other: #join=… makes an account, #coach=… lets somebody plan for the sender. #app=… comes from the Android app on the same phone, see LetIn.tsx.
import { SHELL } from '../config';
import { hereHost } from './address';
import { insideApp } from './passkey';

type Kind = 'join' | 'coach' | 'app';
export interface Link {
  kind: Kind;
  code: string;
  gift: boolean;
  as: string;
}
let link: Link | null = null;
export const linkNow = () => link;
/** The same page once more, after the browser had thrown it away. */
export const linkAgain = (was: Link) => {
  link ??= was;
};
/** Only a sign in the link itself: the server never learns of it, and nobody can write a text of their own there. */
const GIFT = /[#&]gift=xmas(&|$)/;
export const giftLink = (invite: string) => `${invite}&gift=xmas`;
/** Whom the app wants to be confirmed by. '' = it only wants somebody to sign in. */
const AS = /[#&]as=([\w-]+)/;
export const forWhom = () => link?.as ?? '';
export const isGift = () => !!link?.gift;
/** The link this page was opened with, to be opened somewhere else. */
export const openedLink = () => {
  const plain = `${hereHost()}/#${link?.kind ?? 'join'}=${link?.code ?? ''}`;
  return isGift() ? giftLink(plain) : plain;
};
/** The code that was dealt with last. */
let over = '';
const clean = () => window.history.replaceState(window.history.state, '', location.pathname + location.search);
/** Reads the link the app was opened with and takes it out of the address. */
export function readLink(): Kind | null {
  // The page of templates never opens an invite: other apps may answer its address.
  if (/\/t$/.test(location.pathname)) return null;
  const m = /[#&](join|coach|app)=([\w-]+)/.exec(location.hash);
  if (!m) return null;
  if (m[2] === over) {
    // Back to the address that a chat app's browser had kept.
    clean();
    return null;
  }
  link = { kind: m[1] as Kind, code: m[2]!, gift: GIFT.test(location.hash), as: AS.exec(location.hash)?.[1] ?? '' };
  // A chat app's own browser hands the address on to the real one, so there it has to stay whole.
  if (!insideApp()) clean();
  return link.kind;
}
/** The app sends somebody to the website for a code. The address only opens the screen: a code is made by a tap there, never by a link. */
const CODE = '#code';
export const codeAddress = (at: string) => `${at}/${CODE}`;
/** Until the code is on the screen, because signing in may come first. */
let codeWanted = false;
/** The Android app opened this page. Google Play counts it as a link to paying if one can pay on it, so here it is said in words only, as in the app. */
let byApp = false;
export const openedByApp = () => byApp || link?.kind === 'app';
export const wantsCode = () => codeWanted;
export const codeShown = () => {
  codeWanted = false;
};
export function askedForCode(): boolean {
  if (SHELL || location.hash !== CODE) return false;
  codeWanted = true;
  byApp = true;
  clean();
  return true;
}
/** Back from the page where one pays. It proves nothing: the server says what is paid. */
let paying: 'done' | 'wait' | 'back' | null = null;
/** Once. */
export const backFromPaying = () => {
  const was = paying;
  paying = null;
  return was;
};
export function readPaying(): boolean {
  const m = SHELL ? null : /^#plan=(done|wait|back)$/.exec(location.hash);
  if (!m) return false;
  paying = m[1] as 'done' | 'wait' | 'back';
  clean();
  return true;
}
/** The code of a link that has not been used yet. */
export const sent = (kind: Kind) => (link?.kind === kind ? link.code : '');
export const used = () => {
  over = link?.code ?? over;
  link = null;
  if (location.hash) clean();
};
export const coachLink = (code: string) => `${hereHost()}/#coach=${code}`;
/** The code in what somebody pasted, a whole link or the code alone. */
export const codeIn = (text: string) => /[#&]\w+=([\w-]+)/.exec(text)?.[1] ?? text.trim();
