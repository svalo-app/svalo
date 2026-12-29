// Which server this phone talks to. A website always talks to its own. The Android app begins with the official one, and its sign-in screen can name another, see "Which server" in README.md.
import { HOME, SHELL } from '../config';
import { book } from '../shared/store';

/** Only an encrypted address, and nothing hidden in it. On this computer also without, for tests. */
export function hostOf(address: unknown): string | null {
  if (typeof address !== 'string') return null;
  try {
    const u = new URL(address);
    const local = u.protocol === 'http:' && ['localhost', '127.0.0.1', '10.0.2.2'].includes(u.hostname);
    if ((u.protocol !== 'https:' && !local) || u.username || u.password) return null;
    return u.origin;
  } catch {
    return null;
  }
}
/** The address somebody typed, with or without "https:" in front. Null when it is something else, or more than an address: a path would be left out without a word. */
export function typedAddress(text: string): string | null {
  const s = text.trim();
  const whole = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https:${s}`;
  const at = hostOf(whole);
  if (!at || /[\s\\]/.test(s)) return null;
  const u = new URL(whole);
  return u.pathname === '/' && !u.search && !u.hash ? at : null;
}
const at = (id: string) => hostOf((book.get('account', id) as { at?: unknown } | null)?.at);
/** The server that the shared gyms and the sign-in on this phone belong to. '' on a website: the one it came from. */
export const serverNow = () => (SHELL ? (at('me') ?? at('server') ?? HOME) : '');
export const hereHost = () => serverNow() || location.origin;
