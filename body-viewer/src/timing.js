// How a repetition runs in time. data/timing.json holds the worked-out plan of every exercise (tools/timing.mjs makes it, data/tempo.json says how);
// here it is only read. One repetition is a ring of frames at even times; the way back need not be the way out played backwards.
const FLAT = {
  hz: 30,
  t: Array.from({ length: 126 }, (_, k) => Math.round(1e4 * (0.5 - 0.5 * Math.cos((2 * Math.PI * k) / 126)))),
  marks: [0.05, 0.45, 0.55, 0.95],
}; // for an exercise without a plan
export const plan = ex => ex.track || FLAT;
export const frames = ex => plan(ex).t.length;
/** How long one repetition takes, seconds. */
export const seconds = ex => frames(ex) / plan(ex).hz;
/** Which of the exercise's phases (0 to 3) runs at u, the share of the repetition's time that has passed. */
export function phase(ex, u) {
  const m = plan(ex).marks,
    k = m.findIndex(x => u < x);
  return k < 0 ? (m.length === 4 ? 0 : m.length - 1) % 4 : k % 4;
}
const rise = (u, a, b) => {
  const k = Math.min(1, Math.max(0, (u - a) / (b - a || 1)));
  return k * k * (3 - 2 * k);
};
/** The frames of one way there and back, one side only, and the one at the turning point: for checks and pictures. */
export function round(ex) {
  const p = plan(ex),
    n = p.mirror ? p.t.length / 2 : p.t.length;
  if (p.turn) return { n, turn: p.turn };
  const list = p.t.slice(0, n),
    top = Math.max(...list),
    at = list.flatMap((v, k) => (v === top ? [k] : []));
  return { n, turn: at[at.length >> 1] };
}
const CHANGE = 0.3; // seconds before and after a change of sides in which one side's pose flows into the other's, less in quick movements
/** Place on the path and the extras for solve() at frame k. */
export function frame(ex, k) {
  const p = plan(ex),
    n = p.t.length,
    u = k / n,
    x = {},
    v = (a, i = k) => a[(i + n) % n] / 1e4,
    b = p.breath; // breath: in while lowering, out while lifting
  const half = p.mirror ? n / 2 : n,
    from = Math.floor(k / half) * half,
    near = (list, taps) =>
      taps.map(([d, share]) => [
        list[p.cut || p.mirror ? Math.min(from + half - 1, Math.max(from, k + d)) : (k + d + n) % n] / 1e4,
        share,
      ]); // never across a cut or a change of sides
  const t = p.soft ? near(p.t, p.soft) : v(p.t);
  if (p.arms) x.arms = p.loose ? near(p.arms, p.loose) : v(p.arms);
  if (p.sway) x.sway = p.sway[k] / 100;
  if (p.up) x.lift = [v(p.up), p.on ? v(p.on) : 0];
  if (p.rope) x.cycle = u - p.rope; // a skipping rope goes under the feet when they are highest
  if (p.toss) {
    const g = p.toss[k];
    if (g || p.spin?.[k]) x.toss = [g / 1e4, p.out ? p.out[k] / 1e4 : 0];
    if (p.spin?.[k]) x.spin = p.spin[k] / 1e4;
    let open = 0;
    for (let d = -4; d <= 4; d++)
      open = Math.max(
        open,
        Math.min(1, (Math.abs(p.toss[(k + d + n) % n] || 0) + Math.abs(p.out?.[(k + d + n) % n] || 0)) / 150) *
          Math.min(1, (5 - Math.abs(d)) / 4),
      );
    if (open) x.loosen = open;
  } // the hand opens just before the weight leaves it
  if (b) x.breath = b.in[0] < b.out[0] ? rise(u, ...b.in) - rise(u, ...b.out) : 1 - rise(u, ...b.out) + rise(u, ...b.in);
  if (p.mirror) {
    if (k >= n / 2) x.mirror = true;
    if (Math.abs(p.t[half - 1] - p.t[0]) > 5e3) return { t, x }; /* the legs change places by themselves, as in a jump lunge */
    const d = Math.min(k - from, from + half - k - 1) + 0.5,
      w = Math.min(CHANGE * p.hz, half * 0.12);
    if (d < w) x.change = 0.5 * (1 - rise(d, 0, w));
    if (x.change && ex.arms.other && !p.toss && !p.up && p.t[0] < 100 && p.t[half - 1] < 100) x.still = true;
  }
  return { t, x };
}

const chance = (r, k) => {
  const v = Math.sin(r * 127.1 + k * 311.7 + 74.7) * 43758.5453;
  return v - Math.floor(v);
}; // always the same number for the same repetition, so nothing jumps when a picture is drawn again
/** Real repetitions are never copies of each other: the r-th one goes up to plan.vary less far and turns a little earlier or later than the plan. Returns the frames to show at u (whole numbers more are further repetitions) as [frame, frame, share of the second]. */
export function repetition(ex, u) {
  const p = plan(ex),
    n = p.t.length,
    r = Math.floor(u);
  let v = u - r;
  if (!p.vary || !r) return [v * n, v * n, 0]; // the first one is the plan itself
  v += ((0.05 * (2 * chance(r, 1) - 1) * Math.sin(2 * Math.PI * v)) / (2 * Math.PI)) * 2;
  const x = v * n,
    less = p.vary * chance(r, 2),
    read = y => {
      const k = Math.floor(y),
        f = y - k;
      return p.t[k % n] * (1 - f) + p.t[(k + 1) % n] * f;
    },
    short = t => t * (1 - less * (t / 1e4) ** 2),
    { turn } = round(ex),
    want = short(read(x));
  const reach = (from, step) => {
    let y = from;
    while (y > 0 && y < n && read(y) > want + 0.01) {
      const a = read(y),
        z = Math.min(n, Math.max(0, y + step)),
        b = read(z);
      if (b <= want) return y + step * Math.min(1, (a - want) / (a - b));
      y = z;
    }
    return Math.min(n, Math.max(0, y));
  };
  let a = turn,
    b = turn;
  while (a > 0 && p.t[a - 1] > 9e3) a--;
  while (b < n - 1 && p.t[b + 1] > 9e3) b++; // round the turning point the way out flows into the way back
  if (x <= a) {
    const y = reach(x, -1);
    return [y, y, 0];
  }
  if (x >= b) {
    const y = reach(x, 1);
    return [y, y, 0];
  }
  return [reach(Math.min(x, turn), -1), reach(Math.max(x, turn), 1), rise(x, a, b)];
}
