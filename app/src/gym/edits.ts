// Every change to a gym goes through here, so that a shared gym keeps its history and each change can be taken back.
import { S, update } from '../shared/store';
import { newId } from '../workout/plan';
import { type Bar, type Gym, type GymEdit, type GymField, isOpen, PARTS, REST } from './gym';

const MOST = 200;

let said = () => {};
/** Called after a change that others will get. */
export const onSaid = (f: () => void) => {
  said = f;
};

/** What a field holds now, null for nothing. */
export function valueOf(g: Gym, field: GymField, key = ''): unknown {
  switch (field) {
    case 'name':
      return g.name;
    case 'place':
      return g.place ?? null;
    case 'part':
      return g.answers[key] ?? null;
    case 'bar': {
      const b = g.bars.find(o => o.id === key);
      return b ? { part: b.part, kg: b.kg } : null;
    }
    case 'empty':
      return g.empty[key] ?? null;
    case 'ratio':
      return g.ratio[key] ?? null;
    case 'address':
      return g.address ?? null;
    case 'at':
      return g.at ?? null;
    case 'closed':
      return !!g.closed;
    case 'home':
      return !!g.home;
    case 'removed':
      return false;
  }
}
const put = <T>(all: Record<string, T>, key: string, v: T | null): Record<string, T> => {
  const { [key]: _, ...rest } = all;
  return v == null ? rest : { ...rest, [key]: v };
};
/** The gym after a change. */
export function apply(g: Gym, field: GymField, key: string, to: unknown): Gym {
  switch (field) {
    case 'name':
      return { ...g, name: String(to) };
    case 'place': {
      const { place: _, ...rest } = g;
      return to ? { ...rest, place: String(to) } : rest;
    }
    case 'part':
      return { ...g, answers: put(g.answers, key, to as 'here' | 'gone' | null) };
    case 'bar': {
      const k = g.bars.findIndex(b => b.id === key);
      if (!to) return { ...g, bars: g.bars.filter(b => b.id !== key) };
      const bar = { ...(to as Omit<Bar, 'id'>), id: key };
      return { ...g, bars: k < 0 ? [...g.bars, bar] : g.bars.with(k, bar) };
    }
    case 'empty':
      return { ...g, empty: put(g.empty, key, to as number | null) };
    case 'ratio':
      return { ...g, ratio: put(g.ratio, key, to as number | null) };
    case 'address':
    case 'at': {
      const { [field]: _, ...rest } = g;
      return to ? { ...rest, [field]: to } : rest;
    }
    case 'home': {
      const { home: _, address, at, place, ...rest } = g;
      if (to) return { ...rest, home: true };
      return { ...rest, ...(address ? { address } : {}), ...(at ? { at } : {}), ...(place ? { place } : {}) };
    }
    case 'closed': {
      const { closed, ...rest } = g;
      return to ? { ...rest, closed: closed ?? Date.now() } : rest;
    }
    case 'removed':
      return g;
  }
}
const plain = (v: unknown): unknown =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v;
export const same = (a: unknown, b: unknown) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));
export interface Spot {
  field: GymField;
  key?: string;
}
export const sameSpot = (a: Spot, b: Spot) => a.field === b.field && (a.key ?? '') === (b.key ?? '');
/** Whoever says something about a spot has answered whatever was open there. */
export const answered = (g: Gym, spot: Spot): Gym => {
  const next = { ...g };
  for (const k of ['doubts', 'kept', 'news'] as const) {
    const left = (g[k] as Spot[] | undefined)?.filter(o => !sameSpot(o, spot));
    if (left?.length) Object.assign(next, { [k]: left });
    else delete next[k];
  }
  return next;
};

const PART = new Set(PARTS.map(p => p.id));
/** A change that still waits for its day, because it was learned from training. The server has never heard of it. */
const waiting = (gym: string, spot: Spot) => S.edits.find(e => e.gym === gym && !!e.later && !e.sent && sameSpot(e, spot));
/** It goes with the next changes after all. */
const hurry = (gym: string, spot: Spot) => {
  const e = waiting(gym, spot);
  if (!e) return;
  update(s => {
    s.edits = s.edits.map(o => {
      if (o.id !== e.id) return o;
      const { later: _, ...now } = o;
      return now;
    });
  });
};
/** Takes back what was learned and not told yet: it leaves no trace. In a private gym there is no list of changes, so the answer simply goes. */
export function takeBack(gym: string, spot: Spot) {
  const e = waiting(gym, spot);
  if (e)
    update(s => {
      s.gyms = s.gyms.map(g => (g.id === gym ? apply(g, e.field, e.key ?? '', e.from) : g));
      s.edits = s.edits.filter(o => o.id !== e.id);
    });
}
/** The change made by typing last. One that took something back is never typed over, or its "from" would be a value that is gone. */
let typed = '';
/** Changes one thing in a gym. Typing in the same field again within a minute counts as one change. */
export function edit(gym: string, field: GymField, key: string, to: unknown, later?: number) {
  const found = S.gyms.find(o => o.id === gym);
  if (!found || same(valueOf(found, field, key), to)) return;
  if (field === 'part' && PART.has(key)) {
    // The first word about a gym nobody knew anything about must not say that everything else is missing.
    if (isOpen(found) && !found.answers[REST]) edit(gym, 'part', REST, 'here', later);
    if (!later) hurry(gym, { field, key: REST });
  }
  takeBack(gym, { field, key });
  const g = S.gyms.find(o => o.id === gym)!;
  const from = valueOf(g, field, key);
  if (same(from, to)) return;
  update(s => {
    s.gyms = s.gyms.map(o => (o === g ? answered(apply(g, field, key, to), { field, key }) : o));
    if (g.private) return;
    const last = s.edits.at(-1);
    if (
      last?.id === typed &&
      !last.sent &&
      !last.undone &&
      last.gym === gym &&
      last.field === field &&
      (last.key ?? '') === key &&
      Date.now() - last.at < 6e4
    ) {
      const merged = { ...last, to, at: Date.now() };
      s.edits = same(merged.from, to) ? s.edits.slice(0, -1) : [...s.edits.slice(0, -1), merged];
      return;
    }
    const e: GymEdit = {
      // Everybody gets the id, so it must not tell when something was learned
      id: newId(later),
      gym,
      field,
      ...(key ? { key } : {}),
      from,
      to,
      at: Date.now(),
      ...(later ? { later } : {}),
    };
    typed = later ? '' : e.id;
    // Only what the server has already may go.
    const old = s.edits.filter(o => o.sent).slice(0, Math.max(0, s.edits.length + 1 - MOST));
    s.edits = [...s.edits.filter(o => !old.includes(o)), e];
  });
  if (!g.private) said();
}
/** Says that a spot of a shared gym is as it stands there, against somebody who doubts it. */
export function confirm(gym: string, spot: Spot) {
  const g = S.gyms.find(o => o.id === gym);
  if (!g || g.private) return;
  const now = valueOf(g, spot.field, spot.key);
  update(s => {
    s.gyms = s.gyms.map(o => (o === g ? answered(g, spot) : o));
    s.edits = [
      ...s.edits,
      { id: newId(), gym, field: spot.field, ...(spot.key ? { key: spot.key } : {}), from: now, to: now, at: Date.now() },
    ];
  });
  said();
}
/** False when the same thing was changed again since. */
export function canUndo(e: GymEdit): boolean {
  const g = S.gyms.find(o => o.id === e.gym);
  return !!g && !e.undone && !same(e.from, e.to) && same(valueOf(g, e.field, e.key), e.to);
}
/** Puts back what was there before this change. It is a change of its own, so it shows in the history too. */
export function undo(e: GymEdit) {
  if (!canUndo(e)) return;
  if (e.later && !e.sent) return takeBack(e.gym, e);
  update(s => {
    s.gyms = s.gyms.map(g => (g.id === e.gym ? answered(apply(g, e.field, e.key ?? '', e.from), e) : g));
    s.edits = [
      ...s.edits.map(o => (o.id === e.id ? { ...o, undone: true } : o)),
      { id: newId(), gym: e.gym, field: e.field, ...(e.key ? { key: e.key } : {}), from: e.to, to: e.from, at: Date.now() },
    ];
  });
  said();
}
export const editsOf = (gym: string) => S.edits.filter(e => e.gym === gym).reverse();
