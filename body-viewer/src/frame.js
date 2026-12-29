// How near the camera stands to a movement: as near as it can while everything that counts stays in the picture at every moment.
//   person  the body and whatever moves. Only what stands still, such as the tower of a cable machine, may leave the picture
//   closer  some movements begin with all of the equipment and go closer to what works after the first repetition
// data/frames.json holds the outermost points of every movement on every body, made by tools/frames.mjs. No page elements in here.
import { add, mul, dot, clamp, rad } from './math.js';
const T = Math.tan(rad(12)); // half the height the renderer's camera sees at a distance of 1
/** Free pixels at the sides, and between the points and what covers the top and the bottom. */
const SIDE = 10,
  EDGE = 8;
export const PITCH = 6;
/** Milliseconds: from everything to what works, and back to the first view. */
const NEARER = 1400,
  BACK = 450;
const kept = new Map();
/** Points from their short form: metres, x y z after each other. The first one is the pelvis at the start, which the view turns round. */
export function unpack(s) {
  let P = kept.get(s);
  if (P) return P;
  const b = Uint8Array.from(atob(s), c => c.charCodeAt(0)),
    v = new DataView(b.buffer),
    o = [0, 2, 4].map(i => v.getInt16(i, true) / 1000),
    step = v.getUint16(6, true) / 10000;
  P = Float32Array.from(b.subarray(8), (x, i) => o[i % 3] + x * step);
  if (kept.size > 20) kept.clear();
  kept.set(s, P);
  return P;
}
export function axes(yaw, pitch) {
  const a = rad(yaw),
    b = rad(pitch),
    s = Math.sin(a),
    c = Math.cos(a);
  return {
    e: [s * Math.cos(b), Math.sin(b), c * Math.cos(b)],
    x: [c, 0, -s],
    y: [-Math.sin(b) * s, Math.cos(b), -Math.sin(b) * c],
  };
}
/**
 * The nearest camera with all points in the picture. box: { W, H, pad: [top, bottom] } in pixels, as in the renderer.
 * Returns the renderer's center and span for wide = WIDE, and which side of the picture keeps the camera from going closer.
 */
export function fit(points, yaw, pitch, { W, H, pad: [top, bottom] }) {
  const { e, x, y } = axes(yaw, pitch),
    k = T / (H / 2),
    across = Math.max(20, W / 2 - SIDE) * k,
    up = (H / 2 - top - EDGE) * k,
    down = (H / 2 - bottom - EDGE) * k;
  let r = -1e9,
    l = -1e9,
    t = -1e9,
    b = -1e9;
  for (let i = 0; i < points.length; i += 3) {
    const X = points[i],
      Y = points[i + 1],
      Z = points[i + 2],
      px = X * x[0] + Z * x[2],
      py = X * y[0] + Y * y[1] + Z * y[2],
      pe = X * e[0] + Y * e[1] + Z * e[2];
    r = Math.max(r, px + across * pe);
    l = Math.max(l, across * pe - px);
    t = Math.max(t, py + up * pe);
    b = Math.max(b, down * pe - py);
  }
  const wide = (r + l) / 2 / across,
    high = (t + b) / (up + down),
    far = Math.max(wide, high),
    eye = add(add(mul(x, (r - l) / 2), mul(y, high >= wide ? t - up * far : (t - up * far + down * far - b) / 2)), mul(e, far));
  const dist = far - dot([points[0], points[1], points[2]], e),
    full = 2 * T * dist,
    use = Math.max(80, H - top - bottom);
  return {
    center: add(add(eye, mul(e, -dist)), mul(y, (-full * (top - bottom)) / H / 2)),
    span: (full * use) / H,
    by: high >= wide ? 'height' : 'width',
  };
}
export const WIDE = 0.01;
/** The points of a movement on a body: { person, all, work }. The last two only where the view goes closer. Null for a movement without them. */
export function pointsOf(ex, body = 'male') {
  const f = ex?.frame?.[body];
  if (!f) return null;
  const [person, all, work] = Array.isArray(f) ? f.map(unpack) : [unpack(f)];
  return { person, all, work };
}
/** How high the picture of a movement should be, in pixels: the lowest one whose width stops the camera. */
export function heightFor(ex, body, { W, pad, low = 260, high = 420 }) {
  const p = pointsOf(ex, body);
  if (!p) return null;
  for (let H = low; H < high; H += 4) if (fit(p.all || p.person, ex.view.yaw, PITCH, { W, H, pad }).by === 'width') return H;
  return high;
}
/** Holds the renderer's camera on a movement. Call update() before each drawing; it lets go as soon as `free` is set, or when the camera tilts. */
export class Framing {
  /** still: no camera moves by itself, so the view stays on the person. */
  constructor(r, ex, body, { still = false } = {}) {
    this.r = r;
    this.ex = ex;
    this.points = pointsOf(ex, body);
    this.still = still;
    this.start();
  }
  /** The first view. from: glides there from where the camera is. */
  start(from = false) {
    const r = this.r,
      v = this.ex.view;
    this.from =
      from && !this.still
        ? {
            yaw: r.yaw,
            pitch: r.pitch,
            center: r.center,
            span: this.points ? r.span * Math.max(1, r.wide / this.across()) : r.span,
            at: performance.now(),
          }
        : null;
    this.free = false;
    this.near = 0;
    r.yaw = v.yaw;
    r.pitch = PITCH;
    r.wide = this.points ? WIDE : Math.min(1.05, v.span * 0.44);
    r.center = [0, v.y, v.z || 0];
    r.span = v.span;
    this.update();
  }
  across() {
    const [W, H, top, bottom] = this.r.area();
    return W / Math.max(80, H - top - bottom);
  }
  /** reps: repetitions shown since the start. Returns true while the camera is on its way, so that the page goes on drawing. */
  update(reps = 0) {
    const r = this.r,
      p = this.points,
      now = performance.now();
    if (!p || this.free || !r.cv.clientWidth) return false;
    if (Math.abs(r.pitch - PITCH) > 0.01 && !this.from) {
      this.free = true;
      return false;
    }
    if (p.work && !this.still && !this.near && reps >= 1) this.near = now;
    const [W, H, top, bottom] = r.area(),
      box = { W, H, pad: [top, bottom] },
      soft = u => u * u * (3 - 2 * u),
      mix = (a, b, s) => ({ center: a.center.map((c, i) => c + (b.center[i] - c) * s), span: a.span * (b.span / a.span) ** s });
    if (this.from) {
      const v = this.ex.view,
        s = soft(clamp((now - this.from.at) / BACK, 0, 1));
      r.yaw = this.from.yaw + (v.yaw - this.from.yaw) * s;
      r.pitch = this.from.pitch + (PITCH - this.from.pitch) * s;
      if (s === 1) {
        r.yaw = v.yaw;
        r.pitch = PITCH;
      }
      this.s = s;
    }
    const u = this.near ? clamp((now - this.near) / NEARER, 0, 1) : 0,
      first = fit(p.all && !this.still ? p.all : p.person, r.yaw, r.pitch, box);
    let g = u ? mix(first, fit(p.work, r.yaw, r.pitch, box), soft(u)) : first;
    if (this.from) {
      g = mix(this.from, g, this.s);
      if (this.s === 1) this.from = null;
    }
    r.center = g.center;
    r.span = g.span;
    return !!this.from || (u > 0 && u < 1);
  }
}
