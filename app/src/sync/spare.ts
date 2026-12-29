// The spare key: a way into the account without a passkey, on paper. It is made and turned into a value here, the server never gets it.
// The rule from paper to value is fixed for good, tests/spare.test.mjs holds it: another one would make another key of the same paper.
import { go } from '../shared/nav';
import { letters } from '../shared/secret';
import { canSeal } from '../together/seal';
import { ApiError, atLeast, health } from './api';

/** Without I, L, O and U, which are taken for others or make words. */
const SIGNS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const LONG = 20;
export const newKey = () => [...crypto.getRandomValues(new Uint8Array(LONG))].map(b => SIGNS[b & 31]).join('');
export const inFours = (key: string) => key.match(/.{4}/g)!.join('-');
/** What somebody typed as it was on paper, or null when it cannot be a key. */
export function cleaned(typed: string): string | null {
  const key = typed
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replaceAll('O', '0')
    .replace(/[IL]/g, '1');
  return key.length === LONG && [...key].every(c => SIGNS.includes(c)) ? key : null;
}
/** Bound to one server and one use, so that no other server can do anything with it. "drawer" is not used yet, and never leaves the phone. */
export async function valueOf(key: string, domain: string, use: 'sign in' | 'drawer' = 'sign in'): Promise<string> {
  const utf8 = (s: string) => new TextEncoder().encode(s);
  const from = await crypto.subtle.importKey('raw', utf8(key), 'HKDF', false, ['deriveBits']);
  const how = { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: utf8(`svalo spare key 1|${domain}|${use}`) };
  return letters(new Uint8Array(await crypto.subtle.deriveBits(how, from, 256)));
}
/** A server may name only itself or what it is part of. Else a foreign one could ask for the value that opens the official one. */
const itsOwn = (domain: string, host: string) => !!domain && (host === domain || host.endsWith(`.${domain}`));
/** What keys of this server are bound to. null: it knows none, cannot be asked, or names somebody else. */
export async function spareDomain(at: string): Promise<string | null> {
  if (!canSeal()) return null;
  const { version, domain } = await health(at);
  if (typeof domain !== 'string' || !atLeast(version, 0, 1, 24)) return null;
  return itsOwn(domain, new URL(at || location.origin).hostname) ? domain : null;
}

/** The key on screen, in memory only: until the person says that they have it, or signs out. */
let shown: { key: string; whose: string } | null = null;
export const shownTo = (whose: string | undefined) => (shown && shown.whose === whose ? shown.key : '');
export const showKey = (key: string, whose: string) => {
  shown = { key, whose };
};
export const hideKey = () => {
  shown = null;
};

/** Whoever has no passkey confirms by typing the key, a password or a code. The sheet that asks for it answers here. */
/** What a confirmation has to be. strong: a passkey or the spare key. own: the password counts as well, but nothing that only a mailbox or Google opens. */
export type Needs = 'strong' | 'own';
let asking: { done: () => void; stop: (e: unknown) => void } | null = null;
export const askForProof = (needs?: Needs) =>
  new Promise<void>((done, stop) => {
    asking = { done, stop };
    go({ at: 'spareConfirm', ...(needs ? { needs } : {}) });
  });
export function proofGiven(right: boolean) {
  const was = asking;
  asking = null;
  if (right) was?.done();
  else was?.stop(new ApiError('cancelled'));
}
