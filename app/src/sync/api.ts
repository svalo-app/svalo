// Talks to the server. The requests and answers are described in docs/api.md.
import { MAKERS, SHELL } from '../config';
import { fetchOutside } from '../data/phone';
import { serverNow } from './address';

const CODES = [
  'signed_out',
  'confirm',
  'forbidden',
  'not_found',
  'conflict',
  'invalid',
  'too_many',
  'server',
  'update_app',
  'paused',
  'moved',
  'new_sign_in',
  'other_person',
  'not_yet',
  'weak_password',
  'hevy_key',
  'hevy_busy',
  'hevy_down',
  'hevy_refused',
  'hevy_unsure',
  'ended',
  'pay_down',
] as const;
/** What a refusal was about. The server says only 'forbidden' for all of them. */
type Refused = 'code' | 'back' | 'link' | 'passkey' | 'key' | 'mail_code' | 'password';
/** What went wrong at intervals.icu, which the phone asks by itself. */
type Intervals = 'down' | 'busy' | 'out' | 'refused' | 'lost' | 'gone' | 'late' | 'no' | 'right';
/** The server's codes, and our own: no connection, cancelled by the person, and what was refused. */
export type Code =
  | (typeof CODES)[number]
  | 'offline'
  | 'cancelled'
  | 'list_closed'
  | 'blocked'
  | 'too_many_mail'
  | 'too_many_today'
  | 'terms'
  | Refused
  | `intervals_${Intervals}`;
export class ApiError extends Error {
  constructor(
    readonly code: Code,
    message = '',
    /** What is there instead, with some conflicts. */
    readonly now?: unknown,
    /** Until when it is closed, or from when it works. */
    readonly when?: number,
    /** What is wrong with a password, or what a confirmation has to be made with. */
    readonly why?: string,
  ) {
    super(message);
  }
}
/** Who speaks, and to which server. They are one thing, so that a sign-in never goes to another address than the one it came from. */
export interface Speaker {
  /** '' on a website: its own server. */
  at: string;
  /** Sign-in of the Android app; the web version has a cookie instead. */
  token?: string | undefined;
  /** Whom the app shows. The website's cookie can become somebody else's, for example when they connect an AI in the same browser. */
  whose?: string;
}
let speaker: Speaker | null = null;
/** null: nobody is signed in. */
export const speakAs = (s: Speaker | null) => {
  speaker = s;
};
/** Counts up when somebody else is signed in, or nobody. */
let turns = 0;
export const turn = () => turns;
export const nextTurn = () => {
  turns++;
};
/** The server no longer knows the sign-in of the person here: it was ended from elsewhere, or ran out. Whichever request hears it first, the screens say so. */
let ended = () => {};
export const onEnded = (f: () => void) => {
  ended = f;
};
const known = (c: unknown): Code => ((CODES as readonly unknown[]).includes(c) ? (c as Code) : 'server');

/** Two that the server tells apart only by what stands beside the code. */
const meant = (e: { code: string; terms?: unknown; tomorrow?: unknown }): Code =>
  e.terms ? 'terms' : e.tomorrow ? 'too_many_today' : known(e.code);

interface Options {
  /** A name for this request, so that repeating it after a cut connection does it only one time. */
  once?: string;
  /** Another sign-in than the one now, or none, at another server. */
  as?: Speaker;
}
export async function call<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: object,
  { once, as }: Options = {},
): Promise<T> {
  let r: Response;
  const mine = turns;
  const { at, token, whose } = as ?? speaker ?? { at: serverNow() };
  /** An answer that comes after a change was meant for the person before. */
  const late = () => mine !== turns;
  try {
    r = await fetch(`${at}/api${path}`, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(method === 'GET' ? {} : { 'x-svalo': '1' }),
        ...(once ? { 'idempotency-key': once } : {}),
        // Only with the cookie; a token is always the person's own. Signing out ends whatever sign-in the browser has.
        ...(!at && whose && !token && path !== '/signout' ? { 'x-svalo-person': whose } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      credentials: at ? 'omit' : 'same-origin',
      // An answer that leads elsewhere would take the sign-in and the workouts along.
      redirect: 'error',
      cache: 'no-store',
      // A sync over a bad connection may take the whole minute the server gives it.
      signal: AbortSignal.timeout(path === '/sync' ? 65_000 : 30_000),
    });
  } catch {
    throw new ApiError(late() ? 'cancelled' : 'offline');
  }
  const answer = (await r.json().catch(() => null)) as {
    error?: {
      code: string;
      message: string;
      now?: unknown;
      until?: number;
      starts?: number;
      why?: string;
      with?: string;
      terms?: string;
      tomorrow?: boolean;
    };
  } | null;
  if (late()) throw new ApiError('cancelled');
  if (!as && answer?.error?.code === 'signed_out') ended();
  if (!r.ok || !answer || answer.error)
    throw new ApiError(
      answer?.error ? meant(answer.error) : r.status >= 500 || r.ok ? 'server' : 'offline',
      answer?.error?.message,
      answer?.error?.now,
      answer?.error?.until ?? answer?.error?.starts,
      answer?.error?.why ?? answer?.error?.with,
    );
  return answer as T;
}
/** A question without the sign-in, for what the server shows to everybody: it does not learn who asked. */
export async function callAsNobody<T>(path: string): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${serverNow()}/api${path}`, {
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-cache',
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new ApiError('offline');
  }
  const answer = r.ok ? ((await r.json().catch(() => null)) as T | null) : null;
  if (answer && typeof answer === 'object') return answer;
  throw new ApiError(r.status === 401 ? 'list_closed' : r.status === 404 ? 'not_found' : 'server');
}
/** A report to those who make the app (feedback/makers.ts). No sign-in goes along, because it is another server than the person's. */
export async function callMakers(method: 'PUT' | 'DELETE', id: string, body?: object): Promise<{ picture?: boolean }> {
  let blocked = false;
  const see = () => {
    blocked = true;
  };
  // The website of somebody else's server may be allowed to talk to that server only.
  if (!SHELL) document.addEventListener('securitypolicyviolation', see);
  let r: Response;
  try {
    r = await fetch(`${MAKERS}/api/reports/${id}`, {
      method,
      ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    // The browser tells of it just after it refused.
    if (!SHELL) await new Promise(ok => setTimeout(ok, 50));
    throw new ApiError(blocked ? 'blocked' : 'offline');
  } finally {
    if (!SHELL) document.removeEventListener('securitypolicyviolation', see);
  }
  if (r.ok) return (await r.json().catch(() => null)) ?? {};
  const answer = (await r.json().catch(() => null)) as { error?: { code: string } } | null;
  throw new ApiError(answer?.error ? known(answer.error.code) : 'server');
}
/** What a server says about itself. It learns nothing but that somebody asked. */
export const health = (at: string): Promise<{ version?: unknown; domain?: unknown }> =>
  fetch(`${at}/api/health`, { credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15_000) })
    .then(async r => (r.ok && ((await r.json()) as object | null)) || {})
    .catch(() => ({}));
/** Whether a Svalo server answers there. */
export const answers = async (at: string) => typeof (await health(at)).version === 'string';
/** Older servers take a wish they do not know and say nothing. */
export function atLeast(version: unknown, ...than: [number, number, number]): boolean {
  const is = String(version ?? '')
    .split('.')
    .map(n => Number.parseInt(n, 10) || 0);
  const k = than.findIndex((n, i) => (is[i] ?? 0) !== n);
  return k < 0 || (is[k] ?? 0) > than[k]!;
}
/** Gives a plain "not allowed"  the name of the thing that was refused, so that the person knows what to do. */
export const about = <T>(what: Refused, asked: Promise<T>): Promise<T> =>
  asked.catch(e => {
    throw e instanceof ApiError && e.code === 'forbidden' ? new ApiError(what, e.message) : e;
  });
/** An id as part of an address. Versions of exercises have characters that need it. */
export const part = (id: string) => encodeURIComponent(id);
/** A file of the app itself, from its own folder. */
export const fileBeside = (name: string): Promise<Blob> =>
  fetch(name).then(r => {
    if (!r.ok) throw new ApiError('offline');
    return r.blob();
  });
/** A small file that lies on a server beside the app. A website reads only its own. */
export const beside = (name: string, at: string): Promise<unknown> =>
  SHELL ? fetchOutside(`${at}/${name}`) : fetch(`/${name}`, { cache: 'no-cache' }).then(r => r.json());
