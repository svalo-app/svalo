// Where records are kept: the browser's database, or its small storage when that is refused. Nothing else in the app touches either.
import { keyOf, type Rec } from './records';

export interface Disk {
  /** For the settings screen and for tests. */
  readonly name: 'database' | 'small storage' | 'memory';
  all(): Promise<Rec[]>;
  /** All of it or nothing. */
  write(put: Rec[], drop: string[]): Promise<void>;
}
/** The part of localStorage that is used. */
export type Small = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

const DB = 'svalo';
const STORE = 'records';

function connect(idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((done, fail) => {
    const open = idb.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => fail(open.error);
    open.onblocked = () => fail(new Error('blocked'));
    open.onsuccess = () => done(open.result);
  });
}
async function database(idb: IDBFactory): Promise<Disk> {
  let db: IDBDatabase | null = null;
  const ready = async () => {
    if (db) return db;
    const now = await connect(idb);
    // A newer version of the app in another tab may need to change the database.
    now.onversionchange = () => {
      now.close();
      db = null;
    };
    now.onclose = () => {
      db = null;
    };
    db = now;
    return now;
  };
  /** Phones cut the connection now and then, mostly in the background. Then a new one is made. */
  const transaction = async (mode: IDBTransactionMode) => {
    // "strict": the phone reports success only once it is really on the disk.
    const begin = async () => (await ready()).transaction(STORE, mode, { durability: 'strict' });
    try {
      return await begin();
    } catch {
      db = null;
      return begin();
    }
  };
  await ready();
  return {
    name: 'database',
    all: async () => {
      const q = (await transaction('readonly')).objectStore(STORE).getAll();
      return new Promise((ok, no) => {
        q.onsuccess = () => ok(q.result as Rec[]);
        q.onerror = () => no(q.error);
      });
    },
    write: async (put, drop) => {
      const t = await transaction('readwrite');
      const s = t.objectStore(STORE);
      for (const r of put) s.put(r, keyOf(r));
      for (const k of drop) s.delete(k);
      return new Promise((ok, no) => {
        t.oncomplete = () => ok();
        t.onabort = () => no(t.error ?? new Error('aborted'));
      });
    },
  };
}

const PREFIX = 'svalo:';
export function smallDisk(ls: Small): Disk {
  return {
    name: 'small storage',
    all: async () => {
      const out: Rec[] = [];
      for (let i = 0; i < ls.length; i++) {
        const k = ls.key(i);
        if (!k?.startsWith(PREFIX)) continue;
        try {
          out.push(JSON.parse(ls.getItem(k)!) as Rec);
        } catch {
          // Damaged. It is left out and stays where it is.
        }
      }
      return out;
    },
    write: async (put, drop) => {
      for (const r of put) ls.setItem(PREFIX + keyOf(r), JSON.stringify(r));
      for (const k of drop) ls.removeItem(PREFIX + k);
    },
  };
}
/** Removes what waits in the small storage while the database is in use. Damaged ones as well. */
export function emptySmall(ls: Small) {
  const names = Array.from({ length: ls.length }, (_, i) => ls.key(i));
  for (const k of names) if (k?.startsWith(PREFIX)) ls.removeItem(k);
}
export function memoryDisk(start: Rec[] = []): Disk {
  const m = new Map(start.map(r => [keyOf(r), r]));
  return {
    name: 'memory',
    all: async () => structuredClone([...m.values()]),
    write: async (put, drop) => {
      for (const r of put) m.set(keyOf(r), structuredClone(r));
      for (const k of drop) m.delete(k);
    },
  };
}

const whose = (all: Rec[]) => (all.find(r => keyOf(r) === 'account/me')?.body as { me?: { id?: string } } | undefined)?.me?.id;
/** What was here first stays: every start without the database has a Home, settings and the like of its own. New are only the ids. What was logged while the database was refused moves in once it is back. What has no place yet stays for the next time. So does everything when somebody else was signed in there: it would go to the account here. */
async function moveIn(from: Disk, to: Disk) {
  const all = await from.all();
  if (!all.length) return;
  const there = await to.all();
  const [theirs, ours] = [whose(all), whose(there)];
  if (theirs && ours && theirs !== ours) return;
  const has = new Set(there.map(keyOf));
  const put = all.filter(r => !has.has(keyOf(r)));
  await to.write(put, []);
  const waits = (r: Rec) => (r.kind === 'live' || r.kind === 'draft') && !put.includes(r);
  await from.write([], all.filter(r => !waits(r)).map(keyOf));
}
const TRIES = 3;
export async function openDisk(idb: IDBFactory | undefined, ls: Small | undefined): Promise<Disk> {
  for (let k = 0; idb && k < TRIES; k++) {
    try {
      const disk = await database(idb);
      if (ls) await moveIn(smallDisk(ls), disk).catch(() => {}); // it stays where it is
      return disk;
    } catch {
      // Private windows and some viewers refuse the database. Others only need a moment.
      if (k < TRIES - 1) await new Promise(r => setTimeout(r, 100));
    }
  }
  if (ls) {
    try {
      ls.setItem(`${PREFIX}?`, '{}');
      ls.removeItem(`${PREFIX}?`);
      return smallDisk(ls);
    } catch {
      // Refused as well: the app works until it is closed, and says so.
    }
  }
  return memoryDisk();
}
