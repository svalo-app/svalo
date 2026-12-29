// A finer surface for looking closely, made on the spot from the one that is already there: every triangle becomes four, and the new points are lifted onto the curve that the directions at both ends ask for. Outlines get round and fibres run in curves. Nothing has to be downloaded.
// Points are 20 bytes as in tools/pack-model.mjs; 32 with the fibres (see setModel in renderer.js): four int16 (slope of the place across the fibres, thickness), two int16 (place across and along).
const SLICE = 6; // milliseconds of work between two pictures
const unpack = (a, b, o, out) => {
  let x = a / 127,
    y = b / 127;
  const z = 1 - Math.abs(x) - Math.abs(y);
  if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
  const l = Math.hypot(x, y, z) || 1;
  out[o] = x / l;
  out[o + 1] = y / l;
  out[o + 2] = z / l;
};
const byte = x => Math.max(-127, Math.min(127, Math.round(x * 127))),
  short = x => Math.max(-32767, Math.min(32767, Math.round(x)));

/** Numbers kept under pairs of numbers. Unlike a Map it never stops to grow, which took long enough to see. most: how many there can be. find(a, b, value) gives what is kept there, or keeps value and gives -1. */
const table = most => {
  let size = 1024;
  while (size < most * 1.6) size *= 2;
  const A = new Int32Array(size),
    B = new Int32Array(size),
    V = new Int32Array(size).fill(-1);
  return (a, b, value) => {
    let i = Math.imul(Math.imul(a, 0x9e3779b1) ^ b, 0x85ebca6b);
    i = (i ^ (i >>> 15)) & (size - 1);
    while (V[i] >= 0) {
      if (A[i] === a && B[i] === b) return V[i];
      i = (i + 1) & (size - 1);
    }
    A[i] = a;
    B[i] = b;
    V[i] = value;
    return -1;
  };
};
/** The work in steps; each call of next() does a little. points: Uint32Array, stride: bytes a point, corners: triangles to keep, scale: metres per unit. Returns { points, corners, cellOf(corner number) }. */
export const finer = function* (points, stride, corners, scale) {
  const S = stride / 4,
    n = points.length / S,
    rich = stride > 20,
    view = new DataView(points.buffer, points.byteOffset, points.byteLength),
    T = corners.length / 3,
    N = new Float32Array(n * 3),
    of = new Int32Array(n).fill(-1),
    at = table(n),
    sum = new Float32Array(n * 3),
    odd = new Uint8Array(n);
  // points that share a place must move alike, or the surface would tear; where the directions there disagree is an edge, which stays straight
  for (let i = 0; i < n; i++) {
    const o = i * stride;
    unpack(view.getInt8(o + 8), view.getInt8(o + 9), 3 * i, N);
    const k = at(view.getInt32(o, true), view.getInt16(o + 4, true), i);
    of[i] = k < 0 ? i : k;
    for (let a = 0; a < 3; a++) sum[3 * of[i] + a] += N[3 * i + a];
    if (i % 2048 === 0) yield;
  }
  for (let k = 0; k < n; k++) {
    if (k % 4096 === 0) yield;
    if (of[k] !== k) continue;
    const l = Math.hypot(sum[3 * k], sum[3 * k + 1], sum[3 * k + 2]) || 1;
    for (let a = 0; a < 3; a++) sum[3 * k + a] /= l;
  }
  for (let i = 0; i < n; i++) {
    if (i % 4096 === 0) yield;
    const k = of[i];
    if (N[3 * i] * sum[3 * k] + N[3 * i + 1] * sum[3 * k + 1] + N[3 * i + 2] * sum[3 * k + 2] < 0.8) odd[k] = 1;
  }
  yield;
  let used = n;
  const out = new Uint32Array((n + T * 3) * S),
    w = new DataView(out.buffer);
  yield;
  out.set(points);
  yield;
  const I = new Uint32Array(corners.length * 4),
    mid = table(T * 2),
    J = new Uint8Array(8),
    W = new Float64Array(8);
  const half = (a, b) => {
    if (a > b) [a, b] = [b, a];
    const old = mid(a, b, used);
    if (old >= 0) return old;
    const m = used++;
    let p = of[a],
      q = of[b],
      A = a * stride,
      B = b * stride;
    const o = m * stride;
    if (p > q) {
      [p, q] = [q, p];
      [A, B] = [B, A];
      [a, b] = [b, a];
    } // the same order for every pair of points at these two places
    const ex = view.getInt16(B, true) - view.getInt16(A, true),
      ey = view.getInt16(B + 2, true) - view.getInt16(A + 2, true),
      ez = view.getInt16(B + 4, true) - view.getInt16(A + 4, true),
      u = odd[p] ? 0 : ex * sum[3 * p] + ey * sum[3 * p + 1] + ez * sum[3 * p + 2],
      v = odd[q] ? 0 : ex * sum[3 * q] + ey * sum[3 * q + 1] + ez * sum[3 * q + 2],
      most = Math.hypot(ex, ey, ez) * 0.12;
    let d = [0, 1, 2].map(k => (v * sum[3 * q + k] - u * sum[3 * p + k]) / 8);
    const l = Math.hypot(...d);
    if (l > most) d = d.map(x => (x * most) / l);
    for (let k = 0; k < 3; k++)
      w.setInt16(o + 2 * k, short((view.getInt16(A + 2 * k, true) + view.getInt16(B + 2 * k, true)) / 2 + d[k]), true);
    w.setUint16(o + 6, view.getUint16(A + 6, true), true);
    let x = N[3 * a] + N[3 * b],
      y = N[3 * a + 1] + N[3 * b + 1],
      z = N[3 * a + 2] + N[3 * b + 2];
    const r = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
    x /= r;
    y /= r;
    z /= r;
    if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
    w.setInt8(o + 8, byte(x));
    w.setInt8(o + 9, byte(y));
    for (const k of [10, 11]) w.setUint8(o + k, (view.getUint8(A + k) + view.getUint8(B + k) + 1) >> 1);
    let c = 0;
    for (const O of [A, B])
      for (let k = 0; k < 4; k++) {
        const g = view.getUint8(O + 16 + k);
        if (!g) continue;
        const j = view.getUint8(O + 12 + k);
        let e = 0;
        while (e < c && J[e] !== j) e++;
        if (e === c) {
          J[c] = j;
          W[c++] = 0;
        }
        W[e] += g;
      } // the four joints that hold it most
    for (let e = 1; e < c; e++)
      for (let f = e; f > 0 && (W[f] > W[f - 1] || (W[f] === W[f - 1] && J[f] < J[f - 1])); f--) {
        const g = W[f],
          j = J[f];
        W[f] = W[f - 1];
        J[f] = J[f - 1];
        W[f - 1] = g;
        J[f - 1] = j;
      }
    c = Math.min(4, c);
    let all = 0,
      left = 255;
    for (let e = 0; e < c; e++) all += W[e];
    for (let e = 3; e >= 0; e--) {
      const g = e >= c ? 0 : e ? Math.round((W[e] / all) * 255) : left;
      left -= g;
      w.setUint8(o + 12 + e, e < c ? J[e] : 0);
      w.setUint8(o + 16 + e, g);
    }
    if (rich) {
      for (let k = 20; k < 28; k += 2)
        w.setInt16(o + k, short((view.getInt16(A + k, true) + view.getInt16(B + k, true)) / 2), true);
      const g = O =>
          ((view.getInt16(O + 20, true) * ex + view.getInt16(O + 22, true) * ey + view.getInt16(O + 24, true) * ez) * scale * 4) /
          32767 /
          0.00002,
        s = view.getInt16(A + 28, true),
        t = view.getInt16(B + 28, true),
        top = Math.abs(t - s) * 0.25 + 4; // the place across follows a curve too
      w.setInt16(o + 28, short((s + t) / 2 + Math.max(-top, Math.min(top, (g(A) - g(B)) / 8))), true);
      w.setInt16(o + 30, short((view.getInt16(A + 30, true) + view.getInt16(B + 30, true)) / 2), true);
    }
    return m;
  };
  for (let t = 0; t < T; t++) {
    const a = corners[3 * t],
      b = corners[3 * t + 1],
      c = corners[3 * t + 2],
      x = half(b, c),
      y = half(c, a),
      z = half(a, b);
    I.set([a, z, y, z, b, x, y, x, c, x, y, z], t * 12);
    if (t % 256 === 0) yield;
  }
  return { points: out.subarray(0, used * S), corners: I };
};
/** Does the work of one or more of these between pictures, a few milliseconds at a time. Calls done(result) unless it was stopped; returns the function that stops it. */
export function between(work, done) {
  let on = true;
  const go = () => {
    if (!on) return;
    const end = performance.now() + SLICE;
    let s;
    do s = work.next();
    while (!s.done && performance.now() < end);
    if (s.done) done(s.value);
    else setTimeout(go, 4);
  };
  setTimeout(go, 0);
  return () => {
    on = false;
    work.return?.();
  };
}
