// Where the camera stands for a picture of the muscles that worked: in front of the body or behind it, whole or as close as they allow.
import type { Camera } from './camera';

/** What a picture can show. The first one is what everybody gets who chose nothing: from both sides no muscle is missed. */
export const SHOWN = ['both', 'front', 'back', 'front-near', 'back-near'] as const;
export type Shown = (typeof SHOWN)[number];
/** A piece of the skin of the body: where it is, which way it faces, and how hard its muscle worked, 0 to 1. */
export interface Spot {
  p: number[];
  n: number[];
  work: number;
}
export interface View extends Omit<Camera, 'stand'> {
  /** The least that has to fit across, as a share of the height. */
  wide: number;
}
/** A little from the side, so that the body has depth. */
const TURN = 20;
const PITCH = 5;
/** Counts as facing the camera from here on. */
const FACING = 0.25;
/** Muscles with less than this share of the hardest one are in the picture only when they happen to be near. The next one counts when the one before would need the whole body. */
const PARTS = [0.5, 0.7, 0.85];
/** A side is worth going close to when something on it worked at least this hard, as a share of the hardest one of all. */
const ENOUGH = 0.3;
/** Outliers at the edges: the end of a tendon must not decide the picture. */
const EDGE = 0.02;
/** Air around, and never closer than this, in metres. */
const AIR = 1.3;
const AIR_ACROSS = 1.25;
const LEAST = 0.55;
/** Muscles spread over more than this are better shown on the whole body. */
const MOST = 1.05;

/** The whole body from there. */
export const wholeView = (whole: { y: number; span: number }, behind: boolean): View => ({
  yaw: behind ? 180 + TURN : TURN,
  pitch: PITCH,
  center: [0, whole.y, 0],
  span: whole.span,
  wide: 0.66,
});
/** Close to what worked on this side. Null when little did there, or when it is all over the body. */
export function closeUp(spots: Spot[], behind: boolean): View | null {
  const yaw = behind ? 180 + TURN : TURN;
  const [sin, cos] = [Math.sin((yaw * Math.PI) / 180), Math.cos((yaw * Math.PI) / 180)];
  const seen = spots.filter(s => s.work > 0 && s.n[0]! * sin + s.n[2]! * cos > FACING);
  const most = (l: Spot[]) => l.reduce((a, s) => Math.max(a, s.work), 0);
  const top = most(seen);
  if (top <= ENOUGH * most(spots)) return null;
  const range = (l: Spot[], of: (s: Spot) => number) => {
    const sorted = l.map(of).sort((a, b) => a - b);
    return [sorted[Math.floor(EDGE * (l.length - 1))]!, sorted[Math.ceil((1 - EDGE) * (l.length - 1))]!] as const;
  };
  const tall = (l: Spot[]) => range(l, s => s.p[1]!);
  const main = PARTS.map(part => seen.filter(s => s.work >= top * part)).find(l => {
    const [low, high] = tall(l);
    return l.length > 0 && high - low <= MOST;
  });
  if (!main) return null;
  const [low, high] = tall(main);
  const [left, right] = range(main, s => s.p[0]! * cos - s.p[2]! * sin);
  const x = (left + right) / 2;
  const span = Math.max(LEAST, (high - low) * AIR);
  return {
    yaw,
    pitch: PITCH,
    center: [x * cos, (low + high) / 2, -x * sin],
    span,
    wide: ((right - left) * AIR_ACROSS) / span,
  };
}
