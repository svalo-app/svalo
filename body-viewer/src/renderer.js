// WebGL2 drawing of the body and the equipment. Knows nothing about exercises. The programs are in shaders.js.
// A frame draws only the triangles that can ever show (tools/surface.mjs) and works the overhead shadow out again only when the pose changes.
import { add, sub, mul, cross, dot, len, unit, rad, qrot } from './math.js';
import { REST, hex } from './colors.js';
import { KIND, BONE, joints, slopes } from './model.js';
import * as G from './shaders.js';
import { finer, between } from './finer.js';
import { HIDDEN, Hidden } from './hidden.js';
// Equipment: red, green, blue, shine 0 to 9, how solid it is when see-through (under 1)
export const MATERIAL = {
  steel: [0.74, 0.77, 0.81, 9, 0.55],
  plate: [0.3, 0.34, 0.41, 3, 0.16],
  weight: [0.42, 0.48, 0.58, 4, 0.4],
  pad: [0.24, 0.26, 0.32, 2, 0.2],
  foam: [0.2, 0.22, 0.27, 0, 0.75],
  frame: [0.36, 0.4, 0.47, 4, 0.24],
  rope: [0.8, 0.74, 0.6, 0, 0.85],
  band: [0.82, 0.36, 0.32, 1, 0.8],
  cable: [0.66, 0.7, 0.77, 4, 0.8],
  mat: [0.16, 0.19, 0.24, 0, 0.35],
  bell: [0.42, 0.48, 0.58, 4, 0.52],
};
/** Ways to draw the muscles, for comparing. */
export const STYLES = [
  ['5', 'Fibers and tendons'],
  ['4', 'Drawn lines'],
  ['6', 'Comic'],
  ['0', 'Smooth'],
];
/** Outlines of the comic look. On a light page the line is always black. */
export const INKS = [
  ['double', 'Black with a white rim'],
  ['white', 'White'],
  ['black', 'Black only'],
];
const SHARP = 3,
  MOVING = 2; // dots per page pixel at most, for a still picture and while things move
/** Closest view: metres of height in the picture. */
export const CLOSEST = 0.25;
const PIECE = 131072; // numbers sent to the card at a time, half a megabyte
const NEAR = 1.0,
  GET_READY = 1.5; // metres of height in view: closer than NEAR the finer surface is drawn, and it is prepared from GET_READY on
const DENSE = 350; // page pixels in a metre: with fewer the coarse surface looks the same, as in the small picture of an exercise
const STEPS = [1, 0.82, 0.68, 0.56]; // sharpness while things move, if the graphics card cannot keep up
const SHARPER = [1.25, 1.5]; // and if it has much time to spare, on phones with more than MOVING dots: steps -1 and -2
const SPARE = 3.5,
  ENOUGH = 4.1; // ms a picture may take for a sharper step, and from when on it is given up: half of a refresh at 120 Hz, so that nothing gets hot
const sharpness = step => (step < 0 ? SHARPER[-step - 1] : STEPS[step]);
/** Dots per page pixel while things move. */
const dotsAt = (full, step) => Math.min(full, Math.min(full, MOVING) * sharpness(step));

// Equipment as triangles: position, normal, material. The list is written into one growing array, so a moving bar makes no garbage.
let pool = new Float32Array(40000),
  used = 0;
const vert = (p, n, m) => {
  if (used + 10 > pool.length) {
    const q = new Float32Array(pool.length * 2);
    q.set(pool);
    pool = q;
  }
  pool[used++] = p[0];
  pool[used++] = p[1];
  pool[used++] = p[2];
  pool[used++] = n[0];
  pool[used++] = n[1];
  pool[used++] = n[2];
  pool[used++] = m[0];
  pool[used++] = m[1];
  pool[used++] = m[2];
  pool[used++] = m[3];
};
const ring = (p, N) => {
    const u = unit(sub(p.b, p.a)),
      x = unit(cross(u, Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])),
      y = cross(u, x);
    return {
      u,
      dir: Array.from({ length: N + 1 }, (_, k) =>
        add(mul(x, Math.cos((2 * Math.PI * k) / N)), mul(y, Math.sin((2 * Math.PI * k) / N))),
      ),
    };
  },
  sides = r => (r > 0.08 ? 56 : r > 0.02 ? 24 : 12);
const SOLID = new Set(['steel', 'rope', 'band', 'cable']); // thin things are never see-through: they hide little, and glass in front of them must show them
/** A round body with a changing thickness, such as a kettlebell: shape holds [share of the way from a to b, radius]. Its points and the directions they face. */
const turned = (p, u, dir) => {
  const L = Math.hypot(...sub(p.b, p.a)),
    S = p.shape,
    slope = i => {
      const a = S[Math.max(0, i - 1)],
        b = S[Math.min(S.length - 1, i + 1)];
      return (b[1] - a[1]) / ((b[0] - a[0]) * L);
    };
  return {
    at: (i, k) => add(add(p.a, mul(u, S[i][0] * L)), mul(dir[k], S[i][1])),
    out: (i, k) => unit(sub(dir[k], mul(u, slope(i)))),
  };
};
/** Solid things first, then each see-through one with its own range, so that they can be drawn from the far one to the near one. */
function solid(list) {
  used = 0;
  const glass = [],
    order = [...list.filter(p => SOLID.has(p.m)), ...list.filter(p => !SOLID.has(p.m))];
  let firm = 0;
  const tri = (a, b, c, i, j, k, m) => {
    vert(a, i, m);
    vert(b, j, m);
    vert(c, k, m);
  };
  for (const p of order) {
    const [r, g, b, shine, solidity] = MATERIAL[p.m],
      m = [r, g, b, shine + solidity],
      from = used / 10;
    if (p.shape) {
      const N = 48,
        { u, dir } = ring(p, N),
        { at, out } = turned(p, u, dir);
      for (let i = 1; i < p.shape.length; i++)
        for (let k = 0; k < N; k++) {
          tri(at(i - 1, k), at(i - 1, k + 1), at(i, k + 1), out(i - 1, k), out(i - 1, k + 1), out(i, k + 1), m);
          tri(at(i - 1, k), at(i, k + 1), at(i, k), out(i - 1, k), out(i, k + 1), out(i, k), m);
        }
      const e = mul(u, -1),
        last = p.shape.length - 1;
      for (let k = 0; k < N; k++) {
        tri(p.a, at(0, k + 1), at(0, k), e, e, e, m);
        tri(p.b, at(last, k), at(last, k + 1), u, u, u, m);
      }
    } else if (p.kind === 'tube') {
      const N = sides(p.r),
        { u, dir } = ring(p, N),
        e = mul(u, -1),
        A = dir.map(d => add(p.a, mul(d, p.r))),
        B = dir.map(d => add(p.b, mul(d, p.r))),
        out =
          p.r < 0.012
            ? dir.map(d => mul(d, 2 + p.r))
            : dir; /* a long normal tells the shader how thin it is, so that it stays at least a dot wide */
      for (let k = 0; k < N; k++) {
        tri(A[k], A[k + 1], B[k + 1], out[k], out[k + 1], out[k + 1], m);
        tri(A[k], B[k + 1], B[k], out[k], out[k + 1], out[k], m);
        tri(p.a, A[k + 1], A[k], e, e, e, m);
        tri(p.b, B[k], B[k + 1], u, u, u, m);
      }
    } else {
      const h = mul(p.s, 0.5);
      for (let a = 0; a < 3; a++)
        for (const s of [-1, 1]) {
          const n = [0, 0, 0];
          n[a] = s;
          const b = (a + 1) % 3,
            c = (a + 2) % 3,
            P = (i, j) => {
              const q = [0, 0, 0];
              q[a] = s * h[a];
              q[b] = i * h[b];
              q[c] = j * h[c];
              return add(p.c, qrot(p.q, q));
            },
            w = qrot(p.q, n),
            q = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)];
          tri(q[0], q[1], q[2], w, w, w, m);
          tri(q[0], q[2], q[3], w, w, w, m);
        }
    }
    if (SOLID.has(p.m)) firm = used / 10;
    else glass.push({ from, n: used / 10 - from, mid: p.kind === 'tube' ? mul(add(p.a, p.b), 0.5) : p.c });
  }
  return { v: pool.subarray(0, used), firm, glass };
}
// The fine lines on see-through equipment: rims of round parts, edges of boxes. Each lies between two faces; where both face away the line is on the far side and is drawn faintly.
function outline(list) {
  used = 0;
  const C = {
    plate: [0.62, 0.69, 0.8, 0.75],
    pad: [0.52, 0.58, 0.68, 0.55],
    frame: [0.55, 0.61, 0.71, 0.45],
    mat: [0.45, 0.5, 0.58, 0.4],
    bell: [0.8, 0.87, 0.97, 0.9],
    weight: [0.8, 0.87, 0.97, 0.9],
  };
  for (const p of list) {
    const c = C[p.m];
    if (!c) continue;
    const line = (a, b, f, g, h = g) => {
      vert(a, code(f, g), c);
      vert(b, code(f, h), c);
    };
    if (p.shape) {
      const N = 48,
        { u, dir } = ring(p, N),
        { at, out } = turned(p, u, dir),
        S = p.shape,
        wide = S.reduce((b, q, i) => (q[1] > S[b][1] ? i : b), 0),
        last = S.length - 1,
        rings = [0, 2, 4, wide, last - 3, last]; // rings round it, the lowest is its foot, and lines from top to bottom
      for (const i of rings)
        for (let k = 0; k < N; k++) {
          const o = i ? (i === last ? u : null) : mul(u, -1);
          line(at(i, k), at(i, k + 1), o || out(i, k), out(i, k), out(i, k + 1));
        }
      for (let k = 0; k < N; k += 6) for (let i = 1; i <= last; i++) line(at(i - 1, k), at(i, k), out(i, k), out(i, k));
      continue;
    }
    if (p.face) {
      const v = unit(sub(p.b, p.a)),
        n = p.face,
        w = unit(cross(v, n)),
        round = Array.from({ length: 13 }, (_, k) =>
          add(mul(n, Math.cos((k * Math.PI) / 6)), mul(w, Math.sin((k * Math.PI) / 6))),
        );
      for (let k = 0; k < 12; k += 3) line(add(p.a, mul(round[k], p.r)), add(p.b, mul(round[k], p.r)), round[k], round[k]);
      if (len(sub(p.b, p.a)) > 0.02)
        for (const e of [p.a, p.b])
          for (let k = 0; k < 12; k++)
            line(add(e, mul(round[k], p.r)), add(e, mul(round[k + 1], p.r)), round[k], round[k], round[k + 1]);
      continue;
    } // a bent handle: lines along it, rings where the bends begin
    if (p.kind === 'tube') {
      if (p.r < 0.02) continue;
      const N = sides(p.r),
        { u, dir } = ring(p, N);
      for (const [e, w] of [
        [p.a, mul(u, -1)],
        [p.b, u],
      ])
        for (let k = 0; k < N; k++) line(add(e, mul(dir[k], p.r)), add(e, mul(dir[k + 1], p.r)), w, dir[k], dir[k + 1]);
    } else {
      const h = mul(p.s, 0.5);
      for (let a = 0; a < 3; a++) {
        const b = (a + 1) % 3,
          d = (a + 2) % 3;
        for (const i of [-1, 1])
          for (const j of [-1, 1]) {
            const at = k => {
                const q = [0, 0, 0];
                q[a] = k * h[a];
                q[b] = i * h[b];
                q[d] = j * h[d];
                return add(p.c, qrot(p.q, q));
              },
              face = (x, k) => {
                const n = [0, 0, 0];
                n[x] = k;
                return qrot(p.q, n);
              };
            line(at(-1), at(1), face(b, i), face(d, j));
          }
      }
    }
  }
  return pool.subarray(0, used);
}
const code = (f, g) => [0, 1, 2].map(k => Math.round((f[k] + 1) * 500) + (g[k] + 1) * 0.49); // two directions in three numbers, taken apart in PROP_VS

const IDLE = hex(REST);
/** Lowest and highest point of the abs, for their bands. */
function reach(model) {
  const own = new Set(model.structures.filter(s => /^rectus_abdominis/.test(s.id)).map(s => s.cell)),
    out = [9, -9];
  for (const p of model.parts.filter(p => p.lod === 'full' && p.layer === 'muscles')) {
    const v = new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength);
    for (let i = 0; i < p.vertices; i++)
      if (own.has(v.getUint16(i * 20 + 6, true))) {
        const y = v.getInt16(i * 20 + 2, true) * model.scale;
        out[0] = Math.min(out[0], y);
        out[1] = Math.max(out[1], y);
      }
  }
  return out;
}

/** Cells that lie one after the other in a sorted list are drawn in one go: [first triangle, how many]. */
function runs(from, cells) {
  const out = [];
  for (let c = 0; c < 512; c++) {
    const n = from[c + 1] - from[c];
    if (!n || !cells[c]) continue;
    const last = out[out.length - 1];
    if (last && last[0] + last[1] === from[c]) last[1] += n;
    else out.push([from[c], n]);
  }
  return out;
}
export class Renderer {
  constructor(canvas, model) {
    this.cv = canvas;
    const gl = (this.gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      stencil: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: !!window.STILL,
    }));
    if (!gl) throw new Error('WebGL2 is not available');
    this.progs = new Map();
    this.none = gl.createVertexArray();
    const tex = (target, filter, wrap) => {
      const t = gl.createTexture();
      gl.bindTexture(target, t);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, filter],
        [gl.TEXTURE_MAG_FILTER, filter],
        [gl.TEXTURE_WRAP_S, wrap],
        [gl.TEXTURE_WRAP_T, wrap],
      ])
        gl.texParameteri(target, k, v);
      return t;
    };
    this.tint = tex(gl.TEXTURE_2D, gl.NEAREST, gl.CLAMP_TO_EDGE);
    const depth = size => {
      const t = tex(gl.TEXTURE_2D, gl.LINEAR, gl.CLAMP_TO_EDGE),
        f = gl.createFramebuffer();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT16, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_SHORT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      return { t, f, size };
    };
    this.high = depth(1024);
    this.highProps = depth(512);
    this.plainDepth = gl.createSampler();
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
      [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_COMPARE_MODE, gl.NONE],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.samplerParameteri(this.plainDepth, k, v);
    this.under = { t: tex(gl.TEXTURE_2D, gl.LINEAR, gl.CLAMP_TO_EDGE), f: gl.createFramebuffer(), size: 256 };
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.under.f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.under.t, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.masks = [1, 2].map(part => ({
      part,
      f: gl.createFramebuffer(),
      to: gl.createFramebuffer(),
      t: gl.createTexture(),
      c: gl.createRenderbuffer(),
      d: gl.createRenderbuffer(),
      w: 0,
      h: 0,
      f1: gl.createFramebuffer(),
      f2: gl.createFramebuffer(),
    }));
    this.bones = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.bones);
    gl.bufferData(gl.UNIFORM_BUFFER, 512 * 16, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.bones);
    this.J = new Float32Array(512 * 4);
    this.lamp = [0, 0, 1.3];
    for (const k of ['propBuf', 'gearBuf']) this[k] = { vao: gl.createVertexArray(), b: gl.createBuffer(), n: 0 };
    this.style = 5;
    this.ink = 'double';
    this.tiles = null;
    this.shadows = true;
    this.finest = true;
    this.mirror = true;
    this.gear = 'outline';
    this.tintData = new Uint8Array(512 * 2 * 4);
    this.look = 'muscle';
    this.sel = -1;
    this.yaw = 40;
    this.pitch = 8;
    this.center = [0, 0.9, 0];
    this.span = 2;
    this.bg = [0.063, 0.071, 0.086];
    this.wide = 0.62;
    this.pad = [0, 0];
    this.hotCells = new Set();
    this.hidden = new Hidden(this);
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.step = 0;
    this.times = [];
    this.last = 0;
    this.left = -1e9; // when the last finger left the picture
    this.wait = 4000;
    this.onframe = null;
    this.waiting = [];
    for (const [v, f, more] of [
      ['BODY_VS', 'BODY_FS', this.kindOf(0, this.style)],
      ['SHADOW_VS', 'NOTHING_FS'],
      ['FULL_VS', 'UNDER_FS'],
      ['FULL_VS', 'ROOM_FS'],
      ['FLOOR_VS', 'FLOOR_FS'],
      ['PROP_VS', 'PROP_FS'],
      ['PROP_VS', 'NOTHING_FS'],
    ])
      this.start(v, f, more); // what the first picture needs, while the body is being read
    this.setModel(model);
  }
  /** Hands a drawing program to the graphics driver, which may prepare several at once. Nothing waits for it here. */
  start(vs, fs, more = '') {
    const key = vs + '|' + fs + '|' + more;
    let P = this.progs.get(key);
    if (P) return P;
    const gl = this.gl,
      p = gl.createProgram(),
      parts = [
        [gl.VERTEX_SHADER, G[vs]],
        [gl.FRAGMENT_SHADER, G[fs]],
      ].map(([t, s]) => {
        const h = gl.createShader(t);
        gl.shaderSource(h, s.replace('#version 300 es\n', '#version 300 es\n' + more));
        gl.compileShader(h);
        gl.attachShader(p, h);
        return h;
      });
    gl.linkProgram(p);
    this.progs.set(key, (P = { p, u: null, parts }));
    return P;
  }
  /** A drawing program ready for use; more holds #define lines. */
  prog(vs, fs, more = '') {
    const P = this.start(vs, fs, more);
    if (P.u) return P;
    const gl = this.gl,
      { p } = P;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(`${vs} ${fs} ${more}: ${P.parts.map(h => gl.getShaderInfoLog(h)).join(' ')} ${gl.getProgramInfoLog(p)}`);
    const u = (P.u = {});
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const n = gl.getActiveUniform(p, i).name;
      u[n.replace('[0]', '')] = gl.getUniformLocation(p, n);
    }
    const b = gl.getUniformBlockIndex(p, 'Bones');
    if (b !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, b, 0);
    gl.useProgram(p);
    for (const [n, unit] of [
      ['tint', 0],
      ['high', 3],
      ['under', 4],
      ['tall', 5],
      ['tallProps', 6],
      ['mask', 7],
      ['slope', 8],
      ['window_', 9],
    ])
      if (u[n]) gl.uniform1i(u[n], unit);
    return P;
  }
  setModel(model) {
    const gl = this.gl;
    if (this.parts)
      for (const p of this.parts) {
        gl.deleteVertexArray(p.vao);
        p.bufs.forEach(b => gl.deleteBuffer(b));
        for (const l of Object.values(p.lists)) gl.deleteBuffer(l.b);
        if (p.fine) {
          gl.deleteVertexArray(p.fine.vao);
          p.fine.bufs.forEach(b => gl.deleteBuffer(b));
        }
      }
    this.refining?.();
    this.refining = null;
    this.model = model;
    const kind = new Map(
      model.structures.map(s => [
        s.cell,
        /^rectus_abdominis/.test(s.id)
          ? 6
          : /^pectoralis_major/.test(s.id)
            ? 8
            : /^(latissimus|teres_major)/.test(s.id)
              ? 11
              : KIND[s.id] || (s.layer === 'connective' ? 7 : s.layer === 'bones' ? BONE : 0),
      ]),
    );
    for (const q of model.patches) kind.set(q.cell, KIND[q.covering] || 0);
    for (let c = 0; c < 512; c++) this.tintData[(512 + c) * 4 + 2] = kind.get(c) || 0;
    this.dirty = true;
    const ends = new Set();
    model.joints.forEach((j, i) => {
      if (/^(hand|index|middle|ring|little|thumb|foot|toes)_/.test(j.name)) ends.add(i);
    });
    const inEnd = new Uint8Array(256),
      kinds = new Uint8Array(512);
    for (const i of ends) inEnd[i] = 1;
    for (const [c, k] of kind) kinds[c] = k; // hands and feet
    this.abs = reach(model);
    this.parts = model.parts.map(p => {
      const rows = p.lod === 'full' && p.layer === 'muscles' && model.strands,
        n = p.vertices,
        I = p.ibuf,
        size = rows ? 32 : 20;
      let data = p.vbuf;
      if (rows) {
        // the point, which way the place across the fibres grows and how thick the muscle is there, its place across and along
        const from = new Uint32Array(p.vbuf.slice().buffer),
          way = new Uint32Array(slopes(model, p).buffer),
          uv = new Uint32Array(rows.slice().buffer),
          out = new Uint32Array(n * 8);
        for (let i = 0; i < n; i++) {
          out.set(from.subarray(i * 5, i * 5 + 5), i * 8);
          out[i * 8 + 5] = way[i * 2];
          out[i * 8 + 6] = way[i * 2 + 1];
          out[i * 8 + 7] = uv[i];
        }
        data = out;
      }
      const { vao, vb } = this.points(data, size);
      const of = new Uint16Array(n),
        far = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const o = i * 20,
          b = p.vbuf;
        of[i] = b[o + 6] | (b[o + 7] << 8);
        let w = 0;
        for (let k = 0; k < 4; k++) if (inEnd[b[o + 12 + k]]) w += b[o + 16 + k];
        far[i] = w > 204 ? 1 : 0;
      }
      const part = {
        ...p,
        vao,
        size,
        data: () => (rows ? data : new Uint32Array(p.vbuf.slice().buffer)),
        bufs: [vb],
        lists: {},
        make: {},
        I,
        cells: new Uint16Array(I.length / 3),
        kinds: new Uint8Array(I.length / 3),
        end: new Uint8Array(I.length / 3),
      };
      for (let t = 0; t < part.cells.length; t++) {
        const c = (part.cells[t] = of[I[3 * t]]);
        part.kinds[t] = kinds[c];
        part.end[t] = far[I[3 * t]] & far[I[3 * t + 1]] & far[I[3 * t + 2]];
      }
      const seen = t => !p.seen || (p.seen[t >> 3] >> (t & 7)) & 1,
        full = p.lod === 'full',
        K = part.kinds,
        keep = (name, f) => {
          part.make[name] = () => this.list(part, name, f);
          if (name === 'show') {
            part.shows = f;
            part.make.show = () => this.sorted(part, 'show', f);
            part.make.inside = () => this.sorted(part, 'inside', t => !f(t) && !part.end[t] && K[t] !== 3 && K[t] !== 9);
          }
        }; // made when first drawn
      // which triangles each look draws. show: Muscles; inside: what the others hide in it; frame: the skeleton and its smooth head; raw: muscles over the skeleton; skin: hands and feet
      if (full) {
        keep('show', t => seen(t) && !part.end[t] && K[t] !== 3 && K[t] !== 9);
        if (p.layer === 'bones' || p.layer === 'connective') keep('frame', t => K[t] !== 1 && K[t] !== 3);
        else if (p.layer === 'shell') keep('frame', t => K[t] === 2);
      } else {
        keep('show', t => K[t] === 5);
        keep('all', () => true);
        part.make.lines = () => {
          const been = new Set(),
            e = [];
          for (let i = 0; i < I.length; i += 3)
            for (let k = 0; k < 3; k++) {
              const a = I[i + k],
                b = I[i + ((k + 1) % 3)],
                key = Math.min(a, b) * 65536 + Math.max(a, b);
              if (!been.has(key)) {
                been.add(key);
                e.push(a, b);
              }
            }
          this.list(part, 'lines', null, e);
        };
      }
      part.pick = f => {
        const out = new Uint32Array(I.length);
        let n = 0;
        for (let t = 0; t < I.length / 3; t++) if (f(t)) for (let k = 0; k < 3; k++) out[n++] = I[3 * t + k];
        return out.subarray(0, n);
      };
      return part;
    });
    this.full = this.parts.filter(p => p.lod === 'full');
    this.hidden?.set(null);
    this.hotKey = '';
    this.moved = true;
  }
  /** Sends points to the graphics card and says where in them everything is. */
  points(data, size) {
    const gl = this.gl,
      vao = gl.createVertexArray(),
      vb = gl.createBuffer();
    gl.vertexAttrib4f(6, 0, 0, 0, 0);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    for (let i = 0; i < (size > 20 ? 8 : 6); i++) gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(0, 3, gl.SHORT, false, size, 0);
    gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_SHORT, size, 6);
    gl.vertexAttribPointer(2, 2, gl.BYTE, true, size, 8);
    gl.vertexAttribPointer(3, 2, gl.UNSIGNED_BYTE, true, size, 10);
    gl.vertexAttribIPointer(4, 4, gl.UNSIGNED_BYTE, size, 12);
    gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, size, 16);
    if (size > 20) {
      gl.vertexAttribPointer(6, 4, gl.SHORT, true, size, 20);
      gl.vertexAttribPointer(7, 2, gl.SHORT, false, size, 28);
    }
    gl.bindVertexArray(null);
    return { vao, vb };
  }
  /** Prepares the finer surface (finer.js) of what the Muscles look shows, a little between pictures, one part after the other; each is used as soon as it is ready. now: all at once, for tools. */
  refine(now = false) {
    if ((this.refining && !now) || !this.parts.some(p => !p.fine && p.make.show)) return;
    this.refining?.();
    this.refining = null;
    const work = this.making(now);
    if (now) while (!work.next().done);
    else
      this.refining = between(work, () => {
        this.refining = null;
      });
  }
  *making(now) {
    for (const p of this.parts)
      if (!p.fine && p.make.show) {
        const all = p.pick(p.shows);
        yield;
        const data = p.data();
        yield;
        const { points, corners } = yield* finer(data, p.size, all, this.model.scale);
        p.fine = yield* this.cells(points, corners, p.size);
        if (!now && this.span < NEAR) this.onfiner?.();
        yield;
      }
  }
  /** Finer triangles sorted by palette cell, with balls round each cell's points, so that muscles outside the picture are left out. In steps, and sent to the card in pieces: in one go it held up the page for a second. */
  *cells(points, corners, size) {
    const gl = this.gl,
      v = new DataView(points.buffer, points.byteOffset, points.byteLength),
      many = new Uint32Array(513),
      cell = t => v.getUint16(corners[3 * t] * size + 6, true),
      T = corners.length / 3,
      I = new Uint32Array(corners.length),
      sc = this.model.scale;
    yield;
    for (let t = 0; t < T; t++) {
      many[cell(t) + 1]++;
      if (t % 8192 === 0) yield;
    }
    for (let c = 0; c < 512; c++) many[c + 1] += many[c];
    const next = many.slice();
    for (let t = 0; t < T; t++) {
      const k = next[cell(t)]++ * 3;
      I[k] = corners[3 * t];
      I[k + 1] = corners[3 * t + 1];
      I[k + 2] = corners[3 * t + 2];
      if (t % 8192 === 0) yield;
    }
    const box = new Map();
    let last = -1,
      b;
    for (let i = 0; i < points.byteLength / size; i++) {
      const o = i * size,
        c = v.getUint16(o + 6, true);
      for (let k = 0; k < 4; k++)
        if (v.getUint8(o + 16 + k)) {
          const key = c * 256 + v.getUint8(o + 12 + k);
          if (key !== last) {
            b = box.get((last = key));
            if (!b) box.set(key, (b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]));
          }
          for (let a = 0; a < 3; a++) {
            const x = v.getInt16(o + 2 * a, true);
            if (x < b[a]) b[a] = x;
            if (x > b[a + 3]) b[a + 3] = x;
          }
        }
      if (i % 2048 === 0) yield;
    }
    const balls = new Map();
    for (const [key, b] of box) {
      const c = key >> 8,
        list = balls.get(c) || balls.set(c, []).get(c);
      const j = key & 255,
        J = this.model.joints.length;
      for (const [joint] of j < J ? [[j]] : this.model.mixes[j - J])
        list.push({
          joint,
          mid: [0, 1, 2].map(a => ((b[a] + b[a + 3]) / 2) * sc),
          r: (Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2) * sc + 0.03,
        });
    }
    yield; // a little more for swelling and outlines
    const { vao, vb } = this.points(points.byteLength, size),
      ib = gl.createBuffer(),
      into = (kind, buffer, data, from) => {
        gl.bindVertexArray(vao);
        gl.bindBuffer(kind, buffer);
        if (from < 0) gl.bufferData(kind, data.byteLength, gl.STATIC_DRAW);
        else gl.bufferSubData(kind, from * 4, data, from, Math.min(PIECE, data.length - from));
        gl.bindVertexArray(null);
      };
    let whole = false;
    try {
      into(gl.ELEMENT_ARRAY_BUFFER, ib, I, -1);
      for (const [kind, buffer, data] of [
        [gl.ARRAY_BUFFER, vb, points],
        [gl.ELEMENT_ARRAY_BUFFER, ib, I],
      ])
        for (let from = 0; from < data.length; from += PIECE) {
          yield;
          into(kind, buffer, data, from);
        }
      whole = true;
    } finally {
      if (!whole) {
        gl.deleteVertexArray(vao);
        gl.deleteBuffer(vb);
        gl.deleteBuffer(ib);
      }
    } // stopped on the way
    return { vao, bufs: [vb, ib], from: many, balls, seen: null };
  }
  /** Which cells of the finer surface may be in the picture. */
  inView(f) {
    if (f.for === this.cam && f.seen) return f.seen;
    const m = this.cam.m,
      W = this.world,
      sides = [
        [0, 1],
        [0, -1],
        [1, 1],
        [1, -1],
      ].map(([a, s]) => {
        const q = [0, 1, 2, 3].map(c => m[c * 4 + 3] + s * m[c * 4 + a]),
          l = Math.hypot(q[0], q[1], q[2]);
        return q.map(x => x / l);
      }),
      seen = new Uint8Array(512);
    for (let c = 0; c < 512; c++) {
      if (f.from[c + 1] === f.from[c]) continue;
      const B = f.balls.get(c),
        P = W && B.map(b => add(W.P[b.joint], qrot(W.R[b.joint], sub(b.mid, this.model.joints[b.joint].pos))));
      if (!P || !sides.some(q => B.every((b, i) => dot(q, P[i]) + q[3] < -b.r))) seen[c] = 1;
    }
    f.for = this.cam;
    return (f.seen = seen);
  }
  /** Keeps the numbers of the triangles for which f holds, ready to draw under a name. */
  list(part, name, f, ready) {
    const gl = this.gl,
      I = part.I;
    let out = ready;
    if (!out) {
      let n = 0;
      const all = new I.constructor(I.length);
      for (let t = 0; t < I.length / 3; t++)
        if (f(t)) {
          all[n++] = I[3 * t];
          all[n++] = I[3 * t + 1];
          all[n++] = I[3 * t + 2];
        }
      out = all.subarray(0, n);
    }
    const big = out instanceof Uint32Array,
      l = (part.lists[name] ||= { b: gl.createBuffer() });
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, l.b);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, big ? out : Uint16Array.from(out), gl.STATIC_DRAW);
    l.n = out.length;
    l.type = big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
  }
  /** The same, sorted by palette cell, so that single muscles can be drawn or left out. */
  sorted(part, name, f) {
    const { I, cells } = part,
      many = new Uint32Array(513),
      T = I.length / 3,
      keep = new Uint8Array(T);
    for (let t = 0; t < T; t++)
      if (f(t)) {
        keep[t] = 1;
        many[cells[t] + 1]++;
      }
    for (let c = 0; c < 512; c++) many[c + 1] += many[c];
    const next = many.slice(),
      out = new I.constructor(many[512] * 3);
    for (let t = 0; t < T; t++)
      if (keep[t]) {
        const k = next[cells[t]]++ * 3;
        out[k] = I[3 * t];
        out[k + 1] = I[3 * t + 1];
        out[k + 2] = I[3 * t + 2];
      }
    this.list(part, name, null, out);
    part.lists[name].from = many;
  }
  /** rgb(cell) gives [r, g, b, hot], hot 1 for a muscle that carries load. mark(cell): 0, .5 for the selected group, 1 for what gets the outline. */
  setColors(rgb, mark = () => 0) {
    this.hotCells = new Set();
    for (let c = 0; c < 512; c++) {
      let [r, g, b, h] = rgb(c);
      const m = mark(c);
      if (!h && this.tintData[(512 + c) * 4 + 2] === 10) [r, g, b] = IDLE; // the sheet over the lower back at rest looks like the muscle beside it, not like a tendon
      this.tintData.set([r * 255, g * 255, b * 255, h ? 255 : 0], c * 4);
      this.tintData[(512 + c) * 4 + 1] = m * 255;
      if (h || (m && this.sel >= 0)) this.hotCells.add(c);
    }
    this.dirty = true;
  }
  setSwell(of) {
    for (let c = 0; c < 512; c++) {
      const v = Math.round(255 * Math.max(0, Math.min(1, of(c)))),
        k = (512 + c) * 4;
      if (this.tintData[k] !== v) {
        this.tintData[k] = v;
        this.dirty = true;
      }
    }
  }
  setPose(world) {
    this.world = world;
    joints(this.model, world, this.J);
    this.root = world.P[0];
    this.stand = [0, 2].map(a => {
      let lo = 9,
        hi = -9;
      for (const p of world.P) {
        if (p[a] < lo) lo = p[a];
        if (p[a] > hi) hi = p[a];
      }
      return (lo + hi) / 2;
    });
    this.moved = true;
  }
  setProps(list) {
    const { v, firm, glass } = solid(list);
    this.fill(this.propBuf, v);
    this.firm = firm;
    this.glass = glass;
    this.fill(this.gearBuf, outline(list));
    this.moved = true;
  }
  fill(o, v) {
    const gl = this.gl;
    gl.bindVertexArray(o.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, o.b);
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.DYNAMIC_DRAW);
    if (!o.set) {
      o.set = true;
      for (const [i, n, at] of [
        [0, 3, 0],
        [1, 3, 12],
        [2, 4, 24],
      ]) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, at);
      }
    }
    gl.bindVertexArray(null);
    o.n = v.length / 10;
  }
  /** Metres per pixel at the point looked at, and the directions right and up on the screen. */
  view() {
    const c = this.camera();
    return { k: c.height / this.area()[1], x: c.x, y: c.y };
  }
  /** Moves the picture by pixels, as if the figure were dragged. */
  pan(dx, dy) {
    const { k, x, y } = this.view(),
      c = add(this.center, add(mul(x, -dx * k), mul(y, dy * k))),
      lim = (v, a, b) => Math.max(a, Math.min(b, v));
    this.center = [lim(c[0], -1.3, 1.3), lim(c[1], 0, 2.3), lim(c[2], -1.5, 1.6)];
  }
  /** Turns the view round the upright axis through the middle of the body, wherever the view has been moved to, so the body stays where it is on the screen. */
  turn(degrees) {
    const [x, z] = this.stand || [0, 0],
      a = rad(degrees),
      c = this.center,
      dx = c[0] - x,
      dz = c[2] - z;
    this.center = [x + dx * Math.cos(a) + dz * Math.sin(a), c[1], z - dx * Math.sin(a) + dz * Math.cos(a)];
    this.yaw += degrees;
  }
  tilt(degrees) {
    this.pitch = Math.max(-30, Math.min(75, this.pitch + degrees));
  }
  /** Moves the view up or down along the body by pixels. */
  lift(dy) {
    this.center = [this.center[0], Math.max(0, Math.min(2.3, this.center[1] + dy * this.view().k)), this.center[2]];
  }
  /** Zooms by a factor (under 1 is closer) and keeps the point at px, py of the canvas in place. */
  zoom(f, px, py) {
    const to = Math.max(CLOSEST, Math.min(4, this.span * f)),
      g = 1 - to / this.span,
      [top, bottom] = this.pad;
    if (px !== undefined && !this.tiles)
      this.pan(-(px - this.cv.clientWidth / 2) * g, -(py - (this.cv.clientHeight + top - bottom) / 2) * g);
    this.span = to;
  }
  /** Size in page pixels of one picture and what is covered at its top and bottom. Four pictures share the space above the controls. */
  area() {
    const W = this.cv.clientWidth,
      H = this.cv.clientHeight,
      [top, bottom] = this.pad;
    return this.tiles ? [W / 2, (H - bottom) / 2, 6, 26] : [W, H, top, bottom];
  }
  camera() {
    const [W, H, top, bottom] = this.area(),
      use = Math.max(80, H - top - bottom),
      f = 1 / Math.tan(rad(12)),
      span = (this.span * Math.max(1, this.wide / (W / use)) * H) / use,
      dist = (span * f) / 2;
    const cp = Math.cos(rad(this.pitch)),
      e = [Math.sin(rad(this.yaw)) * cp, Math.sin(rad(this.pitch)), Math.cos(rad(this.yaw)) * cp],
      x = unit(cross([0, 1, 0], e)),
      y = cross(e, x),
      center = add(this.center, mul(y, (span * (top - bottom)) / H / 2)),
      eye = add(center, mul(e, dist));
    const n = dist * 0.5,
      fr = dist + 5,
      a = (fr + n) / (n - fr),
      b = (2 * fr * n) / (n - fr),
      vw = [x[0], y[0], e[0], 0, x[1], y[1], e[1], 0, x[2], y[2], e[2], 0, -dot(x, eye), -dot(y, eye), -dot(e, eye), 1],
      P = [(f * H) / W, 0, 0, 0, 0, f, 0, 0, 0, 0, a, -1, 0, 0, b, 0],
      m = new Float32Array(16);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) m[c * 4 + r] += P[k * 4 + r] * vw[c * 4 + k];
    return { m, eye, x, y, height: span };
  }
  bind(unit, tex, target = this.gl.TEXTURE_2D) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(target, tex);
  }
  /** What draws here, in one line a person can send: chip, limits, sharpness, style. */
  report() {
    const gl = this.gl,
      i = gl.getExtension('WEBGL_debug_renderer_info'),
      bits = t => gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, t).precision,
      n = x => +x.toFixed(2);
    return [
      gl.getParameter(i ? i.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      `pictures up to ${gl.getParameter(gl.MAX_TEXTURE_SIZE)}`,
      `precision ${bits(gl.HIGH_FLOAT)}/${bits(gl.MEDIUM_FLOAT)} bits`,
      `smoothing ${gl.getParameter(gl.SAMPLES)}x`,
      `screen ${this.cv.clientWidth}x${this.cv.clientHeight} at ${n(window.devicePixelRatio || 1)}`,
      `sharpness ${n(this.ratioNow || 0)} of ${n(this.ratioFull || 0)}, moving step ${this.step}`,
      `fibres ${this.model.strands ? 'drawn' : 'missing'}`,
      `shadows ${this.shadows ? 'on' : 'off'}`,
      `finer surface ${!this.finest ? 'off, too slow here' : this.near && this.parts.some(p => p.fine) ? 'drawn' : this.parts.some(p => p.fine) ? 'ready' : 'not needed yet'}`,
      `style ${this.style}, look ${this.look}`,
      `timer ${this.timer ? 'yes' : 'no'}`,
      `error ${gl.getError()}`,
    ].join(' | ');
  }
  sideOf(cell) {
    this.sides ||= new Map();
    if (this.sides.model !== this.model) {
      this.sides.clear();
      this.sides.model = this.model;
      for (const s of this.model.structures) this.sides.set(s.cell, s.id);
      for (const q of this.model.patches) this.sides.set(q.cell, q.covering);
    }
    return this.sides.get(cell) || '';
  }
  /** Overhead light: how high things reach at each spot, and from that the soft shadow on the floor. Only after a move. */
  castShadows() {
    const gl = this.gl,
      [x, , z] = this.root || [0, 0, 0],
      h = 1.35,
      m = new Float32Array([1 / h, 0, 0, 0, 0, 0, -2 / 3, 0, 0, 1 / h, 0, 0, -x / h, -z / h, 1 - 0.4 / 3, 1]);
    this.lamp = [x, z, h];
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    this.bind(3, null);
    this.bind(5, null);
    this.bind(6, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.high.f);
    gl.viewport(0, 0, this.high.size, this.high.size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const { p, u } = this.prog('SHADOW_VS', 'NOTHING_FS');
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.vp, false, m);
    gl.uniform1f(u.scale, this.model.scale);
    this.run(
      this.parts.filter(q => q.lod === 'lite'),
      'all',
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.highProps.f);
    gl.viewport(0, 0, this.highProps.size, this.highProps.size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    if (this.propBuf.n) {
      const q = this.prog('PROP_VS', 'NOTHING_FS');
      gl.useProgram(q.p);
      gl.uniformMatrix4fv(q.u.vp, false, m);
      gl.bindVertexArray(this.propBuf.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.propBuf.n);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.under.f);
    gl.viewport(0, 0, this.under.size, this.under.size);
    gl.disable(gl.DEPTH_TEST);
    this.bind(5, this.high.t);
    this.bind(6, this.highProps.t);
    gl.bindSampler(5, this.plainDepth);
    gl.bindSampler(6, this.plainDepth);
    const s = this.prog('FULL_VS', 'UNDER_FS');
    gl.useProgram(s.p);
    gl.uniform1f(s.u.half_, h);
    gl.uniform1f(s.u.props, this.gear === 'solid' ? 1 : 0.45);
    gl.bindVertexArray(this.none);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.bind(5, null);
    this.bind(6, null);
    gl.bindSampler(5, null);
    gl.bindSampler(6, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.moved = false;
  }
  /** cells: only these, for the lists that are sorted by cell. */
  run(parts, list, cells) {
    const gl = this.gl;
    for (const q of parts) {
      if (list === 'show' && this.near && q.fine) {
        gl.bindVertexArray(q.fine.vao);
        const seen = this.inView(q.fine);
        for (const [from, n] of runs(q.fine.from, cells ? seen.map((x, c) => x & cells[c]) : seen))
          gl.drawElements(gl.TRIANGLES, n * 3, gl.UNSIGNED_INT, from * 12);
        continue;
      }
      if (!q.lists[list]) q.make[list]?.();
      const l = q.lists[list];
      if (!l?.n) continue;
      gl.bindVertexArray(q.vao);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, l.b);
      if (cells)
        for (const [from, n] of runs(l.from, cells))
          gl.drawElements(gl.TRIANGLES, n * 3, l.type, from * (l.type === gl.UNSIGNED_INT ? 12 : 6));
      else gl.drawElements(list === 'lines' ? gl.LINES : gl.TRIANGLES, l.n, l.type, 0);
    }
    gl.bindVertexArray(null);
  }
  /** glass: 1 for what lies under a muscle of glass, 2 for that muscle. */
  kindOf(mode, fibre, glass = 0) {
    const look = mode < 2;
    return `#define MODE ${look && fibre === 6 ? 9 : mode}\n#define STYLE ${look ? fibre : 0}\n#define GLASS ${glass}\n${this.shadows && look ? '#define SHADOWS\n' : ''}`;
  }
  /** Draws a list of triangles of some parts. mode: see BODY_FS. */
  body(parts, list, mode, { push = 0, ink, cells, glass = 0, back = 0, box } = {}) {
    const gl = this.gl,
      { p, u } = this.prog('BODY_VS', 'BODY_FS', this.kindOf(mode, this.fibre, glass));
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.vp, false, this.cam.m);
    gl.uniform1f(u.scale, this.model.scale);
    gl.uniform1f(u.push, push);
    gl.uniform1f(u.back, back);
    gl.uniform1f(u.deep, this.look === 'muscle' ? 1 : 0); // `sunk` in model.js
    if (u.place || u.waist || u.way) this.hidden.tell(u, box);
    if (u.ratio) gl.uniform1f(u.ratio, this.ratioNow);
    gl.uniform3fv(u.eye, this.cam.eye);
    gl.uniform3fv(u.bg, this.bg);
    gl.uniform1i(u.picked, this.sel >= 0 ? 1 : 0);
    if (u.px) gl.uniform1f(u.px, this.px);
    if (u.abs_) gl.uniform2fv(u.abs_, this.abs);
    if (u.lamp) gl.uniform3fv(u.lamp, this.lamp);
    if (u.light) gl.uniform1f(u.light, dot(this.bg, [0.3, 0.59, 0.11]) > 0.5 ? 1 : 0);
    if (u.ink) gl.uniform3fv(u.ink, ink || [0, 0, 0]);
    this.run(parts, list, cells);
  }
  /** Asks for a sharp picture once things stand still, if the last ones were drawn coarser to keep up. */
  settle() {
    clearTimeout(this.later);
    if (this.ratioNow < this.ratioFull || (this.sel >= 0 && this.ratioNow <= 1.5))
      this.later = setTimeout(() => this.draw(true), performance.now() - this.left < 200 ? 40 : 160);
  }
  /** The last finger has left the picture: nothing to wait for any more, unless the figure moves by itself. */
  rest() {
    this.left = performance.now();
    if (this.moving) this.settle();
  }
  /** Picks the sharpness for moving pictures from how long the last ones took. */
  pace(ms, exact) {
    if (this.fixed || !(ms > 0) || ms > 250) return;
    this.times.push(ms);
    if (this.times.length < (exact ? 6 : 12)) return;
    const t = [...this.times].sort((a, b) => a - b)[this.times.length >> 1],
      now = performance.now();
    this.times = [];
    const slow = this.step < 0 ? ENOUGH : exact ? 12.5 : 22;
    if (t > slow && this.step < STEPS.length - 1) {
      if (this.raised && now - this.raised < 3000) this.wait = Math.min(60000, this.wait * 3);
      this.step++;
      this.changed = now;
      this.raised = 0;
    } else if (t > slow * 1.1 && this.near && this.finest && this.step === STEPS.length - 1)
      this.finest = false; // the finer surface goes first, then the shadows
    else if (t > slow * 1.4 && this.shadows && this.step === STEPS.length - 1) this.shadows = false;
    else if (
      // Sharper than usual only by the card's own clock: how far apart the pictures are says nothing about time to spare.
      (this.step > 0 || (exact && this.step > -SHARPER.length && dotsAt(this.ratioFull, this.step) < this.ratioFull)) &&
      now - (this.changed || 0) > this.wait &&
      (exact
        ? t * (dotsAt(this.ratioFull, this.step - 1) / dotsAt(this.ratioFull, this.step)) ** 2 < (this.step > 0 ? 10 : SPARE)
        : t < 18)
    ) {
      this.step--;
      this.changed = this.raised = now;
    }
  }
  /** Reads the graphics card's own clock for pictures it has finished. */
  clock() {
    const gl = this.gl;
    while (this.waiting.length && gl.getQueryParameter(this.waiting[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.waiting.shift(),
        ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(q);
      if (!gl.getParameter(this.timer.GPU_DISJOINT_EXT) && ms > 0) {
        this.gpu = ms;
        this.pace(ms, true);
      }
    }
  }
  begin(sharp = true) {
    const gl = this.gl,
      full = (this.ratioFull = Math.min(window.devicePixelRatio || 1, SHARP)),
      r = (this.ratioNow = sharp ? full : dotsAt(full, this.step)),
      w = Math.round(this.cv.clientWidth * r),
      h = Math.round(this.cv.clientHeight * r);
    if (this.cv.width !== w || this.cv.height !== h) {
      this.cv.width = w;
      this.cv.height = h;
    }
    if (this.dirty) {
      this.bind(0, this.tint);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 512, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.tintData);
      this.dirty = false;
    }
    if (this.moved) {
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.bones);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.J);
    }
    this.bind(0, this.tint);
    this.cam = this.camera();
    const close = this.finest && this.look === 'muscle' && !this.tiles,
      [, H, top, bottom] = this.area(),
      dense = Math.max(80, H - top - bottom) / this.span;
    this.near = close && this.span < NEAR && dense >= DENSE;
    if (close && this.span < GET_READY && dense >= DENSE * 0.85) this.refine();
    return r;
  }
  /** One picture, or four muscle styles side by side when tiles is a list of styles. */
  draw(sharp = false) {
    const now = performance.now(),
      gap = now - this.last,
      moving = !sharp && gap < 250,
      gl = this.gl;
    this.last = now;
    if (this.timer) this.clock();
    else if (moving) this.pace(gap, false);
    this.begin(!moving);
    this.moving = moving;
    let q = null;
    if (this.timer && this.waiting.length < 4) {
      q = gl.createQuery();
      gl.beginQuery(this.timer.TIME_ELAPSED_EXT, q);
    }
    if (this.moved) this.castShadows();
    this.bind(0, this.tint);
    this.bind(3, this.high.t);
    this.bind(4, this.under.t);
    const W = this.cv.width,
      H = this.cv.height;
    gl.viewport(0, 0, W, H);
    gl.depthMask(true);
    gl.clearColor(...this.bg, 1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    if (!this.tiles) this.scene(this.style, [0, 0, W, H]);
    else {
      const r = this.ratioNow,
        [w, h] = this.area().map(x => Math.round(x * r));
      this.tiles.forEach((s, i) => this.scene(s, [(i % 2) * w, H - (i < 2 ? h : 2 * h), w, h]));
    }
    if (q) {
      gl.endQuery(this.timer.TIME_ELAPSED_EXT);
      this.waiting.push(q);
    }
    if (moving) this.settle();
    this.onframe?.({ at: now, gap, cpu: performance.now() - now, gpu: this.gpu, sharpness: this.ratioNow / this.ratioFull });
  }
  scene(style, box) {
    const gl = this.gl,
      full = this.parts.filter(p => p.lod === 'full'),
      lite = this.parts.filter(p => p.lod === 'lite'),
      only = l => full.filter(p => p.layer === l),
      [bx, by, W, H] = box,
      light = dot(this.bg, [0.3, 0.59, 0.11]) > 0.5 ? 1 : 0;
    gl.viewport(...box);
    this.fibre = this.model.strands ? style : 0;
    const comic = style === 6 && this.look !== 'wire';
    this.px = this.cam.height / H; // metres per dot
    const hidden = this.look === 'muscle' && this.hidden.on ? this.hidden : null,
      meat = only('muscles'),
      key = this.look === 'xray' ? [...this.hotCells].join() : this.hotKey;
    if (key !== this.hotKey) {
      this.hotKey = key;
      meat.forEach(p => this.list(p, 'hot', t => !p.end[t] && this.hotCells.has(p.cells[t])));
    }
    if (hidden || this.sel >= 0) {
      // Everything that is drawn aside comes before the picture itself. A phone's graphics chip may forget the depth of a picture once another one is drawn in between, and then parts of the body are missing.
      hidden?.prepare(box);
      if (this.sel >= 0) this.mask(box, full, lite);
      gl.viewport(...box);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    }
    const blend = on => {
        if (on) {
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        } else gl.disable(gl.BLEND);
      },
      room = (vs, fs, n, prim) => {
        const { p, u } = this.prog(vs, fs);
        gl.useProgram(p);
        gl.uniform3fv(u.bg, this.bg);
        gl.uniform1f(u.light, light);
        if (u.mid) {
          gl.uniform2f(u.mid, 0.5, 0.54);
          gl.uniform1f(u.wide, W / H);
        }
        if (u.vp) {
          gl.uniformMatrix4fv(u.vp, false, this.cam.m);
          gl.uniform3fv(u.lamp, this.lamp);
          gl.uniform3fv(u.eye, this.cam.eye);
        }
        gl.bindVertexArray(this.none);
        gl.drawArrays(prim, 0, n);
      };
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    blend(false);
    room('FULL_VS', 'ROOM_FS', 3, gl.TRIANGLES);
    blend(true);
    room('FLOOR_VS', 'FLOOR_FS', 4, gl.TRIANGLE_STRIP);
    blend(false);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    if (this.mirror && this.step <= 0 && this.look !== 'wire' && this.cam.eye[1] > 0.05) {
      // the figure in the polished floor: near the feet only, and the first thing to go when a graphics card cannot keep up
      const m = this.cam.m,
        up = m.slice();
      for (const k of [4, 5, 6, 7]) up[k] = -m[k];
      this.cam.m = up;
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.FRONT);
      gl.colorMask(false, false, false, false);
      this.body(lite, 'all', 8);
      gl.colorMask(true, true, true, true);
      gl.depthFunc(gl.EQUAL);
      blend(true);
      this.body(lite, 'all', 8);
      blend(false);
      gl.depthFunc(gl.LESS);
      gl.cullFace(gl.BACK);
      gl.disable(gl.CULL_FACE);
      this.cam.m = m;
      gl.clear(gl.DEPTH_BUFFER_BIT);
    }
    if (this.propBuf.n)
      this.props(this.propBuf, gl.TRIANGLES, 0, comic ? 3 : 0, this.gear === 'solid' ? this.propBuf.n : this.firm);
    if (this.look === 'muscle') {
      if (comic) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.ALWAYS, 1, 255);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      }
      const first = !comic,
        cells = hidden?.sets.solid;
      if (first) {
        gl.colorMask(false, false, false, false);
        this.body(full, 'show', 6, { cells });
        gl.colorMask(true, true, true, true);
        gl.depthFunc(gl.LEQUAL);
      }
      this.body(full, 'show', 0, { cells });
      if (first) gl.depthFunc(gl.LESS);
      hidden?.draw(blend);
      this.body(lite, 'show', 0); // the depth is drawn first, so that nothing hidden gets the costly shading. Hands and feet with skin, like the head
      if (comic) this.inks(full, lite, light);
    } else if (this.look === 'xray') {
      this.body(full, 'frame', 0);
      gl.colorMask(false, false, false, false);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 1);
      this.body(meat, 'hot', 6);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.colorMask(true, true, true, true);
      blend(true);
      gl.depthFunc(gl.LEQUAL);
      this.body(meat, 'hot', 1);
      gl.depthMask(false);
      gl.enable(gl.CULL_FACE);
      this.body(lite, 'all', 2);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(true);
      gl.depthFunc(gl.LESS);
      blend(false);
    } else {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 2);
      this.body(lite, 'all', 4);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      blend(true);
      this.body(lite, 'lines', 5);
      blend(false);
    }
    if (this.sel >= 0) this.edge(box);
    if (this.glass?.length && this.gear !== 'solid') {
      // last, so the body shows through, from the far thing to the near one. Every part is convex, so its side that faces the viewer is all there is to draw
      const eye = this.cam.eye;
      for (const g of this.glass) g.far = Math.hypot(g.mid[0] - eye[0], g.mid[1] - eye[1], g.mid[2] - eye[2]);
      this.glass.sort((a, b) => b.far - a.far);
      blend(true);
      gl.depthMask(false);
      this.props(this.propBuf, gl.TRIANGLES, 1, 0, this.glass);
      this.props(
        this.gearBuf,
        gl.LINES,
        0,
        1,
        undefined,
        0,
        light ? [0.34, 0.38, 0.46] : undefined,
      ); /* on a light page the lines of a kettlebell are dark */
      gl.depthMask(true);
      blend(false);
    }
    gl.bindVertexArray(null);
  }
  /** Comic outlines: the far side of every muscle, a little bigger and in one colour. Round the whole figure a second, light line keeps black ink visible on a dark page. */
  inks(full, lite, light) {
    const gl = this.gl,
      kind = light ? 'black' : this.ink === 'steel' ? 'double' : this.ink,
      one = { white: [0.93, 0.95, 0.98] }[kind] || [0.03, 0.028, 0.04],
      thick = Math.min(Math.max(0.0045, this.px), this.px * 1.9 * Math.max(1, this.ratioNow)),
      hull = (push, ink) => {
        this.body(full, 'show', 6, { push, ink });
        this.body(lite, 'show', 6, { push, ink });
        if (this.propBuf.n)
          this.props(this.propBuf, gl.TRIANGLES, 0, 2, this.gear === 'solid' ? this.propBuf.n : this.firm, push, ink);
      };
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);
    if (kind === 'white') {
      hull(thick * 0.8, [0.03, 0.028, 0.04]);
      gl.stencilFunc(gl.EQUAL, 0, 255);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      hull(thick * 1.3, one);
    } else {
      hull(thick, one);
      if (kind === 'double') {
        gl.stencilFunc(gl.EQUAL, 0, 255);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        hull(thick * 2.1, [0.9, 0.93, 0.97]);
      }
    }
    gl.cullFace(gl.BACK);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.STENCIL_TEST);
  }
  props(o, prim, glass, kind, part = o.n, fat = 0, flat = [1, 1, 1]) {
    const gl = this.gl,
      { p, u } = this.prog('PROP_VS', 'PROP_FS');
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.vp, false, this.cam.m);
    gl.uniform3fv(u.eye, this.cam.eye);
    gl.uniform1f(u.glass, glass);
    gl.uniform1i(u.kind, kind);
    gl.uniform1f(u.push, this.px * 0.8);
    gl.uniform4f(u.flatly, ...flat, 1);
    gl.uniform1f(u.fat, fat);
    gl.bindVertexArray(o.vao);
    if (typeof part === 'number') gl.drawArrays(prim, 0, part);
    else for (const g of part) gl.drawArrays(prim, g.from, g.n);
    gl.bindVertexArray(null);
  }
  /** For the outline round what shows of the selection: draws it white on black with edges smoothed by the card (4 samples a dot) and blurs that. The white picture has half the dots each way, so as many samples as the canvas has dots, except on a coarse screen that stands still. */
  mask(box, full, lite) {
    const gl = this.gl,
      cut = gl.isEnabled(gl.SCISSOR_TEST),
      M = this.masks[this.ratioNow > 1.5 || this.moving ? 1 : 0],
      W = Math.ceil(this.cv.width / M.part),
      H = Math.ceil(this.cv.height / M.part),
      w = Math.ceil(box[2] / M.part),
      h = Math.ceil(box[3] / M.part),
      many = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    if (cut) gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    if (M.w !== W || M.h !== H) {
      // the mask itself, smoothed by the card, and two pictures for the blur
      M.w = W;
      M.h = H;
      const make = (old, f, w, h) => {
        gl.deleteTexture(old);
        const t = gl.createTexture();
        this.bind(7, t);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, w, h);
        for (const [k, v] of [
          [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
          [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
          [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        ])
          gl.texParameteri(gl.TEXTURE_2D, k, v);
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        return t;
      };
      M.t = make(M.t, M.to, W, H);
      M.b1 = make(M.b1, M.f1, W, H);
      M.b2 = make(M.b2, M.f2, W, H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, M.f);
      for (const [r, kind, place] of [
        [M.c, gl.R8, gl.COLOR_ATTACHMENT0],
        [M.d, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
      ]) {
        gl.bindRenderbuffer(gl.RENDERBUFFER, r);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, many, kind, W, H);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, place, gl.RENDERBUFFER, r);
      }
    }
    this.bind(7, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, M.f);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (this.look === 'wire') this.body(lite, 'all', 7);
    else if (this.look === 'xray') {
      this.body(full, 'frame', 7);
      this.body(full, 'hot', 7);
    } else {
      this.body(full, 'show', 7, { cells: this.hidden.on ? this.hidden.sets.solid : undefined });
      this.body(lite, 'show', 7);
      if (this.hidden.on) this.hidden.plain(7, [0, 0, w, h]);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, M.f);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, M.to);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    const soft = (2.2 * this.ratioNow) / M.part,
      room = [w / W, h / H],
      line = (P, more) => {
        gl.useProgram(P.p);
        gl.uniform2fv(P.u.room, room);
        more(P.u);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.none);
    for (const [from, to, d] of [
      [M.t, M.f1, [1 / W, 0]],
      [M.b1, M.f2, [0, 1 / H]],
    ]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to);
      this.bind(7, from);
      line(this.prog('FULL_VS', 'BLUR_FS'), u => {
        gl.uniform2fv(u.dot_, d);
        gl.uniform1f(u.soft, soft);
      });
    }
    this.bind(7, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
    if (cut) gl.enable(gl.SCISSOR_TEST);
    this.masked = { M, room, W, H };
  }
  /** Draws a line along the border of the blurred mask. */
  edge(box) {
    const gl = this.gl,
      { M, room, W, H } = this.masked,
      { p, u } = this.prog('FULL_VS', 'EDGE_FS');
    gl.viewport(...box);
    this.bind(7, M.t);
    this.bind(8, M.b2);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(p);
    gl.uniform2fv(u.room, room);
    gl.uniform1f(u.step_, 1 / (2.2 * this.ratioNow));
    gl.uniform2f(u.dot_, this.ratioNow / M.part / W, this.ratioNow / M.part / H);
    gl.bindVertexArray(this.none);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.bind(7, null);
    this.bind(8, null);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
  }
  /** Where a point in space is on the canvas, in page pixels. */
  project(p) {
    const m = this.camera().m,
      [W, H] = this.area(),
      [x, y, , w] = [0, 1, 2, 3].map(r => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
    return [((x / w) * 0.5 + 0.5) * W, (0.5 - (y / w) * 0.5) * H];
  }
  /** How muscles that work under others are shown, a key of HIDDEN. Counts from the next colours on. */
  get deep() {
    return this.hidden.how;
  }
  set deep(how) {
    this.hidden.how = HIDDEN.some(([k]) => k === how) ? how : 'window';
  }
  /** Palette cell under a point of the canvas, or -1. Draws just a few dots there: what is less than 2.5 page pixels wide, such as a crack between two muscles, does not count, so a tap on the middle of the abs cannot reach the back through it. under: null for what one sees there, false for the muscle on top even if it is glass, or cells to look for alone, as if nothing else were there. */
  pick(x, y, under = null) {
    const gl = this.gl;
    let box = null;
    const r = this.begin();
    if (this.tiles) {
      const [w, h] = this.area();
      if (y >= 2 * h) return -1;
      box = [Math.floor(x / w), Math.floor(y / h)];
      x = ((x % w) / w) * this.cv.clientWidth;
      y = ((y % h) / h) * this.cv.clientHeight;
    }
    const X = Math.round(x * r),
      Y = Math.round(this.cv.height - y * r),
      full = this.parts.filter(p => p.lod === 'full');
    const half = Math.round(4 * r),
      side = 2 * half + 1,
      T = (this.touch ||= { f: gl.createFramebuffer(), c: gl.createRenderbuffer(), d: gl.createRenderbuffer() }); // a tiny picture of its own without smoothed edges, which would mix two numbers into a third
    if (under === null && this.hidden.on) {
      this.px = this.cam.height / this.cv.height;
      this.hidden.prepare([0, 0, this.cv.width, this.cv.height]);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.f);
    if (T.side !== side) {
      T.side = side;
      for (const [b, kind, place] of [
        [T.c, gl.RGBA8, gl.COLOR_ATTACHMENT0],
        [T.d, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
      ]) {
        gl.bindRenderbuffer(gl.RENDERBUFFER, b);
        gl.renderbufferStorage(gl.RENDERBUFFER, kind, side, side);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, place, gl.RENDERBUFFER, b);
      }
    }
    gl.viewport(half - X, half - Y, this.cv.width, this.cv.height);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    if (this.look === 'wire')
      this.body(
        this.parts.filter(p => p.lod === 'lite'),
        'all',
        3,
      );
    else if (under) {
      this.body(full, 'show', 3, { cells: under });
      this.body(full, 'inside', 3, { cells: under });
    } else if (under === null && this.hidden.on) {
      this.body(full, 'show', 3, { cells: this.hidden.sets.solid });
      this.hidden.plain(3, [half - X, half - Y, this.cv.width, this.cv.height]);
    } else this.body(full, 'show', 3);
    const p = new Uint8Array(4 * side * side);
    gl.readPixels(0, 0, side, side, gl.RGBA, gl.UNSIGNED_BYTE, p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.draw(true);
    const at = (x, y) => {
        const i = 4 * ((y + half) * side + x + half);
        return p[i] === 255 && p[i + 1] === 255 ? -1 : p[i] + 256 * p[i + 1];
      },
      here = at(0, 0),
      mine = this.sideOf(here),
      run = (dx, dy) => {
        let n = 1;
        for (const s of [1, -1]) for (let k = 1; k <= half && this.sideOf(at(s * k * dx, s * k * dy)) === mine; k++) n++;
        return n;
      }; // a muscle and its patches count as one
    if (here < 0 || Math.min(run(1, 0), run(0, 1), run(1, 1) * 1.4, run(1, -1) * 1.4) >= 2.5 * r) return here; // wide enough in every direction to have been meant
    const near = new Map();
    for (let y = -half; y <= half; y++)
      for (let x = -half; x <= half; x++) {
        const c = at(x, y);
        if (c >= 0 && this.sideOf(c) !== mine) near.set(c, (near.get(c) || 0) + 1 / (x * x + y * y));
      }
    return near.size ? [...near].sort((a, b) => b[1] - a[1])[0][0] : here;
  }
}
