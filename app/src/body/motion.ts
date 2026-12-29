// Which animated movement of body-viewer belongs to an exercise and its version.
import MOTIONS from '../../../body-viewer/data/exercises.json';
import { drawnAs } from '../exercises/drawn';
import type { Exercise } from '../exercises/exercises';
import { baseId, choiceOf } from '../exercises/versions';

export type Motion = [id: string, variant?: string];
/** Every movement, its usual version, and whether it also has a slow way down with a step back to the top. Read when first asked, not at the start. */
let all: Map<string, { slow: boolean; usual?: string | undefined }> | undefined;
const drawn = () =>
  (all ??= new Map(
    MOTIONS.exercises.map(m => [m.id, { slow: 'negatives' in m, usual: 'variant' in m ? (m.variant as string) : undefined }]),
  ));
/** The version that body-viewer plays when none is asked for. */
export const usualOf = (id: string) => drawn().get(id)?.usual;

/** The movement to play, if there is one, and whether it shows exactly this version. */
export function motionOf(e: Exercise): { play: Motion; drawn: 'exact' | 'part' | 'usual' } | undefined {
  const id = baseId(e.id);
  const own: Motion | undefined = e.motion ?? (drawn().has(id) ? (drawnAs(id) ?? [id]) : undefined);
  if (!own) return undefined;
  const parts = Object.entries(choiceOf(e.id)).map(([g, v]) => drawnAs(`${id}~${g}:${v}`));
  if (!parts.length) return { play: own, drawn: 'exact' };
  const play = parts.find(Boolean);
  if (!play) return { play: own, drawn: 'usual' };
  return { play, drawn: parts.length === 1 ? 'exact' : 'part' };
}
/** The same exercise as negatives, when that is drawn. */
export function negativesOf(e: Exercise): Motion | undefined {
  const id = motionOf(e)?.play[0];
  return e.negatives && id && drawn().get(id)?.slow ? [id, 'negatives'] : undefined;
}
