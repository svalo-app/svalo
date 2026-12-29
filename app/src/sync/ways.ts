// What a server offers for signing in. All of it is off until whoever runs it sets it up. See "Password, Google, and the Android app" in docs/api.md.
import { redraw } from '../shared/store';
import { ApiError, call } from './api';

export interface Ways {
  /** The Android app may sign in through the browser. */
  app: boolean;
  /** A code by e-mail lets people in. */
  mail: boolean;
  password: boolean;
}
export const NONE: Ways = { app: false, mail: false, password: false };
/** As last heard, by the server's address. */
const heard = new Map<string, Ways>();
export const waysAt = (at: string): Ways | undefined => heard.get(at);
export async function askWays(at: string): Promise<Ways> {
  let ways = NONE;
  try {
    const a = await call<{ [k in keyof Ways]?: unknown }>('GET', '/ways', undefined, { as: { at } });
    ways = { app: a.app === true, mail: a.mail === true, password: a.password === true };
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'not_found') throw e; // an older server
  }
  heard.set(at, ways);
  redraw();
  return ways;
}
