// Writes changed records and never loses one: a change goes to a small note at once (the journal), then to the database.
// If the app is killed between the two, the note is worked in at the next start.
import type { Disk, Small } from './disk';
import { keyOf, type Rec } from './records';

const JOURNAL = 'svalo-journal';
/** After a failed write it tries again by itself, each time a bit later, at most a minute. */
const FIRST_TRY = 2000;
const LAST_TRY = 6e4;
type Waiting = Map<string, Rec | null>;
type Locks = Pick<LockManager, 'request' | 'query'>;

export class Keeper {
  private waiting: Waiting = new Map();
  private busy: Promise<void> | null = null;
  private wait = FIRST_TRY;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Each tab has its own journal, otherwise one would clear what the other has not written yet. The names sort by time. */
  private readonly name = `${JOURNAL}:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  /** Journals of earlier starts that were worked in and could not be written yet. */
  private taken: string[] = [];
  /** False while something is not saved. */
  works: boolean;
  /** Told after each write, so that other tabs can follow. */
  saved: (put: Rec[], drop: string[]) => void = () => {};

  private constructor(
    private disk: Disk,
    private small: Small | undefined,
    private told: () => void,
  ) {
    this.works = disk.name !== 'memory';
  }

  /** told: called when saving stops working, and when it works again. */
  static async open(
    disk: Disk,
    small: Small | undefined,
    told = () => {},
    locks: Locks | undefined = globalThis.navigator?.locks,
  ): Promise<{ keeper: Keeper; records: Rec[] }> {
    const keeper = new Keeper(disk, small, told);
    const alive = await keeper.living(locks);
    const found = new Map((await disk.all()).map(r => [keyOf(r), r]));
    const names = keeper.journals().filter(n => !alive.has(n));
    for (const [k, r] of names.flatMap(n => keeper.read(n))) {
      if (r) found.set(k, r);
      else found.delete(k);
      keeper.waiting.set(k, r);
    }
    if (keeper.waiting.size) {
      keeper.note();
      await keeper.settle();
    }
    if (keeper.waiting.size) keeper.taken = names;
    else for (const n of names) keeper.forget(n);
    return { keeper, records: [...found.values()] };
  }
  /** The journals of tabs that are open now. They write them on their own. */
  private async living(locks: Locks | undefined): Promise<Set<string>> {
    try {
      if (!locks) return new Set();
      const { held } = await locks.query();
      // Held until this tab closes.
      void locks.request(this.name, () => new Promise(() => {})).catch(() => {});
      return new Set(held?.map(l => l.name ?? ''));
    } catch {
      return new Set();
    }
  }

  /** Saves records and removes others. Returns at once; the journal holds them until the database has them. */
  save(put: Rec[], drop: string[] = []) {
    if (!put.length && !drop.length) return;
    for (const r of put) this.waiting.set(keyOf(r), r);
    for (const k of drop) this.waiting.set(k, null);
    this.note();
    this.busy ??= this.flush();
  }

  /** Resolves when everything given so far is on the disk, or could not be written. */
  async settle() {
    if (this.waiting.size) this.busy ??= this.flush();
    while (this.busy) await this.busy;
  }

  private async flush() {
    await Promise.resolve(); // several changes in one go become one write
    while (this.waiting.size) {
      const now = new Map(this.waiting);
      const put = [...now.values()].filter(r => r !== null);
      const drop = [...now].filter(([, r]) => r === null).map(([k]) => k);
      try {
        await this.disk.write(put, drop);
      } catch {
        this.failed(); // they stay in the journal and go along with the next change
        break;
      }
      try {
        this.saved(put, drop);
      } catch {
        // The other tabs find it on the disk.
      }
      for (const [k, r] of now) if (this.waiting.get(k) === r) this.waiting.delete(k);
      // All of it is on the disk now, some of it changed since. Read once more, an old one would undo that.
      for (const n of this.taken.splice(0)) this.forget(n);
      this.clear(); // the same holds for this start's own one, and without room it could not be replaced
      this.note();
      this.worked();
    }
    this.busy = null;
  }
  private failed() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.settle(), this.wait);
    (this.timer as { unref?: () => void }).unref?.(); // tests must be able to end
    this.wait = Math.min(LAST_TRY, this.wait * 2);
    if (!this.works) return;
    this.works = false;
    this.told();
  }
  private worked() {
    clearTimeout(this.timer);
    this.wait = FIRST_TRY;
    if (this.works || this.disk.name === 'memory') return;
    this.works = true;
    this.told();
  }

  private note() {
    try {
      if (this.waiting.size) this.small?.setItem(this.name, JSON.stringify([...this.waiting]));
      else this.small?.removeItem(this.name);
    } catch {
      // Too big or refused. The database write still runs.
    }
  }
  private clear() {
    try {
      this.small?.removeItem(this.name);
    } catch {
      // Refused: then nothing was written there either.
    }
  }
  private journals(): string[] {
    const out: string[] = [];
    try {
      for (let i = 0; i < (this.small?.length ?? 0); i++) {
        const k = this.small!.key(i);
        if (k?.startsWith(JOURNAL)) out.push(k);
      }
    } catch {
      // No small storage, no journal.
    }
    return out.sort();
  }
  private read(name: string): [string, Rec | null][] {
    try {
      const all = JSON.parse(this.small!.getItem(name)!) as [string, Rec | null][];
      return Array.isArray(all) ? all : [];
    } catch {
      return [];
    }
  }
  private forget(name: string) {
    try {
      if (name !== this.name) this.small?.removeItem(name);
    } catch {
      // It is worked in once more next time.
    }
  }
}
