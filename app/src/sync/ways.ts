// What a server offers for signing in. All of it is off until whoever runs it sets it up. See "Password, Google, and the Android app" in docs/api.md.
import { redraw } from '../shared/store';
import { ApiError, call } from './api';

export interface Ways {
  /** The Android app may sign in through the browser. */
  app: boolean;
  /** A code by e-mail lets people in. */
  mail: boolean;
  password: boolean;
  /** Anybody may make an account: the version of the terms that they say yes to. '' = only with an invite. */
  signup: string;
  /** People can pay here. 'test': not with real money. */
  pay: 'real' | 'test' | '';
  /** In each currency that people can pay in here. */
  prices: Price[];
}
export interface Price {
  currency: (typeof CURRENCIES)[number];
  /** In cents or hellers. 0: not sold. */
  year: number;
  month: number;
}
const CURRENCIES = ['EUR', 'CZK'] as const;
export const NONE: Ways = { app: false, mail: false, password: false, signup: '', pay: '', prices: [] };
/** As last heard, by the server's address. */
const heard = new Map<string, Ways>();
export const waysAt = (at: string): Ways | undefined => heard.get(at);
export async function askWays(at: string): Promise<Ways> {
  let ways = NONE;
  try {
    const a = await call<{ [k in keyof Ways]?: unknown }>('GET', '/ways', undefined, { as: { at } });
    const terms = (a.signup as { terms?: unknown } | null | undefined)?.terms;
    const pay = a.pay as { test?: unknown; prices?: unknown } | null | undefined;
    const cents = (much: unknown) => (typeof much === 'number' && Number.isInteger(much) && much > 0 ? much : 0);
    ways = {
      app: a.app === true,
      mail: a.mail === true,
      password: a.password === true,
      signup: typeof terms === 'string' ? terms : '',
      pay: !pay ? '' : pay.test === false ? 'real' : 'test',
      prices: CURRENCIES.flatMap(currency => {
        const p = Array.isArray(pay?.prices) ? pay.prices.find(one => one?.currency === currency) : null;
        const [year, month] = [cents(p?.year), cents(p?.month)];
        return year || month ? [{ currency, year, month }] : [];
      }),
    };
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'not_found') throw e; // an older server
  }
  heard.set(at, ways);
  redraw();
  return ways;
}
