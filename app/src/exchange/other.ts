// Workouts as another app wrote them, in one shape, before anything is matched to our exercises.
export interface OtherSet {
  /** As it stands in the file, in its unit. */
  weight: number | null;
  reps: number | null;
  seconds: number | null;
  rir?: number;
  /** What the display of a machine said, only in our own table. */
  m?: number;
  kcal?: number;
  drop?: true;
}
export interface OtherItem {
  /** The exercise's name there. */
  name: string;
  sets: OtherSet[];
  ss?: string;
}
export interface OtherWorkout {
  name: string;
  start: number;
  end?: number;
  items: OtherItem[];
  /** Read straight from Hevy: its id, and what it was. */
  hevy?: { id: string; seen: string };
  /** Of its own file, when files with different ones were opened together. */
  unit?: Unit;
}
export type Unit = 'kg' | 'lb';
export interface Other {
  app: 'strong' | 'hevy' | 'garmin';
  /** null: the file does not say. With several files: one of them does not, and this is about its workouts. */
  unit: Unit | null;
  workouts: OtherWorkout[];
  /** Warm-up sets, which Svalo does not keep. */
  warm: number;
  /** Rows whose date cannot be read. */
  unread: number;
}
