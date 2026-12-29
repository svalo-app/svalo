export interface Numbers {
  weekFull: number;
  sessionFull: number;
  defaultRir: number;
  repsAt: [number, number][];
}
export const P: Numbers;
export const LEG_PRESS: Numbers;
export const setScore: (reps: number, rir: number) => number;
export const role: (load: number) => number;
export const fillRir: (
  sets: { weight: number; reps: number; rir?: number | undefined }[],
  best: number | null,
  p?: Numbers,
) => number[];
export const oneRepMax: (weight: number, reps: number, p?: Numbers) => number;
export const possibleReps: (weight: number, max: number, p?: Numbers) => number;
export const workoutColour: (sets: number) => number;
export const periodColour: (weeks: number[]) => number;
