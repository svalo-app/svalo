// Reports that go straight to those who make the app, without an account: from anybody who is not signed in at the makers' own server, and from people on somebody else's. They wait here until they are there, and stay in the list afterwards, because only this phone can take them back.
import { MAKERS } from '../config';
import { book } from '../shared/store';
import { me, onNewPerson, signedIn } from '../sync/account';
import { hereHost } from '../sync/address';
import { ApiError, callMakers } from '../sync/api';
import type { Message } from './outbox';

export type To = 'makers' | 'owner';
export type Choice = To | 'both';
export interface Report {
  /** Random, and known to nobody else: whoever has it can take the report back. */
  id: string;
  /** The message it was written as. The owner of the server may have the same one under this id. */
  of: string;
  at: number;
  by: string | null;
  message: Message;
  sent?: true;
  /** Taken back, but the server has not heard of it yet. */
  gone?: true;
}
/** A page or a server on this very computer is a trial, and nothing of it reaches anybody. */
const trial = () => location.protocol === 'http:' || hereHost().startsWith('http:');
const makers = () => (MAKERS && !trial() ? MAKERS : '');
export const makersHost = () => MAKERS && new URL(MAKERS).host;
/** Only on somebody else's server: at the makers' own, whoever runs the server and whoever makes the app are the same. */
export const mayChoose = () => !!makers() && hereHost() !== makers();
export const choice = (): Choice => {
  const kept = (book.get('account', 'feedback-to') as { to?: unknown } | null)?.to;
  return kept === 'owner' || kept === 'both' ? kept : 'makers';
};
export const choose = (to: Choice) => book.put('account', 'feedback-to', to === 'makers' ? null : { to });
/** Signed out by the server counts as not signed in: a message to its owner can't go then. */
export const signedNow = () => !!signedIn() && !signedIn()!.out;
export function receivers(): To[] {
  if (mayChoose()) return choice() === 'both' ? ['makers', 'owner'] : [choice() as To];
  return makers() && !signedNow() ? ['makers'] : ['owner'];
}
/** Whether a message that waits for a sign-in can go now, without an account, to the same people who would read it anyway. */
export const goesWithout = () => !mayChoose() && receivers().includes('makers');

const all = () => (book.get('account', 'reports') as { list: Report[] } | null)?.list ?? [];
/** Of those that are there already, only so many stay in the list. */
const LISTED = 20;
function keep(list: Report[]) {
  const old = list.filter(r => r.sent && !r.gone).slice(0, -LISTED);
  const left = list.filter(r => !old.includes(r));
  book.put('account', 'reports', left.length ? { list: left } : null);
}
/** Of the person who is here, newest first. One written before signing in can still be taken back afterwards. */
export const reports = () =>
  all()
    .filter(r => !r.gone && (!r.by || r.by === me()?.id))
    .reverse();
export const reportWaits = (of: string) => all().some(r => r.of === of && !r.sent && !r.gone);
/** Without anything about who it is. A picture goes along only if the person added it (FeedbackScreen.tsx). */
const forMakers = ({ nameless: _, ...message }: Message): Message => message;
/** The words matter most: a server that takes no pictures, or not this one, gets the report without it. */
async function put(id: string, message: Message): Promise<{ picture?: boolean }> {
  try {
    return await callMakers('PUT', id, message);
  } catch (e) {
    if (!message.seen?.picture || !(e instanceof ApiError) || e.code !== 'invalid') throw e;
    const { picture: _, ...seen } = message.seen;
    return callMakers('PUT', id, { ...message, seen });
  }
}
export const report = (of: string, message: Message) =>
  keep([...all(), { id: crypto.randomUUID(), of, at: Date.now(), by: me()?.id ?? null, message: forMakers(message) }]);
const withoutSeen = ({ seen: _, ...message }: Message): Message => message;
// Like the messages to the owner (outbox.ts): words stay, what the screen showed does not wait for somebody who is gone.
onNewPerson(() => keep(all().map(r => ({ ...r, message: withoutSeen(r.message) }))));

const HOUR = 3_600_000;
let notBefore = 0;
let last: Promise<unknown> = Promise.resolve();
/** asked: somebody tapped. Otherwise a server that is full or shut is left alone for hours, not asked at every sync. Throws when something stays behind. False: a picture was not taken. One round after the other, so that taking a report back never overtakes the report. */
export function sendReports(asked: boolean): Promise<boolean> {
  const mine = last.then(() => round(asked));
  last = mine.catch(() => {});
  return mine;
}
async function round(asked: boolean) {
  const open = all().filter(r => !r.sent || r.gone);
  let whole = true;
  if (!open.length || (!asked && Date.now() < notBefore)) return whole;
  let refused: ApiError | null = null;
  for (const { id } of open) {
    const r = all().find(o => o.id === id);
    if (!r) continue;
    try {
      if (r.gone) await callMakers('DELETE', id);
      else if (!(await put(id, r.message)).picture && r.message.seen?.picture) whole = false;
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      notBefore = Date.now() + (e.code === 'offline' ? HOUR / 6 : 6 * HOUR);
      if (e.code !== 'invalid') throw e;
      refused = e;
      continue;
    }
    // Taken back while it was on its way: then it is deleted the next time.
    keep(
      r.gone
        ? all().filter(o => o.id !== id)
        : all().map(o => (o.id === id ? { ...o, message: withoutSeen(o.message), sent: true } : o)),
    );
  }
  if (refused) throw refused;
  return whole;
}
/** Gone from the list at once. It may have arrived even if its answer was lost, so it is always deleted there too, now or when there is a connection. */
export function takeBack(id: string) {
  keep(all().map(r => (r.id === id ? { ...r, message: { kind: r.message.kind, text: '' }, gone: true } : r)));
  return sendReports(true).catch(e => {
    if (!(e instanceof ApiError)) throw e;
  });
}
