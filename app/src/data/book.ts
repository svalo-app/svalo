// Knows for every record what is on the disk, what the server has seen, and what still has to be sent.
import type { Keeper } from './keeper';
import { isSynced, type Kind, keyOf, MERGED, type Rec, readable, type SyncedKind, sound, text, VERSION } from './records';
import { filled, type Piece } from './state';

export interface Change {
  kind: SyncedKind;
  id: string;
  base: number;
  body: object | null;
}
/** Their version with what was changed here since both were the same. A field that was removed here is gone. */
function onto(agreed: object, mine: object, theirs: object): object {
  const [a, m] = [agreed, mine] as Record<string, unknown>[];
  const out = { ...theirs } as Record<string, unknown>;
  for (const k of new Set([...Object.keys(a!), ...Object.keys(m!)])) {
    if (text({ v: a![k] }) === text({ v: m![k] })) continue;
    if (k in m!) out[k] = m![k];
    else delete out[k];
  }
  return out;
}

export class Book {
  private recs = new Map<string, Rec>();
  /** What each body looked like when it was saved. Workouts are compared by identity, the rest by their text. */
  private seen = new Map<string, object | string>();

  constructor(
    private keeper: Keeper,
    records: Rec[],
  ) {
    for (const raw of records) {
      const r = readable(raw);
      if (!r) continue; // damaged, or written by a newer app; left alone
      // Refused before: one more try at each start, the server may have learned it meanwhile.
      delete r.refused;
      this.recs.set(keyOf(r), r);
      this.see(r);
    }
  }
  all(): Rec[] {
    return [...this.recs.values()];
  }
  private see(r: Rec) {
    if (r.body) this.seen.set(keyOf(r), r.kind === 'workout' ? r.body : text(r.kind === 'settings' ? filled(r.body) : r.body));
    else this.seen.delete(keyOf(r));
  }

  /** Saves what is different in the state. Returns true when there is something new for the server. */
  commit(pieces: Piece[]): boolean {
    const put: Rec[] = [];
    const drop: string[] = [];
    const here = new Set<string>();
    for (const p of pieces) {
      const key = keyOf(p);
      here.add(key);
      const now = p.kind === 'workout' ? p.body : text(p.body);
      if (this.seen.get(key) === now) continue;
      // The copy in the book must not change when the screens go on editing the state.
      const body = p.kind === 'workout' ? p.body : (JSON.parse(now as string) as object);
      this.seen.set(key, now);
      put.push(this.mark(p.kind, p.id, body));
    }
    for (const key of [...this.seen.keys()]) {
      if (here.has(key)) continue;
      const old = this.recs.get(key)!;
      if (old.kind === 'account') continue;
      this.seen.delete(key);
      if (isSynced(old.kind) && old.rev) put.push(this.mark(old.kind, old.id, null));
      else {
        this.recs.delete(key);
        drop.push(key);
      }
    }
    this.keeper.save(put, drop);
    return put.some(r => isSynced(r.kind) || (r.kind === 'gym_edit' && !(r.body as { sent?: boolean }).sent));
  }
  private mark(kind: Kind, id: string, body: object | null): Rec {
    const old = this.recs.get(`${kind}/${id}`);
    // A record of an older app, changed and not sent yet, has none: then this phone's version wins as a whole.
    const agreed = MERGED.includes(kind) && old?.rev && (old.unsent ? old.agreed : old.body);
    const r: Rec = {
      kind,
      id,
      v: VERSION[kind],
      body,
      ...(old?.rev ? { rev: old.rev } : {}),
      ...(agreed ? { agreed: kind === 'settings' ? filled(agreed) : agreed } : {}),
      ...(isSynced(kind) ? { unsent: true as const } : {}),
    };
    this.recs.set(keyOf(r), r);
    return r;
  }

  /** A record of a module that keeps its own, such as the account. */
  get(kind: Kind, id: string) {
    return this.recs.get(`${kind}/${id}`)?.body ?? null;
  }
  put(kind: Kind, id: string, body: object | null) {
    const r: Rec = { kind, id, v: VERSION[kind], body };
    if (body) {
      this.recs.set(keyOf(r), r);
      this.seen.set(keyOf(r), text(body));
      this.keeper.save([r]);
    } else {
      this.recs.delete(keyOf(r));
      this.seen.delete(keyOf(r));
      this.keeper.save([], [keyOf(r)]);
    }
  }

  // ---- sync

  /** The server's number of the version last seen from it. */
  rev(kind: Kind, id: string): number {
    return this.recs.get(`${kind}/${id}`)?.rev ?? 0;
  }

  /** Changes to send, at most this many, and the records as they were at that moment. */
  unsent(most = 500): { changes: Change[]; sent: Rec[] } {
    const sent = [...this.recs.values()].filter(r => r.unsent && !r.refused).slice(0, most);
    return { sent, changes: sent.map(r => ({ kind: r.kind as SyncedKind, id: r.id, base: r.rev ?? 0, body: r.body })) };
  }
  /** For the person: how much the server does not have. */
  get left(): { waiting: number; refused: number } {
    let waiting = 0;
    let refused = 0;
    for (const r of this.recs.values())
      if (r.refused) refused++;
      else if (r.unsent) waiting++;
    return { waiting, refused };
  }
  private write(r: Rec) {
    this.recs.set(keyOf(r), r);
    this.keeper.save([r]);
  }
  /** The server took a record as it was sent. An edit made meanwhile stays unsent. */
  accepted(sent: Rec, rev: number) {
    const now = this.recs.get(keyOf(sent));
    if (!now) {
      // New, and deleted here while it was under way: only now is there something to delete on the server.
      if (sent.body) this.write({ kind: sent.kind, id: sent.id, v: sent.v, body: null, rev, unsent: true });
      return;
    }
    if (now !== sent)
      return this.write({ ...now, rev, ...(MERGED.includes(now.kind) && sent.body ? { agreed: sent.body } : {}) });
    if (!sent.body) {
      this.recs.delete(keyOf(sent));
      return this.keeper.save([], [keyOf(sent)]);
    }
    const { unsent: _, agreed: __, copied: ___, ...rest } = sent;
    this.write({ ...rest, rev });
  }
  refused(sent: Rec, why: string) {
    if (this.recs.get(keyOf(sent)) === sent) this.write({ ...sent, refused: why });
  }
  /** What was refused goes once more. */
  retry() {
    for (const { refused, ...r } of this.recs.values()) if (refused) this.write(r);
  }
  /**
   * Takes in a record from the server or another tab. Returns it when the state has to follow, or null when this phone's version stays.
   * yields: nobody touched what is here. now: this is what the server has at this moment, whatever number was here before.
   */
  arrived(
    kind: Kind,
    id: string,
    rev: number | undefined,
    body: object | null,
    yields = false,
    now = false,
  ): Pick<Rec, 'kind' | 'id' | 'body'> | null {
    const key = `${kind}/${id}`;
    const mine = this.recs.get(key);
    if (body && !sound(kind, body)) return null;
    if (rev && mine?.rev && rev < mine.rev) {
      // Older than what is here. If the server has nothing newer, it went back to a copy and lost this phone's version: it gets it again.
      if (now) this.write({ ...mine, rev, unsent: true });
      return null;
    }
    // Nothing new, so a change made here stays a change, also a deletion.
    if (rev && mine?.unsent && mine.rev === rev && !yields && !now) return null;
    if (mine?.unsent && rev && !yields) {
      const theyEditedWhatIDeleted = !mine.body && body;
      if (!theyEditedWhatIDeleted) {
        const { refused: _, ...rest } = mine;
        const both = body && mine.body && mine.agreed && onto(mine.agreed, mine.body, body);
        if (both && sound(kind, both)) {
          this.write({ ...rest, rev, body: both, agreed: kind === 'settings' ? filled(body) : body });
          this.see({ ...rest, body: both });
          return { kind, id, body: both };
        }
        this.write({ ...rest, rev });
        return null;
      }
    }
    if (body) {
      const r: Rec = { kind, id, v: VERSION[kind], body, ...(rev ? { rev } : {}) };
      this.write(r);
      this.see(r);
    } else {
      this.recs.delete(key);
      this.seen.delete(key);
      this.keeper.save([], [key]);
    }
    return { kind, id, body };
  }
  /** Another tab has saved this record already. */
  mirror(r: Rec): Pick<Rec, 'kind' | 'id' | 'body'> {
    this.recs.set(keyOf(r), r);
    this.see(r);
    return r;
  }
  /** Another tab has removed it. */
  gone(key: string): Pick<Rec, 'kind' | 'id' | 'body'> | null {
    const r = this.recs.get(key);
    this.recs.delete(key);
    this.seen.delete(key);
    return r ? { kind: r.kind, id: r.id, body: null } : null;
  }
  /** The server lost its place. What it did not mention goes again as new; the keys are of the records it still had. */
  resend(has: Set<string>) {
    const put: Rec[] = [];
    for (const [key, r] of this.recs) {
      if (!isSynced(r.kind) || !r.rev || has.has(key)) continue;
      const { rev: _, ...rest } = r;
      const again: Rec = { ...rest, unsent: true };
      this.recs.set(key, again);
      put.push(again);
    }
    this.keeper.save(put);
  }
  /** Another account, or none: everything here counts as never sent. */
  forgetServer() {
    const put: Rec[] = [];
    const drop: string[] = [];
    for (const r of [...this.recs.values()]) {
      if (!isSynced(r.kind)) continue;
      const { rev: _, refused: __, agreed: ___, ...rest } = r;
      if (r.body) {
        const again: Rec = { ...rest, unsent: true };
        this.recs.set(keyOf(r), again);
        put.push(again);
      } else {
        this.recs.delete(keyOf(r));
        drop.push(keyOf(r));
      }
    }
    this.keeper.save(put, drop);
  }
  /** After a start from a copy: nothing here is newer than what an account may have. */
  fromCopy() {
    const put = [...this.recs.values()].filter(r => isSynced(r.kind) && r.body).map((r): Rec => ({ ...r, copied: true }));
    for (const r of put) this.recs.set(keyOf(r), r);
    this.keeper.save(put);
  }
  /** Whether it has a change the server does not have. */
  changedHere(kind: Kind, id: string): boolean {
    return !!this.recs.get(`${kind}/${id}`)?.unsent;
  }
  anyCopied(): boolean {
    return [...this.recs.values()].some(r => r.copied);
  }
  copied(kind: Kind, id: string): boolean {
    return !!this.recs.get(`${kind}/${id}`)?.copied;
  }
  /** Everything that belongs in a backup. all: with the people who trained along, only for a file the person saves. */
  backup(all = false): Rec[] {
    return [...this.recs.values()]
      .filter(r => r.body && (isSynced(r.kind) || r.kind === 'shared_gym' || (all && r.kind === 'buddy')))
      .map(({ rev: _, unsent: __, refused: ___, agreed: ____, copied: _____, ...r }) =>
        r.kind === 'workout' ? { ...r, body: unhurt(r.body!) } : r,
      );
  }
}
/** The same workout gives the same object each time: the copy on the phone is written only when a body is another one. */
const bare = new WeakMap<object, object>();
/** What hurt that day is about health. It goes to the person's server and to no file. */
export function unhurt(body: object): object {
  if (!('hurt' in body)) return body;
  let without = bare.get(body);
  if (!without) {
    const { hurt: _, ...rest } = body;
    without = rest;
    bare.set(body, without);
  }
  return without;
}
