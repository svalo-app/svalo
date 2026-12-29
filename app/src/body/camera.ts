// Where the camera of the 3D body looks: at one body that fills the screen, or at two of them side by side for a picture.
// Everything here is counted in metres.

/** The part of the renderer that is the camera. */
export interface Camera {
  yaw: number;
  pitch: number;
  span: number;
  center: number[];
  /** The upright axis through the body, x and z. */
  stand?: number[] | undefined;
}
/** Where the camera looks, seen from the axis of the body: to the right in the picture, up from the floor, and towards the viewer. */
export interface Place {
  x: number;
  y: number;
  deep: number;
}
/** The view with the whole body in it. */
export interface Whole {
  y: number;
  span: number;
}

/** From the middle of the picture to each of the two bodies. */
export const APART = 0.5;
/** How far from its axis a body reaches, arms included. */
const REACH = 0.35;
/** The view may go so far past the edge of the body. */
const AIR = 0.1;
/** Feet and head, with a little air. */
const [FLOOR, TOP] = [-0.1, 1.82];

const between = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
const waves = (yaw: number) => [Math.sin((yaw * Math.PI) / 180), Math.cos((yaw * Math.PI) / 180)] as const;

export function placeOf(c: Camera): Place {
  const [sin, cos] = waves(c.yaw);
  const [x, z] = c.stand ?? [0, 0];
  const [dx, dz] = [c.center[0]! - x!, c.center[2]! - z!];
  return { x: dx * cos - dz * sin, y: c.center[1]!, deep: dx * sin + dz * cos };
}
/** The same place for the camera. */
export function centerOf(c: Pick<Camera, 'yaw' | 'stand'>, { x, y, deep }: Place): number[] {
  const [sin, cos] = waves(c.yaw);
  const [ax, az] = c.stand ?? [0, 0];
  return [ax! + x * cos + deep * sin, y, az! - x * sin + deep * cos];
}
/** From the camera of one of the two bodies to that of the other, which is seen from its other side. The picture is the same. */
export function other(c: Camera): { yaw: number; center: number[] } {
  const { x, y, deep } = placeOf(c);
  const yaw = c.yaw + 180;
  return { yaw, center: centerOf({ yaw, stand: c.stand }, { x: x - 2 * Math.sign(x) * APART, y, deep }) };
}
/** At least this much of the body stays in the view, or of the view on the body when it is closer. */
const SHARE = 0.6;
/** The middle of the view is never further from the body than this part of half the view, and a little for the gaps between the points. */
const BESIDE = 0.3;
const GAP = 0.02;
/** How far the view must move so that a good part of the body is in it, to the right and up. spots: points all over the body, counted from the middle of the view. half: half the view. */
export function backTo(spots: [number, number][], half: [number, number]): [number, number] {
  const by: [number, number] = [0, 0];
  if (!spots.length) return by;
  for (const k of [0, 1] as const) {
    let [low, high] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const s of spots) {
      low = Math.min(low, s[k]);
      high = Math.max(high, s[k]);
    }
    const least = SHARE * Math.min(high - low, 2 * half[k]);
    by[k] = Math.max(0, low - (half[k] - least)) + Math.min(0, high + half[k] - least);
  }
  let [far, nearest] = [Number.POSITIVE_INFINITY, by];
  for (const s of spots) {
    const d = Math.hypot(s[0] - by[0], s[1] - by[1]);
    if (d < far) [far, nearest] = [d, s];
  }
  const over = far - (BESIDE * Math.min(...half) + GAP);
  if (over > 0) for (const k of [0, 1] as const) by[k] += ((nearest[k] - by[k]) * over) / far;
  return by;
}
/** A little room between the skin and the nearest thing that is drawn. */
const ROOM = 0.03;
/** How far the view must go back so that nothing in it is cut open. spots: how far each point of the skin is to the right of the middle of the view, above it and towards the viewer. nearest: nothing is drawn that is closer to the viewer than this, counted from the middle too. */
export function outside(spots: [number, number, number][], half: [number, number], nearest: number): number {
  let front = Number.NEGATIVE_INFINITY;
  for (const [x, y, deep] of spots) if (Math.abs(x) < half[0] + GAP && Math.abs(y) < half[1] + GAP) front = Math.max(front, deep);
  return Math.max(0, front + ROOM - nearest);
}
/** Keeps the view on the body: never smaller than the whole of it, and never on the empty room beside it. half: half the width of the view. */
export function hold(c: Camera, whole: Whole, half: number): void {
  const back = Math.min(1, whole.span / c.span);
  c.span *= back;
  const { x, y, deep } = placeOf(c);
  const roam = Math.max(0, REACH + AIR - half * back);
  const tall = c.span / 2;
  c.center = centerOf(c, {
    x: between(x, -roam, roam),
    y: between(y, Math.min(whole.y, FLOOR + tall), Math.max(whole.y, TOP - tall)),
    deep: between(deep, -roam, roam),
  });
}
