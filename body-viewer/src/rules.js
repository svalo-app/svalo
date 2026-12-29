// What joints leave each other, from the body file (`jointRules`, human-muscle-rig 1.2 on): how far an arm turns at each height, the shoulder blade under a raised arm, turning a bent back.
// The rules and their numbers: human-muscle-rig. Read from the pose as it is, so also for movements that come from elsewhere.
import { dot, cross, unit, deg, clamp, qmul, qinv, qrot, qlog, qaxis, Q0 } from './math.js';
const line = (at, v, x) => {
  if (x <= at[0]) return v[0];
  for (let i = 1; i < at.length; i++)
    if (x <= at[i]) return v[i - 1] + ((v[i] - v[i - 1]) * (x - at[i - 1])) / (at[i] - at[i - 1]);
  return v.at(-1);
};
const table = (e, sum, kind) => {
  const v = e[kind] ?? e.limit;
  if (!e.by.length) return v;
  if (e.by.length === 1) return line(e.at[0], v, sum(e.by[0]));
  return line(
    e.at[0],
    v.map(row => line(e.at[1], row, sum(e.by[1]))),
    sum(e.by[0]),
  );
};
/** The turns about a joint's own axes, in their order, that give q together; degrees. */
export function apart(q, axes) {
  const n = axes.length,
    ax = axes.map(unit),
    v = ax.map(() => 0);
  for (let step = 0; step < 12; step++) {
    let c = Q0;
    const J = ax.map((a, k) => {
        const d = qrot(c, a);
        c = qmul(c, qaxis(a, v[k]));
        return d;
      }),
      l = qlog(qmul(q, qinv(c)));
    if (Math.hypot(...l) < 1e-7) break; // what is still missing, and which way each axis turns now
    const M = J.map((a, i) => [...J.map((b, k) => dot(a, b) + (i === k ? 1e-9 : 0)), dot(a, l)]);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        if (j !== i) {
          const f = M[j][i] / M[i][i];
          for (let k = i; k <= n; k++) M[j][k] -= f * M[i][k];
        }
    M.forEach((r, i) => {
      v[i] += clamp(r[n] / r[i], -0.6, 0.6);
    });
  }
  return v.map(deg);
}
/** Angles of the joints by name, `joint.rotation`, and where each arm points. */
export function named(sk, pose) {
  const A = {};
  for (const [i, j] of sk.joints.entries()) {
    const e = Object.entries(j.dof || {});
    if (!e.length || j.parent < 0) continue;
    if (!/^(upper_arm|girdle|acromion)/.test(j.name))
      apart(
        pose.q[i],
        e.map(([, a]) => a),
      ).forEach((v, k) => {
        A[`${j.name}.${e[k][0]}`] = v;
      });
  }
  for (const s of ['r', 'l']) {
    // the arm against the chest, before the blade moves under it
    const at = n => sk.index.get(`${n}_${s}`),
      blade = ['girdle', 'shoulder', 'acromion', 'scapula']
        .filter(n => at(n) !== undefined)
        .reduce((q, n) => qmul(q, pose.q[at(n)]), Q0),
      arm = qmul(blade, pose.q[at('upper_arm')]),
      m = s === 'l' ? -1 : 1,
      flip = v => [v[0] * m, v[1], v[2]],
      { bone, fore } = sk.rules.arms['upper_arm_' + s],
      u = flip(qrot(arm, bone)),
      f = flip(qrot(arm, fore));
    const plain = Math.hypot(u[0], u[2]) < 1e-6,
      h = plain ? [0, 0, 1] : unit([u[2], 0, -u[0]]),
      g = x => {
        const r = sk.drivers.shoulder_rhythm;
        return clamp((x - r.from) * r.share, 0, r.limit);
      };
    A[`upper_arm_${s}.lift`] = deg(Math.acos(clamp(-u[1], -1, 1)));
    A[`upper_arm_${s}.plane`] = plain ? 0 : deg(Math.atan2(u[2], -u[0]));
    A[`upper_arm_${s}.turn`] = deg(Math.atan2(dot(f, cross(u, h)), dot(f, h)));
    A[`upper_arm_${s}.rhythm`] = g(A[`upper_arm_${s}.lift`]) - 2 * g(deg(Math.asin(clamp(-u[2], 0, 1))));
  }
  return A;
}
/** What a pose breaks: [{ rule, of, by: degrees, side }], worst first. kind: 'limit', as far as a very supple person goes, or 'easy'. */
export function broken(sk, pose, kind = 'limit') {
  const A = named(sk, pose),
    sum = o => Object.entries(o).reduce((n, [k, w]) => n + w * (A[k] ?? 0), 0),
    out = [];
  for (const r of sk.rules.rules) {
    if (r.until && sum(r.parts[0].of) >= (r.until[kind] ?? r.until.limit)) continue;
    let oval = 0,
      by = 0;
    for (const p of r.parts) {
      let v = sum(p.of);
      const end = s => p[s]?.reduce((n, e) => n + table(e, sum, kind), 0),
        lo = end('min'),
        hi = end('max');
      if (r.period || p.period) {
        const mid = ((lo ?? hi) + (hi ?? lo)) / 2,
          P = r.period || p.period;
        v -= P * Math.round((v - mid) / P);
      }
      const over = Math.max(lo === undefined ? 0 : lo - v, hi === undefined ? 0 : v - hi, 0);
      if (r.parts.length === 1) by = over;
      else {
        oval += (v / ((v < 0 ? lo : hi) || 1e-9)) ** 2;
        by = Math.max(by, Math.abs(v));
      }
    }
    if (r.parts.length > 1) by = oval > 1 ? by * (1 - 1 / Math.sqrt(oval)) : 0;
    if (by > 0.05) out.push({ rule: r.name, of: Object.keys(r.parts[0].of).join('+'), by });
  }
  return out.sort((a, b) => b.by - a.by);
}
