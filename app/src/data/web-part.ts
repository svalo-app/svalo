// The Android app fetches newer pages by itself: all of it happens in Web.java, which checks every file. The page only says what it wants, and that it is up.
import { APPLE, HOME } from '../config';
import { type Pages, pagesIn } from '../settings/newest';
import { fetchOutside } from './phone';

declare const __SHELL__: boolean;
/** The files of these pages, by name. */
declare const __FILES__: string[];
const HERE = typeof __FILES__ === 'undefined' ? [] : __FILES__;

interface WebPart {
  /** The version of the installed file, "1.2.18". */
  base: string;
  /** The web part on the screen: 2 for 1.2.18-2, 0 for the one that came with the file. */
  now: number;
  /** One that is here and waits for its first start. */
  next: number;
  /** When the official server last answered. 0: never. */
  heard: number;
  /** One that did not start here, until the person was told. */
  failed: number;
}
interface Web {
  state(): Promise<Partial<WebPart>>;
  look(o: { tapped: boolean; now: boolean; free: boolean }): Promise<void>;
  quiet(o: { on: boolean }): Promise<void>;
  start(): Promise<{ yes?: boolean }>;
  up(): Promise<void>;
  busy(o: { on: boolean }): Promise<void>;
  back(): Promise<void>;
  told(): Promise<void>;
  addListener(what: 'ready', f: () => void): Promise<unknown>;
}
/** The newest known, null in a browser and in an app somebody built, which has no such updates. */
export let part: WebPart | null = null;
/** So long the first screen has to stand without a fault. Java waits for 20 s. */
const STANDS = 2000;
let broke = false;
/** Something is wrong with the app itself. A new web part that says so at its start is taken back. */
export function broken() {
  broke = true;
}

async function web<T>(use: (p: Web) => Promise<T>): Promise<T | undefined> {
  if (!__SHELL__ || APPLE) return undefined;
  const { registerPlugin } = await import('@capacitor/core');
  try {
    return await use(registerPlugin<Web>('Web'));
  } catch {
    return undefined; // the app goes on with the pages it has
  }
}
async function learn() {
  const a = await web(p => p.state());
  const now = a?.now ?? 0;
  // At its own first start a web part still waits for its word that it is up. That is no newer one.
  const next = a?.next === now ? 0 : (a?.next ?? 0);
  part = a?.base ? { base: a.base, now, next, heard: a.heard ?? 0, failed: a.failed ?? 0 } : null;
}
let news = () => {};
/** Java brings up to this much on any connection (LIGHT in WebFetch.java). */
export const LIGHT = 3 * 2 ** 20;
/** Newer pages that Java left on the server because they are larger. */
export let large: Pages | null = null;
let asked = Number.NEGATIVE_INFINITY;
/** Asks for newer pages, at most twice an hour unless somebody asked (now) or wants it whatever its size (tapped). Large files wait for a connection that surely costs nothing, or for a tap: Android names the kind of connection only to apps with a permission, and this one does not have it. */
export async function lookForPart(tapped = false, now = false) {
  const { type } = (navigator as { connection?: { type?: string } }).connection ?? {};
  await web(p => p.look({ tapped, now, free: type === 'wifi' || type === 'ethernet' }));
  await learn();
  if (!part || part.next) {
    large = null;
    return;
  }
  if (tapped || (!now && performance.now() - asked < 18e5)) return;
  asked = performance.now();
  const there = pagesIn(await fetchOutside(`${HOME}/web/${part.base}.json`).catch(() => null), HERE);
  large = there && there.sub > part.now && there.bytes > LIGHT ? there : null;
}
/** changed: something new is known. */
export async function watchPart(changed: () => void) {
  if (!__SHELL__ || APPLE) return; // the App Store brings every new version
  news = changed;
  await learn();
  changed();
  await web(p => p.addListener('ready', () => void learn().then(changed)));
}
/** Once the first screen has stood for a while. */
export function standsUp() {
  if (!__SHELL__ || APPLE) return;
  addEventListener('error', broken);
  setTimeout(() => {
    removeEventListener('error', broken);
    if (broke) return;
    void web(p => p.up())
      .then(learn)
      .then(news);
  }, STANDS);
}
/** False when there is none, or the phone knows of a workout. */
export const startPart = async () => (await web(p => p.start()))?.yes === true;
export const backToFile = () => web(p => p.back());
/** While a workout is open no other pages start, also not after the phone closed the app. */
export const workoutOpen = (on: boolean) => web(p => p.busy({ on }));
/** Java looks by itself after a start, also when the page is broken, unless it was told not to. */
export const lookNoMore = (on: boolean) => web(p => p.quiet({ on }));
export async function toldFailed() {
  if (part) part.failed = 0;
  await web(p => p.told());
}
