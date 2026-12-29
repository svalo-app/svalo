// Where the muscle values come from. The file belongs to body-viewer, so that app and viewer show the same.
import DATA from '../../../body-viewer/data/muscle-sources.json';
import { drawnAs } from './drawn';
import { baseId, choiceOf } from './versions';

/** Measured growth, measured activity, carried over, listed in a dataset, or our own estimate. */
type OriginKind = 'growth' | 'activity' | 'similar' | 'listed' | 'estimate';
export interface Origin {
  value: number;
  kind: OriginKind;
  /** Ids of sources. */
  from?: string[];
  /** The exercise it was carried over from. */
  like?: string;
  /** What kind of evidence stands behind the exercise it was carried over from. */
  of?: OriginKind;
  note?: string;
  note_cs?: string;
}
interface Source {
  text: string;
  url: string;
  what?: string;
  who?: string;
  /** The numbers were read in this review. */
  via?: string;
}
interface Kind {
  name: string;
  says: string;
  name_cs?: string;
  says_cs?: string;
}
const FILE = DATA as unknown as {
  kinds: Partial<Record<OriginKind, Kind>>;
  sources: Record<string, Source>;
  /** Other names of the same exercise. */
  aliases: Record<string, string>;
  exercises: Record<string, { muscles: Record<string, Origin> }>;
};
/** Our id means another one there. */
const RENAMED: Record<string, string> = { 'hanging-knee-raise': 'captains-chair', 'bar-knee-raise': 'hanging-knee-raise' };
/** Our exercises that are a version of another one in the file. */
const PART_OF: Record<string, string> = {
  'decline-push-up': 'push-up.decline',
  'cable-upright-row': 'upright-row',
  'one-arm-dumbbell-curl': 'dumbbell-curl',
  'dumbbell-preacher-curl': 'preacher-curl',
  'machine-preacher-curl': 'preacher-curl',
  'bayesian-curl': 'cable-curl',
  'flat-goblet-squat': 'goblet-squat.flat',
  'bodyweight-forward-lunge': 'forward-lunge.bodyweight',
  'bodyweight-step-up': 'step-up',
  'bodyweight-patrick-step-up': 'patrick-step-up',
  'smith-calf-raise': 'calf-raise',
  'machine-calf-raise': 'calf-raise',
  'decline-sit-up': 'sit-up',
  'incline-bench-press': 'bench-press.incline',
  'sumo-deadlift': 'deadlift.sumo',
  'dumbbell-shrug': 'shrug',
  'barbell-hip-thrust': 'hip-thrust',
  'dumbbell-chest-supported-row': 'chest-supported-row',
  'standing-dumbbell-press': 'overhead-press.dumbbells',
  'cable-lateral-raise': 'lateral-raise',
  'reverse-pec-deck': 'reverse-fly.machine',
  'cable-internal-rotation': 'cable-rotation.internal',
  'cable-hammer-curl': 'cable-curl.rope',
  'dumbbell-overhead-extension': 'overhead-triceps-extension',
};
const entry = (id: string) => FILE.exercises[RENAMED[id] ?? id] ?? FILE.exercises[FILE.aliases[id] ?? PART_OF[id] ?? ''];

/** A version with values of its own has them under "pull-up.wide"; every other version uses those of its exercise. */
export const originsOf = (ex: string): Record<string, Origin> => {
  const id = baseId(ex);
  const own = Object.entries(choiceOf(ex)).map(([g, v]) => entry(drawnAs(`${id}~${g}:${v}`)?.join('.') ?? ''));
  return (own.find(Boolean) ?? entry(id))?.muscles ?? {};
};
/** Muscle values by exercise, or undefined when the file does not have it. */
export const valuesOf = (ex: string): Record<string, number> | undefined => {
  const all = Object.entries(originsOf(ex));
  return all.length ? Object.fromEntries(all.map(([m, o]) => [m, o.value])) : undefined;
};
/** Without an entry a value is an estimate of ours. */
export const originOf = (ex: string, muscle: string): Origin => originsOf(ex)[muscle] ?? { value: 0, kind: 'estimate' };
export const sourceOf = (id: string): Source | undefined => FILE.sources[id];
export const kindOf = (k: OriginKind): Kind | undefined => FILE.kinds[k];
/** Strongest first: what the whole exercise rests on. */
export const ORDER: OriginKind[] = ['growth', 'activity', 'similar', 'listed', 'estimate'];
