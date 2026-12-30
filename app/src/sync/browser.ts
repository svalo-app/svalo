// Signing in to the Android app through the browser, where passkeys and password managers work. See "The Android app through the browser" in docs/api.md.
// The app keeps a secret and shows the browser only its print. What comes back by the verified link is worth nothing without the secret.
import { HOME, LINK as SET, SHELL } from '../config';
import { openToSignIn } from '../data/phone';
import { go, type Next, routes } from '../shared/nav';
import { challenge, random } from '../shared/secret';
import { book, redraw, settle } from '../shared/store';
import { backWith, onNewPerson, signedIn, throughBrowser, undecided } from './account';
import { serverNow } from './address';
import { ApiError } from './api';
import { askWays, waysAt } from './ways';

const LINK = SHELL ? SET : '';
/** One way to the browser and back. A record of the kind "account": never in a copy, a report or Google's backup. */
interface Round {
  secret: string;
  /** The server it goes to. The code that comes back goes nowhere else. */
  at: string;
  began: number;
  /** Only a confirmation of the person who is signed in here. */
  as?: string | undefined;
  next?: Next | undefined;
}
const ROUND = 'round';
const LASTS = 15 * 6e4;
/** The round that is open. Android may have closed the app in between, so it is read from the disk. */
export function round(): Round | null {
  const r = book.get('account', ROUND) as Round | null;
  const age = Date.now() - (r?.began ?? 0);
  return r && age >= 0 && age < LASTS ? r : null;
}
const over = () => {
  if (book.get('account', ROUND)) book.put('account', ROUND, null);
};
onNewPerson(over);

/** The official server is expected to have it, so that its button is there at once and also without a connection. */
export const byBrowser = (at: string) => !!LINK && (waysAt(at)?.app ?? at === HOME);

/** Opens the server's website in the browser. False: this server only knows the code. */
export async function openBrowser(at: string, { as, next }: Pick<Round, 'as' | 'next'> = {}): Promise<boolean> {
  if (!LINK || !(await askWays(at)).app) return false;
  const secret = random(32);
  book.put('account', ROUND, { secret, at, began: Date.now(), as, next } satisfies Round);
  const print = await challenge(secret);
  await settle(); // the app may be closed while the browser is open
  await openToSignIn(`${at}/#app=${print}${as ? `&as=${encodeURIComponent(as)}` : ''}`, LINK, () => {
    cameBack();
    redraw();
  });
  redraw();
  return true;
}

/** The code in the address the app was opened with. '' = the right address with nothing in it, null = another address. */
function codeFrom(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!LINK || `${u.origin}${u.pathname}` !== LINK || u.username || u.password) return null;
  return /^#code=([\w-]{16,200})$/.exec(u.hash)?.[1] ?? '';
}
/** What became of it. null: nobody here asked, so nothing was sent anywhere, or what waited for it says the rest itself. */
export type Came = { as?: string | undefined; next?: Next | undefined } | null;
/** Whether an address the app was opened with is the way back from the browser. */
export function comesIn(url: string, done: (after: Promise<Came>) => void): boolean {
  const code = codeFrom(url);
  if (code !== null) done(finish(code));
  return code !== null;
}
const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
/** The code lives for a minute. Until then an answer that got lost can be asked for again. */
const TRIES = [1000, 3000, 6000, 10_000];
let busy = false;
async function finish(code: string): Promise<Came> {
  const r = round();
  if (!r || !code || busy) return null;
  // Signed in here meanwhile in another way, or this is no longer the person who was to confirm.
  const here = signedIn();
  if (r.as ? here?.me.id !== r.as || r.at !== serverNow() || undecided() : here && !here.out) return null;
  busy = true;
  try {
    for (let n = 0; ; n++)
      try {
        await backWith({ code, secret: r.secret }, r.at, r.as);
        break;
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== 'offline' || TRIES[n] === undefined) throw e;
        await wait(TRIES[n]!);
      }
    over();
    hope?.done();
    return hope ? null : { as: r.as, next: r.next };
  } catch (e) {
    // Any page can open such an address with a made-up code. The round stays, the right one may still come.
    if (!hope) throw e;
    hope.stop(e);
    return null;
  } finally {
    busy = false;
    hope = null;
    redraw();
  }
}

/** Something in the app that goes on once the person has confirmed in the browser. */
let hope: { done: () => void; stop: (e: unknown) => void } | null = null;
/** The sheet that says that the browser is about to open. */
let leaving: ((go: boolean) => void) | null = null;
export function leaveNow(yes: boolean) {
  const was = leaving;
  leaving = null;
  was?.(yes);
}
/** Where a confirmation can be asked for, to come back there when Android has closed the app meanwhile. */
const ASKING: Next[] = ['coach', 'ai', 'hevy', 'devices', 'account'];
async function confirm(): Promise<boolean> {
  const as = signedIn()?.me.id;
  const at = serverNow();
  if (!as || !LINK || !(await askWays(at)).app) return false;
  const next = ASKING.find(o => o === routes.at(-1)?.at);
  leaveNow(false);
  const yes = await new Promise<boolean>(done => {
    leaving = done;
    go({ at: 'toBrowser' });
  });
  // Meanwhile somebody else may be here.
  if (!yes || signedIn()?.me.id !== as || serverNow() !== at) throw new ApiError('cancelled');
  if (!(await openBrowser(at, { as, next }))) return false;
  hope?.stop(new ApiError('cancelled'));
  await new Promise<void>((done, stop) => {
    hope = { done, stop };
  });
  return true;
}
throughBrowser({ can: () => byBrowser(serverNow()), confirm });
/** Whoever waits for the confirmation hears that there is none. */
function cameBack() {
  const was = hope;
  hope = null;
  was?.stop(new ApiError('cancelled'));
}
/** So long after coming back to the app the link has arrived, or it never will. */
const LINGERS = 3000;
/** Back in the app: the screens say what is missing. Somebody who only came back has not confirmed. */
export function followBrowser() {
  if (!LINK) return;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return;
    redraw();
    const was = hope;
    if (!was) return;
    await wait(LINGERS);
    if (hope !== was || busy) return;
    cameBack();
  });
}
