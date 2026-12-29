// Small vector and quaternion helpers. Vectors are [x, y, z], quaternions [x, y, z, w]. No dependencies.
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const unit = a => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const mix = (a, b, t) => a + (b - a) * t;
export const lerp = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const rad = d => (d * Math.PI) / 180;
export const deg = r => (r * 180) / Math.PI;
export const flat = (a, n) => sub(a, mul(n, dot(a, n))); // part of a square to the unit vector n
export const angle = (a, b) => Math.acos(clamp(dot(unit(a), unit(b)), -1, 1));

export const Q0 = [0, 0, 0, 1];
export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qinv = q => [-q[0], -q[1], -q[2], q[3]];
export const qaxis = (axis, a) => {
  const s = Math.sin(a / 2),
    u = unit(axis);
  return [u[0] * s, u[1] * s, u[2] * s, Math.cos(a / 2)];
};
export const qrot = (q, v) => {
  const t = mul(cross(q, v), 2);
  return add(add(v, mul(t, q[3])), cross(q, t));
};
export const qnorm = q => {
  const l = Math.hypot(...q);
  return q.map(x => x / l);
};
export const qpart = (q, s) => {
  if (q[3] < 0) q = q.map(x => -x);
  const a = Math.acos(clamp(q[3], -1, 1)),
    n = Math.sin(a);
  if (n < 1e-7) return Q0;
  const k = Math.sin(a * s) / n;
  return [q[0] * k, q[1] * k, q[2] * k, Math.cos(a * s)];
};
export const qlog = q => {
  if (q[3] < 0) q = q.map(x => -x);
  const s = Math.hypot(q[0], q[1], q[2]);
  return s < 1e-9 ? [0, 0, 0] : mul(q, (2 * Math.atan2(s, q[3])) / s);
};
export const qtwist = (q, axis) => {
  const a = unit(axis),
    d = dot(q, a),
    l = Math.hypot(d, q[3]);
  return l < 1e-9 ? 0 : 2 * Math.atan2(d / l, q[3] / l);
}; // turn about axis, radians
export const wrap = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const qmat = (x, y, z) => {
  // columns to quaternion
  const [m00, m10, m20] = x,
    [m01, m11, m21] = y,
    [m02, m12, m22] = z,
    t = m00 + m11 + m22;
  let s;
  if (t > 0) {
    s = Math.sqrt(t + 1) * 2;
    return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  }
  if (m00 > m11 && m00 > m22) {
    s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    return [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    return [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  }
  s = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
};
// rotation that carries direction a onto a2 and, as far as that allows, b onto b2
export const qmap = (a, b, a2, b2) => {
  const f = (u, v) => {
    const x = unit(u),
      y = unit(flat(v, x));
    return qmat(x, y, cross(x, y));
  };
  return qnorm(qmul(f(a2, b2), qinv(f(a, b))));
};
/** Where f crosses zero between a and b (false position, Illinois variant; far fewer steps than halving). Without a crossing: the end nearer to one. */
export const root = (f, a, b, n = 40) => {
  let fa = f(a),
    fb = f(b),
    side = 0;
  if (fa > 0 === fb > 0) return Math.abs(fa) < Math.abs(fb) ? a : b;
  for (let i = 0; i < n; i++) {
    const m = (a * fb - b * fa) / (fb - fa),
      fm = f(m);
    if (Math.abs(fm) < 1e-9 || Math.abs(b - a) < 1e-10) return m;
    if (fm > 0 === fb > 0) {
      b = m;
      fb = fm;
      if (side === 1) fa /= 2;
      side = 1;
    } else {
      a = m;
      fa = fm;
      if (side === -1) fb /= 2;
      side = -1;
    }
  }
  return Math.abs(fa) < Math.abs(fb) ? a : b;
};
