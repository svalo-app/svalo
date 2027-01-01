import { at } from './solver.js';
// data: exercises.json; give it `timing` (timing.json) as well and every exercise brings its own rhythm, see src/timing.js. With `frames` (frames.json) it knows what the camera must keep in the picture, see src/frame.js.
// Variants are the base exercise with a few numbers replaced. side: 'r' marks a one-arm exercise, trained on that side only.
export function pick(data, id, variant) {
  const e = data.exercises.find(x => x.id === id);
  if (!e) throw new Error('no exercise ' + id);
  const timed = q => {
    const o = flow(q.keys ? keyed(q) : q);
    const key = o.variantId ? `${id} ${o.variantId}` : id,
      track = data.timing?.[key],
      F = data.frames,
      frame = F && Object.fromEntries(Object.keys(F).map(b => [b, F[b][key]]));
    return { ...o, ...(track && { track, seconds: track.t.length / track.hz }), ...(frame && { frame }) };
  };
  if (variant === NEGATIVES) {
    if (!e.negatives) throw new Error('no negatives for ' + id);
    const base = e.variants ? { ...e, ...e.variants[e.variant] } : e,
      n = e.negatives;
    return timed({ ...base, ...n, name: e.name, variants: undefined, variantName: 'Negatives', variantId: NEGATIVES });
  }
  if (!e.variants) return timed(e);
  const key = e.variants[variant] ? variant : e.variant,
    v = e.variants[key],
    out = { ...e, ...v, name: e.name, variantName: v.name, variantId: key };
  for (const k of ['trunk', 'legs', 'arms']) if (v[k]) out[k] = { ...e[k], ...v[k] };
  return timed(out);
}
/** Lowering only, with help on the way up: a movement of its own, not a version to choose. pick(data, id, 'negatives'). */
export const NEGATIVES = 'negatives';
/* A movement that does not go back the way it came has `keys`: the seconds of its key poses. Every list as long as `keys` holds one value for each of them.
   Here they become lists with even steps, smooth and never beyond a key pose, so that a foot that stands stays where it is. The first and the last pose are the same, and the body rests there. */
const STEP = 1 / 15; // `quick`: twice as fine, for a bar that is thrown up and caught (clean), and rounded off, so that no force jumps from one moment to the next
function keyed(ex) {
  const T = ex.keys,
    n = T.length,
    N = Math.round((T.at(-1) / STEP) * (ex.quick ? 2 : 1)),
    slope = (v, i) => {
      const a = (v[i] - v[i - 1]) / (T[i] - T[i - 1]),
        b = (v[i + 1] - v[i]) / (T[i + 1] - T[i]);
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    };
  const even = v => {
    const m = v.map((_, i) => (i === 0 || i === n - 1 ? 0 : slope(v, i)));
    const out = Array.from({ length: N + 1 }, (_, k) => {
      const t = (k / N) * T.at(-1);
      let i = 0;
      while (i < n - 2 && T[i + 1] < t) i++;
      const h = T[i + 1] - T[i],
        u = (t - T[i]) / h;
      return (
        v[i] * (1 + 2 * u) * (1 - u) ** 2 +
        h * m[i] * u * (1 - u) ** 2 +
        v[i + 1] * u * u * (3 - 2 * u) -
        h * m[i + 1] * u * u * (1 - u)
      );
    });
    for (let turn = ex.quick ? 3 : 0; turn; turn--) {
      const o = [...out];
      for (let k = 0; k <= N; k++) out[k] = (o[k ? k - 1 : N - 1] + 2 * o[k] + o[k < N ? k + 1 : 1]) / 4;
    }
    return out;
  };
  const walk = o =>
    Array.isArray(o)
      ? o.length === n && typeof o[0] === 'number'
        ? even(o)
        : o
      : o && typeof o === 'object'
        ? Object.fromEntries(Object.entries(o).map(([k, x]) => [k, walk(x)]))
        : o;
  return { ...ex, trunk: walk(ex.trunk), legs: walk(ex.legs), arms: walk(ex.arms), ...(ex.roll && { roll: walk(ex.roll) }) };
}
/* How a real body goes through a bend: not all joints in step. Measured on 21 people and about 1,590 squats (README, Timing); share of the way against share of the knee bend, in eighths.
   Trunk and shins lean early and then stay; the lower back gives most near the bottom. */
const LEAN = [0, 0.14, 0.32, 0.49, 0.66, 0.78, 0.88, 0.95, 1],
  SHIN = [0, 0.17, 0.33, 0.5, 0.65, 0.78, 0.89, 0.96, 1],
  CURL = [0, 0.1, 0.21, 0.32, 0.4, 0.48, 0.62, 0.81, 1];
const deep = v => Math.abs(v.at(-1)) >= Math.abs(v[0]),
  along = (v, shape) => shape.map((s, i) => at(v, deep(v) ? s : 1 - shape[8 - i])); // read from the upright end, also when the exercise starts at the bottom
function flow(ex) {
  const { trunk: T, legs: L } = ex,
    trunk = { ...T },
    legs = { ...L };
  if (T.curl?.length === 2) trunk.curl = along(T.curl, CURL);
  if (L.lead) {
    if (Array.isArray(T.pitch)) trunk.pitch = along(T.pitch, LEAN);
    if (Array.isArray(T.neck)) trunk.neck = along(T.neck, LEAN);
    if (Array.isArray(L.shin)) legs.shin = along(L.shin, SHIN);
    else if (L.balance === 'pitch') {
      const [a, b] = L.knee;
      const from = L.stand ?? L.shin * a;
      legs.shin = SHIN.map((s, i) => (from + (L.shin * b - from) * s) / (a + ((b - a) * i) / 8));
    }
  }
  return { ...ex, trunk, legs };
}
export const all = data =>
  data.exercises.flatMap(e =>
    [...(e.variants ? Object.keys(e.variants) : [undefined]), ...(e.negatives ? [NEGATIVES] : [])].map(v => [e.id, v]),
  );
