// Muscles of which some exercises train only one part. The part is counted beside the muscle, never added to it:
// a set of leg extensions is one set for the front thigh, not two.
import { exercise } from './exercises';
import { baseId } from './versions';

export interface Half {
  id: string;
  of: string;
  /** Muscles of the 3D body, without the side. */
  cells: string[];
}
export const HALVES: Half[] = [
  { id: 'quads_hip', of: 'quads', cells: ['rectus_femoris'] },
  { id: 'calves_upper', of: 'calves', cells: ['gastrocnemius_medial', 'gastrocnemius_lateral'] },
  { id: 'calves_deep', of: 'calves', cells: ['soleus'] },
];
/** Only these work the part of the front thigh that also crosses the hip. Squats and presses hardly do. */
const HIP = new Set(['leg-extension', 'single-leg-extension', 'reverse-nordic-curl']);
/** Knee bending works the upper calf alone; a calf raise with bent knees only the deep one. */
const NOT_DEEP = new Set(['seated-leg-curl', 'lying-leg-curl', 'nordic-curl']);
const NOT_UPPER = new Set(['seated-calf-raise']);
const works = (half: string, base: string) =>
  half === 'quads_hip' ? HIP.has(base) : !(half === 'calves_deep' ? NOT_DEEP : NOT_UPPER).has(base);

/** How a part that an exercise leaves out is coloured: hardly, not at all would look like a fault. */
const HARDLY = 0.12;
/** For the picture of an exercise. */
export const paintHalves = (ex: string) => Object.fromEntries(Object.entries(halvesOf(ex)).map(([h, v]) => [h, v || HARDLY]));
export const isHalf = (id: string) => HALVES.some(h => h.id === id);

/** Value 0..1 of each part an exercise works, 0 where it leaves the part out. Nothing for muscles it does not work at all. */
export function halvesOf(ex: string): Record<string, number> {
  const muscles = exercise(ex).muscles;
  const out: Record<string, number> = {};
  for (const h of HALVES) {
    const v = muscles[h.of];
    if (v) out[h.id] = works(h.id, baseId(ex)) ? v : 0;
  }
  return out;
}
