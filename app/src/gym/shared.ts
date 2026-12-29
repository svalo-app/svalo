// What arrives for a shared gym. Changes by others are taken in and told, with a way back. What this person set stays until they say otherwise.
// Decided on 25 December 2026.
import { S, update } from '../shared/store';
import { answered, apply, type Spot, same, sameSpot, valueOf } from './edits';
import type { Gym, GymEdit, GymField, Kept, News } from './gym';
import { whereIs } from './places';

const MOST_NEWS = 50;
/** The address says more than the line older apps have for it. */
const FIELDS = ['name', 'address', 'at', 'closed', 'home'] as const;
const PER_PART = ['answers', 'empty', 'ratio'] as const;
const FIELD_OF = { answers: 'part', empty: 'empty', ratio: 'ratio' } as const;

/** What this app can show and answer. A server may tell of more, such as two entries that are the same gym. */
const SHOWN = new Set<GymField>([...FIELDS, 'place', 'part', 'bar', 'empty', 'ratio']);
/** A part without an answer is the same as one that is gone. */
const agree = (field: GymField, a: unknown, b: unknown) => (field === 'part' ? (a === 'here') === (b === 'here') : same(a, b));

/** Every spot where two versions of a gym differ, with both values. */
export function differences(a: Gym, b: Gym): News[] {
  const spots: Spot[] = [
    // An address that was taken off, or came back, is not told once more as news.
    ...FIELDS.filter(f => !(a.home || b.home) || (f !== 'address' && f !== 'at')).map(field => ({ field })),
    ...(b.address || a.home || b.home ? [] : [{ field: 'place' as const }]),
    ...PER_PART.flatMap(k =>
      [...new Set([...Object.keys(a[k]), ...Object.keys(b[k])])].map(key => ({ field: FIELD_OF[k], key })),
    ),
    ...[...new Set([...a.bars, ...b.bars].map(o => o.id))].map(key => ({ field: 'bar' as const, key })),
  ];
  return spots
    .map(s => ({ ...s, from: valueOf(a, s.field, s.key), to: valueOf(b, s.field, s.key) }))
    .filter(d => !agree(d.field, d.from, d.to));
}
/** The last thing said about a spot, as far as this phone knows. */
const lastSaid = (edits: GymEdit[], gym: string, spot: Spot) =>
  edits.findLast(e => e.gym === gym && e.state !== 'dropped' && sameSpot(e, spot));
const mineAt = (edits: GymEdit[], gym: string, spot: Spot, value: unknown) =>
  edits.some(e => e.gym === gym && e.by === undefined && !e.undone && sameSpot(e, spot) && agree(e.field, e.to, value));

/**
 * The gym for this phone, from what the server has.
 * was: the one on this phone. edits: the changes known here. sure: nobody can be asked whose change it was, as in the public list.
 */
export function arrive(was: Gym | undefined, server: Gym, edits: GymEdit[], sure = false): Gym {
  const { doubts: all, ...known } = server;
  const doubts = (all ?? []).filter(d => SHOWN.has(d.field));
  let now: Gym = doubts.length ? { ...known, doubts } : known;
  const put = (s: Spot & { to: unknown }) => {
    now = apply(now, s.field, s.key ?? '', s.to);
  };
  for (const d of doubts) if (d.mine) put(d);
  const kept: Kept[] = [];
  const keep = (k: Kept) => {
    const theirs = valueOf(now, k.field, k.key);
    if (agree(k.field, theirs, k.to)) return;
    // Something new to answer when they changed it again.
    const { settled, ...open } = k;
    kept.push({ ...open, theirs, ...(settled && same(theirs, k.theirs) ? { settled } : {}) });
    put(k);
  };
  // Nobody's address comes back to a gym that turned out to be a home, not from this phone either.
  const over = (s: Spot) => !!server.home && ['address', 'at', 'place'].includes(s.field);
  for (const k of was?.kept ?? []) if (!over(k)) keep(k);
  for (const e of edits)
    if (e.gym === server.id && !e.sent) {
      put(e);
      const at = kept.findIndex(k => sameSpot(k, e));
      if (at >= 0) kept.splice(at, 1);
    }
  let news = (was?.news ?? []).filter(n => !over(n));
  // The first time everything is new, and nothing of it is a change.
  if (was?.rev !== undefined)
    for (const d of differences(was, now)) {
      // Whether it is a home is not kept against the others: the address would be missing here.
      if (d.field !== 'home' && mineAt(edits, server.id, d, d.from))
        keep({ field: d.field, ...(d.key ? { key: d.key } : {}), to: d.from, theirs: d.to, ...(sure ? { sure } : {}) });
      else {
        const before = news.find(n => sameSpot(n, d));
        const one = { ...d, from: before ? before.from : d.from, ...(sure ? { sure } : {}) };
        news = [...news.filter(n => n !== before), ...(agree(one.field, one.from, one.to) ? [] : [one])];
      }
    }
  const { kept: _, news: __, listed: ___, ...rest } = now;
  return {
    ...rest,
    ...(kept.length ? { kept } : {}),
    ...(news.length ? { news: news.slice(-MOST_NEWS) } : {}),
    ...(was?.listed ? { listed: was.listed } : {}),
  };
}
/** Whether the history has to be read, to tell this person's own changes on another phone from those of others. */
export const unsure = (g: Gym) => [...(g.kept ?? []), ...(g.news ?? [])].some(o => !o.sure);
/** After the history came: what this person did themselves on another phone is no news, and nothing to decide. */
export function sorted(g: Gym, edits: GymEdit[]): Gym {
  let next = g;
  for (const o of [...(g.kept ?? []), ...(g.news ?? [])]) {
    if (o.sure) continue;
    const last = lastSaid(edits, g.id, o);
    if (!last || last.by !== undefined) continue;
    next = answered('theirs' in o ? apply(next, o.field, o.key ?? '', o.theirs) : next, o);
  }
  const sure = <T extends object>(l: T[] | undefined) => l?.map(o => ({ ...o, sure: true }));
  return { ...next, ...(next.kept ? { kept: sure(next.kept)! } : {}), ...(next.news ? { news: sure(next.news)! } : {}) };
}
export const newsOf = (g: Gym) => (g.news ?? []).filter(o => o.sure);
export const openKept = (g: Gym) => (g.kept ?? []).filter(o => o.sure && !o.settled);
/** What others say and nobody confirmed. Where this person said something else already, there is nothing left to ask them. */
export const doubted = (g: Gym) => (g.doubts ?? []).filter(d => !d.mine && !waitsFor(g, d));
export const waitsFor = (g: Gym, spot: Spot) => (g.doubts ?? []).some(d => d.mine && sameSpot(d, spot));
export const doubtAt = (g: Gym, spot: Spot) => doubted(g).find(d => sameSpot(d, spot));

const change = (id: string, f: (g: Gym) => Gym) =>
  update(s => {
    s.gyms = s.gyms.map(g => (g.id === id ? f(g) : g));
  });
/** The gym's version instead of one's own. Nothing is sent: the gym says so already. */
export const takeTheirs = (id: string, k: Kept) => change(id, g => answered(apply(g, k.field, k.key ?? '', k.theirs), k));
export const keepMine = (id: string, k: Kept) =>
  change(id, g => ({ ...g, kept: (g.kept ?? []).map(o => (sameSpot(o, k) ? { ...o, settled: true } : o)) }));
export const looked = (id: string) => change(id, ({ news: _, ...g }) => g);

/** Another server does not know these: gyms chosen from the last one, and changes to its gyms that it never got. */
export const leftBehind = () => {
  const own = new Set(S.gyms.filter(g => g.private).map(g => g.id));
  return {
    gyms: S.gyms.filter(g => !g.private).length,
    changes: S.edits.filter(e => !e.sent && !e.undone && !own.has(e.gym)).length,
  };
};
/** From now on this phone is with another server. A gym chosen from the last one stays as a private gym with the same id, so that workouts go on naming it. */
export function leaveServer() {
  update(s => {
    const own = new Set(s.gyms.filter(g => g.private).map(g => g.id));
    s.gyms = s.gyms.map(g => {
      if (g.private) return g;
      const { id, name, answers, bars, empty, ratio } = g;
      const place = whereIs(g);
      return { id, name, ...(place ? { place } : {}), private: true, answers, bars, empty, ratio };
    });
    s.edits = s.edits.filter(e => own.has(e.gym));
  });
}

/** Gyms this phone wants to hear about, for the server. */
export const followed = () => [...new Set([...S.gyms.filter(g => !g.private).map(g => g.id), ...(S.gymId ? [S.gymId] : [])])];
/** Gyms that belong here and are not, or came from a code or a list: the server is asked for each. */
export function wanted(): string[] {
  const ids = new Set([
    S.gymId,
    ...S.mine.map(w => w.gym ?? ''),
    ...S.gyms.filter(g => !g.private && g.rev === undefined).map(g => g.id),
  ]);
  const has = new Set(S.gyms.filter(g => g.private || g.rev !== undefined).map(g => g.id));
  return [...ids].filter(id => id && id !== 'home' && !has.has(id));
}
