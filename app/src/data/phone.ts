// What only the installed app can do, on Android or an iPhone. In the browser every function here does the nearest thing a page can.
// The build sets __SHELL__, and leaves the plugins out of the web version.
declare const __SHELL__: boolean;
declare const __APPLE__: boolean;
/** The parts of the iPhone app are in ios/xcode/App/App/Svalo. */
const apple = typeof __APPLE__ !== 'undefined' && __APPLE__;
const shell = typeof __SHELL__ !== 'undefined' && __SHELL__;
const COPY = 'svalo-copy.json';

/** Calls f on the phone's Back button. f answers false when there is nothing left to close, and the app goes to the background. */
export async function onBackButton(f: () => boolean) {
  if (!__SHELL__) return;
  const { App } = await import('@capacitor/app');
  await App.addListener('backButton', () => {
    if (!f()) void App.minimizeApp();
  });
}
/** The number of the installed Android app. It grows with every version. */
export async function appBuild(): Promise<number> {
  if (!__SHELL__) return 0;
  const { App } = await import('@capacitor/app');
  return Number((await App.getInfo()).build) || 0;
}
/** "16", asked from the phone itself: what the browser says about it is made up. store: Google Play or the App Store put the app here, and updates it. words: this build comes from one of them, whose rules allow no link to paying elsewhere, only words. An app that doesn't say so is taken for one. */
export async function phoneSystem(): Promise<{ version: string; store: boolean; words: boolean }> {
  if (!__SHELL__) return { version: '', store: false, words: false };
  const { registerPlugin } = await import('@capacitor/core');
  // Every iPhone gets its updates from the App Store or TestFlight.
  if (apple)
    return {
      version: (await registerPlugin<{ iphone(): Promise<{ version?: string }> }>('Phone').iphone()).version ?? '',
      store: true,
      words: true,
    };
  const a = await registerPlugin<{ android(): Promise<{ version?: string; store?: boolean; play?: boolean }> }>(
    'Phone',
  ).android();
  return { version: a.version ?? '', store: a.store === true, words: a.play !== false };
}
/** Megabytes held by the pages' scripts and by the app around them. The process that draws the pages belongs to Android, and no app may look into it. Null in a browser. */
export async function memory(): Promise<{ page: number; app: number } | null> {
  if (!__SHELL__ || apple) return null; // the pages of an iPhone don't know theirs
  const { registerPlugin } = await import('@capacitor/core');
  const { mb } = await registerPlugin<{ memory(): Promise<{ mb: number }> }>('Phone').memory();
  const heap = (performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
  return { page: Math.round(heap / 2 ** 20), app: mb };
}
/** Android shows what was copied on the screen, unless it is marked as secret. False outside the app: there a page can only copy. */
export async function copySecret(text: string): Promise<boolean> {
  if (!__SHELL__) return false;
  const { registerPlugin } = await import('@capacitor/core');
  await registerPlugin<{ copySecret(o: { text: string }): Promise<void> }>('Phone').copySecret({ text });
  return true;
}
/** A file of the server that a page of another address may not read. The phone itself may. An answer that leads elsewhere is not followed. */
export async function fetchOutside(url: string): Promise<unknown> {
  if (!__SHELL__) return null;
  const { CapacitorHttp } = await import('@capacitor/core');
  const { status, data } = await CapacitorHttp.get({
    url,
    // Without a name of our own Android adds the model of the phone
    headers: { 'cache-control': 'no-cache', 'user-agent': 'Svalo' },
    disableRedirects: true,
    connectTimeout: 15_000,
    readTimeout: 30_000,
  });
  return status === 200 ? (typeof data === 'string' ? JSON.parse(data) : data) : null;
}
interface Outside {
  url: string;
  method: string;
  headers: Record<string, string>;
  data?: unknown;
}
/** A request to another service by the phone itself, which the page may not make. An answer that leads elsewhere is not followed. */
export async function requestOutside(o: Outside): Promise<{ status: number; data: unknown; header: (name: string) => string }> {
  if (!__SHELL__) throw new Error('only in the Android app');
  const { CapacitorHttp } = await import('@capacitor/core');
  const r = await CapacitorHttp.request({ ...o, disableRedirects: true, connectTimeout: 15_000, readTimeout: 30_000 });
  const header = (name: string) => String(Object.entries(r.headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1] ?? '');
  let { data } = r;
  if (typeof data === 'string')
    try {
      data = JSON.parse(data);
    } catch {
      data = null; // a page instead of an answer
    }
  return { status: r.status, data, header };
}
/** Keeps a second copy of everything beside the database, in case the phone clears the web storage. */
export const writeCopy = (text: string) => (__SHELL__ ? inTurn(() => copy(text)) : Promise.resolve());
/** Where the phone's own files lie that no backup takes. On Android the rules in res/xml keep everything out but one file; on an iPhone the folder does (Backup.swift). */
const home = async () => {
  const { Directory } = await import('@capacitor/filesystem');
  return apple ? Directory.LibraryNoCloud : Directory.Data;
};
async function copy(text: string) {
  const { Filesystem, Encoding } = await import('@capacitor/filesystem');
  // Written under another name first, so that a phone that dies halfway leaves the old copy whole.
  const directory = await home();
  await Filesystem.writeFile({ path: `${COPY}.new`, data: text, directory, encoding: Encoding.UTF8 });
  await Filesystem.deleteFile({ path: COPY, directory }).catch(() => {}); // none yet
  await Filesystem.rename({ from: `${COPY}.new`, to: COPY, directory, toDirectory: directory });
}
export async function readCopy(): Promise<string | null> {
  if (!__SHELL__) return null;
  const { Filesystem, Encoding } = await import('@capacitor/filesystem');
  const directory = await home();
  for (const path of [COPY, `${COPY}.new`]) {
    try {
      const { data } = await Filesystem.readFile({ path, directory, encoding: Encoding.UTF8 });
      if (typeof data === 'string') return data;
    } catch {
      // Not there; the other name may be.
    }
  }
  return null;
}
/** The one file that may go into a backup: Google's, see res/xml, or the one an iPhone makes of itself. It is there only while the person said yes. */
const CLOUD = 'backup/svalo.json';
/** A file without records. It takes the place of the full one: nothing promises that a missing file is dropped from the last backup. */
const NOTHING = JSON.stringify({ app: 'svalo', v: 1, at: 0, records: [] });
/** One after the other: two copies at once can leave none, and emptying must never be overtaken by an older write. */
let last: Promise<unknown> = Promise.resolve();
const inTurn = (f: () => Promise<void>): Promise<void> => {
  const done = last.then(f);
  last = done.catch(() => {});
  return done;
};
/** The unfinished file stays outside the folder that may be taken. */
const HALF = 'svalo-cloud.new';
/** text is asked for only when its turn comes, because the answer may have changed while it waited. '' = nothing may stay there. */
export async function writeCloud(text: () => string) {
  if (!__SHELL__) return;
  await inTurn(async () => {
    const full = text();
    if (!full) return empty();
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const directory = Directory.Data;
    const outside = await home();
    await Filesystem.writeFile({ path: HALF, data: full, directory: outside, encoding: Encoding.UTF8 });
    await Filesystem.mkdir({ path: 'backup', directory, recursive: true }).catch(() => {}); // there already
    await Filesystem.deleteFile({ path: CLOUD, directory }).catch(() => {}); // none yet
    await Filesystem.rename({ from: HALF, to: CLOUD, directory: outside, toDirectory: directory });
  });
}
async function empty() {
  const now = await readCloud();
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  const directory = Directory.Data;
  await Filesystem.deleteFile({ path: HALF, directory: await home() }).catch(() => {}); // none
  if (now === null || now === NOTHING) return;
  // Written straight over it. On a full phone even that can fail, then it is better gone than full.
  await Filesystem.writeFile({ path: CLOUD, data: NOTHING, directory, encoding: Encoding.UTF8 }).catch(() =>
    Filesystem.deleteFile({ path: CLOUD, directory }),
  );
}
export const emptyCloud = () => writeCloud(() => '');
/** What a backup brought back to a new phone, or what lies there now. */
export async function readCloud(): Promise<string | null> {
  if (!__SHELL__) return null;
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  try {
    const { data } = await Filesystem.readFile({ path: CLOUD, directory: Directory.Data, encoding: Encoding.UTF8 });
    return typeof data === 'string' ? data : null;
  } catch {
    return null; // never said yes
  }
}
/** Longer than the undo of "Delete everything" is offered. */
const UNDO_OVER = 10_000;
const FORGET = 'svalo-forget';
const flag = (on: boolean) => {
  try {
    if (on) localStorage.setItem(FORGET, '1');
    else localStorage.removeItem(FORGET);
  } catch {
    // Then it is only done while the app stays open.
  }
};
/** Removes them once an undo is no longer offered, also when the app is closed before that. Returns how to keep them. */
export function forgetSoon(after = () => {}): () => void {
  flag(true);
  const timer = setTimeout(() => {
    flag(false);
    void forgetFiles();
    after();
  }, UNDO_OVER);
  return () => {
    clearTimeout(timer);
    flag(false);
  };
}
/** At the start: what was still to be removed when the app was closed. True when there was something. */
export async function forgetNow(): Promise<boolean> {
  let due = false;
  try {
    due = localStorage.getItem(FORGET) !== null;
  } catch {
    // Nothing can be remembered here.
  }
  if (!due) return false;
  await forgetFiles();
  flag(false);
  return true;
}
/** Removes the second copy and every file that was handed out. */
export async function forgetFiles() {
  if (!__SHELL__) return;
  await emptyCloud();
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const directory = await home();
  for (const path of [COPY, `${COPY}.new`]) await Filesystem.deleteFile({ path, directory }).catch(() => {}); // none
  const { files } = await Filesystem.readdir({ path: '', directory: Directory.Cache }).catch(() => ({ files: [] }));
  for (const f of files)
    if (f.name.startsWith('svalo-')) await Filesystem.deleteFile({ path: f.name, directory: Directory.Cache }).catch(() => {});
}
/** iPads call themselves Macs and are left out: nobody looked at their steps yet. */
export const onIphone = (agent = navigator.userAgent) => /iPhone/.test(agent);
/** An iPad calls itself a Mac, but no Mac has a screen for fingers. */
const onIpad = () => /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
/** A download in a web app on the Home Screen opens a page without a way back (WebKit bugs 236943 and 290847), so there the share sheet takes the file: "Save to Files", "Save Image". False: not handed over. */
async function sheetOnIphone(name: string, b: Blob): Promise<boolean> {
  if (!(onIphone() || onIpad()) || !matchMedia('(display-mode: standalone)').matches) return false;
  const files = [new File([b], name, { type: b.type })];
  if (!navigator.canShare?.({ files })) return false;
  try {
    await navigator.share({ files });
    return true;
  } catch (e) {
    return (e as Error).name === 'AbortError'; // closed without choosing
  }
}
/** Hands a file to the person: a download in the browser, the share sheet on the phone. */
export async function giveFile(name: string, text: string, type = 'application/json') {
  if (__SHELL__) {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    await Share.share({ files: [uri] }).catch(() => {}); // closed without choosing
    return;
  }
  const b = new Blob([text], { type });
  if (!(await sheetOnIphone(name, b))) download(name, b);
}
/** The data of a picture as the phone's plugin takes it. */
const base64 = (b: Blob) =>
  new Promise<string>((done, failed) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result).split(',')[1]!);
    r.onerror = () => failed(r.error);
    r.readAsDataURL(b);
  });
const download = (name: string, b: Blob) => {
  const url = URL.createObjectURL(b);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1e4);
};
/** What became of a picture. 'sent': the list of apps was open, what the person did there is not known. */
type Given = 'saved' | 'sent' | 'failed';
/** Opens the phone's own list of apps with a picture. A browser without one downloads it. */
export async function sendPicture(name: string, b: Blob): Promise<Given> {
  try {
    if (__SHELL__) {
      const { Filesystem, Directory } = await import('@capacitor/filesystem');
      const { Share } = await import('@capacitor/share');
      const { uri } = await Filesystem.writeFile({ path: name, data: await base64(b), directory: Directory.Cache });
      await Share.share({ files: [uri] }).catch(() => {}); // closed without choosing
      return 'sent';
    }
    const files = [new File([b], name, { type: b.type })];
    if (navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files });
      } catch (e) {
        // Closed without choosing, or already open after a second tap. Anything else is a refusal, and is said.
        if (!['AbortError', 'InvalidStateError'].includes((e as Error).name)) return 'failed';
      }
      return 'sent';
    }
    download(name, b);
    return 'saved';
  } catch {
    return 'failed';
  }
}
/** Puts a picture among the phone's pictures. Android 10 and older would need a permission for that, and an iPhone has "Save Image" in its list, so there the list of apps opens. */
export async function storePicture(name: string, b: Blob): Promise<Given> {
  if (!__SHELL__) {
    if (await sheetOnIphone(name, b)) return 'sent';
    download(name, b);
    return 'saved';
  }
  if (apple) return sendPicture(name, b);
  try {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const path = `Pictures/${name}`;
    await Filesystem.writeFile({ path, data: await base64(b), directory: Directory.ExternalStorage });
    return 'saved';
  } catch {
    return sendPicture(name, b);
  }
}
/** Whether there is a sheet to share with. Elsewhere a link can only be copied. */
export const canGive = () => shell || !!navigator.share;
/** Opens the phone's own sheet for sending a link. False when that did not work. Closed without choosing counts as done. */
export async function giveLink(url: string): Promise<boolean> {
  if (__SHELL__) {
    const { Share } = await import('@capacitor/share');
    await Share.share({ url }).catch(() => {});
    return true;
  }
  try {
    await navigator.share({ url });
    return true;
  } catch (e) {
    return (e as Error).name === 'AbortError';
  }
}
let arrived: (url: string) => void = () => {};
/** Calls f with every address the installed app is opened with, also the one that started it. The address is only text: it is never loaded. */
export async function onAddress(f: (url: string) => void) {
  if (!__SHELL__) return;
  arrived = f;
  const { App } = await import('@capacitor/app');
  await App.addListener('appUrlOpen', ({ url }) => f(url));
}
/** The window that was opened last. An older one closes when a new one opens, and that must not end the new round. */
let signIns = 0;
/**
 * Opens a page where somebody signs in, and comes back to the app by the address `back`. Android opens the browser, and the way back opens the app.
 * An iPhone shows Safari's own window over the app: Apple refuses apps that send people away to sign in. Passkeys and passwords are the same there.
 * gone: that window was closed without coming back. On Android nobody hears of that.
 */
export async function openToSignIn(url: string, back: string, gone = () => {}) {
  if (__SHELL__ && apple) {
    const { registerPlugin } = await import('@capacitor/core');
    const sheet = registerPlugin<{ open(o: { url: string; back: string }): Promise<{ url?: string; outside?: boolean }> }>(
      'SignIn',
    );
    // outside: no such window, so Safari itself was opened, and the way back opens the app.
    const mine = ++signIns;
    const closed = () => void (mine === signIns && gone());
    void sheet.open({ url, back }).then(a => (a.url ? arrived(a.url) : a.outside || closed()), closed);
  } else window.open(url, '_blank');
}
/** Asks the browser not to clear the storage when space runs low. */
export const keepStorage = () => {
  if (!shell) void navigator.storage?.persist?.().catch(() => {});
};
/** Clock and battery of the phone in a colour that can be read on the app's own theme. */
export async function matchBars(theme: 'auto' | 'light' | 'dark') {
  if (!__SHELL__) return;
  const { SystemBars, SystemBarsStyle } = await import('@capacitor/core');
  const { Dark, Default, Light } = SystemBarsStyle;
  await SystemBars.setStyle({ style: theme === 'auto' ? Default : theme === 'dark' ? Dark : Light }).catch(() => {}); // only a colour
}

interface RestAlarm {
  set(o: { ms: number; name: string; over?: string }): Promise<void>;
  /** Only in the iPhone app. */
  ring(): Promise<void>;
  clear(): Promise<void>;
  awake(o: { on: boolean }): Promise<void>;
}
let plugin: RestAlarm | undefined;
async function restAlarm(use: (p: RestAlarm) => Promise<void>) {
  const { registerPlugin } = await import('@capacitor/core');
  plugin ??= registerPlugin<RestAlarm>('RestAlarm');
  await use(plugin).catch(() => {}); // the page still rings while it is on the screen
}
/** Rings after this many ms when the app is not on the screen then. null: no more. name: what the phone calls the countdown, over: what an iPhone says at its end. */
export async function alarmIn(ms: number | null, name: string, over: string) {
  if (!__SHELL__) return;
  await restAlarm(p => (ms == null ? p.clear() : p.set({ ms: Math.max(0, Math.round(ms)), name, ...(apple ? { over } : {}) })));
}

/** The sound and the vibration of the page itself. On an iPhone a page cannot vibrate, and the silent switch would mute it, headphones too. False: the page does it. */
export function ringPhone(): boolean {
  if (__SHELL__ && apple) void restAlarm(p => p.ring());
  return shell && apple;
}

interface LockLog {
  show(o: { plan: string }): Promise<{ late: boolean }>;
  taps(): Promise<{ taps: string }>;
  taken(o: { upTo: number }): Promise<void>;
  clear(): Promise<void>;
  allowed(): Promise<{ on: boolean }>;
  ask(): Promise<{ on: boolean }>;
  settings(): Promise<void>;
  addListener(name: 'tap', f: () => void): Promise<unknown>;
}
let lockLog: LockLog | undefined;
async function lockScreen(): Promise<{ p: LockLog }> {
  const { registerPlugin } = await import('@capacitor/core');
  // Wrapped, because a plugin answers to every name, "then" too, and a promise would wait for that one.
  return { p: (lockLog ??= registerPlugin<LockLog>('LockLog')) };
}
/** Shows the workout in a notification. False: there are taps that are not in this plan yet, and it was not taken. */
export const lockShow = async (plan: string) => !__SHELL__ || !(await (await lockScreen()).p.show({ plan })).late;
/** Taps on the notification that were not confirmed yet, the oldest first. */
export const lockTaps = async () => (__SHELL__ ? (await (await lockScreen()).p.taps()).taps : '');
export const lockTaken = async (upTo: number) => __SHELL__ && (await lockScreen()).p.taken({ upTo });
export const lockClear = async () => {
  if (__SHELL__) await (await lockScreen()).p.clear();
};
export const onLockTap = async (f: () => void) => {
  if (__SHELL__) await (await lockScreen()).p.addListener('tap', f);
};
/** Whether Android shows the app's notifications. ask: with its question, if it still asks one. */
export const lockAllowed = async (ask = false) => {
  if (!__SHELL__) return false;
  const { p } = await lockScreen();
  return (await (ask ? p.ask() : p.allowed())).on;
};
export const lockSettings = async () => {
  if (__SHELL__) await (await lockScreen()).p.settings().catch(() => {}); // some phones have no such page
};
type Lock = { release(): Promise<void> };
let lock: Promise<Lock | null> | null = null;
/** The screen does not go dark by itself. The browser lets go of it when the page is hidden, so ask again after that. */
export async function screenOn(on: boolean) {
  if (__SHELL__) return restAlarm(p => p.awake({ on }));
  const w = (navigator as { wakeLock?: { request(t: 'screen'): Promise<Lock> } }).wakeLock;
  const old = lock;
  lock = on && w ? w.request('screen').catch(() => null) : null; // refused: the screen may go dark
  await (await old)?.release().catch(() => {});
}
