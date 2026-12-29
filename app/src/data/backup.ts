// A backup is one JSON file with every record. It can be read on any device, by any later version.
import { isoDay } from '../shared/days';
import { book, restore, S, settle, update } from '../shared/store';
import { hostOf, serverNow } from '../sync/address';
import { giveFile, readCloud, readCopy, writeCloud, writeCopy } from './phone';
import { isSynced, type Rec, readable } from './records';
import { touched } from './state';

interface File {
  app: 'svalo';
  v: 1;
  at: number;
  records: Rec[];
  /** Only in the copies the app makes by itself, never in a file somebody saves and may pass on. */
  by?: Owner;
  /** The server of this phone, in the Android app. Also only in its own copies. */
  server?: string;
}
interface Owner {
  id: string;
  name: string;
}
const pack = (records: Rec[], own?: { by: Owner | null }): string => {
  const server = own && serverNow();
  return JSON.stringify({
    app: 'svalo',
    v: 1,
    at: Date.now(),
    records,
    ...(own?.by ? { by: own.by } : {}),
    ...(server ? { server } : {}),
  } satisfies File);
};
/** Who is signed in here, or was last. Nothing else of the sign-in. */
function owner(): Owner | null {
  const who = (book.get('account', 'me') as { me: Owner } | null)?.me ?? (book.get('account', 'last') as Owner | null);
  return who && { id: who.id, name: who.name };
}
const ownerIn = (text: string): { by: Owner | null; server: string | null } => {
  const { by, server } = JSON.parse(text) as Partial<File>;
  return {
    by: typeof by?.id === 'string' && typeof by.name === 'string' ? { id: by.id, name: by.name } : null,
    server: hostOf(server),
  };
};

/** The records of a backup, or null when the file is something else. */
export function unpack(text: string): Rec[] | null {
  try {
    const f = JSON.parse(text) as Partial<File>;
    if (f.app !== 'svalo' || !Array.isArray(f.records)) return null;
    return f.records.filter(
      // Only what a backup holds: never a sign-in or a setting of another device.
      r =>
        r &&
        typeof r.kind === 'string' &&
        (isSynced(r.kind) || r.kind === 'shared_gym' || r.kind === 'buddy') &&
        typeof r.id === 'string' &&
        typeof r.v === 'number' &&
        readable(r)?.body,
    );
  } catch {
    return null;
  }
}
export async function saveBackup() {
  await giveFile(`svalo-${isoDay(new Date())}.json`, pack(book.backup(true)));
}
/** Adds what the file has. Returns the number of workouts in it, or null when it is not a backup. */
export async function loadBackup(file: Blob): Promise<number | null> {
  const records = unpack(await file.text());
  return records && restore(records);
}

/** On the phone a copy is written whenever the app goes to the background and something was logged. */
let copied: Rec[] = [];
let copiedBy: string | undefined;
export async function keepCopy(write = writeCopy) {
  await settle();
  const now = book.backup();
  // A changed record gets a new body, so comparing which ones they are is enough.
  const by = owner();
  const same = by?.id === copiedBy && now.length === copied.length && now.every((r, k) => r.body === copied[k]!.body);
  if (same) return;
  // An empty phone, or one with only a few settings, never replaces the copy that could save it. Google's file follows, or what was deleted would stay there.
  if (touched(S).some(p => ['workout', 'template', 'own', 'run', 'note'].includes(p.kind))) await write(pack(now, { by }));
  await fitCloud();
  copied = now;
  copiedBy = by?.id;
}
/** Brings Google's file in line with the answer that holds when its turn comes. */
const fitCloud = () => writeCloud(() => (S.settings.cloud === 'yes' ? pack(book.backup(), { by: owner() }) : ''));
/** Yes or no to Google's backup. Nothing else in the app depends on it. */
export async function chooseCloud(yes: boolean) {
  update(s => {
    s.settings.cloud = yes ? 'yes' : 'no';
  });
  if (yes) await settle();
  await fitCloud();
}
/** Above this Android stops taking the file, without a word. */
const MOST = 25e6;
export const cloudTooBig = () => new Blob([pack(book.backup())]).size > MOST;

let brought = false;
let whose: ReturnType<typeof ownerIn> | null = null;
/** For an empty start: the copy on this phone, else what Google brought back. */
export async function rescue(): Promise<Rec[] | null> {
  const texts = [await readCopy(), await readCloud()];
  const [own, cloud] = texts.map(text => (text ? unpack(text) : null));
  brought = !!cloud?.length;
  const used = own?.length ? 0 : 1;
  const records = [own, cloud][used] ?? null;
  if (records?.length) whose = ownerIn(texts[used]!);
  return records;
}
/** Once the data is open. Somebody else who signs in is asked first, as after a sign-out. */
export function goOn() {
  if (whose && !book.get('account', 'me')) {
    const at = whose.server ? { at: whose.server } : {};
    if (whose.by) book.put('account', 'last', { ...whose.by, ...at });
    if (whose.server) book.put('account', 'server', at);
  }
  // The file only holds something after a yes, so a new phone goes on with that yes.
  if (brought)
    update(s => {
      s.settings.cloud = 'yes';
    });
  // The app may have been closed in the middle of a no.
  else if (S.settings.cloud !== 'yes') void fitCloud();
}
