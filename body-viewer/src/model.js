// Reads the packed body (see tools/pack-model.mjs).
/** fibres: assets/fibres-<body>.bin, optional; without it the muscles are drawn smooth. */
export function readModel(buffer, fibres) {
  const d = new DataView(buffer),
    n = d.getUint32(4, true),
    h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, n))),
    base = 8 + n;
  h.parts.forEach(p => {
    p.vbuf = new Uint8Array(buffer, base + p.v[0], p.v[1]);
    p.ibuf = new (p.vertices > 65535 ? Uint32Array : Uint16Array)(buffer.slice(base + p.i[0], base + p.i[0] + p.i[1]));
  });
  if (fibres) unpack(h, fibres);
  return h;
}
// Fibre directions alone, or all that tools/surface.mjs prepares: also what can be seen, and each point's place across and along the fibres.
function unpack(h, buffer) {
  const d = new DataView(buffer);
  if (d.getUint32(0, true) !== 0x464d5947) {
    h.fibres = new Int8Array(buffer);
    return;
  }
  const n = d.getUint32(4, true),
    t = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, n))),
    at = ([o, l], T) => new T(buffer, 8 + n + o, l / T.BYTES_PER_ELEMENT);
  h.fibres = at(t.fibres, Int8Array);
  if (t.strands) h.strands = at(t.strands, Int16Array);
  h.parts.forEach((p, i) => {
    p.seen = at(t.visible[i], Uint8Array);
  });
}
// Cells that some looks leave out. The iliotibial tract is a tendon sheet that would hide the outer thigh muscle and its colour.
// The ends of the rib cartilage would stick out below the breastbone like small fangs.
export const KIND = {
  costal_cartilage_r: 9,
  costal_cartilage_l: 9,
  skull: 1,
  mandible: 1,
  head: 2,
  iliotibial_tract_r: 3,
  iliotibial_tract_l: 3,
  vastus_lateralis_r: 4,
  vastus_lateralis_l: 4,
  gluteus_medius_r: 4,
  gluteus_medius_l: 4,
  hand_r: 5,
  hand_l: 5,
  foot_r: 5,
  foot_l: 5,
  thoracolumbar_fascia_r: 10,
  thoracolumbar_fascia_l: 10,
};
/** What lies in the dark, under other muscles, is drawn a little further away than it is, and bones always, so that in a bent body they don't come through what covers them. In metres; shade is the point's own light, 0 to 1. Not the skin of hands and feet, or a bar would show through fingers. The shader does the same in the Muscles look, see BODY_VS. */
export const SINK = { deep: 0.01, bone: 0.01, from: 0.3, to: 0.8 };
export const BONE = 12; // their kind, where KIND names no other
export const sunk = (shade, kind) => {
  if (kind === KIND.hand_r) return 0;
  const x = Math.min(1, Math.max(0, (shade - SINK.from) / (SINK.to - SINK.from)));
  return (kind === BONE ? SINK.bone : 0) + SINK.deep * (1 - x * x * (3 - 2 * x));
};
/** Two quaternions a joint, turn and shift (8 numbers), that carry a resting point to where the pose puts it. Blended like this, a bent elbow or knee keeps its thickness; blended matrices pinch it. */
export function joints(model, { R, P }, out = new Float32Array((model.joints.length + (model.mixes?.length || 0)) * 8)) {
  model.joints.forEach((j, i) => {
    const [x, y, z, w] = R[i],
      o = j.pos,
      k = i * 8,
      u = y * o[2] - z * o[1],
      v = z * o[0] - x * o[2],
      t = x * o[1] - y * o[0]; // the shift is where the joint ends up, less where turning alone would put it
    const a = (P[i][0] - o[0]) / 2 - (w * u + y * t - z * v),
      b = (P[i][1] - o[1]) / 2 - (w * v + z * u - x * t),
      c = (P[i][2] - o[2]) / 2 - (w * t + x * v - y * u);
    out.set([x, y, z, w, a * w + b * z - c * y, b * w + c * x - a * z, c * w + a * y - b * x, -a * x - b * y - c * z], k);
  });
  model.mixes?.forEach((list, i) => {
    // joints that are mixed from others beforehand: where more than four pull at a point (tools/even.mjs)
    const k = (model.joints.length + i) * 8,
      f = list[0][0] * 8;
    for (let a = 0; a < 8; a++) out[k + a] = 0;
    for (const [j, s] of list) {
      const o = j * 8,
        w = out[o] * out[f] + out[o + 1] * out[f + 1] + out[o + 2] * out[f + 2] + out[o + 3] * out[f + 3] < 0 ? -s : s;
      for (let a = 0; a < 8; a++) out[k + a] += w * out[o + a];
    }
  });
  return out;
}
const B = new Float64Array(8);
/** What the graphics card does with a point (see SKIN in shaders.js): blends its up to four joints into m, three rows of four. v, o: the packed points and where this one starts; J: from joints(). */
export function blend(J, v, o, m) {
  B.fill(0);
  const f = v.getUint8(o + 12) * 8;
  for (let k = 0; k < 4; k++) {
    let w = v.getUint8(o + 16 + k) / 255;
    if (!w) continue;
    const j = v.getUint8(o + 12 + k) * 8;
    if (J[j] * J[f] + J[j + 1] * J[f + 1] + J[j + 2] * J[f + 2] + J[j + 3] * J[f + 3] < 0) w = -w;
    for (let a = 0; a < 8; a++) B[a] += w * J[j + a];
  }
  const [x, y, z, w, a, b, c, d] = B,
    l = 2 / (x * x + y * y + z * z + w * w);
  m[0] = 1 - l * (y * y + z * z);
  m[1] = l * (x * y - z * w);
  m[2] = l * (x * z + y * w);
  m[3] = l * (w * a - d * x + y * c - z * b);
  m[4] = l * (x * y + z * w);
  m[5] = 1 - l * (x * x + z * z);
  m[6] = l * (y * z - x * w);
  m[7] = l * (w * b - d * y + z * a - x * c);
  m[8] = l * (x * z - y * w);
  m[9] = l * (y * z + x * w);
  m[10] = 1 - l * (x * x + y * y);
  m[11] = l * (w * c - d * z + x * b - y * a);
  return m;
}
/** Skinned vertex positions and normals on the CPU. every: take each n-th vertex, or a list of vertex numbers. */
export function skin(model, part, pose, world, every = 1) {
  const n = part.vertices,
    v = new DataView(part.vbuf.buffer, part.vbuf.byteOffset, part.vbuf.byteLength),
    out = [],
    J = joints(model, world),
    m = new Float64Array(12);
  const ids = Array.isArray(every) ? every : Array.from({ length: Math.ceil(n / every) }, (_, i) => i * every);
  for (const i of ids) {
    const o = i * 20,
      x = v.getInt16(o, true) * model.scale,
      y = v.getInt16(o + 2, true) * model.scale,
      z = v.getInt16(o + 4, true) * model.scale;
    let top = 0,
      tw = 0;
    for (let k = 0; k < 4; k++) {
      const w = v.getUint8(o + 16 + k);
      if (w > tw) {
        tw = w;
        top = v.getUint8(o + 12 + k);
      }
    }
    blend(J, v, o, m);
    let a = v.getInt8(o + 8) / 127,
      b = v.getInt8(o + 9) / 127;
    const c = 1 - Math.abs(a) - Math.abs(b);
    if (c < 0) [a, b] = [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)];
    const l = Math.hypot(a, b, c),
      row = [0, 4, 8];
    out.push({
      p: row.map(k => m[k] * x + m[k + 1] * y + m[k + 2] * z + m[k + 3]),
      n: row.map(k => (m[k] * a + m[k + 1] * b + m[k + 2] * c) / l),
      joint: model.joints[top < model.joints.length ? top : model.mixes[top - model.joints.length][0][0]].name,
      cell: v.getUint16(o + 6, true),
    });
  }
  return out;
}
/** For every point of the muscles: which way its place across the fibres grows and how fast (a quarter of it, so that 4 is the most), and how thick the muscle is there; four int16. A line along the fibres stands at right angles to that. */
export function slopes(model, part) {
  const n = part.vertices,
    v = new DataView(part.vbuf.buffer, part.vbuf.byteOffset, part.vbuf.byteLength),
    I = part.ibuf,
    at = new Map(),
    of = new Int32Array(n),
    P = new Float32Array(n * 3),
    G = new Float64Array(n * 3),
    W = new Float64Array(n),
    out = new Int16Array(n * 4),
    owner = new Map(model.structures.map(s => [s.cell, s.cell]));
  for (const q of model.patches) owner.set(q.cell, model.structures.find(s => s.id === q.covering)?.cell ?? q.cell);
  for (let i = 0; i < n; i++) {
    const o = i * 20,
      x = v.getInt16(o, true),
      y = v.getInt16(o + 2, true),
      z = v.getInt16(o + 4, true),
      key = `${x},${y},${z},${owner.get(v.getUint16(o + 6, true))}`;
    let k = at.get(key);
    if (k === undefined) at.set(key, (k = i));
    of[i] = k;
    P[3 * i] = x * model.scale;
    P[3 * i + 1] = y * model.scale;
    P[3 * i + 2] = z * model.scale;
  }
  for (let t = 0; t < I.length; t += 3) {
    // the slope over each triangle, added up at its corners by size
    const a = I[t],
      b = I[t + 1],
      c = I[t + 2],
      e = [0, 1, 2].map(k => P[3 * b + k] - P[3 * a + k]),
      f = [0, 1, 2].map(k => P[3 * c + k] - P[3 * a + k]),
      u = (model.strands[2 * b] - model.strands[2 * a]) * 0.00002,
      w = (model.strands[2 * c] - model.strands[2 * a]) * 0.00002,
      ee = e[0] * e[0] + e[1] * e[1] + e[2] * e[2],
      ff = f[0] * f[0] + f[1] * f[1] + f[2] * f[2],
      ef = e[0] * f[0] + e[1] * f[1] + e[2] * f[2],
      d = ee * ff - ef * ef;
    if (d < 1e-16) continue;
    const p = (u * ff - w * ef) / d,
      q = (w * ee - u * ef) / d,
      A = Math.sqrt(d);
    for (const i of [of[a], of[b], of[c]]) {
      W[i] += A;
      for (let k = 0; k < 3; k++) G[3 * i + k] += A * (p * e[k] + q * f[k]);
    }
  }
  for (let i = 0; i < n; i++) {
    const k = of[i],
      g = [0, 1, 2].map(a => G[3 * k + a] / (W[k] || 1)),
      l = Math.hypot(...g),
      s = Math.min(1, 3.9 / (l || 1));
    for (let a = 0; a < 3; a++) out[4 * i + a] = Math.round((g[a] * s * 32767) / 4);
    if (l < 0.05) out[4 * i] = 420;
    out[4 * i + 3] = Math.max(1, model.fibres[4 * i + 3]) * 258;
  }
  return out;
}
