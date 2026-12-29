// The changes an AI read from a photo of a machine: which of them this app knows, and making and taking back the ones that are wanted.
import { edit, valueOf } from '../gym/edits';
import { type Gym, PARTS } from '../gym/gym';
import { partName } from '../i18n/names';
import type { MachineChange, Proposal } from './types';

const KNOWN = new Set(PARTS.map(p => p.id));
/** Largest numbers the server takes, and the smallest for a pulley. */
export const FITS = {
  empty: (n: number) => n >= 0 && n <= 500,
  ratio: (n: number) => n >= 0.1 && n <= 20,
};
/** False for a kind of machine or of change that only a newer app knows. */
export const knownChange = (c: MachineChange) =>
  KNOWN.has(c.key) &&
  (c.field === 'part' ? c.to === 'here' : (c.field === 'empty' || c.field === 'ratio') && FITS[c.field](Number(c.to)));
/** The parts it is about, once each. */
export const partsOf = (p: Proposal) => [...new Set((p.changes ?? []).map(c => c.key))].map(partName);

export interface Row {
  c: MachineChange;
  on: boolean;
  /** The number, corrected or as proposed. undefined: what is typed is none. */
  n: number | undefined;
}
/** The changes that are wanted, in the order they came. A weight of a machine that is left out goes with it. */
export function chosen(rows: Row[]): { field: MachineChange['field']; key: string; to: unknown }[] {
  const out = new Set(rows.filter(r => r.c.field === 'part' && !r.on).map(r => r.c.key));
  return rows
    .filter(r => r.on && !out.has(r.c.key))
    .map(({ c, n }) => ({ field: c.field, key: c.key, to: c.field === 'part' ? 'here' : n }));
}
/** Makes the changes. The function it returns takes them back. */
export function make(g: Gym, wanted: ReturnType<typeof chosen>): () => void {
  const before = wanted.map(w => ({ ...w, to: valueOf(g, w.field, w.key) }));
  for (const w of wanted) edit(g.id, w.field, w.key, w.to);
  return () => {
    for (const b of before.reverse()) edit(g.id, b.field, b.key, b.to);
  };
}
