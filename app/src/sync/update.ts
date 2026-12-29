// New versions. The web app's service worker fetches them in the background and they start when nobody is in the middle of a workout. The Android app does the same with its pages (data/web-part.ts), and hears of a newer file.
import { HOME, NEWS, OFFICIAL, SHELL, VERSION } from '../config';
import { appBuild } from '../data/phone';
import { large, lookForPart, lookNoMore, part, startPart, toldFailed, watchPart, workoutOpen } from '../data/web-part';
import { t } from '../i18n/i18n';
import { type Newest, newestIn, updateFor } from '../settings/newest';
import { onUpdate, redraw, S, saves, say, settle, update } from '../shared/store';
import { fromStore, learnAndroid } from '../shared/version';
import { signedIn } from './account';
import { serverNow } from './address';
import { beside } from './api';

const FILE = 'svalo-app';
/** The server that has the newest one. */
let from = '';
export const apk = () => `${from}/${FILE}.apk`;
/** The server the file comes from, when it is not the official one. */
export const strangeSource = () => (SHELL && from && from !== HOME && from !== NEWS ? from : '');
const HOUR = 36e5;

export let newest: Newest | null = null;
/** The number of the installed app, in the Android app only. */
let build = 0;
let asked = Number.NEGATIVE_INFINITY;
/** The official server first, then the person's own. The first that has a newer one is enough. The other way round, another server could hide a repair behind a higher number and offer a file of its own. An app somebody built asks where its maker said, or else only the server it is signed in to. */
const sources = () => {
  if (!SHELL) return [''];
  if (OFFICIAL) return [...new Set([HOME, serverNow()])];
  if (NEWS) return [NEWS];
  return signedIn() ? [serverNow()] : [];
};
/** Who is asked for newer versions of the Android app. What Google Play has put here gets only its pages from us. */
export const asksAt = () => (!SHELL ? [] : !fromStore() ? sources() : part ? [HOME] : []);
/** Asks which Android app is the newest, at most twice an hour unless somebody tapped. What Google Play has put here, it also updates. True when somebody answered. */
export async function askNewest(tapped = false): Promise<boolean> {
  if (!tapped && performance.now() - asked < HOUR / 2) return false;
  asked = performance.now();
  await learnAndroid();
  if (fromStore()) return false;
  let heard = false;
  let found: Newest | null = null;
  build ||= await appBuild().catch(() => 0);
  for (const at of sources()) {
    const n = await beside(`${FILE}.json`, at).then(newestIn, () => null);
    if (!n) continue;
    heard = true;
    if (n.versionCode <= build) continue;
    found = n;
    from = at;
    break;
  }
  // Not one from a server this phone has left
  if (heard) {
    newest = found;
    redraw();
  }
  if (!heard) asked = Number.NEGATIVE_INFINITY; // no connection, or no such file yet: the next look asks again
  return heard;
}

let worker: ServiceWorkerRegistration | undefined;
const waiting = () => (navigator.serviceWorker?.controller && worker?.waiting) || null;
/** Which one waits: every build keeps its files in a cache with a name of its own. */
let which = '';
async function name() {
  const all = await caches.keys().catch(() => []);
  which = all
    .filter(k => k !== 'svalo-later')
    .sort()
    .join();
  redraw();
}
let refused = false;
/** The server said whether it still understands this version. */
export function serverRefuses(on: boolean) {
  if (refused === on) return;
  refused = on;
  if (on) {
    if (!S.live) say(t('error.update_app'));
    asked = Number.NEGATIVE_INFINITY;
    look();
  }
  redraw();
}
/** "1.2.18-3" once these pages are on the phone. Those that did not start here are not offered again. Java gives them one more try by itself. */
const pages = () => {
  const next = part?.next ? `${part.base}-${part.next}` : '';
  return next === S.settings.pagesFailed ? '' : next;
};
/** The same for those that are still on the server. */
const bigPages = () => {
  const id = part && large ? `${part.base}-${large.sub}` : '';
  return large && id !== S.settings.pagesFailed ? { id, bytes: large.bytes } : null;
};
export const updateNow = () =>
  updateFor({ shell: SHELL, build, newest, waiting: waiting() ? which : '', refused, pages: pages(), large: bigPages() });
/** Large pages are on their way, because somebody tapped. */
export let fetching = false;
export async function fetchPages() {
  if (fetching) return;
  fetching = true;
  redraw();
  await lookForPart(true);
  fetching = false;
  if (!part?.next) say(t('update.not_here'));
  redraw();
}

const reload = () => {
  // What could not be saved is only here, so this page goes on until it is.
  void settle().then(() => saves === 'yes' && location.reload());
};
/** Starts the version that waits. Without one, opening the page again fetches it. */
export function startNewer() {
  const next = waiting();
  if (SHELL && pages()) void settle().then(async () => saves === 'yes' && (await startPart()));
  else if (next) next.postMessage('start');
  else reload();
}
/** Somebody asks whether there is something newer. What is large still waits for a tap of its own. */
export async function lookNow(): Promise<'new' | 'none' | 'silent'> {
  const before = part?.heard ?? 0;
  const file = await askNewest(true);
  await lookForPart(false, true);
  update(s => {
    s.settings.updateClosed = ''; // asked for again
  });
  const u = updateNow();
  if (u && u.how !== 'wait') return 'new';
  return file || (part?.heard ?? 0) > before ? 'none' : 'silent';
}
function look() {
  if (SHELL) {
    if (S.settings.noLook) return;
    void askNewest();
    void lookForPart().then(redraw);
  } else void worker?.update().catch(() => {}); // offline
}

function watchPages() {
  void watchPart(() => {
    if (part?.failed) {
      const version = `${part.base}-${part.failed}`;
      say(t('update.failed', { version, now: VERSION }));
      // Remembered before Java forgets it.
      update(s => {
        s.settings.pagesFailed = version;
      });
      void settle().then(toldFailed);
    }
    redraw();
  });
  // Java starts other pages only while no workout is open, and forgets after some hours that there is one.
  let open = false;
  let said = 0;
  const tell = () => {
    if (open === !!S.live && (!open || Date.now() - said < HOUR)) return;
    open = !!S.live;
    said = Date.now();
    void workoutOpen(open);
  };
  void workoutOpen((open = !!S.live));
  said = Date.now();
  onUpdate(tell);
  let quiet = !!S.settings.noLook;
  void lookNoMore(quiet);
  onUpdate(() => {
    if (quiet !== !!S.settings.noLook) void lookNoMore((quiet = !quiet));
  });
}
export function watchForUpdates() {
  // An app that is never closed hears of a new version too.
  document.addEventListener('visibilitychange', () => !document.hidden && look());
  setInterval(() => !document.hidden && look(), HOUR);
  if (SHELL) {
    watchPages();
    return look();
  }
  if (!('serviceWorker' in navigator)) return;
  let first = !navigator.serviceWorker.controller;
  let turning = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (turning) return;
    if (first) {
      first = false; // the very first one only starts to look after this page
      return;
    }
    turning = true;
    reload();
  });
  navigator.serviceWorker
    .register('sw.js')
    .then(r => {
      worker = r;
      const ready = () => {
        if (!waiting()) return;
        // A page that has just been opened has nothing to lose. Later the person decides, on the start screen.
        if (performance.now() < 5000 && !S.live) startNewer();
        else void name();
      };
      ready();
      r.addEventListener('updatefound', () => r.installing?.addEventListener('statechange', ready));
    })
    .catch(() => {
      // Private windows refuse it. The app works, but only online.
    });
}
