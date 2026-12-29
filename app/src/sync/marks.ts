// A mark by which a server knows a device again after signing out, so that a password or a code by e-mail doesn't make it a new one there.
// It opens nothing by itself. A record of the kind "account": never in a copy, a report, Google's backup or the synced settings.
import { book } from '../shared/store';
import { call } from './api';

/** One for each server and person, the latest last. sign, when: the sign-in it was given to, and the time. */
type Marks = { at: string; who: string; mark: string; sign: string; when: number }[];
const all = () => (book.get('account', 'marks') as { list: Marks } | null)?.list ?? [];
const MOST = 10;
/** Whoever was here last is most likely who signs in. A mark of somebody else does nothing. */
export const markAt = (at: string, who?: string): string | undefined => {
  const here = all().filter(m => m.at === at);
  return (here.find(m => m.who === who) ?? here.at(-1))?.mark;
};
const MONTH = 30 * 864e5;
const asked = new Set<string>();
/**
 * After each sign-in and once a month. A server drops a mark when that sign-in is ended from elsewhere, or after half a year without one,
 * and nothing says so here: with a dead mark this device would count as new each time. A new one takes the place of the last, there too.
 */
export async function askMark(at: string, who: string, sign: string) {
  const name = `${at} ${who} ${sign}`;
  const last = all().find(m => m.at === at && m.who === who);
  // Also after a clock that was set back
  if (asked.has(name) || (last?.sign === sign && Math.abs(Date.now() - last.when) < MONTH)) return;
  asked.add(name);
  const { known } = await call<{ known?: unknown }>('POST', '/known', {});
  if (typeof known !== 'string') return;
  asked.delete(name);
  const rest = all().filter(m => m.at !== at || m.who !== who);
  book.put('account', 'marks', { list: [...rest, { at, who, mark: known, sign, when: Date.now() }].slice(-MOST) });
}
export const forgetMarks = () => {
  asked.clear();
  book.put('account', 'marks', null);
};
