import { APP_ID } from '../config';

/** What a server says about the newest Android app, in svalo-app.json beside the file itself. */
export interface Newest {
  /** Another app would be installed beside this one, and not over it. */
  id: string;
  versionName: string;
  versionCode: number;
  size: number;
}
/** Null when it is not there, or is something else, such as a page saying "not found". */
export function newestIn(o: unknown): Newest | null {
  const n = o as Partial<Newest> | null;
  return n?.id === APP_ID && typeof n.versionName === 'string' && Number.isInteger(n.versionCode) && Number.isFinite(n.size)
    ? (n as Newest)
    : null;
}
/** Newer pages on the server, and how many bytes of them this phone does not have. */
export interface Pages {
  sub: number;
  bytes: number;
}
/** Reads the list of the newest pages only to say how large they are. Whether it is to be believed, Java decides. here: the files these pages came with. */
export function pagesIn(o: unknown, here: readonly string[]): Pages | null {
  try {
    const { sub, files } = JSON.parse(atob((o as { m: string }).m)) as { sub: number; files: { name: string; packed: number }[] };
    // Every file has a print of its content in its name, only the icons and the page itself do not.
    const bytes = files.filter(f => !here.includes(f.name) && !f.name.startsWith('icons/')).reduce((n, f) => n + f.packed, 0);
    return Number.isInteger(sub) && Number.isFinite(bytes) ? { sub, bytes } : null;
  } catch {
    return null;
  }
}
/** start: it is here already and one tap starts it. fetch: newer pages, too large to come without being asked for. file: an Android file to download. wait: there is none yet. */
/** id: another one for every newer version, so that a notice that was closed stays closed until the next. */
export type Update = { id: string; must: boolean } & (
  | { how: 'start' | 'wait' }
  | { how: 'file'; version: string }
  | { how: 'fetch'; bytes: number }
);
/** refused: the server no longer understands this version, so nothing is synced until the update. waiting: which new website is ready, '' = none. build: the installed Android app, 0 in a browser. */
export function updateFor(o: {
  shell: boolean;
  build: number;
  newest: Newest | null;
  waiting: string;
  refused: boolean;
  /** The Android app: newer pages that are here already, by their number, '' = none. */
  pages?: string;
  /** The same, but still on the server. */
  large?: { id: string; bytes: number } | null;
}): Update | null {
  const must = o.refused;
  // That nothing is synced any more is news again, also to whoever closed the notice before.
  const id = (of: string | number) => `${of}${must ? '!' : ''}`;
  if (!o.shell) return o.waiting || must ? { how: 'start', id: id(o.waiting), must } : null;
  if (o.newest && o.build && o.newest.versionCode > o.build)
    return { how: 'file', version: o.newest.versionName, id: id(o.newest.versionCode), must };
  if (o.pages) return { how: 'start', id: id(o.pages), must };
  if (o.large) return { how: 'fetch', bytes: o.large.bytes, id: id(o.large.id), must };
  return must ? { how: 'wait', id: id(o.build), must } : null;
}
