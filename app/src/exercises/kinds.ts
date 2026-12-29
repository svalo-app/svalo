// What an exercise is done with, in the few words a person looks for in the gym.
import { PARTS } from '../gym/gym';
import type { Exercise } from './exercises';

export const KINDS = ['machine', 'cable', 'barbell', 'dumbbell', 'body', 'kettlebell', 'band'] as const;
export type Kind = (typeof KINDS)[number];
const machines = new Set(PARTS.filter(p => p.group === 'Machines').map(p => p.id));
const cables = new Set(['cable', 'lat-seat', 'row-seat']);
/** One kind each: the first that it needs decides. A bench or a rack says nothing. */
export function toolOf(e: Exercise): Kind {
  const kit = e.needs.flatMap(n => n.slice(0, 1));
  if (kit.includes('smith') || (e.load !== 'body' && kit.some(p => machines.has(p) && p !== 'ghd' && p !== 'back-extension')))
    return 'machine';
  if (kit.some(p => cables.has(p))) return 'cable';
  if (e.load === 'band' || kit[0] === 'band') return 'band';
  if (kit.includes('kettlebells')) return 'kettlebell';
  if (kit.includes('dumbbells') || e.load === 'pair' || (e.load === 'single' && !kit.some(p => p === 'barbell' || p === 't-bar')))
    return 'dumbbell';
  return e.load === 'body' ? 'body' : 'barbell';
}
