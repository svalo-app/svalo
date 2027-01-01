// Equipment as simple solids, worked out from the solved pose, so a handle is always where the hands are.
// Returns [{ kind: 'tube', a, b, r } | { kind: 'box', c, s, q }] with a material name `m`. No drawing here.
import { add, sub, mul, dot, lerp, unit, cross, len, qaxis, qrot, qmul, rad, Q0 } from './math.js';
import { OUTLINE } from './outline.js';
import { solve, strapOf } from './solver.js';
export const RING = 0.104; // the middle line of a gymnastic ring, metres: 18 cm inside and 2.8 cm thick (FIG norm)
const side0 = v => [0, v[1], v[2]],
  flipX = v => [-v[0], v[1], v[2]],
  vecS = o => [o.x || 0, o.y || 0, o.z || 0];
const begun = new WeakMap(); // where a movement starts, on each body: a weight stack hangs as high as its arm has turned since then
const start = (sk, ex) => {
  if (!begun.has(ex)) begun.set(ex, new Map());
  const m = begun.get(ex);
  if (!m.has(sk)) m.set(sk, solve(sk, ex, 0).info);
  return m.get(sk);
};
const drawn = new WeakMap(); // the shortest its cable gets over the way, on each body: there the weight stack stands at the bottom
const shortest = (sk, ex) => {
  if (!drawn.has(ex)) drawn.set(ex, new Map());
  const m = drawn.get(ex);
  if (!m.has(sk)) {
    const probe = { ...ex, cable: { ...ex.cable, probe: true } };
    m.set(
      sk,
      Math.min(
        ...[0, 0.5, 1].map(t => {
          const pose = solve(sk, probe, t);
          props(sk, probe, pose);
          return pose.info.cableOut;
        }),
      ),
    );
  }
  return m.get(sk);
};
export function props(sk, ex, pose) {
  const s = sk.size,
    { info: i } = pose,
    out = [],
    S = v => mul(v, s);
  let of = '',
    side = 0; // which piece of equipment a solid belongs to, and on which side: for tools/clip.mjs
  const tube = (a, b, r, m = 'steel') => out.push({ kind: 'tube', a, b, r, m, of, side }),
    box = (c, size, m = 'pad', q = Q0) => out.push({ kind: 'box', c, s: size, q, m, of, side });
  const rod = (o, c, long) => add(o, mul(unit(sub(c, o)), long)); // far end of an arm of fixed length that turns about o and points at c: machine arms never stretch
  const both = f => {
    side = -1;
    f(v => v, -1);
    side = 1;
    f(flipX, 1);
    side = 0;
  };
  const plate = (x0, x1, r, y, z, m = 'plate') => tube([x0, y, z], [x1, y, z], r, m);
  const seatTop = p => i.pelvis[1] - (p.drop ?? 0.136) * s; // drop: how far the seat lies under the middle of the pelvis; less when the body leans back
  // a kettlebell: at(x, k) is the place x along its handle and k away from it, towards the bell; more: how much longer the handle is than usual
  const kettle = (at, more = 0) => {
    const half = [[-0.069, 0.07 + more]];
    for (let w = 0; w <= 84; w += 14) half.push([-0.043 - 0.024 * Math.cos(rad(w)), 0.026 - 0.026 * Math.sin(rad(w))]);
    const line = [...half, ...half.map(([x, k]) => [-x, k]).reverse()];
    const face = unit(cross(sub(at(1, 0), at(0, 0)), sub(at(0, 1), at(0, 0))));
    for (let n = 1; n < line.length; n++) {
      tube(at(...line[n - 1]), at(...line[n]), 0.0145, 'bell');
      out.at(-1).face = face;
    } // face: the way the flat side of the handle looks, its fine lines run along it
    const shape = Array.from({ length: 15 }, (_, n) => {
      const k = 0.048 + (0.152 * n) / 14,
        x = Math.abs((k - 0.122) / (k > 0.122 ? 0.086 : 0.078));
      return [n / 14, 0.088 * (1 - x ** 2.3) ** (1 / 2.3)];
    });
    out.push({ kind: 'tube', a: at(0, 0.048 + more), b: at(0, 0.2 + more), r: 0.088, shape, m: 'bell', of, side });
  };
  // how far a machine has turned since the start, in radians: `by` is a joint or the grip, `about` a joint or a fixed place
  const turned = p => {
    const to = I => {
      const o = typeof p.about === 'string' ? I[p.about] : S(vecS(p.about));
      const v = sub(I[p.by], o);
      return unit(typeof p.about === 'string' ? v : side0(v));
    };
    return p.by ? Math.acos(Math.min(1, dot(to(i), to(start(sk, ex))))) : 0;
  };
  // the pulley's arm goes round the weight stack: from both posts to a bar in front of it, and on to the pulley
  const yoke = (y, post, end) => {
    const front = post + (end > post ? 0.085 : -0.085);
    both(f => tube(f([-0.11, y, post]), f([-0.11, y, front]), 0.014, 'frame'));
    tube([-0.11, y, front], [0.11, y, front], 0.014, 'frame');
    tube([0, y, front], [0, y, end], 0.02, 'frame');
    tube([-0.012, y, end], [0.012, y, end], 0.045, 'plate');
  };
  // a pad bolted to an arm that turns about o: over(info) is where the body wants it, the arm keeps the length it has at the start
  const onArm = (o, over) => add(o, mul(unit(sub(over(i), o)), len(sub(over(start(sk, ex)), o))));
  for (const p of ex.props || []) {
    of = p.kind;
    side = 0;
    if (p.kind === 'barbell' || p.kind === 'safetybar') {
      let [, y, z] = i.back || i.grip;
      const h = p.half,
        c = i.pelvis[0];
      if (!p.ez)
        tube([c - h, y, z], [c + h, y, z], 0.014); // c: the bar goes along when the body steps to the side
      else {
        // the bent bar, 1.2 m long: a straight middle, a slant up, one down again, and ends in line with the middle; 25 degrees, 14 cm each. The hands hold the inner slants, so the slant is where their thumbs point
        const g = i.grip,
          d = i.thumb[0] < 0 ? i.thumb : mul(i.thumb, -1),
          at = x => add(g, mul(d, (-x - g[0]) / d[0])),
          a = at(-g[0] - 0.07),
          b = at(-g[0] + 0.07),
          e = [2 * b[0] - a[0], a[1], a[2]],
          line = [[0, a[1], a[2]], a, b, e, [-0.4, a[1], a[2]]];
        y = a[1];
        z = a[2];
        const soft = [line[0]];
        for (let k = 1; k < 4; k++)
          soft.push(
            add(line[k], mul(unit(sub(line[k - 1], line[k])), 0.014)),
            add(line[k], mul(unit(sub(line[k + 1], line[k])), 0.014)),
          );
        soft.push(line[4]);
        both(f => {
          for (let k = 1; k < soft.length; k++) tube(f(soft[k - 1]), f(soft[k]), 0.0135);
        });
      }
      const inner = h > 0.8 ? 0.655 : 0.42;
      for (const d of [-1, 1]) {
        plate(c + d * inner, c + d * (inner + 0.03), p.plate, y, z);
        plate(c + d * (inner + 0.036), c + d * (inner + 0.062), p.plate * (h > 0.8 ? 1 : 0.8), y, z);
        tube([c + d * inner, y, z], [c + d * h, y, z], 0.024);
      }
      if (p.pad) tube([c - p.pad, y, z], [c + p.pad, y, z], 0.042, 'foam'); // foam round the middle of the bar
      if (p.kind === 'safetybar')
        both(f => {
          const g = i.grip,
            on = (u, w) => add([g[0], y, z], qrot(i.chest, S([0, u, w]))),
            line = [[g[0], y, z], on(0.055, 0.01), on(0.06, 0.12)];
          line.push(add(g, mul(unit(sub(g, line[2])), 0.07)));
          for (let k = 1; k < 4; k++) tube(f(line[k - 1]), f(line[k]), 0.015);
        }); // two handles that reach forward over the shoulders
    } else if (p.kind === 'dumbbells')
      (p.one ? f => f(v => v, -1) : both)((f, side) => {
        const h = (side > 0 && i.other) || i,
          a = sub(h.grip, mul(h.thumb, p.half)),
          b = add(h.grip, mul(h.thumb, p.half)),
          at = k => f(lerp(a, b, k));
        tube(at(0.2), at(0.8), 0.015);
        for (const [k0, k1, r] of [
          [0, 0.12, 0.8],
          [0.12, 0.26, 1],
          [0.74, 0.88, 1],
          [0.88, 1, 0.8],
        ])
          tube(at(k0), at(k1), p.plate * r, 'weight');
      });
    else if (p.kind === 'latbar') {
      const g = i.grip,
        x = Math.abs(g[0]),
        along = i.thumb,
        end = add(g, mul(along, -(p.half - x))),
        inner = add(g, mul(along, x * 0.35)),
        mid = [0, inner[1] + 0.012, inner[2]];
      both(f => {
        tube(f(end), f(inner), 0.014);
        tube(f(inner), mid, 0.014);
      });
      i.attach = [0, mid[1] + 0.05, mid[2]];
      tube(mid, i.attach, 0.008);
    } else if (p.kind === 'seat') {
      const top = seatTop(p);
      box([0, top - 0.035, p.z * s], [p.width, 0.07, p.depth * s], 'pad');
      tube([0, top - 0.07, p.z * s], [0, 0.03, p.z * s], 0.032, 'frame');
      box([0, 0.02, (p.z + (p.base || 0)) * s], [0.32, 0.04, p.depth * s], 'frame');
    } else if (p.kind === 'backrest') {
      // follows the lean of the trunk, just behind the shoulder blades
      const q = qaxis([1, 0, 0], rad(p.tilt)),
        back = add(i.pelvis, qrot(q, S([0, 0, -(p.off ?? 0.054)]))),
        h = p.height * s,
        c = add(back, qrot(q, [0, h / 2 - 0.05, -0.03]));
      box(c, [0.3, h, 0.06], 'pad', q);
      const low = add(back, qrot(q, [0, -0.02, -0.075])),
        top = add(low, qrot(q, [0, h * 0.8, 0]));
      tube(low, top, 0.025, 'frame');
      tube(lerp(low, top, 0.45), [0, 0.03, low[2] - 0.16], 0.022, 'frame');
      box([0, 0.02, low[2] - 0.16], [0.42, 0.04, 0.07], 'frame');
      tube([0, 0.03, low[2] - 0.16], [0, 0.03, 0], 0.022, 'frame');
    } else if (p.kind === 'kneepads') {
      const m = lerp(i.hip, i.knee, 0.74),
        y = m[1] + 0.115 * s,
        z = m[2];
      tube([-0.27, y, z], [-0.045, y, z], 0.05, 'pad');
      tube([0.045, y, z], [0.27, y, z], 0.05, 'pad');
      if (p.sides)
        both(f => {
          tube(f([-0.27, y, z]), f([-0.31, y, z]), 0.018, 'frame');
          tube(f([-0.31, y, z]), f([-0.31, 0.03, z]), 0.022, 'frame');
          tube(f([-0.31, 0.03, z]), f([-0.31, 0.03, 0]), 0.022, 'frame');
        });
      else {
        tube([-0.04, y, z], [0.04, y, z], 0.018, 'frame');
        tube([0, y, z], [0, 0.03, z], 0.022, 'frame');
        tube([0, 0.03, z], [0, 0.03, 0], 0.022, 'frame');
      }
    } else if (p.kind === 'sidegrips')
      both(f => {
        const g = i.grip;
        tube(f(add(g, [0, 0, -0.08])), f(add(g, [0, 0, 0.08])), 0.016, 'steel');
        tube(f(add(g, [0, 0, -0.07])), f([-0.17, g[1] - 0.06, g[2] - 0.07]), 0.012, 'frame');
      });
    else if (p.kind === 'leglever') {
      // turns about the knee; the pad lies on the front of the shin just over the ankle, or behind it for a leg curl
      const front = mul(unit(qrot(i.shin, [0, 0, 1])), p.behind ? -0.95 : 1),
        down = unit(sub(i.ankle, i.knee)),
        pad = add(add(i.knee, mul(down, 0.325 * s)), mul(front, p.behind ? 0.083 : 0.066)),
        x = -0.235,
        piv = [x, i.knee[1], i.knee[2]],
        foot = [x, pad[1], pad[2]];
      tube([-0.2, pad[1], pad[2]], [0.2, pad[1], pad[2]], 0.042, 'pad');
      tube(foot, [-0.19, pad[1], pad[2]], 0.014);
      tube(piv, foot, 0.02, 'frame');
      tube([x - 0.03, piv[1], piv[2]], [x + 0.03, piv[1], piv[2]], 0.05, 'plate');
      tube(piv, [x, 0.03, piv[2] - 0.12], 0.024, 'frame');
      tube([x, 0.03, piv[2] - 0.12], [0.2, 0.03, piv[2] - 0.12], 0.024, 'frame');
    } else if (p.kind === 'tower') {
      const z = p.z * s,
        y = i.pulley[1],
        arm = i.pulley[2];
      for (const x of [-0.11, 0.11]) tube([x, 0.02, z + 0.1], [x, y + 0.06, z + 0.1], 0.02, 'frame');
      box([0, y + 0.07, z + 0.06], [0.3, 0.06, 0.18], 'frame');
      box([0, 0.02, z + 0.1], [0.5, 0.04, 0.3], 'frame');
      tube([0, y + 0.04, z + 0.1], [0, y + 0.04, arm], 0.02, 'frame');
      tube([-0.012, y, arm], [0.012, y, arm], 0.045, 'plate');
      i.stackAt = [0, z + 0.1];
    } else if (p.kind === 'highbar') {
      const [, y, z] = i.grip,
        h = p.half;
      tube([-h, y, z], [h, y, z], 0.015);
      both(f => {
        const top = [-h, y, z],
          back = [-h, y, z - 0.55];
        tube(f(top), f(back), 0.025, 'frame');
        tube(f(add(back, [0, 0.06, 0])), f([-h, 0.03, back[2]]), 0.03, 'frame');
        box(f([-h, 0.02, back[2]]), [0.1, 0.04, 0.5], 'frame');
      });
    } // pull-up bar on a wall frame
    else if (p.kind === 'bench') {
      const y = p.y * s;
      box([0, y - 0.04, p.z * s], [p.width || 1.1, 0.08, 0.28], 'pad');
      const l = Math.min(0.38, (p.width || 1.1) / 2 - 0.1);
      for (const x of [-l, l]) box([x, (y - 0.08) / 2, p.z * s], [0.05, y - 0.08, 0.22], 'frame');
    } // stands across, behind the body
    else if (p.kind === 'flatbench') {
      const y = i.pelvis[1] - 0.066 * s,
        z = i.pelvis[2] - (p.length / 2 - 0.16) * s;
      box([0, y - 0.04, z], [0.28, 0.08, p.length * s], 'pad');
      for (const d of [-1, 1]) {
        const e = z + d * (p.length / 2 - 0.12) * s;
        tube([0, y - 0.08, e], [0, 0.03, e], 0.028, 'frame');
        box([0, 0.02, e], [0.42, 0.04, 0.07], 'frame');
      }
      tube([0, 0.06, z - (p.length / 2 - 0.12) * s], [0, 0.06, z + (p.length / 2 - 0.12) * s], 0.022, 'frame');
    } // runs along the body, under the back
    else if (p.kind === 'dipbars')
      both(f => {
        const [x, y, z] = i.grip,
          a = z - 0.3,
          b = z + 0.22;
        tube(f([x, y, a]), f([x, y, b]), 0.018);
        tube(f([x, y, a]), f([x, 0.03, a]), 0.025, 'frame');
        box(f([x, 0.02, (a + b) / 2]), [0.07, 0.04, 0.75], 'frame');
        if (x < 0) tube([x, 0.03, b + 0.1], [-x, 0.03, b + 0.1], 0.02, 'frame');
      }); // joined on the floor in front, out of the way of the legs
    else if (p.kind === 'rackbar') {
      const [, y, z] = i.grip,
        h = p.half;
      tube([-h, y, z], [h, y, z], 0.015);
      both(f => {
        tube(f([-h + 0.06, 0.03, z - 0.05]), f([-h + 0.06, y + 0.35, z - 0.05]), 0.03, 'frame');
        box(f([-h + 0.06, 0.02, z - 0.05]), [0.08, 0.04, 0.6], 'frame');
      });
    } // bar resting in a rack, to hang under
    else if (p.kind === 'goblet') {
      const n = unit(side0(mul(qrot(i.handR, sk.anchors.palm_r.back), -1))),
        [, y, z] = i.grip,
        at = p.cup
          ? k => add([0, y, z], mul(n, k + 0.043))
          : k =>
              add(
                [0, y, z],
                mul(qrot(i.hold, [0, 1, 0]), k + (p.over ?? 0.01)),
              ); /* cup: it hangs from the palms, which lie under the upper plate */
      tube(at(-0.04), at(0.03), p.plate, 'weight');
      tube(at(-0.2), at(-0.04), 0.016);
      tube(at(-0.27), at(-0.2), p.plate, 'weight');
    } // one dumbbell, upright, held by its upper end
    else if (p.kind === 'wedge')
      both(f => {
        const a = i.ankle,
          h = i.heelUp;
        box(f([a[0], Math.max(0.01, h / 2), a[2] - 0.03 * s]), [0.13, h, 0.09], 'pad');
      }); // under the heels
    else if (p.kind === 'kneeband')
      both(f => {
        const k = add(i.knee, qrot(i.shin, S([0, -(p.drop || 0.05), -(p.off || 0.072)]))),
          out = f([k[0] - 0.078 * s, k[1], k[2] + 0.055]),
          a = [0, p.y * s, p.z];
        const corner = f(add(k, [-0.04 * s, 0, 0]));
        tube(f(k), corner, 0.012, 'band');
        tube(corner, out, 0.012, 'band');
        tube(out, a, 0.012, 'band');
        if (k[0] < 0) {
          tube(f(k), flipX(k), 0.012, 'band');
          tube([0, 0.03, a[2] + 0.03], [0, a[1] + 0.6, a[2] + 0.03], 0.035, 'frame');
          box([0, 0.015, a[2] + 0.03], [0.4, 0.03, 0.4], 'frame');
        }
      }); // heavy loop behind both knees
    else if (p.kind === 'ghd') {
      const h = i.hip,
        z = h[2] - (p.z ?? 0.17) * s,
        y = h[1] - (p.y ?? 0.16) * s,
        a = i.ankle;
      tube([-0.2, y, z], [0.2, y, z], 0.075, 'pad');
      for (const d of [-1, 1])
        tube([-0.2, a[1] - d * 0.085 * s, a[2] + 0.04], [0.2, a[1] - d * 0.085 * s, a[2] + 0.04], 0.04, 'pad');
      box([0, a[1], a[2] - 0.1], [0.44, 0.34, 0.03], 'frame');
      tube([0, y - 0.07, z], [0, 0.04, z], 0.03, 'frame');
      tube([0, a[1] - 0.13, a[2] - 0.1], [0, 0.04, a[2] - 0.1], 0.03, 'frame');
      tube([0, 0.04, a[2] - 0.25], [0, 0.04, z + 0.3], 0.03, 'frame');
      for (const e of [a[2] - 0.25, z + 0.3]) box([0, 0.02, e], [0.6, 0.04, 0.07], 'frame');
    } // thighs on the round pad, ankles between rollers
    else if (p.kind === 'landmine') {
      const h = p.mid ? [0, i.grip[1] - (p.drop || 0), i.grip[2]] : i.grip,
        o = mul(vecS(p.pivot), s),
        g = i.toss ? add(h, [0, i.toss[0], i.toss[1]]) : h,
        /* thrown: the end of the bar flies on its own, about its swivel */ u = unit(sub(o, g)),
        at = k => add(g, mul(u, k)),
        l = len(sub(o, g));
      tube(at(p.mid ? -0.08 : -0.07), at(0.34), 0.024);
      tube(at(0.3), at(l), 0.014);
      if (p.plate) tube(at(p.front ? -0.3 : 0.24), at(p.front ? -0.25 : 0.29), p.plate, 'plate');
      if (p.front) tube(at(-0.38), at(0.1), 0.024);
      box([o[0], 0.02, o[2] + 0.03], [0.3, 0.04, 0.3], 'frame');
    } // bar with one end in a swivel on the floor
    else if (p.kind === 'cables')
      (p.left ? f => f(flipX, 1) : p.one ? f => f(v => v, -1) : both)((f, side) => {
        const g = (side > 0 && i.other) || i,
          h = p.to === 'ankle' ? g.ankle : g.grip,
          o = mul(vecS(p.from), s),
          t = g.thumb,
          u = unit(sub(o, h));
        if (p.to === 'ankle') {
          const up = unit(sub(g.knee, h));
          of = 'ankle cuff';
          tube(f(add(h, mul(up, 0.035))), f(add(h, mul(up, 0.085))), 0.046, 'band');
          of = 'cables';
        } else if (p.pole)
          tube(f(add(h, mul(t, -0.065))), f(add(h, mul(t, 0.075))), 0.016, 'plate'); // like the grip of a ski pole: the cord comes out at the thumb
        else {
          const a = add(h, mul(t, -0.06)),
            b = add(h, mul(t, 0.06)),
            c = add(h, mul(u, 0.11));
          tube(f(a), f(b), 0.014);
          tube(f(a), f(c), 0.004, 'cable');
          tube(f(b), f(c), 0.004, 'cable');
        }
        tube(
          f(
            p.to === 'ankle'
              ? add(add(h, mul(unit(sub(g.knee, h)), 0.06)), mul(u, 0.046))
              : p.pole
                ? add(h, mul(t, 0.075))
                : add(h, mul(u, 0.11)),
          ),
          f(o),
          0.0035,
          'cable',
        );
        if (p.post !== false) {
          tube(f([o[0], 0.03, o[2]]), f([o[0], 2.15, o[2]]), p.thin || 0.035, 'frame');
          tube(f(add(o, [-0.03, 0, 0])), f(add(o, [0.03, 0, 0])), 0.04, 'plate');
          box(f([o[0], 0.02, o[2]]), [0.35, 0.04, 0.5], 'frame');
        }
      }); // one handle and cable per hand
    else if (p.kind === 'slant') {
      // padded board along the trunk, under the back or (front) under the chest and hips; from and to are metres from the pelvis (fixed: from the hip joints) towards the head
      const q = qaxis([1, 0, 0], rad(p.tilt)),
        k = p.front ? 1 : -1,
        off = p.off ?? (p.front ? 0.125 : 0.066),
        at = (u, n) => add(p.fixed ? [0, i.hip[1], i.hip[2]] : i.pelvis, qrot(q, S([0, u, k * n]))),
        a = p.from,
        b = p.to;
      box(at((a + b) / 2, off + 0.035), [p.width || 0.28, (b - a) * s, 0.07], 'pad', q);
      if (p.fork) {
        const e = at(a + 0.06, off + 0.08),
          m = at(a + 0.06, off + 0.05);
        tube([-p.fork, m[1], m[2]], [p.fork, m[1], m[2]], 0.022, 'frame');
        both(f => {
          tube(f([-p.fork, m[1], m[2]]), f([-p.fork, 0.03, e[2]]), 0.026, 'frame');
          box(f([-p.fork, 0.02, e[2]]), [0.07, 0.04, 0.5], 'frame');
        });
        continue;
      } // two legs, a lever runs between them
      if (p.stand) {
        const e = at(a + 0.05, off + 0.08);
        tube(e, [0, 0.03, e[2]], 0.028, 'frame');
        box([0, 0.02, e[2]], [0.3, 0.04, 0.2], 'frame');
        continue;
      }
      const inset = p.inset ?? 0.1;
      for (const u of p.legless ? [] : [a + inset, b - 0.1]) {
        const e = at(u, off + 0.08),
          floor = [0, 0.03, e[2]];
        tube(e, floor, 0.028, 'frame');
        box([0, 0.02, e[2]], [0.42, 0.04, 0.07], 'frame');
      }
      const z = u => at(u, off + 0.08)[2];
      if (!p.legless) tube([0, 0.05, z(a + inset)], [0, 0.05, z(b - 0.1)], 0.022, 'frame');
    } else if (p.kind === 'rollers') {
      // foam rollers that hold the ankles: in front of the shins, or behind them
      const d = p.behind ? -1 : 1,
        up = unit(sub(i.knee, i.ankle)),
        n = mul(unit(qrot(i.shin, [0, 0, 1])), d),
        c = add(add(i.ankle, mul(up, (p.up ?? 0.06) * s)), mul(n, (p.behind ? 0.085 : 0.07) * s));
      tube([-0.24, c[1], c[2]], [0.24, c[1], c[2]], 0.045, 'pad');
      if (p.leg !== false) {
        tube([0, c[1], c[2]], [0, 0.03, c[2] + (p.shift || 0)], 0.025, 'frame');
        box([0, 0.02, c[2] + (p.shift || 0)], [0.42, 0.04, 0.07], 'frame');
      }
    } else if (p.kind === 'levers')
      (p.one ? f => f(v => v, -1) : both)((f, side) => {
        // machine handles on arms that swing about a pivot
        const g = ((side > 0 && i.other) || i).grip,
          t = i.thumb,
          o0 = mul(vecS(p.pivot), s),
          end = p.via === 'none' ? mul(t, dot(t, sub(o0, g)) > 0 ? 0.075 : -0.075) : [0, 0, 0],
          o = add(o0, end),
          h = add(g, mul(t, p.reach || 0)),
          up = p.via === 'out' ? [o[0], g[1], g[2]] : p.via === 'up' ? [g[0], o[1], g[2]] : add(g, end);
        const [from, to] = [Math.min(-0.075, p.reach || 0), Math.max(0.075, p.reach || 0)];
        tube(f(add(g, mul(t, from))), f(add(g, mul(t, to))), 0.016); // reach: where along the handle the arm joins it, past the fist
        if (p.flat) {
          const r = unit([g[0] - o0[0], 0, g[2] - o0[2]]),
            a = add(g, [0, 0.125 * s, 0]),
            b = add(a, mul([-r[2], 0, r[0]], p.flat * s));
          tube(f(a), f(b), 0.016);
        } // a second, level handle above the upright one, for palms down
        if (p.via !== 'none')
          tube(f(p.via === 'up' ? [g[0], p.low * s, g[2]] : h), f(up), 0.02, p.via === 'out' ? undefined : 'frame'); // the handle turns in its bracket, the arm keeps its length
        tube(f(up), f(o), 0.03, 'frame');
        tube(f(add(o, [-0.03, 0, 0])), f(add(o, [0.03, 0, 0])), 0.045, 'plate');
        if (p.post !== false) {
          const z = p.post ?? o[2];
          if (z !== o[2]) tube(f(o), f([o[0], o[1], z * s]), 0.024, 'frame');
          tube(f([o[0], o[1], z * s]), f([o[0], 0.03, z * s]), 0.028, 'frame');
          box(f([o[0], 0.02, z * s]), [0.07, 0.04, 0.5], 'frame');
        }
      });
    else if (p.kind === 'station') {
      // what makes loose pieces one machine: a weight stack between two uprights, and fixed beams [from, to] that join it to the rest. The upper plates rise as the machine turns
      const x = (p.x || 0) * s,
        z = p.z * s,
        H = p.high * s,
        up = turned(p) * (p.gain || 0.3),
        at = y => [x, y, z];
      for (const d of [-1, 1]) {
        tube([x + d * 0.19, 0.04, z], [x + d * 0.19, H, z], 0.025, 'frame');
        tube([x + d * 0.07, 0.04, z], [x + d * 0.07, H, z], 0.006);
      }
      box(at(H + 0.02), [0.46, 0.06, 0.12], 'frame');
      box(at(0.02), [0.5, 0.04, 0.3], 'frame');
      for (let k = 0; k < 5; k++) box(at(0.08 + k * 0.081 + (k > 2 ? up : 0)), [0.29, 0.072, 0.1], 'plate');
      tube(at(0.46 + up), at(H), 0.005, 'cable');
      for (const [a, b, r] of p.beams || []) {
        const A = S(a),
          B = S(b);
        if (a[0] || b[0]) {
          if (a[0] === -b[0]) tube(A, B, r || 0.026, 'frame');
          else both(f => tube(f(A), f(B), r || 0.026, 'frame'));
          side = 0;
        } else tube(A, B, r || 0.026, 'frame');
      }
    } else if (p.kind === 'tbar') {
      // bar with plates in a swivel on the floor behind the feet; its handles reach up past the chest pad on both sides
      const g = i.grip,
        h = [0, g[1], g[2]],
        o = mul(vecS(p.pivot), s),
        v = unit(sub(h, o)),
        n = [0, v[2], -v[1]],
        low = q => add(q, mul(n, -p.drop * s)),
        u = unit(sub(low(h), o)),
        l = dot(sub(low(h), o), u),
        at = k => add(o, mul(u, l + k)),
        t = mul(v, 0.07);
      tube(o, at(0.34), 0.024);
      plate(-0.05, 0.05, 0.05, o[1], o[2]);
      tube(at(0.25), at(0.31), p.plate, 'plate');
      box([0, 0.02, o[2]], [0.3, 0.04, 0.3], 'frame');
      both(f => {
        const e = add(g, t);
        tube(f(sub(g, t)), f(e), 0.016);
        tube(f(e), f(low(e)), 0.016, 'frame');
        tube(f(low(e)), [0, low(e)[1], low(e)[2]], 0.016, 'frame');
      });
    } else if (p.kind === 'hiplever') {
      // padded roll across the hips on two arms that turn beside the edge of the back pad, plates on the outside
      const g = i.grip,
        o = [0, p.y * s, p.z * s],
        x = p.x ?? 0.4,
        c = g,
        u = unit(sub([0, c[1], c[2]], o));
      tube([-0.2, c[1], c[2]], [0.2, c[1], c[2]], 0.045, 'foam');
      both(f => {
        tube(f([-0.2, c[1], c[2]]), f([-x, c[1], c[2]]), 0.016);
        tube(f([-x, o[1], o[2]]), f(rod([-x, o[1], o[2]], [-x, c[1], c[2]], 0.56 * s)), 0.024, 'frame');
        tube(f([-x, c[1], c[2]]), f([-x - 0.16, c[1], c[2]]), 0.024);
        tube(f([-x - 0.05, c[1], c[2]]), f([-x - 0.1, c[1], c[2]]), p.plate || 0.2, 'plate');
        tube(f([-x - 0.03, o[1], o[2]]), f([-x + 0.03, o[1], o[2]]), 0.045, 'plate');
        tube(f([-x, o[1], o[2]]), f([-x, 0.03, o[2]]), 0.028, 'frame');
        box(f([-x, 0.02, o[2]]), [0.07, 0.04, 0.4], 'frame');
      });
    } else if (p.kind === 'backlever') {
      // roll behind the shoulder blades on a frame that goes round behind the back and turns about a hinge beside the hips
      const o = [0, p.y * s, p.z * s],
        u = unit(sub(add([0, i.shoulder[1], i.shoulder[2]], qrot(i.chest, S([0, -0.06, -p.off]))), o)),
        c = add(o, mul(u, p.reach * s)),
        e = add(o, mul(qrot(qaxis([1, 0, 0], rad(-40)), u), 0.38 * s)),
        x = p.x;
      tube([-0.18, c[1], c[2]], [0.18, c[1], c[2]], 0.055, 'pad');
      tube([-x, e[1], e[2]], [x, e[1], e[2]], 0.02, 'frame');
      both(f => {
        tube(f([-0.13, c[1], c[2]]), f([-0.13, e[1], e[2]]), 0.02, 'frame');
        tube(f([-x, e[1], e[2]]), f([-x, o[1], o[2]]), 0.022, 'frame');
        tube(f([-x - 0.03, o[1], o[2]]), f([-x + 0.03, o[1], o[2]]), 0.05, 'plate');
        tube(f([-x, o[1], o[2]]), f([-x, 0.03, o[2]]), 0.028, 'frame');
        box(f([-x, 0.02, o[2]]), [0.07, 0.04, 0.5], 'frame');
      });
    } else if (p.kind === 'smith') {
      const g = i.back || i.grip,
        lean = Math.tan(rad(p.tilt || 0)),
        rail = y => [-0.62, y, g[2] + (g[1] - y) * lean];
      both(f => {
        tube(f(rail(0.03)), f(rail(2.2)), 0.018);
        box(f([-0.62, 0.02, rail(1)[2]]), [0.08, 0.04, 0.9], 'frame');
        tube(f([-0.65, g[1], g[2]]), f([-0.58, g[1], g[2]]), 0.04, 'frame');
      });
      tube(rail(2.2), flipX(rail(2.2)), 0.02, 'frame');
    } // bar on two rails, upright or (tilt) leaning away from the lifter's face by so many degrees
    else if (p.kind === 'footplate') {
      const n = qrot(i.foot, [0, -1, 0]),
        c = add([0, i.ankle[1], i.ankle[2]], add(mul(n, (p.gap || 0.078) * s), qrot(i.foot, [0, 0, 0.06 * s]))),
        q = qaxis([1, 0, 0], Math.atan2(-n[2], -n[1]) + (p.turn || 0));
      box([0, c[1], c[2]], [p.width || 0.56, 0.03, 0.4], 'frame', q);
      if (p.rail) {
        const d = mul(unit(vecS(p.rail)), p.length || 0.8),
          e = add(c, mul(n, 0.03));
        both(f => {
          tube(f([-0.22, e[1], e[2]]), f(add([-0.22, e[1], e[2]], d)), 0.02);
        });
      }
      if (p.plates)
        both(f => {
          const e = add(c, mul(n, 0.1));
          tube(f([-0.3, e[1], e[2]]), f([-0.46, e[1], e[2]]), 0.02);
          tube(f([-0.34, e[1], e[2]]), f([-0.42, e[1], e[2]]), 0.2, 'plate');
        });
    } // plate under both feet: leg press, hack squat
    else if (p.kind === 'shoulderpads')
      both(f => {
        const a = add(i.shoulder, qrot(i.chest, S([0.02, 0.085, -0.09]))),
          b = add(i.shoulder, qrot(i.chest, S([0.02, 0.085, 0.1])));
        tube(f(a), f(b), 0.045, 'pad');
      }); // pads on top of the shoulders
    else if (p.kind === 'preacher') {
      // slanted pad: the backs of the upper arms lie on it, from past the elbow up to the chest. The arm gets thicker towards the shoulder, so the pad leans away from the bone a little
      const m = i.elbow,
        u = unit([0, i.shoulder[1] - m[1], i.shoulder[2] - m[2]]),
        n = unit(cross([1, 0, 0], u)),
        down = mul(n, n[1] > 0 ? -1 : 1),
        v = unit(add(u, mul(down, 0.11))),
        deep = unit(sub(down, mul(v, dot(down, v)))),
        top = 0.105 * s,
        end = -0.145 * s,
        T = 0.05;
      const c = add([0, m[1], m[2]], add(mul(v, (top + end) / 2), mul(deep, 0.039 - 0.12 * (1 - s) + T / 2)));
      box(c, [p.width || 0.56, top - end, T], 'pad', qaxis([1, 0, 0], Math.atan2(v[2], v[1])));
      const z = c[2] + 0.02;
      tube([0, c[1] - 0.03, z], [0, 0.03, z], 0.03, 'frame');
      box([0, 0.02, z], [0.26, 0.04, 0.3], 'frame');
    } else if (p.kind === 'armpads')
      both(f => {
        const m = lerp(i.shoulder, i.elbow, 0.82),
          out = unit(cross(sub(i.elbow, i.shoulder), [0, 0, -1])),
          c = add(m, mul(out, (out[1] > 0 || out[0] < 0 ? 1 : -1) * 0.085)),
          z = -0.32;
        tube(f(add(c, [0, 0, -0.1])), f(add(c, [0, 0, 0.1])), 0.045, 'pad');
        tube(f([c[0], c[1], z + 0.3]), f([c[0], c[1], z]), 0.02, 'frame');
        tube(f(rod([i.socket[0], i.socket[1], z], [c[0], c[1], z], 0.26 * s)), f([i.socket[0], i.socket[1], z]), 0.022, 'frame');
        tube(f([i.socket[0], i.socket[1], z - 0.03]), f([i.socket[0], i.socket[1], z + 0.03]), 0.05, 'plate');
        tube(f([i.socket[0], i.socket[1], z]), f([i.socket[0], 0.03, z]), 0.026, 'frame');
      }); // pads on the outside of the upper arms, turning about the shoulder
    else if (p.kind === 'lowtower') {
      const z = p.z * s + (p.z < 0 ? -0.1 : 0.1), // the posts, on the far side of the pulley
        y = i.pulley[1],
        arm = i.pulley[2];
      for (const x of [-0.11, 0.11]) tube([x, 0.02, z], [x, 1.9, z], 0.02, 'frame');
      box([0, 1.9, z], [0.3, 0.06, 0.08], 'frame');
      box([0, 0.02, z], [0.5, 0.04, 0.3], 'frame');
      yoke(y, z, arm);
      i.stackAt = [0, z];
    } // cable station with the pulley low down
    else if (p.kind === 'slab') {
      const y = p.y * s,
        x = p.x * s,
        z = p.z * s,
        l = p.length / 2;
      box([x, y - 0.04, z], [p.width, 0.08, p.length], 'pad');
      for (const d of [-1, 1]) {
        tube([x, y - 0.08, z + d * (l - 0.12)], [x, 0.03, z + d * (l - 0.12)], 0.028, 'frame');
        box([x, 0.02, z + d * (l - 0.12)], [0.42, 0.04, 0.07], 'frame');
      }
      tube([x, 0.06, z - l + 0.12], [x, 0.06, z + l - 0.12], 0.022, 'frame');
    } // a bench standing free
    else if (p.kind === 'rowbench') {
      const y = i.pelvis[1] - 0.136 * s;
      box([0, y - 0.035, 0.02], [0.3, 0.07, 0.62], 'pad');
      for (const z of [-0.2, 0.25]) tube([0, y - 0.07, z], [0, 0.03, z], 0.03, 'frame');
      tube([0, 0.05, -0.25], [0, 0.05, i.pulley[2]], 0.025, 'frame');
      box([0, 0.02, -0.25], [0.42, 0.04, 0.07], 'frame');
    } // long low seat of a cable row
    else if (p.kind === 'grips') {
      const g = i.grip,
        t = i.thumb,
        e = k => add(g, mul(t, k));
      if (p.fork) {
        const m = [0, g[1] - 0.05, g[2]],
          back = add(m, mul(unit(sub(S([0, 0.05, -1.35]), m)), p.fork * s));
        both(f => {
          tube(f(e(-0.075)), f(e(0.075)), 0.016);
          tube(f(e(-0.075)), back, 0.014);
        });
        tube(back, add(back, [0, 0.03, 0]), 0.034);
        continue;
      } // a fork in the shape of a Y, clamped to the bar, a handle on each end
      both(f => tube(f(e(-0.06)), f(e(0.06)), 0.015));
      tube(e(0.05), flipX(e(0.05)), 0.01);
      tube(e(-0.05), flipX(e(-0.05)), 0.01);
    } // two parallel handles
    else if (p.kind === 'curlarm') {
      const g = i.grip,
        e = i.elbow,
        t = i.thumb,
        x = -0.33;
      tube([x, g[1], g[2]], [-x, g[1], g[2]], 0.015);
      both(f => {
        tube(f([x, g[1], g[2]]), f([x, e[1], e[2]]), 0.02, 'frame');
        tube(f([x - 0.03, e[1], e[2]]), f([x + 0.03, e[1], e[2]]), 0.045, 'plate');
        tube(f([x, e[1], e[2]]), f([x, 0.03, e[2]]), 0.024, 'frame');
        box(f([x, 0.02, e[2]]), [0.07, 0.04, 0.4], 'frame');
      });
    } // handle bar on arms that turn about the elbows
    else if (p.kind === 'skierg') {
      // ski ergometer: a post on a foot plate, the fan in its round cage low on the post, two cords over the pulleys at the top, the display at eye height
      const z = p.z * s,
        top = 2.12 * s + 0.045;
      box([0, 0.02, z - 0.02], [0.6, 0.04, 0.5], 'frame');
      box([0, top / 2, z + 0.06], [0.16, top - 0.06, 0.07], 'frame');
      box([0, top + 0.03, z], [0.44, 0.05, 0.2], 'frame');
      of = 'cables';
      for (const d of [-1, 1])
        tube([d * 0.17 * s - 0.012, top - 0.045, z - 0.1 * s], [d * 0.17 * s + 0.012, top - 0.045, z - 0.1 * s], 0.04, 'plate');
      of = 'skierg';
      tube([0, 0.62 * s, z - 0.02], [0, 0.62 * s, z - 0.12], 0.25, 'plate');
      tube([0, 0.62 * s, z - 0.02], [0, 0.62 * s, z - 0.13], 0.05);
      box([0, 1.5 * s, z - 0.02], [0.2, 0.15, 0.03], 'frame');
    } else if (p.kind === 'rower') {
      // rowing machine: a seat on rollers that goes along one rail, two slanted foot boards, the fan in its round cage with the chain coming out at the front, the display on an arm
      const set = (v, usual) => (typeof v === 'number' ? v : usual), // somebody's own exercise may leave them out
        board = ex.legs.ankle ?? {},
        y = set(p.seat, 0.364) * s,
        [, h, z] = i.pulley ?? [0, 0.6 * s, 1.3 * s],
        fan = z + 0.3 * s,
        tail = set(p.tail, -0.42) * s,
        low = y - 0.13,
        at = i.pelvis[2] + 0.01,
        turn = qaxis([1, 0, 0], rad(set(ex.legs.tilt, -45))),
        foot = add(add(S([0, set(board.y, 0.2), set(board.z, 0.9)]), [0, sk.sole, 0]), qrot(turn, S([0, -0.084, 0.05]))),
        end = foot[2] - 0.13 * s;
      box([0, y - 0.022, at], [0.3, 0.044, 0.25], 'pad');
      box([0, y - 0.066, at], [0.13, 0.04, 0.2], 'frame');
      of = 'rower';
      box([0, low, (tail + end) / 2], [0.055, 0.085, end - tail], 'frame');
      tube([0, low, tail + 0.12], [0, 0.03, tail + 0.05], 0.022, 'frame');
      box([0, 0.02, tail + 0.05], [0.44, 0.04, 0.06], 'frame');
      both(f => box(f([-0.11 * s, foot[1], foot[2]]), [0.13, 0.02, 0.34], 'frame', turn));
      tube([0, low - 0.02, end - 0.02], [0, 0.1, fan], 0.026, 'frame');
      box([0, 0.02, fan + 0.1 * s], [0.6, 0.04, 0.07], 'frame');
      tube([0, 0.1, fan], [0, 0.04, fan + 0.1 * s], 0.026, 'frame');
      tube([-0.09, h - 0.03, fan], [0.09, h - 0.03, fan], 0.27, 'plate');
      tube([-0.1, h - 0.03, fan], [0.1, h - 0.03, fan], 0.05);
      box([0, h, z + 0.06], [0.05, 0.05, 0.08], 'frame');
      tube([0, h + 0.2, fan - 0.04], [0, 1.1 * s, z + 0.1 * s], 0.016, 'frame');
      box([0, 1.14 * s, z + 0.08 * s], [0.2, 0.16, 0.03], 'frame');
    } else if (p.kind === 'backtower') {
      const z = p.z * s,
        y = i.pulley[1],
        arm = i.pulley[2];
      for (const x of [-0.11, 0.11]) tube([x, 0.02, z - 0.1], [x, 2.15, z - 0.1], 0.02, 'frame');
      box([0, 2.15, z - 0.1], [0.3, 0.06, 0.12], 'frame');
      box([0, 0.02, z - 0.1], [0.5, 0.04, 0.3], 'frame');
      yoke(y, z - 0.1, arm);
      i.stackAt = [0, z - 0.1];
    } // cable station behind the back
    else if (p.kind === 'slide') {
      const q = qaxis([1, 0, 0], rad(p.tilt)),
        u = qrot(q, [0, 1, 0]),
        n = qrot(q, [0, 0, -1]),
        c = add(i.pelvis, mul(n, 0.16 * s)),
        lo = add(c, mul(u, -(c[1] - 0.06) / u[1])),
        hi = add(lo, mul(u, 1.9));
      both(f => {
        tube(f([-0.2, lo[1], lo[2]]), f([-0.2, hi[1], hi[2]]), 0.02);
        tube(f([-0.2, hi[1], hi[2]]), f([-0.2, 0.03, hi[2]]), 0.028, 'frame');
        tube(f([-0.2, 0.05, hi[2]]), f([-0.2, 0.05, i.ankle[2] + 0.1]), 0.024, 'frame');
      });
    } // two slanted rails that carry the back pad
    else if (p.kind === 'kneebar') {
      // pad over the knees, bolted to an arm that turns about a hinge in front; weight plates on the arm, between the knees and the hinge, a handle on the pad
      const o = [0, p.y * s, p.z * s],
        over = I => add(side0(lerp(I.hip, I.knee, 0.86)), [0, 0.1 * s, 0]),
        a = onArm(o, over),
        u = unit(sub(a, o)),
        w = add(o, mul(u, 0.34 * s)),
        n = [0, u[2], -u[1]],
        x = 0.13,
        g = i.grip;
      tube([-0.26, a[1], a[2]], [0.26, a[1], a[2]], 0.05, 'pad');
      both(f => {
        tube(f([-x + 0.1, a[1], a[2]]), f([-x + 0.1, o[1], o[2]]), 0.022, 'frame');
        tube(f([-x + 0.1, w[1], w[2]]), f([-0.36, w[1], w[2]]), 0.018, 'steel');
        for (const d of [0.2, 0.245]) tube(f([-d, w[1], w[2]]), f([-d - 0.038, w[1], w[2]]), 0.16, 'plate');
      });
      tube([-0.09, o[1], o[2]], [0.09, o[1], o[2]], 0.045, 'plate');
      if (!p.bare) {
        const e = add(add(a, mul(u, -0.03)), mul(n, n[1] > 0 ? 0.05 : -0.05));
        tube(e, side0(g), 0.018, 'frame');
        tube([g[0] - 0.05, g[1], g[2]], [-g[0] + 0.05, g[1], g[2]], 0.014);
      }
      both(f => {
        tube(f([-0.09, o[1], o[2]]), f([-0.09, 0.04, o[2]]), 0.026, 'frame');
      });
      box([0, 0.02, o[2]], [0.6, 0.04, 0.09], 'frame');
      for (const [a, b] of p.floor || [[p.z, 0]]) tube([0, 0.05, a * s], [0, 0.05, b * s], 0.028, 'frame');
    } else if (p.kind === 'calfarm')
      both(f => {
        // standing calf machine: each shoulder pad is bolted to an arm that turns about a hinge in front, with a handle under it
        const o = [i.shoulder[0] + 0.02 * s, p.y * s, p.z * s],
          a = onArm(o, I => [o[0], I.shoulder[1] + 0.085 * s, I.shoulder[2]]),
          u = unit(sub(o, a)),
          at = k => add(a, mul(u, k)),
          g = i.grip,
          h = add(at(dot(sub(g, a), u)), [0, 0, 0]);
        tube(f(at(-0.11)), f(at(0.1)), 0.045, 'pad');
        tube(f(at(0.1)), f(o), 0.024, 'frame');
        tube(f(sub(g, mul(i.thumb, 0.06))), f(add(g, mul(i.thumb, 0.06))), 0.015);
        tube(f(add(g, mul(i.thumb, 0.06))), f(add(at(0.1), mul(u, 0.06))), 0.012, 'steel');
        tube(f(add(o, [-0.03, 0, 0])), f(add(o, [0.03, 0, 0])), 0.05, 'plate');
        tube(f([o[0], 0.04, o[2]]), f(o), 0.028, 'frame');
      });
    else if (p.kind === 'anklepivot')
      both(f => {
        const a = [-0.29, i.ankle[1], i.ankle[2]];
        tube(f([-0.26, a[1], a[2]]), f([-0.32, a[1], a[2]]), 0.05, 'plate');
        tube(f(a), f([-0.29, 0.03, a[2]]), 0.026, 'frame');
        box(f([-0.29, 0.02, a[2]]), [0.07, 0.04, 0.4], 'frame');
      }); // the plate turns about the ankles
    else if (p.kind === 'captain') {
      const q = Q0,
        z = -0.066 * s;
      box([0, 1.32 * s, z - 0.035], [0.3, 0.62, 0.07], 'pad', q);
      both(f => {
        const e = i.elbow,
          w = i.grip;
        box(f([e[0], e[1] - 0.06, (e[2] + w[2]) / 2 - 0.03]), [0.1, 0.05, 0.3], 'pad');
        tube(f([w[0], w[1] - 0.07, w[2]]), f([w[0], w[1] + 0.06, w[2]]), 0.016);
        tube(f([w[0], w[1] - 0.07, w[2]]), f([e[0], e[1] - 0.1, z - 0.1]), 0.022, 'frame');
        tube(f([e[0], 0.03, z - 0.1]), f([e[0], 1.7 * s, z - 0.1]), 0.03, 'frame');
        box(f([e[0], 0.02, z + 0.1]), [0.08, 0.04, 0.9], 'frame');
      });
      tube([i.elbow[0], 1.45 * s, z - 0.1], [-i.elbow[0], 1.45 * s, z - 0.1], 0.022, 'frame');
    } // back pad and forearm pads on a frame
    else if (p.kind === 'post') {
      const [x, , z] = i.grip;
      tube([x, 0.03, z], [x, 1.7, z], 0.018, 'frame');
      box([x, 0.015, z], [0.3, 0.03, 0.3], 'frame');
    } // upright to hold on to with the right hand
    else if (p.kind === 'footbell') {
      const o = i.other || i,
        toe = qrot(o.foot, sk.toe),
        t = add(add(o.ankle, mul(toe, 0.66)), qrot(o.foot, S([0, 0.049, 0]))),
        c = unit([toe[2], 0, -toe[0]]);
      kettle((x, k) => flipX(add(t, [c[0] * x, -k, c[2] * x])), 0.055);
    } // kettlebell hanging on the left foot: its handle lies across the instep, the ball swings free under the sole
    else if (p.kind === 'thighpads')
      both(f => {
        const t = unit(sub(i.knee, i.hip)),
          m = lerp(i.hip, i.knee, 0.8),
          d = p.inside ? 1 : -1,
          w = Math.atan2(t[0], t[2]),
          c = add(m, S([d * 0.09 * Math.cos(w), 0.02, -d * 0.09 * Math.sin(w)])),
          x = c[0];
        box(f(c), [0.05, 0.15, 0.2], 'pad', qaxis([0, 1, 0], f([1, 0, 0])[0] * w));
        const y = m[1] - 0.2;
        const a = [m[0] + d * 0.12 * Math.cos(w), y, m[2] - d * 0.12 * Math.sin(w)];
        tube(f([a[0], m[1], a[2]]), f(a), 0.018, 'frame');
        tube(f(a), f([i.hip[0], y, i.hip[2]]), 0.02, 'frame');
        tube(f([i.hip[0], y - 0.03, i.hip[2]]), f([i.hip[0], y + 0.03, i.hip[2]]), 0.04, 'plate');
      }); // pads against the knees that swing out or in
    else if (p.kind === 'vhandle') {
      const g = i.grip,
        t = i.thumb,
        m = [0, g[1], g[2]],
        a = add(m, mul(unit(sub(i.pulley, m)), 0.15));
      both(f => {
        const e = add(g, mul(t, 0.06)),
          d = sub(g, mul(t, 0.06));
        tube(f(d), f(e), 0.015);
        tube(f(e), a, 0.008);
        tube(f(d), a, 0.008);
      });
      i.attach = a;
    } // two parallel handles on one cable
    else if (p.kind === 'cablebar') {
      const g = i.grip,
        t = i.thumb,
        h = p.half,
        x = g[0],
        b = [0, g[1], g[2]];
      both(f => tube(f([-h, g[1], g[2]]), b, 0.014));
      i.attach = add(b, mul(unit(sub(i.pulley, b)), 0.06));
      tube(b, i.attach, 0.008);
    } // short straight bar on one cable
    else if (p.kind === 'kettlebell')
      (p.two ? both : f => f(v => v, -1))(f => {
        if (i.tip !== undefined) {
          // a bell that turns over in a loose fist: from hanging beyond the fingers to lying on the back of the forearm
          const t = unit(i.thumb),
            across = v => unit(sub(v, mul(t, dot(v, t)))),
            far = across(sub(i.wrist, i.elbow)),
            c = cross(t, far),
            back = dot(c, qrot(i.handR, sk.anchors.palm_r.back)) < 0 ? mul(c, -1) : c,
            d = add(mul(far, Math.cos(rad(i.tip))), mul(back, Math.sin(rad(i.tip))));
          return kettle((x, k) => f(add(add(i.grip, mul(t, x)), mul(d, k))), p.more);
        }
        if (p.horns) {
          // upside down between two fists, each round one side of the handle, the bell where the thumbs point
          const o = i.other
              ? { grip: flipX(i.other.grip), thumb: flipX(i.other.thumb) }
              : { grip: flipX(i.grip), thumb: flipX(i.thumb) },
            m = mul(add(i.grip, o.grip), 0.5),
            across = unit(sub(o.grip, i.grip)),
            u = add(i.thumb, o.thumb),
            up = unit(sub(u, mul(across, dot(u, across))));
          return kettle((x, k) => add(add(m, mul(across, x)), mul(up, k - 0.047)), 0.035);
        }
        const g = p.mid ? [0, i.grip[1], i.grip[2]] : i.grip,
          d = p.swing ? unit(sub(i.wrist, i.elbow)) : [0, -1, 0],
          at = (x, k) => f(add(add(g, [x, 0, 0]), mul(d, k)));
        kettle(p.along ? (x, k) => f(add(add(g, mul(i.thumb, x)), mul(d, k))) : at);
      });
    else if (p.kind === 'ball') {
      const o = i.other
          ? { grip: flipX(i.other.grip), thumb: flipX(i.other.thumb) }
          : { grip: flipX(i.grip), thumb: flipX(i.thumb) },
        g = mul(add(i.grip, o.grip), 0.5),
        r = (p.r || 0.115) * s, // a smaller body holds a smaller ball
        [y, z, turn] = i.toss || [0, 0, 0], // turn: how far it has spun in the air, radians
        c = add(g, [0, y + (p.over || 0) * s, z]), // over: a big ball that lies in the hands from below
        across = unit(sub(o.grip, i.grip)),
        up = add(i.thumb, o.thumb),
        pole = qrot(qaxis([1, 0, 0], turn), unit(sub(up, mul(across, dot(up, across))))), // the wire lines meet where the thumbs point, so both palms lie on the side
        shape = Array.from({ length: 19 }, (_, n) => [n / 18, r * Math.sqrt(Math.max(0, 1 - (n / 9 - 1) ** 2))]);
      out.push({ kind: 'tube', a: sub(c, mul(pole, r)), b: add(c, mul(pole, r)), r, shape, m: 'bell', of, side });
    } // ball between both hands
    else if (p.kind === 'platehold') {
      const g = i.grip,
        c = [0, g[1], g[2]],
        t = i.thumb;
      tube(
        sub(c, mul(unit(cross([1, 0, 0], t)), 0.02)),
        add(c, mul(unit(cross([1, 0, 0], t)), 0.02)),
        Math.abs(g[0]) + 0.02,
        'weight',
      );
    } // one weight plate held by its rim
    else if (p.kind === 'wheel') {
      const g = i.grip;
      tube([g[0] - 0.05, g[1], g[2]], [-g[0] + 0.05, g[1], g[2]], 0.014);
      tube([-0.035, g[1], g[2]], [0.035, g[1], g[2]], g[1], 'plate');
    } // ab wheel rolling on the floor
    else if (p.kind === 'rings') {
      const w = Math.abs(p.x ?? i.grip[0]) + 0.15;
      tube([-w, (p.y || 2.5) * s + 0.03, (p.z || 0) * s], [w, (p.y || 2.5) * s + 0.03, (p.z || 0) * s], 0.03, 'frame'); // the beam the straps hang from: it stays where it is
      both(f => {
        const g = i.grip,
          t = unit(i.thumb),
          u = strapOf(p, g, t, s),
          c = add(g, mul(u, RING)),
          pt = k => add(c, add(mul(u, Math.cos(k) * RING), mul(t, Math.sin(k) * RING)));
        for (let k = 0; k < 16; k++) tube(f(pt((k * Math.PI) / 8)), f(pt(((k + 1) * Math.PI) / 8)), 0.014, 'frame');
        tube(f(pt(0)), f([p.x ?? g[0], (p.y || 2.5) * s, (p.z || 0) * s]), 0.006, 'band');
      });
    } else if (p.kind === 'box') {
      box([(p.x || 0) * s, (p.y * s) / 2, p.z * s], [p.width || 0.5, p.y * s, p.depth || 0.5], 'frame');
      box([(p.x || 0) * s, p.y * s - 0.01, p.z * s], [p.width || 0.5, 0.02, p.depth || 0.5], 'mat');
    } // jump box
    else if (p.kind === 'wall') box([0, (p.top || 2.2) / 2, (p.z || 0) * s], [1.4, p.top || 2.2, 0.03], 'mat');
    else if (p.kind === 'trapbar') {
      const [x, yh, z] = i.grip,
        h = 0.3,
        r = p.rise || 0,
        y = yh - r;
      both(f => {
        tube(f([x, yh, z - 0.1]), f([x, yh, z + 0.1]), 0.016);
        if (r) for (const e of [-0.1, 0.1]) tube(f([x, yh, z + e]), f([x, y, z + e]), 0.012, 'frame');
        tube(f([x, y - 0.001, z + 0.1]), f([x, y, z + h]), 0.016);
        tube(f([x, y, z - 0.1]), f([x, y, z - h]), 0.016);
        tube(f([x - 0.12, y, z]), f([x - 0.02, y, z + h]), 0.016, 'frame');
        tube(f([x - 0.12, y, z]), f([x - 0.02, y, z - h]), 0.016, 'frame');
        tube(f([x - 0.12, y, z]), f([x - 0.5, y, z]), 0.024);
        plate(x - 0.2, x - 0.17, 0.225, y, z);
        plate(-x + 0.2, -x + 0.17, 0.225, y, z);
        tube(f([x - 0.02, y, z + h]), [0, y, z + h + 0.02], 0.016, 'frame');
        tube(f([x - 0.02, y, z - h]), [0, y, z - h - 0.02], 0.016, 'frame');
      });
    } // frame to stand inside; rise: raised handles, this far above the frame
    else if (p.kind === 'step') box([(p.x || 0) * s, (p.y * s) / 2, p.z * s], [p.width || 0.4, p.y * s, p.depth], 'pad');
    else if (p.kind === 'support') {
      const [x, , z] = i.other.grip;
      tube([-x, 0.03, z], [-x, 1.7, z], 0.018, 'frame');
      box([-x, 0.015, z], [0.3, 0.03, 0.3], 'frame');
    } // upright to hold on to with the left hand
    else if (p.kind === 'anchor') {
      const [x, y, z] = i.pulley;
      tube([x, 0.03, z], [x, y + 0.5, z], 0.035, 'frame');
      box([x, 0.015, z], [0.4, 0.03, 0.4], 'frame');
    } else if (p.kind === 'grabbar') {
      const [x, y, z] = i.grip,
        w = Math.abs(x) + 0.12;
      tube([-w, y, z], [w, y, z], 0.015, 'frame');
      both(f => {
        tube(f([-w, y, z]), f([-w, y, z + 0.2]), 0.02, 'frame');
        tube(f([-w, y, z + 0.2]), f([-w, 0.03, z + 0.2]), 0.024, 'frame');
        box(f([-w, 0.02, z + 0.2]), [0.08, 0.04, 0.4], 'frame');
      });
    } // bar to hold on to at a cable station
    else if (p.kind === 'assist') {
      const y = i.knee[1] - 0.088 * s,
        z = p.z * s,
        post = z - 0.75;
      box([0, y, z], [0.44, 0.07, 0.3], 'pad');
      tube([0, y - 0.05, z], [0, y - 0.05, post], 0.022, 'frame');
      box([0, y - 0.05, post], [0.09, 0.16, 0.09], 'frame');
      tube([0, 0.03, post], [0, 1.75, post], 0.028, 'frame');
      box([0, 0.02, post], [0.5, 0.04, 0.3], 'frame');
    } // knee pad that takes a part of the body weight; it only goes up and down on its post
    else if (p.kind === 'footband') {
      // loop from the bar down the front of the body and under both feet, one strand on the outer side of each: pulled tight over the points where the body stands out
      const r = 0.008,
        W = sk.world(pose.q, pose.root),
        skinAt = ([n, y, z]) => {
          const j = sk.index.get(n),
            home = sk.p(n);
          return add(W.P[j], qrot(W.R[j], [0, y - home[1], z - home[2] + r + 0.004]));
        },
        sole = [-1, 1]
          .map(k => add(i.ankle, qrot(i.foot, S([k * 0.092, -0.077, 0.066]))))
          .sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]))[0],
        bar = [0, i.grip[1] + 0.014, i.grip[2] + 0.02],
        pts = [...OUTLINE[sk.body].trunk, ...OUTLINE[sk.body].leg].map(skinAt),
        line = [bar];
      let at = bar;
      while (at !== sole) {
        const next = [...pts.filter(q => q[1] < at[1] - 0.01 && q[1] > sole[1] + 0.05), sole].reduce((a, q) =>
          (q[2] - at[2]) / (at[1] - q[1]) > (a[2] - at[2]) / (at[1] - a[1]) ? q : a,
        );
        line.push(next);
        at = next;
      }
      const x = (q, k) => {
        const u = (bar[1] - q[1]) / (bar[1] - sole[1]);
        return k * (0.012 + (Math.abs(sole[0]) - 0.012) * u);
      };
      for (const k of [-1, 1])
        for (let n = 1; n < line.length; n++)
          tube([x(line[n - 1], k), line[n - 1][1], line[n - 1][2]], [x(line[n], k), line[n][1], line[n][2]], r, 'band');
      tube([x(sole, -1), sole[1], sole[2]], [x(sole, 1), sole[1], sole[2]], r, 'band');
      tube([-0.022, i.grip[1], i.grip[2]], [0.022, i.grip[1], i.grip[2]], 0.021, 'band');
    } else if (p.kind === 'kneelband') {
      // loop across the dip bars, both knees kneel in it
      const k = add(lerp(i.knee, i.ankle, 0.16), mul(qrot(i.shin, [0, 0, 1]), 0.062 * s)),
        z = (p.z || 0) * s;
      both(f => {
        const g = i.grip,
          edge = [i.knee[0] - 0.062 * s, k[1] + 0.012, k[2]];
        tube(f([g[0], g[1], z - 0.022]), f([g[0], g[1], z + 0.022]), 0.026, 'band');
        for (const d of [-0.014, 0.014]) {
          tube(f([g[0] + 0.02, g[1], z + d]), f([edge[0], edge[1], edge[2] + d]), 0.008, 'band');
          tube(f([edge[0], edge[1], edge[2] + d]), f([edge[0] + 0.04, k[1], k[2] + d]), 0.008, 'band');
        }
      });
      for (const d of [-0.014, 0.014])
        tube([i.knee[0] - 0.022 * s, k[1], k[2] + d], [-i.knee[0] + 0.022 * s, k[1], k[2] + d], 0.008, 'band');
    } else if (p.kind === 'hipband') {
      // loop from a bar overhead round the waist, lying face down: straight down to where it meets the side of the body, then along the skin
      const r = 0.009,
        y = p.y * s,
        z = p.z * s,
        h = p.half,
        o = OUTLINE[sk.body],
        home = sk.p('pelvis'),
        j = sk.index.get('pelvis'),
        W = sk.world(pose.q, pose.root),
        ring = o.waist.map(([a, c, u, v]) =>
          add(W.P[j], qrot(W.R[j], [a + u * (r + 0.003) - home[0], o.waistY - home[1], c + v * (r + 0.003) - home[2]])),
        ),
        bar = [-0.02, y + 0.016, z];
      const first = ring.reduce(
          (a, q, k) => ((q[0] - bar[0]) / (bar[1] - q[1]) < (ring[a][0] - bar[0]) / (bar[1] - ring[a][1]) ? k : a),
          0,
        ),
        line = [bar, ...ring.slice(first)];
      line.at(-1)[0] = 0;
      tube([-h, y, z], [h, y, z], 0.015);
      both(f => {
        tube(f([-h + 0.06, 0.03, z]), f([-h + 0.06, y + 0.12, z]), 0.03, 'frame');
        box(f([-h + 0.06, 0.02, z]), [0.08, 0.04, 0.6], 'frame');
        for (let k = 1; k < line.length; k++) tube(f(line[k - 1]), f(line[k]), r, 'band');
      });
      tube([-0.03, y, z], [0.03, y, z], 0.022, 'band');
    } else if (p.kind === 'rackbell') {
      // kettlebell lying on the back of the forearm, as in a press: the handle runs through the fist, the bell hangs over the back of the hand
      const g = i.grip,
        t = unit(i.thumb),
        across = v => sub(v, mul(t, dot(v, t))),
        back = unit(across(qrot(i.handR, sk.anchors.palm_r.back))),
        down = unit(across(sub(i.elbow, i.wrist))),
        d = unit(add(mul(back, 0.9), mul(down, p.low ?? 0.5))),
        at = (x, k) => add(add(g, mul(t, x)), mul(d, k));
      kettle(at, 0.04);
    } else if (p.kind === 'pressarm')
      both(f => {
        const g = i.grip,
          e = i.elbow,
          t = unit(i.thumb),
          x = -0.33,
          a = sub(g, mul(t, 0.07)),
          c = [x, a[1], a[2]];
        tube(f(a), f(add(g, mul(t, 0.07))), 0.015);
        tube(f(a), f(c), 0.014);
        tube(f(rod([x, e[1], e[2]], c, 0.318 * s)), f([x, e[1], e[2]]), 0.02, 'frame');
        tube(f([x - 0.03, e[1], e[2]]), f([x + 0.03, e[1], e[2]]), 0.045, 'plate');
        tube(f([x, e[1], e[2]]), f([x, 0.03, e[2]]), 0.024, 'frame');
        box(f([x, 0.02, e[2]]), [0.07, 0.04, 0.4], 'frame');
      }); // two parallel handles on arms that turn about the elbows, as on a triceps machine
    else if (p.kind === 'handle') {
      of = 'cables';
      const g = i.grip,
        t = i.thumb,
        u = unit(sub(i.pulley, g)),
        a = add(g, mul(t, -0.06)),
        b = add(g, mul(t, 0.06)),
        c = add(g, mul(u, 0.11));
      tube(a, b, 0.014);
      tube(a, c, 0.004, 'cable');
      tube(b, c, 0.004, 'cable');
      i.attach = c;
    } // one stirrup handle on the cable of a tower, in the right hand
    else if (p.kind === 'parallelbar') {
      of = 'highbar';
      const [x, y, z] = i.grip,
        h = p.half,
        f0 = z + 0.19,
        r = z - 0.55;
      tube([-h, y, f0], [h, y, f0], 0.015);
      both(f => {
        tube(f([x, y, z - 0.08]), f([x, y, f0]), 0.015);
        tube(f([-h, y, f0]), f([-h, y, r]), 0.025, 'frame');
        tube(f([-h, y + 0.06, r]), f([-h, 0.03, r]), 0.03, 'frame');
        box(f([-h, 0.02, r]), [0.1, 0.04, 0.5], 'frame');
      });
    } // pull-up station: two handles that point at the bar in front
    else if (p.kind === 'bells') {
      of = 'kettlebell';
      both((f, d) => {
        const g = ((d > 0 && i.other) || i).grip,
          t = unit([0, i.thumb[1], i.thumb[2]]),
          at = (k, l) => f(add(add(g, mul(t, k)), [0, -l, 0]));
        kettle(at);
      });
    } // a kettlebell in each hand, each hand on its own height, handles front to back
    else if (p.kind === 'pinchplates')
      both(f => {
        const g = i.grip,
          c = add(g, [(p.off || 0.03) * s, -p.radius - (p.drop || 0) * s, (p.z || 0) * s]),
          h = [(p.thick || 0.03) / 2, 0, 0];
        tube(f(sub(c, h)), f(add(c, h)), p.radius, 'weight');
      }); // one weight plate hanging from each hand, pinched by its upper edge between thumb and fingers
    else if (p.kind === 'pullover') {
      const g = i.grip,
        o = [0, p.y * s, p.z * s],
        e = i.elbow,
        u = unit(sub(e, i.shoulder)),
        k = unit(sub(sub(g, e), mul(u, dot(sub(g, e), u)))),
        X0 = -(p.x || 0.36),
        pad = add(add(e, mul(k, -0.077)), mul(u, -0.05));
      both(f => {
        box(f(pad), [0.12, 0.11, 0.05], 'pad', qaxis([1, 0, 0], Math.atan2(u[2], u[1])));
        const c = rod([X0, o[1], o[2]], [X0, pad[1], pad[2]], 0.244 * s);
        tube(f(add(c, [0.14, 0, 0])), f(c), 0.018, 'frame');
        tube(f([X0, o[1], o[2]]), f(c), 0.024, 'frame');
        tube(f(c), f([X0, g[1], g[2]]), 0.02, 'frame');
        tube(f([X0 - 0.03, o[1], o[2]]), f([X0 + 0.03, o[1], o[2]]), 0.055, 'plate');
        tube(f([X0, o[1], o[2]]), f([X0, 0.03, o[2]]), 0.03, 'frame');
        box(f([X0, 0.02, o[2]]), [0.07, 0.04, 0.6], 'frame');
      });
      tube([X0, g[1], g[2]], [-X0, g[1], g[2]], 0.015);
    } // pads behind the elbows on two arms that turn about the shoulders, a bar across for the hands
    else if (p.kind === 'hammerbell') {
      of = 'dumbbells';
      const g = i.grip,
        t = i.thumb,
        at = k => add(g, mul(t, k));
      tube(at(-0.05), at(0.24), 0.015);
      for (const [a, b, r] of [
        [0.17, 0.205, 1],
        [0.205, 0.24, 0.8],
      ])
        tube(at(a), at(b), p.plate || 0.065, 'weight');
      tube(at(-0.075), at(-0.05), 0.03, 'weight');
    } // dumbbell held at one end, the long end above the thumb
    else if (p.kind === 'calfplate') {
      const c = Math.cos(rad(p.tilt)),
        k = Math.sin(rad(p.tilt)),
        n = [0, -c, -k],
        u = [0, -k, c],
        b = add(i.ankle, qrot(i.foot, sk.toe)),
        d = p.depth || 0.4,
        q = qaxis([1, 0, 0], rad(p.tilt)),
        m = add([0, b[1], b[2]], add(mul(n, sk.sole + sk.toe[1] + 0.017), mul(u, d / 2 - 0.025)));
      box(m, [p.width || 0.56, 0.03, d], 'frame', q); // plate with only the balls of the feet on its near edge; it keeps its own tilt while the feet turn on it
      const e = add(m, mul(n, 0.03));
      if (p.rail) both(f => tube(f([-0.22, e[1], e[2]]), f(add([-0.22, e[1], e[2]], mul(n, p.rail))), 0.02));
      if (p.plates)
        both(f => {
          const o = add(m, mul(n, 0.1));
          tube(f([-0.3, o[1], o[2]]), f([-0.46, o[1], o[2]]), 0.02);
          tube(f([-0.34, o[1], o[2]]), f([-0.42, o[1], o[2]]), 0.2, 'plate');
        });
    } else if (p.kind === 'hipbell') {
      const [, y, z] = i.grip,
        h = p.half,
        r = p.plate;
      tube([-h * 0.6, y, z], [h * 0.6, y, z], 0.015);
      both(f => {
        tube(f([-h, y, z]), f([-h * 0.76, y, z]), r * 0.8, 'weight');
        tube(f([-h * 0.76, y, z]), f([-h * 0.48, y, z]), r, 'weight');
      });
    } // one dumbbell across the hips, a hand on each end
    else if (p.kind === 'sliders')
      both((f, side) => {
        const o = (side > 0 && i.other) || i,
          h = add(o.ankle, qrot(o.foot, sk.anchors.heel_r.offset));
        tube(f([h[0], 0.001, h[2] + 0.03]), f([h[0], 0.013, h[2] + 0.03]), 0.085, 'plate');
      }); // a folded towel or sliding disc under each heel
    else if (p.kind === 'chair') {
      const y = p.y * s,
        z = p.z * s,
        w = 0.21,
        d = 0.2;
      box([0, y - 0.02, z], [2 * w, 0.04, 2 * d], 'frame');
      box([0, y + 0.33, z - d - 0.015], [2 * w, 0.22, 0.03], 'frame');
      both(f => {
        tube(f([-w + 0.02, y - 0.04, z + d - 0.02]), f([-w + 0.02, 0.01, z + d - 0.02]), 0.016, 'frame');
        tube(f([-w + 0.02, y + 0.42, z - d - 0.015]), f([-w + 0.02, 0.01, z - d - 0.015]), 0.016, 'frame');
      });
    } else if (p.kind === 'ghr') {
      const k = i.knee,
        a = i.ankle,
        r = 0.13,
        y = k[1] - (p.y ?? 0.19) * s,
        z = k[2] + (p.z ?? 0.08) * s;
      tube([-0.24, y, z], [0.24, y, z], r, 'pad');
      for (const d of [-1, 1])
        tube([-0.2, a[1] - d * 0.085 * s, a[2] + 0.04], [0.2, a[1] - d * 0.085 * s, a[2] + 0.04], 0.04, 'pad');
      box([0, a[1], a[2] - 0.1], [0.44, 0.34, 0.03], 'frame');
      tube([0, y - 0.1, z], [0, 0.04, z], 0.03, 'frame');
      tube([0, a[1] - 0.13, a[2] - 0.1], [0, 0.04, a[2] - 0.1], 0.03, 'frame');
      tube([0, 0.04, a[2] - 0.25], [0, 0.04, z + 0.3], 0.03, 'frame');
      for (const e of [a[2] - 0.25, z + 0.3]) box([0, 0.02, e], [0.6, 0.04, 0.07], 'frame');
    } // glute-ham bench: knees behind the round pad, ankles between rollers, feet against a plate
    else if (p.kind === 'sidebell') {
      const g = i.grip,
        t = i.thumb,
        at = (x, k) => add(add(g, mul(t, x)), [0, -k, 0]);
      kettle(at);
    } // kettlebell carried beside the leg, its handle runs the way the thumb points
    else if (p.kind === 'calfslide') {
      const q = qaxis([1, 0, 0], rad(p.tilt)),
        u = qrot(q, [0, 1, 0]),
        n = qrot(q, [0, 0, -1]),
        c = add(i.pelvis, mul(n, 0.16 * s)),
        lo = add(c, mul(u, -(c[1] - 0.06) / u[1])),
        hi = add(lo, mul(u, 1.9));
      both(f => {
        tube(f([-0.2, lo[1], lo[2]]), f([-0.2, hi[1], hi[2]]), 0.02);
        tube(f([-0.2, hi[1], hi[2]]), f([-0.2, 0.03, hi[2]]), 0.028, 'frame');
        tube(f([-0.2, 0.05, hi[2]]), f([-0.2, 0.05, add(i.ankle, qrot(i.foot, sk.toe))[2]]), 0.024, 'frame');
      });
    } // as slide, but its foot stands under the balls of the feet, which stay where they are in a calf raise
    else if (p.kind === 'kickback') {
      // standing glute machine: chest pad and two handles on a post in front, a foot plate for the left foot on an arm that turns about a pivot beside the hip
      const o = i.other,
        X = 0.36,
        pv = [X, p.y * s, p.z * s],
        n = qrot(o.foot, [0, -1, 0]),
        sole = add(flipX(o.ankle), add(mul([-n[0], n[1], n[2]], sk.sole + 0.017), mul(unit([0, n[2], -n[1]]), 0.05 * s))),
        end = add(sole, mul([0, n[1], n[2]], 0.03)),
        q = qaxis([1, 0, 0], Math.atan2(-n[2], -n[1]));
      box(sole, [0.13, 0.03, 0.27], 'frame', q);
      tube(end, [X - 0.04, end[1], end[2]], 0.016, 'steel');
      tube(rod([X - 0.04, pv[1], pv[2]], [X - 0.04, end[1], end[2]], 0.79 * s), [X - 0.04, pv[1], pv[2]], 0.022, 'frame');
      tube([X - 0.08, pv[1], pv[2]], [X + 0.04, pv[1], pv[2]], 0.05, 'plate');
      const qt = qaxis([1, 0, 0], rad(p.tilt)),
        at = (u, k) => add([0, i.pelvis[1], i.pelvis[2]], qrot(qt, S([0, u, k]))),
        a = p.from,
        b = p.to,
        off = p.off,
        mid = at(b - 0.1, off + 0.07),
        front = [0, 0.03, mid[2] + 0.02];
      box(at((a + b) / 2, off + 0.035), [0.26, (b - a) * s, 0.07], 'pad', qt);
      tube(at(b - 0.1, off + 0.07), [0, mid[1], mid[2] + 0.02], 0.028, 'frame');
      tube([0, mid[1] + 0.02, mid[2] + 0.02], front, 0.032, 'frame');
      const g = i.grip,
        t = i.thumb,
        w = sub(g, mul(t, 0.07));
      both(f => {
        tube(f(w), f(add(g, mul(t, 0.07))), 0.016);
        tube(f(w), [0, Math.min(w[1], mid[1] - 0.02), mid[2] + 0.02], 0.016, 'frame');
      });
      tube([X, 0.03, pv[2]], [X, pv[1], pv[2]], 0.03, 'frame');
      tube([X, 0.03, pv[2]], [X, 0.03, front[2]], 0.026, 'frame');
      tube([X, 0.03, front[2]], [-0.25, 0.03, front[2]], 0.026, 'frame');
      box([X, 0.02, pv[2]], [0.08, 0.04, 0.5], 'frame');
    } else if (p.kind === 'ghdup') {
      const h = i.hip,
        z = h[2] + p.z * s,
        y = h[1] - p.y * s,
        a = i.ankle,
        e = a[2] + 0.11 * s;
      tube([-0.2, y, z], [0.2, y, z], 0.075, 'pad');
      for (const d of [-1, 1])
        tube([-0.2, a[1] - d * 0.073 * s, a[2] - 0.045], [0.2, a[1] - d * 0.073 * s, a[2] - 0.045], 0.04, 'pad');
      box([0, a[1], e], [0.44, 0.34, 0.03], 'frame');
      tube([0, y - 0.07, z], [0, 0.04, z], 0.03, 'frame');
      tube([0, a[1] - 0.13, e], [0, 0.04, e], 0.03, 'frame');
      tube([0, 0.04, e + 0.15], [0, 0.04, z - 0.3], 0.03, 'frame');
      for (const g of [e + 0.15, z - 0.3]) box([0, 0.02, g], [0.6, 0.04, 0.07], 'frame');
    } // the same bench face up: sitting on the round pad, soles on the plate, ankles between the rollers
    else if (p.kind === 'rackbells')
      (p.one ? f => f(v => v, -1) : both)(f => {
        const out = unit(mul(qrot(i.handR, sk.anchors.palm_r.back), 1)),
          fore = unit(sub(i.elbow, i.wrist)),
          d = unit(add(out, mul(fore, p.lean ?? 0.35))),
          a = unit(sub(i.thumb, mul(d, dot(i.thumb, d)))),
          at = (x, k) => f(add(add(i.grip, mul(a, x)), mul(d, k)));
        kettle(at, 0.025);
      }); // two kettlebells held through the handle, the bells on the backs of the forearms
    else if (p.kind === 'swivel') {
      // rotary torso machine: seat, knee pads and foot plate turn together on a post, chest pad and handles stand still on the frame in front
      const o = i.other || i,
        H = flipX(o.hip),
        h = mul(add(i.hip, H), 0.5),
        v = sub(i.hip, H),
        w = Math.atan2(v[2], -v[0]),
        q = qaxis([0, 1, 0], w),
        at = (x, y, z) => add([h[0], y, h[2]], qrot(q, [x, 0, z])),
        K = mul(add(i.knee, flipX(o.knee)), 0.5),
        F = mul(add(i.ankle, flipX(o.ankle)), 0.5),
        kz = Math.hypot(K[0] - h[0], K[2] - h[2]),
        fz = Math.hypot(F[0] - h[0], F[2] - h[2]),
        top = h[1] - (p.drop || 0.1) * s,
        foot = F[1] - (p.sole || 0.085) * s,
        kx = Math.hypot(...sub(i.knee, flipX(o.knee))) / 2 + (p.knees || 0.1) * s;
      box(at(0, top - 0.035, 0.05 * s), [0.36, 0.07, 0.38 * s], 'pad', q);
      for (const d of [-1, 1]) {
        box(at(d * kx, K[1] + 0.01, kz - 0.07 * s), [0.05, 0.13, 0.18], 'pad', q);
        tube(at(d * (kx + 0.03), K[1], kz - 0.07 * s), at(d * (kx + 0.03), top - 0.11, kz - 0.07 * s), 0.016, 'frame');
        tube(at(d * (kx + 0.03), top - 0.11, kz - 0.07 * s), at(0, top - 0.11, 0.1), 0.016, 'frame');
      }
      box(at(0, foot - 0.012, fz + 0.06), [0.42, 0.024, 0.26], 'frame', q);
      tube(at(0, foot - 0.03, fz + 0.04), at(0, foot - 0.03, 0), 0.025, 'frame');
      tube([0, top - 0.07, 0], [0, 0.04, 0], 0.04, 'frame');
      tube([0, 0.0, 0], [0, 0.04, 0], 0.22, 'frame');
      const g = i.grip,
        y = p.pad.y * s,
        z = p.pad.z * s,
        m = p.mast * s;
      box([0, y, z], [0.3, 0.2, 0.06], 'pad');
      tube([0, y, z + 0.03], [0, y, m], 0.03, 'frame');
      tube([0, y, m], [0, 0.04, m], 0.035, 'frame');
      box([0, 0.02, m + 0.08], [0.6, 0.04, 0.26], 'frame');
      box([0, 0.36, m + 0.11], [0.24, 0.5, 0.1], 'plate');
      for (const x of [-0.09, 0.09]) tube([x, 0.04, m + 0.11], [x, y, m + 0.11], 0.01, 'frame');
      tube([-0.12, y, m + 0.11], [0.12, y, m + 0.11], 0.02, 'frame');
      tube([0, y, m], [0, y, m + 0.11], 0.025, 'frame');
      tube([0, 0.03, 0.2], [0, 0.03, m], 0.03, 'frame');
      both(f => {
        const t = i.thumb,
          b = p.hand,
          c = [b.x * s, b.y * s, b.z * s],
          u = [0, 1, 0];
        tube(f(add(c, mul(u, 0.06))), f(add(c, mul(u, -0.06))), 0.015);
        tube(f(add(c, mul(u, -0.06))), f([c[0], c[1] - 0.06, z + 0.09]), 0.013, 'frame');
        tube(f([c[0], c[1] - 0.06, z + 0.09]), [0, c[1] - 0.06, z + 0.09], 0.013, 'frame');
      });
    } else if (p.kind === 'landminearc') {
      const o = mul(vecS(p.pivot), s),
        o2 = i.other || i,
        g = mul(add(i.grip, flipX(o2.grip)), 0.5),
        u = unit(sub(o, g)),
        at = k => add(g, mul(u, k)),
        e = len(sub(o, g));
      tube(at(-0.045), at(0.34), 0.024);
      tube(at(0.3), at(e), 0.014);
      if (p.plate) tube(at(0.24), at(0.29), p.plate, 'plate');
      box([o[0], 0.02, o[2] + 0.03], [0.3, 0.04, 0.3], 'frame');
    } // bar in a floor swivel whose free end both hands carry from side to side
    else if (p.kind === 'dumbbellends') {
      const o = i.other || i,
        a = i.grip,
        b = flipX(o.grip),
        c = mul(add(a, b), 0.5),
        u = unit(sub(b, a)),
        at = k => add(c, mul(u, k));
      tube(at(-0.055), at(0.055), 0.015);
      for (const d of [-1, 1]) {
        tube(at(d * 0.055), at(d * 0.095), p.plate, 'weight');
        tube(at(d * 0.095), at(d * 0.115), p.plate * 0.8, 'weight');
      }
    } // one dumbbell held by both ends
    else if (p.kind === 'sidebench') {
      const o = i.other || i,
        L = flipX(o.ankle),
        a = mul(add(i.ankle, L), 0.5),
        h = i.hip,
        H = flipX(o.hip),
        m = mul(add(h, H), 0.5),
        up = unit(sub(m, a)),
        nn = unit(sub(sub(h, m), mul(up, dot(sub(h, m), up)))),
        q = qaxis([0, 0, 1], Math.atan2(-up[0], up[1])); // 45 degree back extension bench, used sideways: pad under the lower hip, plate under the feet, rollers at the ankles
      const pc = add(add(m, mul(up, (p.up || -0.06) * s)), mul(nn, (p.off || 0.22) * s));
      box(pc, [0.07, 0.26 * s, 0.3 * s], 'pad', q);
      const back = add(pc, mul(nn, 0.05));
      tube(back, [back[0], 0.03, back[2]], 0.03, 'frame');
      const fc = add(a, mul(up, -0.1 * s));
      box(fc, [0.42, 0.03, 0.34], 'frame', q);
      tube([fc[0], fc[1], fc[2]], [fc[0], 0.03, fc[2]], 0.025, 'frame');
      tube([fc[0], 0.04, 0], [back[0] - 0.1, 0.04, 0], 0.028, 'frame');
      box([back[0] - 0.06, 0.02, 0], [0.08, 0.04, 0.5], 'frame');
      box([fc[0], 0.02, 0], [0.08, 0.04, 0.5], 'frame');
      for (const [k, w] of [
        [i.ankle, 1],
        [L, -1],
      ]) {
        const c = add(add(k, mul(up, 0.06 * s)), mul(nn, w * 0.07 * s));
        tube([c[0], c[1], -0.17], [c[0], c[1], 0.17], 0.04, 'pad');
      }
    } else if (p.kind === 'palmplate') {
      const g = i.grip,
        h = (p.thick || 0.04) / 2;
      tube([-h, g[1], g[2] + (p.z || 0) * s], [h, g[1], g[2] + (p.z || 0) * s], p.radius || 0.11, 'weight');
    } // one small weight plate squeezed between both flat palms, its faces to the left and right
    else if (p.kind === 'handband') {
      of = 'held band';
      const g = i.grip,
        t = i.thumb,
        e = k => add(g, mul(t, k));
      tube(e(0.05), flipX(e(0.05)), 0.007, 'band');
      both(f => {
        tube(f(e(-0.05)), f(e(0.05)), 0.009, 'band');
        tube(f(e(-0.05)), f(add(e(-0.075), [0, -0.05, 0])), 0.008, 'band');
      });
    } // band held between both fists, its ends hang out under the little fingers
    else if (p.kind === 'bandline') {
      of = 'held band';
      const g = i.grip,
        t = i.thumb,
        o = mul(vecS(p.from), s),
        u = unit(sub(o, g)),
        k = add(g, mul(u, 0.12));
      of = 'band grip';
      tube(add(g, mul(t, -0.055)), add(g, mul(t, 0.055)), 0.009, 'band');
      of = 'held band';
      for (const d of [-0.055, 0.055]) {
        const e = add(g, mul(t, d)),
          m = add(e, mul(u, 0.06));
        tube(e, m, 0.008, 'band');
        tube(m, k, 0.008, 'band');
      }
      of = 'band';
      tube(k, o, 0.008, 'band');
      tube([o[0], 0.03, o[2]], [o[0], o[1] + 0.5, o[2]], 0.035, 'frame');
      box([o[0], 0.015, o[2]], [0.4, 0.03, 0.4], 'frame');
    } // band from one fist to a post
    else if (p.kind === 'bands') {
      of = 'cables'; // resistance band: a loop in each fist, its strands run to a post, over a bar overhead or under the feet
      const o = mul(vecS(p.from || {}), s),
        r = 0.007,
        line = (a, b, q = r) => tube(a, b, q, 'band');
      (p.one ? f => f(v => v, -1) : both)((f, d) => {
        const g = (d > 0 && i.other) || i,
          h = g.grip,
          t = g.thumb,
          foot = (x, y) => {
            const q = add(g.ankle, qrot(g.foot, S([x, y, 0.045])));
            return [q[0], Math.max(q[1], 0.006), q[2]]; // flat on the floor when somebody stands on it
          },
          e = p.to === 'feet' ? foot(-0.086, -0.012) : add(o, [p.one ? 0 : -0.012, 0, 0]),
          u = unit(sub(e, h)),
          a = add(h, mul(t, -0.05)),
          b = add(h, mul(t, 0.05)),
          c = add(h, mul(u, 0.13));
        line(f(a), f(b), 0.012);
        line(f(a), f(c));
        line(f(b), f(c));
        line(f(c), f(e));
        if (p.to === 'feet') {
          const flat = g.ankle[1] < 0.12 * s ? 0.003 : r, // pressed flat under a standing foot
            way = [e, foot(-0.084, -0.052), foot(-0.074, -0.067), foot(-0.055, -0.071), foot(-0.01, -0.071)];
          way.slice(1).forEach((q, k) => line(f(way[k]), f(q), flat));
          const m = way.at(-1);
          line(f(m), [0, m[1], m[2]], flat);
        } // round the outer edge of the foot, under both arches
      });
      if (p.to === 'post') {
        side = 0;
        tube([0, 0.03, o[2] + 0.035], [0, Math.max(1.9, o[1] + 0.3), o[2] + 0.035], 0.035, 'frame');
        box([0, 0.02, o[2] + 0.035], [0.45, 0.04, 0.45], 'frame');
        tube([0, o[1] - 0.02, o[2] + 0.035], [0, o[1] + 0.02, o[2] + 0.035], 0.044, 'band');
      }
      if (p.to === 'bar') {
        side = 0;
        const h = 0.65;
        tube([-h, o[1] + 0.02, o[2]], [h, o[1] + 0.02, o[2]], 0.015);
        tube([o[0] - 0.03, o[1] + 0.02, o[2]], [o[0] + 0.03, o[1] + 0.02, o[2]], 0.023, 'band');
        both(f => {
          tube(f([-h, 0.03, o[2]]), f([-h, o[1] + 0.08, o[2]]), 0.03, 'frame');
          box(f([-h, 0.02, o[2]]), [0.08, 0.04, 0.6], 'frame');
        });
      }
    } else if (p.kind === 'backband') {
      // a band held in both fists that runs under the armpits and round the upper back
      of = 'cables';
      const line = (a, b, q = 0.007) => tube(a, b, q, 'band'),
        at = (x, y, z) => add([0, i.socket[1], i.socket[2]], qrot(i.chest, S([x, y, z]))),
        ring = [
          at(-0.183, -0.15, 0.05),
          at(-0.18, -0.15, -0.03),
          at(-0.145, -0.15, -0.1),
          at(-0.07, -0.15, -0.122),
          at(0, -0.15, -0.115),
        ];
      both(f => {
        const h = i.grip,
          u = unit(sub(ring[0], h)),
          [a, b, c] = [add(h, mul(i.thumb, -0.05)), add(h, mul(i.thumb, 0.05)), add(h, mul(u, 0.13))];
        line(f(a), f(b), 0.012);
        for (const q of [a, b]) line(f(q), f(c));
        [c, ...ring].slice(1).forEach((q, k) => line(f(k ? ring[k - 1] : c), f(q), 0.009));
      });
    } else if (p.kind === 'skiprope') {
      // skipping rope: turns evenly from behind over the head, under the feet when they are highest
      of = 'cables';
      const h = i.grip,
        t = i.thumb,
        end = add(h, mul(t, 0.1 * s)),
        R = (p.r || 1.08) * s,
        w = 2 * Math.PI * (i.cycle ?? 0.5) + Math.asin(Math.max(-1, Math.min(1, (end[2] - i.ankle[2] - 0.05 * s) / R))), // under the middle of the foot, though the hands are in front of it
        n = 14,
        at = k => {
          const a = (Math.PI / 2) * (k / n),
            q = R * Math.sin(a) ** 0.72,
            x = end[0] * Math.cos(a) ** 0.72 * (1 + 0.25 * Math.sin(2 * a)); // bulges a little beside the hands
          return [x, Math.max(0.006, end[1] - q * Math.cos(w)), end[2] - q * Math.sin(w)];
        };
      both(f => {
        tube(f(add(h, mul(t, -0.05 * s))), f(end), 0.013, 'plate');
        for (let k = 0; k < n; k++) tube(f(at(k)), f(at(k + 1)), 0.004, 'rope');
      });
    } else if (p.kind === 'smithside') {
      of = 'smith';
      const [x, y, z0] = i.grip,
        z = (p.z ?? z0 / s) * s,
        at = k => [x, y, z + k];
      tube(at(-1.08), at(1.08), 0.014);
      for (const d of [-1, 1]) {
        tube(at(d * 0.72), at(d * 0.75), 0.225, 'plate');
        tube(at(d * 0.756), at(d * 0.782), 0.225, 'plate');
        tube(at(d * 0.72), at(d * 1.08), 0.024);
        tube([x, 0.03, z + d * 0.62], [x, 2.2, z + d * 0.62], 0.018);
        box([x - 0.3, 0.02, z + d * 0.62], [0.7, 0.04, 0.08], 'frame');
        tube(at(d * 0.585), at(d * 0.65), 0.04, 'frame');
      }
      tube([x, 2.2, z - 0.62], [x, 2.2, z + 0.62], 0.02, 'frame');
    } // smith machine seen from inside: the body stands side-on, its right hand holds the middle of the bar
    else if (p.kind === 'wristroller') {
      const g = i.grip,
        h = p.half || 0.24,
        r = p.plate || 0.11,
        y = i.pulley[1];
      tube([-h, g[1], g[2]], [h, g[1], g[2]], 0.016);
      tube([-0.03, g[1], g[2]], [0.03, g[1], g[2]], 0.02 + 0.008 * Math.max(0, Math.min(1, (y - 0.12) / 0.7)), 'band');
      i.attach = [0, g[1] - 0.01, g[2] + 0.036];
      tube([-0.02, y, i.pulley[2]], [0.02, y, i.pulley[2]], r, 'plate');
    } // short bar in both fists that winds up a cord with a weight plate on it; the cable's end says how high the plate hangs
    else if (p.kind === 'gobletside') {
      of = 'goblet';
      const [, y, z] = i.grip,
        x = i.pelvis[0],
        at = k => add([x, y, z], mul(qrot(i.hold, [0, 1, 0]), k + (p.over ?? 0.01)));
      tube(at(-0.04), at(0.03), p.plate, 'weight');
      const low = -0.04 - (p.bar ?? 0.16);
      tube(at(low), at(-0.04), 0.016);
      tube(at(low - (p.bar ? 0.05 : 0.07)), at(low), p.plate, 'weight');
    } // the goblet dumbbell, where the body moves to one side
    else if (p.kind === 'toeslide') {
      of = 'sliders';
      const o = i.other,
        b = flipX(add(o.ankle, qrot(o.foot, sk.toe)));
      tube([b[0], 0.001, b[2]], [b[0], 0.013, b[2]], 0.085, 'plate');
    } // a folded towel or sliding disc under the ball of the left foot
    else if (p.kind === 'footstraps')
      (p.left ? f => f(flipX, 1) : both)((f, side) => {
        const o = (side > 0 && i.other) || i,
          k = p.up ?? 0.03,
          c = add(add(o.ankle, mul(unit(sub(o.knee, o.ankle)), (p.back || 0) * s)), qrot(o.foot, S([0, p.dy || 0, p.dz || 0]))),
          top = [(p.x ?? 0.1) * -s, 2.5 * s, p.z * s],
          u = unit(sub(top, c)),
          apex = add(c, mul(u, p.h || 0.24)),
          w = p.w || 0.055,
          low = add(c, mul(u, -(p.under || 0.05) * s));
        const l = add(low, [-w, 0, 0]),
          r = add(low, [w, 0, 0]);
        tube(f(apex), f(top), 0.009, 'band');
        tube(f(add(c, [-w, 0.02, 0])), f(apex), 0.008, 'band');
        tube(f(add(c, [w, 0.02, 0])), f(apex), 0.008, 'band');
        tube(f(add(c, [-w, 0.02, 0])), f(l), 0.008, 'band');
        tube(f(add(c, [w, 0.02, 0])), f(r), 0.008, 'band');
        tube(f(l), f(r), 0.008, 'band');
      }); // straps from overhead, each foot in a low loop: under the heel lying on the back, under the instep with the foot behind
    else if (p.kind === 'ankleband') {
      const g = p.right ? i : i.other || i,
        f = p.right ? v => v : flipX,
        h = g.ankle,
        up = unit(sub(g.knee, h)),
        o = mul(vecS(p.from), s),
        u = unit(sub(o, h));
      of = 'ankle cuff';
      tube(f(add(h, mul(up, 0.045))), f(add(h, mul(up, 0.07))), 0.046, 'band');
      of = 'cables';
      const n = mul(unit(qrot(g.shin, [0, 0, 1])), -1);
      tube(f(add(add(h, mul(up, 0.0575)), mul(p.right ? n : u, p.right ? 0.055 : 0.046))), f(o), 0.008, 'band');
      if (p.post !== false) {
        tube(f([o[0], 0.03, o[2]]), f([o[0], p.high || 1.2, o[2]]), 0.03, 'frame');
        box(f([o[0], 0.015, o[2]]), [0.4, 0.03, 0.4], 'frame');
      }
    } // elastic band from a fixed point to one ankle
    else if (p.kind === 'onekneeband') {
      of = 'kneeband';
      const k = add(i.knee, qrot(i.shin, S([0, -(p.drop || 0.05), -(p.off || 0.072)]))),
        a = [(p.x || 0) * s, p.y * s, p.z * s],
        w = p.w || 0.078,
        F = qrot(i.shin, S([0, 0, 0.09]));
      for (const d of [-1, 1]) {
        const c = add(k, [d * w * s, 0.0, 0]),
          e = add(c, F);
        tube(k, c, 0.012, 'band');
        tube(c, e, 0.012, 'band');
        tube(e, a, 0.012, 'band');
      }
      tube([a[0], 0.03, a[2] + 0.035], [a[0], a[1] + 0.6, a[2] + 0.035], 0.035, 'frame');
      box([a[0], 0.015, a[2] + 0.035], [0.4, 0.03, 0.4], 'frame');
    } // heavy loop behind the right knee, fixed in front
    else if (p.kind === 'footloop') {
      const o = i.other || i,
        z = (p.z ?? 0.075) * s,
        R = add(i.ankle, qrot(i.foot, [0, 0, z])),
        Lf = flipX(add(o.ankle, qrot(o.foot, [0, 0, z]))),
        v = sub(Lf, R),
        a = unit([0, v[1] + 0.06, v[2]]),
        l = len([0, v[1], v[2]]),
        P = [
          [R[0], 0],
          [Lf[0], l],
        ]
          .flatMap(([x, y]) => [-0.052, 0.052].flatMap(d => [-0.047, 0.002].map(h => [x + d * s, y + h * s])))
          .sort((q, r) => q[0] - r[0] || q[1] - r[1]),
        half = Q => {
          const h = [];
          for (const q of Q) {
            while (
              h.length > 1 &&
              (h.at(-1)[0] - h.at(-2)[0]) * (q[1] - h.at(-2)[1]) - (h.at(-1)[1] - h.at(-2)[1]) * (q[0] - h.at(-2)[0]) <= 0
            )
              h.pop();
            h.push(q);
          }
          return h.slice(0, -1);
        },
        H = [...half(P), ...half(P.toReversed())].map(([x, y]) => [x, R[1] + a[1] * y, R[2] + a[2] * y]);
      H.forEach((q, k) => tube(q, H[(k + 1) % H.length], 0.007, 'band'));
    } // small loop band stretched round both feet
    else if (p.kind === 'thighloop') {
      both(f => {
        const u = unit(sub(i.knee, i.hip)),
          c = lerp(i.hip, i.knee, p.at || 0.8),
          n = unit(cross(u, [0, 1, 0])),
          up = unit(cross(n, u)),
          side = mul(n, n[0] < 0 ? 1 : -1),
          r = p.r || 0.072,
          up1 = mul(up, up[1] > 0 ? 1 : -1),
          q = (a, b) => add(c, add(mul(side, a * r * s), mul(up1, b * r * s))),
          P = [q(0, 1), q(0.75, 0.72), q(1.02, 0), q(0.75, -0.72), q(0, -1.02)];
        for (let k = 0; k < 4; k++) tube(f(P[k]), f(P[k + 1]), 0.011, 'band');
        if (f([1, 0, 0])[0] > 0) {
          tube(P[0], flipX(P[0]), 0.011, 'band');
          tube(P[4], flipX(P[4]), 0.011, 'band');
        }
      });
    } // small loop band round both thighs just above the knees
    else if (p.kind === 'footpull') {
      of = 'cables';
      both((f, d) => {
        const o = (d > 0 && i.other) || i,
          e = add(o.ankle, qrot(o.foot, S([-0.062, -0.045, 0.06]))),
          n = add(o.ankle, qrot(o.foot, S([0.05, -0.05, 0.06])));
        tube(f(o.grip), f(e), 0.008, 'band');
        tube(f(e), f(n), 0.008, 'band');
        if (d < 0) {
          const m = i.other || i;
          tube(n, flipX(add(m.ankle, qrot(m.foot, S([0.05, -0.05, 0.06])))), 0.008, 'band');
        }
        tube(f(add(o.grip, mul(o.thumb, -0.05))), f(add(o.grip, mul(o.thumb, 0.05))), 0.012, 'band');
      });
    } // band under both feet, one end in each hand
    else if (p.kind === 'beltsquat') {
      // belt low round the hips, two straps to a cable that runs down between two foot platforms to a pulley under them
      const q = qmul(pose.q[sk.index.get('pelvis')], qaxis([1, 0, 0], rad(p.tilt ?? 15))),
        R = [0.142, 0.143, 0.15, 0.163, 0.177, 0.177, 0.166, 0.14, 0.115, 0.092, 0.08, 0.073, 0.07],
        pt = (k, h = 0, o = 0) => {
          const a = (k * Math.PI) / 12,
            r = (R[Math.abs(k)] + (p.out || 0) + o) * s;
          return add(i.pelvis, qrot(q, [Math.sin(a) * r, ((p.h ?? 0.03) + h) * s, Math.cos(a) * r]));
        },
        hole = [0, 0.1, (p.z || 0) * s],
        front = pt(0, -0.01, -0.004);
      both(f => {
        for (let k = 4; k < 12; k++) for (const h of [-0.018, 0.018]) tube(f(pt(-k, h)), f(pt(-k - 1, h)), 0.012, 'pad');
      });
      of = 'cables';
      both(f => {
        for (let k = 0; k < 4; k++)
          tube(f(k ? pt(-k, -0.01, -0.004) : front), f(pt(-k - 1, k < 3 ? -0.01 : 0, -0.004)), 0.007, 'band');
      });
      tube(front, hole, 0.006, 'cable');
      const y = p.y * s;
      of = 'platform';
      both(f => {
        box(f([-(p.gap || 0.09) - 0.19, y / 2, 0.06 * s]), [0.38, y, 0.62], 'frame');
        box(f([-(p.gap || 0.09) - 0.19, y - 0.01, 0.06 * s]), [0.38, 0.02, 0.62], 'mat');
      });
      of = 'pulley';
      tube([-0.02, 0.06, hole[2]], [0.02, 0.06, hole[2]], 0.04, 'plate');
      tube([-0.085, 0.06, hole[2]], [0.085, 0.06, hole[2]], 0.012, 'frame');
    } else if (p.kind === 'donkey') {
      // calf machine for the bent-over body: pad on the hips, bolted to two arms that turn about a hinge in front, cushion for the forearms
      const o = [0, p.y * s, p.z * s],
        k = p.off || 0.1,
        over = I => {
          const q = qaxis([1, 0, 0], rad(I.pitch));
          return side0(add(I.pelvis, add(qrot(q, [0, 0, -k * s]), qrot(q, [0, (p.along || 0) * s, 0]))));
        },
        a = onArm(o, over),
        a0 = over(start(sk, ex)),
        tip = v => Math.atan2(v[1] - o[1], o[2] - v[2]),
        q = qaxis([1, 0, 0], rad(start(sk, ex).pitch) + (p.turn ? rad(p.turn) : 0) + tip(a) - tip(a0)),
        n = qrot(q, [0, 0, -1]),
        x = p.x || 0.33,
        b = add(a, mul(n, 0.053));
      box(a, [0.36, 0.17, 0.07], 'pad', q);
      of = 'lever';
      tube([-x, b[1], b[2]], [x, b[1], b[2]], 0.022, 'frame');
      both(f => {
        const e = f([-x, b[1], b[2]]),
          h = f([-x, o[1], o[2]]);
        tube(h, e, 0.026, 'frame');
        tube(add(h, f([-0.04, 0, 0])), add(h, f([0.04, 0, 0])), 0.045, 'plate');
        tube(h, f([-x, 0.03, o[2]]), 0.028, 'frame');
      });
      box([0, 0.03, p.z * s], [2 * x, 0.05, 0.06], 'frame');
      of = 'armpad';
      const g = p.pad,
        h = g.y * s,
        z = g.z * s;
      box([0, h - 0.035, z], [0.56, 0.07, g.depth || 0.3], 'pad');
      tube([0, h - 0.07, z], [0, 0.05, z], 0.032, 'frame');
      tube([0, 0.04, z], [0, 0.04, p.z * s - 0.035], 0.03, 'frame');
    } else if (p.kind === 'platecarry') {
      const o = i.other || i,
        a = i.grip,
        b = flipX(o.grip),
        u = unit(sub(b, a)),
        t = i.thumb,
        n = unit(cross(u, sub(t, mul(u, dot(t, u))))),
        h = p.thick || 0.02,
        c = add(mul(add(a, b), 0.5), mul(n, p.off || 0));
      tube(sub(c, mul(n, h)), add(c, mul(n, h)), p.r || len(sub(a, b)) / 2 + (p.rim ?? 0.02), 'weight');
    } // one weight plate held by its rim (rim: how far the edge lies inside the hands; r and off instead: flat hands lie on its face), that goes with both hands wherever they turn
    else if (p.kind === 'backplate') {
      const at = d => add(i.pelvis, qrot(i.chest, S([0, p.y, -p.off - d])));
      tube(at(0), at(0.035), p.r, 'weight');
    } // weight plate lying flat on the upper back in a plank; y up the trunk, off behind the spine
    else if (p.kind === 'turnbar') {
      const a = i.grip,
        b = flipX((i.other || i).grip),
        c = mul(add(a, b), 0.5),
        u = unit(sub(b, a)),
        h = p.half,
        at = k => add(c, mul(u, k)),
        inner = h > 0.8 ? 0.655 : 0.42;
      tube(at(-h), at(h), 0.014);
      for (const d of [-1, 1]) {
        tube(at(d * inner), at(d * (inner + 0.03)), p.plate, 'plate');
        tube(at(d * (inner + 0.036)), at(d * (inner + 0.05)), p.plate * 0.5, 'steel');
      }
    } // barbell on the back of a trunk that turns or bends sideways: it runs through both hands wherever they are
    else if (p.kind === 'topbell') {
      const o = i.other || i,
        g = o.grip,
        t = o.thumb,
        at = k => flipX(add(g, mul(t, k)));
      tube(at(-p.half), at(p.half), 0.014);
      for (const d of [-1, 1])
        for (const [a, b, r] of [
          [0.066, 0.1, 1],
          [0.1, 0.128, 0.8],
        ])
          tube(at(d * a), at(d * b), p.plate * r, 'weight');
    } // one dumbbell in the left hand only
    else if (p.kind === 'footrings')
      both((f, side) => {
        const o = (side > 0 && i.other) || i,
          m = add(o.ankle, qrot(o.foot, S([0, p.y ?? -0.02, p.z ?? 0.07]))),
          top = [m[0], (p.top || 2.5) * s, (p.from || 0) * s],
          u = unit(sub(top, m)),
          r = 0.1,
          c = add(m, mul(u, r - (p.under ?? 0.045))),
          n = [1, 0, 0],
          v = unit(sub(u, mul(n, dot(u, n)))),
          pt = k => add(c, add(mul(v, Math.cos(k) * r), mul(n, Math.sin(k) * r)));
        for (let k = 0; k < 12; k++) tube(f(pt((k * Math.PI) / 6)), f(pt(((k + 1) * Math.PI) / 6)), 0.014, 'frame');
        tube(f(pt(0)), f(top), 0.006, 'band');
      }); // gym rings hanging low with the feet in them: the instep lies on the bottom of the ring
    else if (p.kind === 'incline') {
      const q = qaxis([1, 0, 0], rad(p.tilt)),
        c = [0, p.y * s, p.z * s],
        at = (u, n) => add(c, qrot(q, S([0, u, n]))),
        l = p.length / 2;
      box(at(0, -0.04), [p.width, p.length * s, 0.08], 'pad', q);
      const hi = at(l - 0.14, -0.08),
        lo = at(-l + 0.2, -0.08);
      for (const e of [hi, lo]) {
        tube(e, [0, 0.03, e[2]], 0.028, 'frame');
        box([0, 0.02, e[2]], [0.42, 0.04, 0.07], 'frame');
      }
      tube([0, 0.06, hi[2]], [0, 0.06, lo[2]], 0.022, 'frame');
    } // sloping bench that stands still while the body moves on it; tilt as the lean of a back lying on it, y and z the middle of its surface
    else if (p.kind === 'mat') box([0, -0.004, (p.z ?? 0.02) * s], [p.width || 0.62, 0.008, p.depth || 0.95], 'mat');
  }
  of = 'cable';
  side = 0;
  if (ex.cable?.to === 'hands' && ex.equipment?.includes('resistance band')) {
    // the end of a loop band in both hands, thumbs up: it goes through each fist, and its two strands run back to the anchor one over the other
    const o = i.other ? flipX(i.other.grip) : flipX(i.grip),
      l = i.other ? flipX(i.other.thumb) : flipX(i.thumb),
      near = len(sub(i.pulley, i.grip)) < len(sub(i.pulley, o)),
      [a, b, ta, tb] = near ? [i.grip, o, i.thumb, l] : [o, i.grip, l, i.thumb];
    for (const d of [-1, 1]) {
      const p = add(a, mul(ta, d * 0.056)),
        q = add(b, mul(tb, d * 0.056)),
        k = add(i.pulley, [0, d * 0.03, 0]);
      tube(a, p, 0.008, 'band');
      tube(b, q, 0.008, 'band');
      tube(p, q, 0.008, 'band');
      tube(p, k, 0.008, 'band');
    }
    tube(add(i.pulley, [0, -0.03, 0]), add(i.pulley, [0, 0.03, 0]), 0.009, 'band');
  } else if (ex.cable?.to === 'hands') {
    // band, or the cable of a cable station, on a handle that both fists hold, one over the other. end: it leaves above (1) or below (-1) the fists; without it two straps go round them
    const a = i.grip,
      b = flipX((i.other || i).grip),
      m = mul(add(a, b), 0.5),
      far = len(sub(b, a)),
      u = far > 0.03 ? mul(sub(b, a), 1 / far) : [0, 1, 0],
      half = far / 2 + 0.055,
      e = ex.cable.end || 0,
      wire = ex.equipment?.some(q => /cable/.test(q)),
      r = wire ? 0.005 : 0.008,
      of = wire ? 'cable' : 'band',
      tip = k => add(m, mul(u, k * half));
    if (e) tube(tip(e), i.pulley, r, of);
    else {
      const knot = add(m, mul(unit(sub(i.pulley, m)), 0.2));
      for (const k of [-1, 1]) {
        const o = tip(k),
          c = add(o, mul(sub(knot, m), 0.6));
        tube(o, c, 0.006, of);
        tube(c, knot, 0.006, of);
      }
      tube(knot, i.pulley, r, of);
    }
    tube(tip(-1), tip(1), 0.014, 'rope');
  } else if (ex.cable) {
    if (i.knot) {
      // rope: two strands from the knot through both fists, a stopper at each end
      both(f => {
        const out = mul(i.thumb, ex.arms.ropeSide === 'thumb' ? -1 : 1),
          inn = add(i.grip, mul(out, -0.045)),
          end = add(i.grip, mul(out, 0.07));
        tube(f(i.knot), f(inn), 0.012, 'rope');
        tube(f(inn), f(end), 0.012, 'rope');
        tube(f(end), f(add(end, mul(out, 0.036))), 0.024, 'plate');
      });
      const u = unit(sub(i.pulley, i.knot));
      i.attach = add(i.knot, mul(u, 0.05));
      tube(sub(i.knot, mul(u, 0.012)), i.attach, 0.013, 'steel');
    }
    tube(i.attach, i.pulley, 0.0035, 'cable');
    const used = len(sub(i.attach, i.pulley));
    i.cableOut = used;
    if (i.stackAt && !ex.cable.probe) {
      const [x, z] = i.stackAt,
        y = 0.165 + Math.max(0, used - shortest(sk, ex));
      tube([x, 0.04, z], [x, Math.max(1.85, i.pulley[1]), z], 0.006, 'steel');
      for (let k = 0; k < 6; k++) {
        box([x, y + k * 0.042 + 0.02, z], [0.17, 0.038, 0.1], 'plate');
        out.at(-1).stack = true; // moves, but nobody has to see it up close: tools/frames.mjs leaves it out there
      }
    }
  }
  return out;
}
