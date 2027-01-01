// Works out how a repetition runs in time: lifts from measured speeds, jumps and throws from gravity, and the lean that keeps a standing body in balance. Used by tools/timing.mjs; needs no files, so it runs in a browser too. Rules and sources: data/tempo.json and README, "Timing".
import { solve } from './solver.js';
import { weights, centre } from './mass.js';
import { frame } from './timing.js';
import { add, sub, unit, len, clamp, deg, qrot } from './math.js';

const G = 9.81;
/**
 * The pace maker for one body. sk: a Skeleton, tempo: data/tempo.json, say: gets a line about each jump and throw.
 * pace(ex, plan, name, version): the track of one repetition as in data/timing.json. ex from pick(), plan as in tempo.exercises; name only decides how the body sways.
 * lift(ex, plan, name): the same for a movement without `keys` that is no jump. load, footing, stands: what is lifted, and the balance, for the tests.
 */
export function pacer(sk, tempo, say = () => {}) {
  const s = sk.size;
  const r4 = a => Array.from(a, x => Math.round(x * 1e4));

  const has = (ex, ...k) => (ex.props || []).some(p => k.includes(p.kind));
  /** What is lifted, a normal working weight for a person of 80 kg. Our guess; it only sets how much of the speed belongs to the weight and how far the body shifts. */
  function load(ex, kind) {
    const bar = {
      squat: 80,
      hinge: 80,
      'floor-pull': 100,
      clean: 60,
      'press-down': 60,
      'press-up': 40,
      curl: 30,
      row: 50,
      small: 60,
      drive: 40,
      bridge: 80,
      calf: 60,
      lunge: 40,
      'step-up': 40,
      open: 25,
    };
    if (has(ex, 'barbell', 'safetybar', 'trapbar')) return { kg: bar[kind] || 40, at: ex.arms.bar ? 'back' : 'hands' };
    if (has(ex, 'dumbbells'))
      return ex.props.some(p => p.kind === 'dumbbells' && p.one) ? { kg: 12, at: 'hand' } : { kg: 24, at: 'hands' };
    if (has(ex, 'goblet', 'kettlebell', 'landmine')) return { kg: 16, at: 'hands' };
    if (has(ex, 'footbell')) return { kg: 12, at: 'left ankle' };
    if (ex.cable || has(ex, 'cables', 'levers', 'curlarm'))
      return { kg: tempo.exercises[ex.id]?.kg ?? 20, at: ex.props.some(p => p.to === 'ankle') ? 'left ankle' : 'hands' };
    return has(ex, 'leglever', 'footplate') ? { kg: 40, at: 'ankles' } : has(ex, 'ball') ? { kg: 4, at: 'hands' } : null;
  }
  // Speed over a part of the repetition, as a share of its time: slow start x^a, slow end (1-x)^b, and a dip where the lift is hardest [depth, place, width]
  const SHAPE = Object.fromEntries(Object.entries(tempo.shapes).map(([k, v]) => [k, v.speed]));
  function way([a, b, dip], n = 400) {
    const v = Array.from({ length: n }, (_, i) => {
        const x = (i + 0.5) / n;
        return x ** a * (1 - x) ** b * (dip ? 1 - dip[0] * Math.exp(-(((x - dip[1]) / dip[2]) ** 2)) : 1);
      }),
      sum = [0];
    for (const x of v) sum.push(sum.at(-1) + x);
    return u => {
      const p = clamp(u, 0, 1) * n,
        k = Math.min(n - 1, Math.floor(p));
      return (sum[k] + (sum[k + 1] - sum[k]) * (p - k)) / sum[n];
    };
  }
  const invert = (list, y) => {
    let lo = 0,
      hi = list.length - 1;
    const up = list[hi] > list[0];
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (list[m] <= y === up) lo = m;
      else hi = m;
    }
    const d = list[hi] - list[lo];
    return (lo + (d ? clamp((y - list[lo]) / d, 0, 1) : 0)) / (list.length - 1);
  };
  const ring = (a, sigma) => {
    const n = a.length,
      R = Math.ceil(3 * sigma),
      w = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-(((i - R) / sigma) ** 2) / 2)),
      W = w.reduce((x, y) => x + y);
    return a.map((_, k) => w.reduce((x, y, i) => x + y * a[(((k + i - R) % n) + n) % n], 0) / W);
  };

  /** How far everything that has weight travels along the path: the root of the kinetic energy, so speed along it is speed as a body feels it. */
  function travel(ex, L, N = 200) {
    let last,
      sum = [0];
    for (let i = 0; i <= N; i++) {
      const w = weights(sk, solve(sk, ex, i / N), L);
      if (last) {
        let e = 0,
          m = 0;
        w.forEach(([k, p], j) => {
          e += k * len(sub(p, last[j][1])) ** 2;
          m += k;
        });
        sum.push(sum.at(-1) + Math.sqrt(e / m) + 2e-5);
      }
      last = w;
    }
    return sum;
  }

  const quintic = (y0, v0, a0, y1, v1, a1, T) => t => {
    const h = t / T,
      d = y1 - y0 - v0 * T - (a0 * T * T) / 2,
      v = (v1 - v0 - a0 * T) * T,
      a = (a1 - a0) * T * T,
      c3 = 10 * d - 4 * v + a / 2,
      c4 = -15 * d + 7 * v - a,
      c5 = 6 * d - 3 * v + a / 2;
    return y0 + v0 * t + (a0 * t * t) / 2 + c3 * h ** 3 + c4 * h ** 4 + c5 * h ** 5;
  };

  // ---- a ball thrown at a wall and caught: it leaves with the speed of the hands, flies as gravity wants, and meets them again
  function ballThrow(ex, { release, bounce, seconds, grow = 3, catch: at }) {
    const hz = 60,
      N = 400,
      r = ex.props.find(q => q.kind === 'ball').r,
      wall = (ex.props.find(q => q.kind === 'wall').z - r) * s,
      hands = Array.from({ length: N + 1 }, (_, i) => solve(sk, ex, i / N).info.grip),
      S = [0];
    for (let i = 1; i <= N; i++) S.push(S.at(-1) + len(sub(hands[i], hands[i - 1])));
    const where = d => {
      const f = invert(S, d) * N,
        i = Math.min(N - 1, Math.floor(f));
      return [1, 2].map(a => hands[i][a] + (hands[i + 1][a] - hands[i][a]) * (f - i));
    };
    const d0 = S[Math.round(release * N)],
      d1 = S[Math.round(at * N)],
      [y0, z0] = where(d0),
      [y1, z1] = where(d1),
      [ya, za] = where(d0 - 0.02),
      up = (y0 - ya) / 0.02,
      on = (z0 - za) / 0.02;
    // the speed that brings it back into the hands: the wall gives back a part of the speed, the height only knows gravity
    const flight = v => (wall - z0) / (v * on) + (wall - z1) / (bounce * v * on),
      miss = v => y0 + up * v * flight(v) - (G * flight(v) ** 2) / 2 - y1;
    let lo = 1,
      hi = 20;
    for (let i = 0; i < 60; i++) miss((lo + hi) / 2) > 0 ? (hi = (lo + hi) / 2) : (lo = (lo + hi) / 2);
    const K = Math.round(flight(lo) * hz),
      T = K / hz,
      v = (y1 - y0 + (G * T * T) / 2) / (up * T),
      t1 = (wall - z0) / (v * on),
      back = (wall - z1) / (T - t1),
      [rest, down] = seconds,
      A = Math.round(((grow * d0) / v) * hz),
      F = Math.min(K - 2, Math.round((1.9 * hz * (S[N] - d0)) / v)),
      kr = Math.round(rest * hz) + A,
      kc = kr + K,
      hit = 0.45 * Math.hypot(back, up * v - G * T), // hands and ball share the push: about 4 kg of ball against 5 kg of arms
      soft = 0.3, // the arms give way, then the body rolls back
      calm = (1.6 * (d1 - (hit * soft) / 2)) / (down + 0.8 * soft),
      d2 = d1 - ((hit + calm) / 2) * soft,
      B = Math.round((soft + down) * hz),
      n = kc + B,
      follow = quintic(d0, v, 0, S[N], 0, 0, F / hz),
      reach = quintic(S[N], 0, 0, d1, -0.3, 0, (K - F) / hz),
      give = quintic(d1, -hit, 0, d2, -calm, 0, soft),
      lie = quintic(d2, -calm, 0, 0, 0, 0, down);
    say(
      `${ex.id}: leaves at ${v.toFixed(1)} m/s, ${deg(Math.atan2(up, on)).toFixed(0)} degrees up, flies ${T.toFixed(2)} s, the wall gives back ${((100 * back) / (v * on)).toFixed(0)} %, caught at ${Math.hypot(back, up * v - G * T).toFixed(1)} m/s`,
    );
    const path = Array.from({ length: n }, (_, k) => {
      if (k <= kr) return d0 * Math.max(0, (k - kr + A) / A) ** grow;
      if (k <= kr + F) return follow((k - kr) / hz);
      return clamp(
        k <= kc ? reach((k - kr - F) / hz) : k < kc + soft * hz ? give((k - kc) / hz) : lie((k - kc) / hz - soft),
        0,
        S[N],
      );
    });
    const p = { hz, t: r4(path.map(d => invert(S, d))) };
    p.toss = p.t.map(() => 0);
    p.out = p.t.map(() => 0);
    p.spin = p.t.map(() => 0);
    for (let k = kr + 1; k < kc; k++) {
      const q = (k - kr) / hz,
        [hy, hz_] = where(path[k]),
        y = y0 + up * v * q - (G * q * q) / 2,
        z = q < t1 ? z0 + v * on * q : wall - back * (q - t1);
      p.toss[k] = Math.round((1e4 * (y - hy)) / s);
      p.out[k] = Math.round((1e4 * (z - hz_)) / s);
      p.spin[k] = Math.round((-2e4 * Math.PI * q) / T); // one turn, backwards
    }
    p.marks = [kr - A, kr - 0.12 * hz, kc, n - 0.15 * hz].map(k => +(k / n).toFixed(3));
    p.breath = { in: [kc / n, 1], out: [(kr - A) / n, kr / n] };
    for (const q of ['in', 'out']) p.breath[q] = p.breath[q].map(w => +w.toFixed(3));
    return p;
  }

  // ---- lifts, holds and steps: out, hold, back, rest
  function lift(ex, plan, name) {
    if (plan.ball) return ballThrow(ex, plan.ball);
    const kind = tempo.kinds[plan.kind],
      [o, h, k, r] = plan.seconds || kind.seconds,
      [so, sb] = (plan.speed || kind.speed).map(x => way(SHAPE[x])),
      hz = 30,
      n = Math.round((o + h + k + r) * hz),
      L = load(ex, plan.kind),
      S = travel(ex, L),
      all = S.at(-1);
    const place = u => (u < o ? so(u / o) : u < o + h ? 1 : u < o + h + k ? 1 - sb((u - o - h) / k) : 0);
    let x = Array.from({ length: n }, (_, i) => place(i / hz));
    if (plan.times) {
      const at = u => {
        const l = plan.times;
        let i = 1;
        while (i < l.length - 1 && l[i][1] < u) i++;
        const slope = j =>
            j === 0 || j === l.length - 1
              ? 0
              : (() => {
                  const a = (l[j][0] - l[j - 1][0]) / (l[j][1] - l[j - 1][1]),
                    c = (l[j + 1][0] - l[j][0]) / (l[j + 1][1] - l[j][1]);
                  return (2 * a * c) / (a + c);
                })(),
          T = l[i][1] - l[i - 1][1],
          q = quintic(l[i - 1][0], slope(i - 1), 0, l[i][0], slope(i), 0, T);
        return q(clamp(u - l[i - 1][1], 0, T));
      };
      x = x.map((v, i) => (i / hz < o ? S[Math.round(at(i / hz) * 200)] / all : v));
    }
    x = ring(x, 0.035 * hz);
    const lo = Math.min(...x),
      hi = Math.max(...x);
    x = x.map(v => (v - lo) / (hi - lo));
    const T = o + h + k + r,
      wide = Math.max(0, 0.3 - h) / 2,
      p = {
        hz,
        t: r4(x.map(v => invert(S, v * all))),
        marks: [0.12 / T, (o - wide) / T, (o + h + wide) / T, (o + h + k) / T].map(v => +v.toFixed(3)),
      };
    if (plan.times)
      p.t = r4(
        ring(
          Array.from({ length: n }, (_, i) => invert(S, x[i] * all)),
          0.5,
        ),
      );
    const lowersFirst = (plan.speed || kind.speed)[0] === 'lower' || plan.kind === 'hold' || plan.kind === 'lunge',
      B = [0, o / T],
      C = [(o + h + 0.25 * k) / T, (o + h + k) / T];
    p.breath = lowersFirst ? { in: B, out: C } : { in: [(o + h) / T, 1], out: [(0.1 * o) / T, o / T] };
    for (const q of ['in', 'out']) p.breath[q] = p.breath[q].map(v => +v.toFixed(3));
    if (plan.steps)
      p.t = r4(
        ring(
          Array.from({ length: n }, (_, i) => {
            const u = i / hz;
            return u < o ? u / o : u < o + h ? 1 : u < o + h + k ? 1 - (u - o - h) / k : 0;
          }),
          0.5,
        ),
      ); // one foot after the other: the poses say how each step starts and stops
    if (plan.arms) {
      const [early, late] = plan.arms.map(v => Math.round(v * hz)),
        top = Math.round((o + h / 2) * hz);
      p.arms = p.t.map((_, i) => p.t[(((i < top ? Math.max(i - early, 0) : Math.min(n - 1, i + late)) % n) + n) % n]);
      p.arms = p.arms.map((v, i, a) => Math.round(ring(a, 1.2)[i]));
    }
    if (plan.toss) {
      const T0 = h,
        k0 = Math.round(o * hz),
        k1 = Math.round((o + h) * hz);
      p.toss = p.t.map((_, i) => {
        const q = (i - k0) / hz;
        return i > k0 && i < k1 ? Math.round(((1e4 * G) / 2) * q * (T0 - q)) : 0;
      });
      if (plan.toss.forward)
        p.out = p.t.map((_, i) => {
          const q = (i - k0) / (k1 - k0);
          return i > k0 && i < k1 ? Math.round(1e4 * plan.toss.forward * (1 - Math.abs(2 * q - 1))) : 0;
        });
    }
    if (plan.alternate) {
      p.mirror = true;
      p.t = [...p.t, ...p.t];
      p.marks = [...p.marks, ...p.marks.map(m => m + 1)].map(m => +(m / 2).toFixed(4));
      delete p.breath;
    }
    p.vary = differs(ex, plan);
    if (!p.vary) delete p.vary;
    sway(ex, p, L, name);
    return p;
  }

  /** How much less far a repetition may go than the plan, as a share of the way: people differ by about 3 degrees of 100 at the knee from one squat to the next. Nothing where the end is a touch (plan.touch), a hold, or where a foot still moves. */
  const LESS = 0.05;
  function differs(ex, plan) {
    if (plan.touch || plan.arms || plan.toss || plan.alternate || plan.kind === 'hold') return 0;
    const [a, b] = [1 - LESS, 1].map(t => solve(sk, ex, t).info),
      far = (p, q) => p && q && len(sub(p, q)) > 0.004;
    return ex.position === 'standing' &&
      (far(a.ankle, b.ankle) ||
        (a.other?.ankle && Math.min(a.other.ankle[1], b.other.ankle[1]) < 0.2 && far(a.other.ankle, b.other.ankle)))
      ? 0
      : LESS;
  }

  // ---- balance: where the ground pushes back must stay near the middle of the foot. The body leans as one piece about the ankles, as far as that needs.
  const HELD = ['smith', 'support', 'post', 'wall', 'grabbar', 'slab', 'kneeband', 'rings', 'levers', 'slide', 'bench', 'chair'];
  function footing(ex, p, L, withSway = true) {
    // for every frame: how far the push of the ground is in front of the middle of the support, metres, and the height of the centre of mass
    const n = p.t.length,
      ex2 = { ...ex, track: withSway ? p : { ...p, sway: undefined } },
      F = Array.from({ length: n }, (_, k) => {
        const { t, x } = frame(ex2, k),
          pose = solve(sk, ex, t, x);
        return { i: pose.info, c: centre(weights(sk, pose, ex.cable || has(ex, 'cables') ? null : L)) };
      }),
      dt = 1 / p.hz,
      acc = (a, k) => (F[(k + 1) % n].c[a] - 2 * F[k].c[a] + F[(k + n - 1) % n].c[a]) / dt ** 2;
    return F.map(({ i, c }, k) => {
      let up = c[2] * (G + acc(1, k)) - c[1] * acc(2, k),
        all = G + acc(1, k);
      if (i.pulley && ex.cable) {
        const u = unit(sub(i.pulley, i.grip)),
          f = (L.kg / 80) * G;
        up += f * (u[2] * i.grip[1] - u[1] * i.grip[2]);
        all -= f * u[1];
      } /* a cable pulls the body towards its pulley: the body has to lean away */
      const heel = clamp(i.heelUp / 0.04, 0, 1),
        ball = i.ankle[2] + qrot(i.foot, sk.toe)[2];
      return {
        off: up / all - (i.ankle[2] + 0.052 * s) * (1 - heel) - (ball - 0.005) * heel,
        high: c[1] - i.ankle[1],
        push: all / G,
      };
    });
  }
  const stands = (ex, p) => {
    if (ex.position !== 'standing' || !['stance', 'planted'].includes(ex.legs.mode) || has(ex, ...HELD)) return false;
    for (const t of [0, 0.5, 1]) {
      const i = solve(sk, ex, t).info,
        o = i.other;
      if (o?.ankle && (Math.abs(o.ankle[2] - i.ankle[2]) > 0.03 || Math.abs(o.ankle[1] - i.ankle[1]) > 0.01)) return false;
      if (o && !o.ankle) return false;
    }
    return true;
  };
  function wave(e, high, dt) {
    // the lean that moves the push of the ground by e: fast changes need less lean, because the falling body itself pushes back
    const n = e.length,
      out = new Array(n).fill(0),
      h = high.reduce((a, b) => a + b) / n;
    for (let m = 0; m <= n / 2; m++) {
      let re = 0,
        im = 0;
      for (let k = 0; k < n; k++) {
        const a = (2 * Math.PI * m * k) / n;
        re += e[k] * Math.cos(a);
        im -= e[k] * Math.sin(a);
      }
      const w = (2 * Math.PI * m) / (n * dt),
        g = (m === 0 || m === n / 2 ? 1 : 2) / n / (h * (1 + (h * w * w) / G));
      for (let k = 0; k < n; k++) {
        const a = (2 * Math.PI * m * k) / n;
        out[k] += g * (re * Math.cos(a) - im * Math.sin(a));
      }
    }
    return out;
  }
  const alive = (name, k, n, T) => {
    let seed = 0;
    for (const c of name) seed = (seed * 31 + c.charCodeAt(0)) % 997;
    const m = Math.max(1, Math.round(T * 0.33));
    return (
      0.14 * Math.sin(2 * Math.PI * ((m * k) / n + seed / 997)) +
      0.08 * Math.sin(2 * Math.PI * (((2 * m + 1) * k) / n + seed / 311))
    );
  }; // standing still is never quite still: about a third of a swing a second, 3 to 4 mm at the hips
  function sway(ex, p, L, name) {
    const n = p.t.length,
      T = n / p.hz;
    if (has(ex, 'assist') || has(ex, 'smith')) return; // the knees stand on a pad that only goes up and down
    if (has(ex, 'highbar')) {
      const lean = Array.from({ length: n }, (_, k) => {
        const { t, x } = frame({ ...ex, track: p }, k),
          pose = solve(sk, ex, t, x),
          c = sub(centre(weights(sk, pose, null)), pose.info.grip);
        return deg(Math.atan2(c[2], -c[1]));
      });
      p.sway = ring(lean, 0.08 * p.hz).map((v, k) => Math.round(100 * (v + 2 * alive(name, k, n, T))));
      return;
    } // a hanging body has its weight right under the bar
    if (p.mirror || !stands(ex, p)) return;
    const [i0, i1] = [0, 0.5].map(t => solve(sk, ex, t).info),
      still = Math.abs(i0.kneeBend - i1.kneeBend) < 4 && Math.abs(i0.hipBend - i1.hipBend) < 4,
      FREE = still ? 0.065 : 0.03,
      MOST = ex.cable ? 5 : 3;
    let lean = new Array(n).fill(0); // only the arms work: the body keeps one lean, and the push of the ground travels under the foot instead
    if (still)
      for (let turn = 0; turn < 3; turn++) {
        const f = footing(ex, { ...p, sway: lean.map(v => 100 * v) }, L),
          off = ring(
            f.map(q => q.off),
            0.15 * p.hz,
          ),
          hi = Math.max(...off) - 0.06,
          lo = Math.min(...off) + 0.06,
          by = deg((hi > 0 && lo < 0 ? hi + lo : hi > 0 ? hi : lo < 0 ? lo : 0) / (hi > 0 && lo < 0 ? 2 : 1) / f[0].high);
        lean = lean.map(v => clamp(v - by, -MOST, MOST));
      }
    for (let turn = 0; turn < 3; turn++) {
      const f = footing(ex, { ...p, sway: lean.map(v => 100 * v) }, L),
        e = f.map(({ off }) => (Math.abs(off) < FREE ? 0 : off - Math.sign(off) * FREE)),
        more = wave(
          ring(e, 0.05 * p.hz),
          f.map(q => q.high),
          1 / p.hz,
        );
      lean = lean.map((v, k) => clamp(v - deg(more[k]), -MOST, MOST));
    }
    p.sway = ring(lean, 0.04 * p.hz).map((v, k) => Math.round(100 * (v + alive(name, k, n, T))));
  }

  // ---- movements with `keys` in data/exercises.json (negatives, throwing a bar): the seconds are in the data, here only the phases and the turning point
  function keyed(ex, w) {
    const T = ex.keys.at(-1),
      hz = 30,
      n = Math.round(T * hz),
      p = {
        hz,
        t: r4(Array.from({ length: n }, (_, k) => k / n)),
        turn: Math.round(w.bottom * hz),
        marks: w.marks.map(m => +(m / T).toFixed(4)),
      };
    if (w.air) thrown(ex, p, w.air);
    if (w.ball) ballFlies(ex, p, w.ball);
    return p;
  }
  /** A ball that the two hands let go at `from` and hold again at `to` (seconds). `wall`: how far away a wall stands that sends it back; without one it is thrown to the floor and stays there, after a small hop. Gravity does the rest; kept as the distance from the hands. */
  function ballFlies(ex, p, { from, to, wall }) {
    const mid = t => solve(sk, ex, (t * p.hz) / p.t.length).info.grip,
      q = ex.props.find(e => e.kind === 'ball'),
      r = q.r * s,
      a = mid(from),
      b = mid(to),
      c = mid(from - 0.02),
      T = to - from,
      own = [1, 2].map(i => (a[i] - c[i]) / 0.02), // how fast the hands go when it leaves them
      over = (q.over || 0) * s;
    let y, z, text;
    if (wall !== undefined) {
      const up = (b[1] - a[1]) / T + (G * T) / 2,
        far = wall * s - 0.015 - r,
        there = far - a[2],
        back = far - b[2],
        t1 = T * (there / (there + back * 1.35)); // a soft ball comes off the wall with about three quarters of its speed
      y = u => a[1] + up * u - (G / 2) * u * u;
      z = u => (u < t1 ? a[2] + (there * u) / t1 : far - (back * (u - t1)) / (T - t1));
      text = `leaves at ${Math.hypot(up, there / t1).toFixed(2)} m/s, meets the wall after ${t1.toFixed(2)} s at ${(y(t1) + over).toFixed(2)} m, top ${(a[1] + over + up ** 2 / 2 / G).toFixed(2)} m, comes back at ${(up - G * T).toFixed(2)}`;
    } else {
      const v = own[0],
        h = a[1] + over - r,
        t1 = (v + Math.sqrt(v * v + 2 * G * h)) / G,
        hop = 0.12 * (G * t1 - v),
        t2 = (2 * hop) / G;
      y = u =>
        u < t1 ? a[1] + v * u - (G / 2) * u * u : r - over + (u - t1 < t2 ? hop * (u - t1) - (G / 2) * (u - t1) ** 2 : 0);
      z = u => a[2] + (b[2] - a[2]) * Math.min(1, u / t1);
      text = `leaves at ${v.toFixed(2)} m/s, hits the floor after ${t1.toFixed(2)} s at ${(v - G * t1).toFixed(2)}, hops ${((100 * hop ** 2) / 2 / G).toFixed(1)} cm`;
    }
    p.toss = p.t.map(() => 0);
    p.out = p.t.map(() => 0);
    for (let k = Math.ceil(from * p.hz + 1e-6); k < to * p.hz - 1e-6; k++) {
      const u = k / p.hz - from,
        h = mid(k / p.hz);
      p.toss[k] = Math.round((1e4 * (y(u) - h[1])) / s);
      p.out[k] = Math.round((1e4 * (z(u) - h[2])) / s);
    }
    say(`${ex.id}: ${text}; the hands go at ${own.map(v => v.toFixed(2)).join(' up, ')} forward`);
  }
  /** The free flight of the end of a bar that turns about a swivel: from the hand at `from` to the hand at `to` (seconds) it follows gravity, wherever the hand is meanwhile. Kept as the distance from the hand, up and forward. */
  function thrown(ex, p, [from, to]) {
    const T = to - from,
      hand = k => solve(sk, ex, k / p.t.length).info.grip,
      a = hand(from * p.hz),
      b = hand(to * p.hz),
      o = ex.props.find(q => q.kind === 'landmine').pivot,
      L = Math.hypot(a[1] - o.y * s, a[2] - o.z * s);
    p.toss = p.t.map(() => 0);
    p.out = p.t.map(() => 0);
    for (let k = Math.ceil(from * p.hz); k < to * p.hz; k++) {
      const u = k / p.hz - from,
        y = a[1] + ((b[1] - a[1]) * u) / T + (G / 2) * u * (T - u),
        z = o.z * s - Math.sqrt(L ** 2 - (y - o.y * s) ** 2),
        h = hand(k);
      p.toss[k] = Math.round((1e4 * (y - h[1])) / s);
      p.out[k] = Math.round((1e4 * (z - h[2])) / s);
    }
    const v = (hand(from * p.hz)[1] - hand(from * p.hz - 0.5)[1]) * 2 * p.hz,
      v0 = (b[1] - a[1]) / T + (G * T) / 2,
      w = (hand(to * p.hz + 0.5)[1] - hand(to * p.hz)[1]) * 2 * p.hz;
    say(
      `${ex.id}: leaves the hand at ${v0.toFixed(2)} m/s (hand ${v.toFixed(2)}), comes back at ${(v0 - G * T).toFixed(2)} (hand ${w.toFixed(2)}), up ${((100 * v0 ** 2) / 2 / G).toFixed(0)} cm`,
    );
  }

  // ---- jumps: on the floor the centre of mass follows a push that ends at the speed of flight, in the air it follows gravity. The arms keep their own even time: they weigh a tenth of the body and must not be dragged along by the legs.
  const gauss = (sigma, R) => {
    const w = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-(((i - R) / sigma) ** 2) / 2)),
      W = w.reduce((a, b) => a + b);
    return w.map((v, i) => [i - R, +(v / W).toFixed(3)]);
  };
  const MEAN = 0.56,
    LAND = 0.44,
    SOFT = 4; // mean speed of a push as a share of the speed at take-off; the same for landing, where most speed goes at once; how hard the body is held at the lowest point before it stands up, m/s2
  function jump(ex, plan, name) {
    const hz = 60,
      dt = 1 / hz,
      N = plan.knots - 1,
      st = plan.stages,
      com = (t, x = {}) => centre(weights(sk, solve(sk, ex, t, x), null));
    let line,
      p,
      note,
      marks,
      arms = i => [[i / N, 1]]; // arms: where they are at knot i; first guess: with the body
    for (let turn = 0; turn < 3; turn++) {
      const knot = Array.from({ length: N + 1 }, (_, i) => com([[i / N, 1]], { arms: arms(i) })[1]),
        speeds = [];
      let i = 0,
        place = plan.start || [0, 0],
        f = 0;
      line = [];
      note = [];
      marks = [];
      {
        let i = 0,
          q = place;
        for (const e of st) {
          if (e.do === 'air') {
            const h0 = knot[i] + q[0],
              h1 = knot[i + 2] + (e.onto || q)[0],
              up = Math.sqrt(2 * G * e.height),
              T = up / G + Math.sqrt((2 * (h0 + e.height - h1)) / G);
            speeds.push([up, G * T - up, T]);
            q = e.onto || q;
            i += 2;
          } else if (e.do === 'drop') {
            const h0 = knot[i] + q[0],
              h1 = knot[i + 2] + e.onto[0],
              T = Math.sqrt((2 * (h0 - h1)) / G);
            speeds.push([0, G * T, T]);
            q = e.onto;
            i += 2;
          } else if (e.do !== 'rest') i++;
        }
      }
      const push = (i, f) => (1.5 * MEAN * speeds[f][0] ** 2) / (knot[i + 1] - knot[i]); // how hard the body is pushed up at the lowest point
      const put = (T, of, air) => {
        const n = Math.max(2, Math.round(T / dt));
        for (let k = 0; k < n; k++) line.push({ place, air, ...of(k / n) });
      };
      st.forEach((e, k) => {
        const next = st[(k + 1) % st.length].do,
          h0 = knot[i],
          h1 = e.do === 'rest' ? h0 : knot[i + 1],
          from = i;
        if (e.phase !== undefined) marks[e.phase] ??= line.length;
        const swing = u =>
          plan.alternate && k === 0 ? u ** 1.6 : plan.alternate && k === st.length - 1 ? 1 - (1 - u) ** 1.6 : u; // the sides change where the arms turn round
        if (e.do === 'rest') put(e.seconds, () => ({ at: from, arm: from }));
        else if (e.do === 'air') {
          const [up, , T] = speeds[f++],
            a = up / G / T,
            to = u => (u < a ? from + u / a : from + 1 + (u - a) / (1 - a));
          put(T, u => ({ at: to(u), arm: to(u), high: h0 + place[0] + up * u * T - (G / 2) * (u * T) ** 2 }), { onto: e.onto });
          place = e.onto || place;
          i += 2;
        } else if (e.do === 'drop') {
          {
            const T = speeds[f++][2],
              y = h0 + place[0];
            put(T, u => ({ at: from + 2 * u, arm: from + 2 * u, high: y - (G / 2) * (u * T) ** 2 }), { onto: e.onto });
          }
          place = e.onto;
          i += 2;
        } else if (e.do === 'step') {
          const to = u => from + u * u * (3 - 2 * u);
          put(e.seconds, u => ({ at: to(u), arm: to(u) }));
          i++;
        } else {
          const v0 = e.do === 'land' ? -speeds.at(f - 1)[1] : 0,
            v1 = e.do === 'push' ? speeds[f][0] : 0,
            T = e.seconds || (h1 - h0) / (v0 ? LAND * v0 : MEAN * v1); // push and landing take as long as their height and speed ask for
          const a0 = v0 ? -G : v1 ? push(i, f) : e.do === 'rise' ? SOFT : 0,
            a1 = v1 ? -G : next === 'push' ? push((i + 1) % N, f % speeds.length) : next === 'rise' ? SOFT : 0,
            q = quintic(h0, v0, a0, h1, v1, a1, T);
          put(T, u => ({ from, high: q(u * T), arm: from + swing(u) }));
          note.push(`${e.do} ${T.toFixed(2)} s`);
          i++;
        }
      });
      const n = line.length;
      p = { hz, cut: plan.cut, soft: gauss(1.2, 2), loose: gauss(2.6, 6), t: [], marks: [], arms: r4(line.map(l => l.arm / N)) };
      if (plan.alternate) p.mirror = true;
      if (plan.arms) {
        // the arms reach their places a little before or after the body does
        const T = [],
          first = line.length;
        for (let q = 0; q <= N; q++) {
          let k = line.findIndex(l => l.arm >= q - 1e-6);
          T.push(k < 0 ? first : k);
        }
        T.forEach((_, q) => {
          T[q] += (plan.arms[q] || 0) * hz;
        });
        p.arms = r4(
          line.map((_, k) => {
            let q = 0;
            while (q < N - 1 && k >= T[q + 1]) q++;
            return (q + clamp((k - T[q]) / (T[q + 1] - T[q] || 1), 0, 1)) / N;
          }),
        );
      }
      // the legs and the trunk are where the centre of mass, arms included, has the height that the push or the landing asks for
      const hands = k => frame({ track: { ...p, t: p.arms, mirror: undefined, cut: plan.cut || plan.alternate } }, k).x.arms;
      line.forEach((l, k) => {
        if (l.at === undefined) {
          l.floor = true;
          const x = { arms: hands(k) },
            [a, b] = [0, 1].map(d => com([[(l.from + d) / N, 1]], x)[1]);
          let lo = 0,
            hi = 1;
          if (Math.abs(b - a) > 1e-4)
            for (let m = 0; m < 12; m++) {
              const c = (lo + hi) / 2;
              if (com([[(l.from + c) / N, 1]], x)[1] < l.high === b > a) lo = c;
              else hi = c;
            }
          l.at = l.from + (lo + hi) / 2;
        }
      });
      p.t = r4(line.map(l => l.at / N));
      const body = Array.from({ length: N + 1 }, (_, q) => {
        const k = line.findIndex(l => (l.from ?? Math.floor(l.arm)) + (l.from === undefined ? l.arm % 1 : 0) >= q - 1e-6);
        return k < 0 ? n - 1 : k;
      });
      arms = q => hands(body[q]);
    }
    if (plan.lean)
      p.sway = line.map(l => {
        const q = l.at,
          k = Math.min(N - 1, Math.floor(q));
        return Math.round(100 * (plan.lean[k] + (plan.lean[k + 1] - plan.lean[k]) * (q - k)));
      });
    if (p.sway)
      p.sway = p.sway.map((_, k, a) =>
        Math.round(gauss(2.6, 6).reduce((s, [d, w]) => s + w * a[clamp(k + d, 0, a.length - 1)], 0)),
      );
    if (plan.alternate) {
      for (const q of ['t', 'arms', 'sway']) if (p[q]) p[q] = [...p[q], ...p[q]];
      line.push(...line.slice());
    }
    const M = line.length,
      bare = k => {
        const { t, x } = frame({ track: p }, k % M);
        return com(t, x);
      },
      late = k => {
        const l = line[k];
        if (l.high === undefined) return 0;
        const { t, x } = frame({ track: { ...p, sway: undefined } }, k);
        return clamp(l.high - (l.floor ? 0 : l.place[0]) - com(t, x)[1], 0, 0.02);
      },
      up = new Array(M),
      on = new Array(M);
    for (let k = 0; k < M; k++) {
      if (!line[k].air) {
        const l = line[k],
          near = [-3, -2, -1, 1, 2, 3].some(d => line[(k + d + M) % M].air);
        [up[k], on[k]] = l.place;
        if (near && l.floor) up[k] += late(k);
        continue;
      } // the last moment on the floor: the foot is already peeling off
      // frame k is the moment of take-off, frame e the touch-down
      let e = k;
      while (line[e % M].air) e++;
      const T = (e - k) * dt,
        touch = line[e % M],
        q0 = line[k].place,
        q1 = line[e % M].place,
        c0 = add(bare(k), [0, q0[0], q0[1]]),
        c1 = add(bare(e), [0, q1[0], q1[1]]);
      c0[1] += late(k);
      c1[1] += late(e % M);
      for (let m = k; m < e; m++) {
        const t = (m - k) * dt,
          c = bare(m);
        up[m] = c0[1] + ((c1[1] - c0[1]) * t) / T + (G / 2) * t * (T - t) - c[1];
        on[m] = c0[2] + ((c1[2] - c0[2]) * t) / T - c[2];
      }
      note.push(
        `air ${T.toFixed(2)} s, up ${((100 * ((c1[1] - c0[1]) / T + (G * T) / 2) ** 2) / 2 / G).toFixed(0)} cm, forward ${((c1[2] - c0[2]) / T).toFixed(2)} m/s`,
      );
      k = e - 1;
    }
    p.air = line
      .flatMap((l, k) => (l.air && !line[(k + M - 1) % M].air ? [[k, line.slice(k).findIndex(q => !q.air)]] : []))
      .map(([k, d]) => [k, d < 0 ? M : k + d]);
    p.up = r4(up);
    if (ex.props.some(q => q.kind === 'skiprope')) p.rope = +(p.up.indexOf(Math.max(...p.up)) / M).toFixed(4);
    p.on = r4(on);
    if (!p.on.some(v => v)) delete p.on;
    const total = plan.alternate ? M / 2 : M;
    p.marks = plan.phases.map(q => +(marks[q] / total).toFixed(4));
    if (plan.alternate) p.marks = [...p.marks, ...p.marks.map(m => m + 1)].map(m => +(m / 2).toFixed(4));
    say(`${name} ${(M * dt).toFixed(2)} s: ${note.join(', ')}`);
    return p;
  }

  const pace = (ex, plan, name, version) =>
    ex.keys
      ? keyed(ex, version === 'negatives' ? plan.negatives : plan.keyed)
      : plan.kind === 'jump'
        ? jump(ex, plan, name)
        : lift(ex, plan, name);
  return { pace, lift, load, footing, stands };
}
