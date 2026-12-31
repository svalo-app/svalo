// Muscles that work under another one. Where such a muscle lies, the one on top turns to glass, and what is under it is drawn.
//
// Window: glass only round the hidden muscle, getting solid with the distance. Its shape comes from a small, blurred picture of the hidden muscles alone.
// Whole: all of the muscle on top is glass. Stripes: it stays solid, and the hidden one is drawn on it as an outline with stripes in its own colour.
export const HIDDEN = [
  ['window', 'See-through window'],
  ['whole', 'Whole muscle see-through'],
  ['stripes', 'Outline with stripes'],
];
const SPINE = 1, // their spot in muscles.js
  SOFT = 0.0125, // how far the glass reaches round a hidden muscle, in metres (one sigma)
  UNDER = 0.12, // a hidden muscle further below the one on top than this is not seen through it
  BACK = 0.05, // the same for the muscles along the spine, unless they are selected: from the side one would look at ribs
  RIBS = /^(ribs|intercostals)/, // always under the muscles that a window shows
  DEEPER = 0.03, // so much further away than it is does one see, through glass, what must not cover a hidden muscle
  UNDERNEATH = 2, // the bit of the stencil that says: here a muscle on top covers what is there
  SMALL = 4, // the picture for it has this many times fewer dots each way
  TAPS = 5; // the blur in shaders.js reaches this many dots far with good quality
export class Hidden {
  constructor(renderer) {
    this.r = renderer;
    this.how = 'window';
    this.sets = null;
    this.pictures = {};
  }
  /** found: from muscleMap().hidden(), or null. firm: a selected muscle is always shown through a window. low: cells whose colour ends above the lowest ribs. */
  set(found, firm = false, low = []) {
    const { r } = this,
      { tintData: T } = r;
    this.now = firm ? 'window' : this.how;
    for (let c = 0; c < 512; c++) T[(512 + c) * 4 + 3] = 0;
    for (const c of low) T[(512 + c) * 4 + 3] = 128;
    if (!found) {
      this.sets = null;
      this.soon ||= setTimeout(() => {
        this.soon = 0;
        this.start('window');
      }, 1500); // so that the first tap on a hidden muscle need not wait for them
    } else {
      const bones = new Set(r.model.structures.filter(q => q.layer === 'bones').map(q => q.cell)),
        flags = () => new Uint8Array(512),
        s = { top: flags(), solid: flags().fill(1), deep: flags(), rest: flags(), bone: flags(), ribs: null, spine: null };
      for (const [c, spots] of found.tops) {
        s.top[c] = 1;
        s.solid[c] = 0;
        if (!firm && spots & (1 << SPINE)) (s.spine ||= flags())[c] = 1;
        T[(512 + c) * 4 + 3] = spots;
      }
      const boxes = this.boxes(),
        meets = (a, b) => [0, 1, 2].every(k => a[k] < b[k + 3] && b[k] < a[k + 3]),
        ribs = new Set(this.now === 'window' ? r.model.structures.filter(q => RIBS.test(q.id)).map(q => q.cell) : []),
        round = [...(this.now === 'whole' ? found.tops : found.deep).keys()].map(c => boxes.get(c)).filter(Boolean);
      for (const [c, spot] of found.deep) {
        s.deep[c] = 1;
        T[(512 + c) * 4 + 3] |= 1 << spot;
      }
      for (const [c, b] of boxes)
        if (!s.top[c] && !s.deep[c] && round.some(q => meets(b, q))) {
          s.rest[c] = 1; // other things that glass may lay bare
          if (ribs.has(c)) {
            (s.ribs ||= flags())[c] = 1;
            s.solid[c] = 0;
          } else if (bones.has(c)) s.bone[c] = 1;
        }
      this.sets = s;
      this.start(this.now);
    }
    r.dirty = true;
  }
  /** Whether the picture being drawn has any. The skeleton look shows deep muscles anyway. */
  get on() {
    return !!this.sets && this.r.look === 'muscle';
  }
  /** The driver prepares its programs while the page goes on. */
  start(how) {
    const { r } = this;
    if (r.gl.isContextLost()) return;
    const all =
      how === 'stripes'
        ? [r.kindOf(10, 0), r.kindOf(0, r.style, 2)]
        : [r.kindOf(10, 0), ...[1, 2, ...(how === 'window' ? [3] : [])].map(g => r.kindOf(0, r.style, g))];
    for (const v of all) r.start('BODY_VS', 'BODY_FS', v);
  }
  /** The box round each cell on the body at rest. */
  boxes() {
    const { model } = this.r;
    if (this.known?.model !== model) {
      const all = new Map(),
        { scale } = model;
      for (const p of model.parts)
        if (p.lod === 'full') {
          const v = new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength);
          for (let i = 0; i < p.vertices; i++) {
            const o = i * 20,
              c = v.getUint16(o + 6, true);
            let b = all.get(c);
            if (!b) all.set(c, (b = [9, 9, 9, -9, -9, -9]));
            for (let k = 0; k < 3; k++) {
              const x = v.getInt16(o + 2 * k, true) * scale;
              if (x < b[k]) b[k] = x;
              if (x > b[k + 3]) b[k + 3] = x;
            }
          }
        }
      this.known = { model, all, waist: model.joints.find(j => j.name === 'spine_04').pos[1] + 0.03 };
    }
    return this.known.all;
  }
  /** Where hidden muscles lie closely under those on top. */
  prepare([x, y, W, H]) {
    const { r } = this,
      { gl } = r,
      sharp = this.now === 'stripes';
    this.waist = this.known.waist;
    this.box = [x, y, W, H];
    if (this.now === 'whole') return;
    const part = sharp ? 1 : SMALL,
      w = Math.ceil(W / part),
      h = Math.ceil(H / part),
      P = this.picture(sharp ? 'sharp' : 'small', w, h, sharp ? 1 : 2),
      cut = gl.isEnabled(gl.SCISSOR_TEST);
    if (cut) gl.disable(gl.SCISSOR_TEST);
    r.bind(9, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, P.f[0]);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.colorMask(false, false, false, false);
    r.body(r.full, 'show', 6, { cells: this.sets.top, back: UNDER });
    if (this.sets.spine) r.body(r.full, 'show', 6, { cells: this.sets.spine, back: BACK });
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    r.body(r.full, 'inside', 10, { cells: this.sets.deep });
    r.body(r.full, 'show', 10, { cells: this.sets.deep });
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
    if (!sharp) {
      const wide = SOFT / (r.px * part),
        step = Math.max(1, wide / TAPS),
        { p, u } = r.prog('FULL_VS', 'BLUR_FS');
      gl.useProgram(p);
      gl.uniform2f(u.room, 1, 1);
      gl.uniform1f(u.soft, wide / step);
      gl.bindVertexArray(r.none);
      for (const [from, to, d] of [
        [0, 1, [step / w, 0]],
        [1, 0, [0, step / h]],
      ]) {
        r.bind(7, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, P.f[to]);
        r.bind(7, P.t[from]);
        gl.uniform2fv(u.dot_, d);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      r.bind(7, null);
      gl.bindVertexArray(null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    r.bind(9, P.t[0]);
    this.dots = part;
    gl.viewport(x, y, W, H);
    gl.enable(gl.DEPTH_TEST);
    if (cut) gl.enable(gl.SCISSOR_TEST);
  }
  picture(name, w, h, many) {
    const { gl } = this.r,
      P = (this.pictures[name] ||= { f: [], t: [], w: 0, h: 0 });
    if (P.w === w && P.h === h) return P;
    Object.assign(P, { w, h });
    for (let i = 0; i < many; i++) {
      gl.deleteTexture(P.t[i]);
      P.f[i] ||= gl.createFramebuffer();
      const t = (P.t[i] = gl.createTexture());
      this.r.bind(9, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, P.f[i]);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, P.f[0]);
    P.d ||= gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, P.d);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, P.d);
    this.r.bind(9, null);
    return P;
  }
  /** What the shaders need to know. box: where the picture lies in the one being drawn, if that is not the canvas. */
  tell(u, box = this.box) {
    const { gl } = this.r;
    if (u.place) gl.uniform4f(u.place, box[0], box[1], 1 / box[2], 1 / box[3]);
    if (u.waist) gl.uniform1f(u.waist, this.waist || 9);
    if (u.way)
      gl.uniform1i(
        u.way,
        HIDDEN.findIndex(([k]) => k === this.now),
      );
    if (u.dots) gl.uniform1f(u.dots, this.dots || 1);
  }
  /** Draws the muscles on top and what shows through them. The rest of the body is there already. */
  draw(blend) {
    const { r, sets, now } = this,
      { gl } = r,
      glass = now !== 'stripes';
    if (glass) {
      const comic = gl.isEnabled(gl.STENCIL_TEST), // the Comic style keeps bit 1 for itself
        only = on => {
          gl.stencilMask(on ? 0 : 255);
          gl.stencilFunc(on ? gl.EQUAL : gl.ALWAYS, on ? UNDERNEATH : 1, on ? UNDERNEATH : 255);
          if (!on && !comic) gl.disable(gl.STENCIL_TEST);
          else gl.enable(gl.STENCIL_TEST);
        };
      // Where does a muscle on top lie in front of everything solid? Only there is something seen through glass: a bone that lies open, such as the collarbone in front of a window in the back, keeps its colour.
      gl.enable(gl.STENCIL_TEST);
      gl.stencilMask(UNDERNEATH);
      gl.stencilFunc(gl.ALWAYS, UNDERNEATH, UNDERNEATH);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      gl.colorMask(false, false, false, false);
      gl.depthMask(false);
      r.body(r.full, 'show', 6, { cells: sets.top });
      gl.depthMask(true);
      gl.colorMask(true, true, true, true);
      only(true);
      r.body(r.full, 'inside', 0, { cells: sets.rest, glass: 1, back: DEEPER }); // so that what lies on a hidden muscle does not cover it
      only(false);
      if (sets.ribs) {
        r.body(r.full, 'show', 0, { cells: sets.ribs, glass: 1, back: DEEPER }); // a muscle that is stretched round the chest cuts through the ribs
        r.body(r.full, 'show', 0, { cells: sets.ribs, glass: 3 });
      }
      r.body(r.full, 'inside', 0, { cells: sets.deep, glass: 1 });
      gl.depthFunc(gl.LEQUAL); // parts of them that lie open are there already, but in the dark that the muscle on top leaves
      r.body(r.full, 'show', 0, { cells: sets.deep, glass: 1 });
      only(true);
      r.body(r.full, 'show', 0, { cells: sets.bone, glass: 1 });
      only(false);
      gl.depthFunc(gl.LESS);
    }
    gl.colorMask(false, false, false, false);
    r.body(r.full, 'show', 6, { cells: sets.top });
    gl.colorMask(true, true, true, true);
    gl.depthFunc(gl.LEQUAL);
    if (glass) blend(true);
    r.body(r.full, 'show', 0, { cells: sets.top, glass: 2 });
    if (glass) blend(false);
    gl.depthFunc(gl.LESS);
  }
  /** The same without colours, for the outline of the selection and for taps: what one sees at a spot is what counts there. */
  plain(mode, box) {
    const { r, sets } = this;
    if (this.now === 'stripes') return r.body(r.full, 'show', mode, { cells: sets.top });
    if (sets.ribs) r.body(r.full, 'show', mode, { cells: sets.ribs, glass: 3, box });
    r.body(r.full, 'show', mode, { cells: sets.top, glass: 2, box });
    r.body(r.full, 'inside', mode, { cells: sets.deep, glass: 1, box });
  }
}
