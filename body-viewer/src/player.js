// Ties data, solver, colours and renderer together for one figure. No page elements in here.
import { Skeleton, solve } from './solver.js';
import { props } from './props.js';
import { muscleMap } from './muscles.js';
import { heat, hex, REST, BONE, TENDON, SHELL } from './colors.js';
import { plan, frames, frame, phase, seconds, repetition } from './timing.js';
import { clamp, add, mul, sub, len } from './math.js';
import { skin } from './model.js';
import { wholeMuscle } from './select.js';
const STEPS = 60,
  stepsOf = ex => (ex.quick ? 8 : ex.keys ? 5 : 1) * STEPS; // a rep is worked out at this many points, once each, and played by going smoothly from one to the next
export class Player {
  constructor(renderer, model, muscles) {
    this.r = renderer;
    this.muscles = muscles;
    this.setBody(model);
  }
  setBody(model) {
    this.model = model;
    this.kept = new Map();
    this.sk = new Skeleton(model);
    this.map = muscleMap(model, this.muscles);
    if (this.r.model !== model) this.r.setModel(model);
  }
  /** effort: { group: 0..1 }. scale, turned, steps: see colors.js. selected: a muscle group. cell: the muscle that was tapped, which gets the outline on both sides of the body and with all its heads; without it the whole group does. work: whether more of a colour means more work, so that a hidden muscle can be compared with the one on it. */
  paint(effort, { scale = 'heat', turned = false, steps = false, selected = null, side, other, cell = null, work = true } = {}) {
    const all = this.map.cells(effort, side, other),
      cells = work ? this.map.soften(all) : all,
      base = { muscles: hex(REST), bones: hex(BONE), connective: hex(TENDON), shell: hex(SHELL) },
      mine = new Set(selected ? this.map.cellsOf[selected] : []),
      one = cell == null ? null : wholeMuscle(this.model, this.map, cell);
    this.r.sel = selected ? 1 : -1;
    this.r.hidden.set(this.map.hidden(cells, { group: selected, rest: !work }), !!selected, this.map.low);
    this.r.setColors(
      c =>
        cells.get(c) > 0
          ? [...heat(scale, cells.get(c), steps, turned), 1]
          : [...(base[this.map.kind.get(c)] || base.muscles), 0],
      c => (!selected || !(mine.has(c) || this.map.groupOf(c) === selected) ? 0 : !one || one.has(c) ? 1 : 0.5),
    );
  }
  /** The other muscle at a point of the canvas, over or under the one of this cell that a tap gave: its cell, or -1. */
  otherAt(x, y, cell) {
    const below = this.map.under(cell),
      deeper = below ? this.r.pick(x, y, below) : -1;
    if (deeper >= 0) return deeper;
    const top = this.r.pick(x, y, false);
    return top >= 0 && this.map.groupOf(top) !== this.map.groupOf(cell) ? top : -1;
  }
  /** Where a muscle group is now: { center, size, normal }. side 'r' or 'l'; muscles in the middle ignore it. cell: only that one muscle. */
  locate(group, side, cell = null) {
    const key = cell == null ? group + side : cell;
    if (this.spots?.model !== this.model) this.spots = { model: this.model };
    if (!this.spots[key]) {
      const of = c => this.model.structures.find(s => s.cell === c)?.id || '',
        own = cell == null ? this.map.cellsOf[group] : [...this.map.together(cell)],
        over = this.model.patches.filter(p => p.deep.some(id => own.includes(this.model.structures.find(s => s.id === id).cell))), // where a hidden muscle comes nearest to the skin says which way it faces
        all = [...own, ...over.map(p => p.cell)],
        one = all.filter(c => (over.find(p => p.cell === c)?.covering || of(c)).endsWith('_' + side)),
        cells = new Set(one.length ? one : all);
      for (const lod of ['lite', 'full']) {
        // the light body holds only what can be seen; deep muscles need the full one
        const part = this.model.parts.find(q => q.lod === lod),
          v = new DataView(part.vbuf.buffer, part.vbuf.byteOffset, part.vbuf.byteLength),
          ids = [];
        for (let i = 0; i < part.vertices; i++) if (cells.has(v.getUint16(i * 20 + 6, true))) ids.push(i);
        if (ids.length > 20) {
          const step = Math.ceil(ids.length / 200);
          this.spots[key] = { part, ids: ids.filter((_, i) => i % step === 0) };
          break;
        }
      }
    }
    const { part, ids } = this.spots[key],
      list = skin(this.model, part, this.pose, this.world, ids),
      mean = k =>
        mul(
          list.reduce((a, q) => add(a, q[k]), [0, 0, 0]),
          1 / list.length,
        ),
      center = mean('p');
    return { center, normal: mean('n'), size: 2 * Math.max(...list.map(q => len(sub(q.p, center)))) };
  }
  /** The exercise at step k of STEPS, solved when first asked for. The steps lie closer at both ends, where straight arms and legs move fastest for the same change. */
  step(ex, k) {
    let list = this.kept.get(ex);
    if (!list) {
      if (this.kept.size > 5) this.kept.delete(this.kept.keys().next().value);
      this.kept.set(ex, (list = []));
    }
    if (!list[k]) {
      const pose = solve(this.sk, ex, 0.5 - 0.5 * Math.cos((Math.PI * k) / stepsOf(ex)));
      list[k] = { pose, world: this.sk.world(pose.q, pose.root), props: props(this.sk, ex, pose) };
    }
    return list[k];
  }
  /** One of the frames of the repetition in time, see src/timing.js. */
  tick(ex, k) {
    let list = this.kept.get(plan(ex));
    if (!list) {
      if (this.kept.size > 5) this.kept.delete(this.kept.keys().next().value);
      this.kept.set(plan(ex), (list = []));
    }
    if (!list[k]) {
      const { t, x } = frame(ex, k),
        pose = solve(this.sk, ex, t, x);
      list[k] = { pose, world: this.sk.world(pose.q, pose.root), props: props(this.sk, ex, pose) };
    }
    return list[k];
  }
  /** Plays the repetition: u is the share of its time that has passed, 0 to 1; whole numbers more are further repetitions, which differ a little from each other. Returns the pose and which phase runs. For seconds: player.length(ex). */
  play(ex, u) {
    const [a, b, f] = repetition(ex, u);
    this.put(ex, f ? this.between(this.moment(ex, a), this.moment(ex, b), f) : this.moment(ex, a));
    return { ...this.pose, phase: phase(ex, u - Math.floor(u)) };
  }
  /** The figure at x frames after the start of the repetition, between two frames as well. */
  moment(ex, x) {
    const n = frames(ex),
      k = Math.min(n - 1, Math.floor(x)),
      f = x - k,
      last = k === n - 1;
    return f < 1e-6 || (last && plan(ex).cut)
      ? this.tick(ex, k)
      : this.between(this.tick(ex, k), this.tick(ex, last ? 0 : k + 1), f);
  }
  length(ex) {
    return seconds(ex);
  }
  between(a, b, f) {
    const v = (x, y) => [x[0] + (y[0] - x[0]) * f, x[1] + (y[1] - x[1]) * f, x[2] + (y[2] - x[2]) * f],
      turn = (p, q) => {
        const s = p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3] < 0 ? -f : f,
          r = [0, 1, 2, 3].map(i => p[i] * (1 - f) + q[i] * s),
          l = Math.hypot(r[0], r[1], r[2], r[3]);
        return r.map(x => x / l);
      },
      same = a.props.length === b.props.length && a.props.every((p, i) => p.kind === b.props[i].kind);
    const near = f < 0.5 ? a : b,
      info = { ...near.pose.info };
    for (const k in info)
      if (typeof a.pose.info[k] === 'number' && typeof b.pose.info[k] === 'number')
        info[k] = a.pose.info[k] + (b.pose.info[k] - a.pose.info[k]) * f;
    return {
      pose: { ...near.pose, info },
      world: { R: a.world.R.map((q, i) => turn(q, b.world.R[i])), P: a.world.P.map((p, i) => v(p, b.world.P[i])) },
      props: same
        ? a.props.map((p, i) => {
            const q = b.props[i];
            return p.kind === 'tube'
              ? { ...p, a: v(p.a, q.a), b: v(p.b, q.b), r: p.r + (q.r - p.r) * f }
              : { ...p, c: v(p.c, q.c), s: v(p.s, q.s), q: turn(p.q, q.q) };
          })
        : near.props,
    };
  }
  /** Puts the figure at t of the way from the start (0) to the turning point (1) of the rep, standing still; with `keys` t is the share of the time of the whole repetition. For a moving figure use play(). */
  show(ex, t) {
    const N = stepsOf(ex),
      x = (Math.acos(1 - 2 * clamp(t, 0, 1)) / Math.PI) * N,
      n = Math.min(N - 1, Math.floor(x + 1e-9)),
      f = Math.max(0, x - n),
      now =
        f < 1e-6
          ? this.step(ex, n)
          : f > 1 - 1e-6
            ? this.step(ex, n + 1)
            : this.between(this.step(ex, n), this.step(ex, n + 1), f);
    return this.put(ex, now);
  }
  put(ex, now) {
    const pose = (this.pose = now.pose),
      i = pose.info;
    this.world = now.world;
    this.r.setPose(now.world);
    this.r.setProps(now.props);
    // muscles swell a little as they shorten: a drawing aid from the joint angles, not a simulation. 1 is 20 mm.
    const e = clamp(i.elbowBend / 130, 0, 1),
      k = clamp(i.kneeBend / 120, 0, 1),
      l = ex.load,
      sw = {
        biceps: 0.3 * e,
        triceps: 0.16 * (1 - e) * (l.triceps ? 1 : 0.3),
        quads: 0.2 * (1 - k) * (l.quads ? 1 : 0.2),
        hamstrings: 0.16 * k,
      };
    const rest = i.other && 0.3 * clamp(i.other.elbowBend / 130, 0, 1);
    this.idle ||= new Map();
    if (this.idle.model !== this.model) {
      this.idle.model = this.model;
      this.idle.left = new Set(this.model.structures.filter(s => s.id.endsWith('_l')).map(s => s.cell));
    }
    this.r.setSwell(c => {
      const g = this.map.groupOf(c);
      return i.other && g === 'biceps' && this.idle.left.has(c) ? rest : sw[g] || 0;
    });
    return pose;
  }
}
