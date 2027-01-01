// The 3D body from ../body-viewer, used as it is. There is one, moved between screens, because phones allow few of them.
import MUSCLES from '../../../body-viewer/data/muscles.json';
import STAND from '../../../body-viewer/data/stand.json';
import { controls } from '../../../body-viewer/src/controls.js';
import { type Limit, limit } from '../../../body-viewer/src/limit.js';
import { type Model, readModel, skin } from '../../../body-viewer/src/model.js';
import { Player } from '../../../body-viewer/src/player.js';
import { Renderer } from '../../../body-viewer/src/renderer.js';

import { HALVES, isHalf } from '../exercises/halves';
import { S, styleNow } from '../shared/store';
import { backTo, type Camera, centerOf, hold, other, outside, placeOf, type Whole } from './camera';
import { scaleNow } from './colours';

/** A tapped piece of the body: its muscle, the part of it where the parts are counted, the cell, and the side of the body. */
export interface Hit {
  g: string;
  half: string | undefined;
  /** A small muscle that only helps this group, with a name of its own. */
  helper: string | undefined;
  cell: number;
  side: 'r' | 'l' | null;
  /** The muscle that lies over or under it at the same place. */
  other?: () => Hit | null;
}
export interface Engine {
  cv: HTMLCanvasElement;
  r: Renderer;
  /** How many pictures a second: every loop that plays asks it before it moves the body. */
  rate: Limit;
  p: Player;
  /** Puts on the body the person picked. whole: with the triangles that none of our movements show, for one that somebody made. */
  dress(whole?: boolean): Promise<void>;
  /** Which body it wears. Without a connection it may be another one than the picked one. */
  kind(): Kind;
  /** Draws with the next frame. */
  draw(): void;
  /** Two bodies side by side, the second one from its other side: a still picture. Fingers only say which of them is meant. */
  two: boolean;
  /** Keeps the view on the body, and never smaller than this. */
  whole: Whole | null;
  /** Runs this with the camera on the first or the second of two bodies. */
  aside<T>(second: boolean, f: () => T): T;
  /** Moves the view back when it has left the body, or nearly. */
  keep(): void;
  /** Moves the view there. Without time it jumps. */
  glide(to: Partial<Omit<Camera, 'stand'>>, ms: number): void;
  /** Forgets the fingers on it, which may leave the screen somewhere else. */
  free(): void;
  /** What the screen that shows the body does with it. */
  on: On;
}
interface On {
  /** x and y: pixels on the canvas. second: the second one of two bodies. */
  tap(hit: Hit | null, x: number, y: number, second: boolean): void;
  twice(hit: Hit): void;
  /** Just before a picture is drawn. True while the view goes on moving by itself. */
  before(): boolean;
  drawn(): void;
  /** along: the view moved. turned: it went round the body. Neither for a plain zoom. */
  moved(along: boolean, turned: boolean): void;
  reset(): void;
  /** Two bodies, and fingers that want to go closer to one of them, at this height in metres. */
  closer(second: boolean, y: number): void;
}
const nobody = (): On => ({ tap() {}, twice() {}, before: () => false, drawn() {}, moved() {}, reset() {}, closer() {} });
/** Packed by tools/build.mjs, which puts a fingerprint in the names. */
type Kind = 'male' | 'female';
declare const __BODY__: Record<Kind, [string, string]>;
const FILES: Record<Kind, [string, string]> = typeof __BODY__ === 'undefined' ? { male: ['', ''], female: ['', ''] } : __BODY__;

/** The body is not on this phone yet and could not be fetched, which says nothing about what the browser can draw. */
export class NoConnection extends Error {}
async function load(name: string) {
  const r = await fetch(name).catch(() => {
    throw new NoConnection(name);
  });
  if (!r.ok || !r.body) throw new Error(`${name}: ${r.status}`);
  return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
/** Which part of a muscle a cell belongs to, spots that cover a deeper muscle included. */
function halfOfCell(model: Model): Map<number, string> {
  const part = (id: string) => HALVES.find(h => h.cells.includes(id.replace(/_[rl]$/, '')))?.id;
  const all = [...model.structures, ...model.patches.map(p => ({ cell: p.cell, id: p.covering }))];
  return new Map(all.flatMap(s => (part(s.id) ? [[s.cell, part(s.id)!] as const] : [])));
}
/** Lets the colours name parts of a muscle: a part without a value takes the colour of the muscle. */
function colourHalves(p: Player, half: Map<number, string>) {
  const whole = p.map.cells;
  p.map.cells = (load, side, other) => {
    const groups = Object.fromEntries(Object.entries(load).filter(([g]) => !isHalf(g)));
    const out = whole(groups, side, other);
    for (const [cell, id] of half) if (out.has(cell) && load[id] !== undefined) out.set(cell, load[id]!);
    return out;
  };
}
const models: Partial<Record<Kind, Promise<Model>>> = {};
const kinds = new WeakMap<Model, Kind>();
/** Throws when it cannot be fetched; the next call tries again. */
export const modelOf = (kind: Kind): Promise<Model> => {
  models[kind] ??= Promise.all([load(FILES[kind][0]), load(FILES[kind][1])])
    .then(files => {
      const m = readModel(...files);
      kinds.set(m, kind);
      return m;
    })
    .catch(e => {
      delete models[kind];
      throw e;
    });
  return models[kind];
};
/** The body the person picked. When it is not on this phone and there is no connection, the usual one. */
const wanted = async (): Promise<Model> => {
  const { figure } = S.settings;
  return figure === 'male' ? modelOf('male') : modelOf(figure).catch(() => modelOf('male'));
};
const wholes = new WeakMap<Model, Model>();
function wholeOf(m: Model): Model {
  const all = wholes.get(m) ?? { ...m, parts: m.parts.map(({ seen: _, ...p }) => p) };
  wholes.set(m, all);
  return all;
}
const spreads = new WeakMap<Model, number[]>();
/** Numbers of points all over the skin, one for each 5 cm: enough to know where the body is. */
function evenly(m: Model): number[] {
  let few = spreads.get(m);
  if (few) return few;
  const { vbuf, vertices } = m.parts.find(o => o.lod === 'lite')!;
  const v = new DataView(vbuf.buffer, vbuf.byteOffset, vbuf.byteLength);
  const seen = new Map<number, number>();
  const cell = (at: number) => Math.round((v.getInt16(at, true) * m.scale) / 0.05) + 100;
  for (let i = 0; i < vertices; i++) {
    const at = i * 20;
    const key = (cell(at) * 1000 + cell(at + 2)) * 1000 + cell(at + 4);
    if (!seen.has(key)) seen.set(key, i);
  }
  few = [...seen.values()];
  spreads.set(m, few);
  return few;
}
/** The camera sees this much up and down at a distance of 1. */
const OPENING = 2 * Math.tan((12 * Math.PI) / 180);
async function build(): Promise<Engine> {
  let model = await wanted();
  const cv = document.createElement('canvas');
  cv.tabIndex = 0;
  cv.setAttribute('role', 'application');
  const r = new Renderer(cv, model);
  const rate = limit(r);
  let queued = false;
  let gliding = 0;
  /** Where the points of the body are in the pose it was last asked for. */
  let held: { world: unknown; spots: number[][] } = { world: null, spots: [] };
  const fingers = new Set<number>();
  const e: Engine = {
    cv,
    r,
    p: new Player(r, model, MUSCLES),
    rate,
    on: nobody(),
    dress: async () => {},
    kind: () => kinds.get(model) ?? 'male',
    draw() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function next(now) {
        if (cv.isConnected && !rate.draw(now)) return void requestAnimationFrame(next);
        queued = false;
        if (!cv.isConnected) return;
        const goesOn = e.on.before();
        r.draw();
        e.on.drawn();
        if (goesOn) e.draw();
      });
    },
    two: false,
    whole: null,
    aside(second, f) {
      const { yaw, center } = r;
      if (second) Object.assign(r, other(r));
      const out = f();
      Object.assign(r, { yaw, center });
      return out;
    },
    keep() {
      const [w, h] = [cv.clientWidth, cv.clientHeight];
      if (e.two || !w || !h) return;
      if (held.world !== e.p.world) {
        const part = model.parts.find(o => o.lod === 'lite')!;
        held = { world: e.p.world, spots: skin(model, part, e.p.pose, e.p.world, evenly(model)).map(s => s.p) };
      }
      const { k, x, y } = r.view();
      const away = (k * h) / OPENING;
      const half: [number, number] = [(k * w) / 2, (k * Math.max(80, h - r.pad[0]! - r.pad[1]!)) / 2];
      const out = x.map((_, i) => x[(i + 1) % 3]! * y[(i + 2) % 3]! - x[(i + 2) % 3]! * y[(i + 1) % 3]!);
      /** The skin from the middle of the view: to the right, up and towards the camera. */
      const seen = () =>
        held.spots.map(p => {
          const d = p.map((v, i) => v - r.center[i]!);
          return [x, y, out].map(way => d[0]! * way[0]! + d[1]! * way[1]! + d[2]! * way[2]!) as [number, number, number];
        });
      // What is nearer to the camera moves further than the middle of the view, so once is not always enough.
      for (let n = 0; n < 3; n++) {
        // The renderer draws from half the way on. Skin closer than that would be cut open, and one would look inside.
        const back = outside(seen(), half, away / 2);
        r.center = r.center.map((v, i) => v + back * out[i]!);
        const spots = seen()
          .filter(([, , deep]) => deep < away * 0.9)
          .map(([a, b, deep]): [number, number] => [(a * away) / (away - deep), (b * away) / (away - deep)]);
        const [right, up] = backTo(spots, half);
        if (back + Math.abs(right) + Math.abs(up) < 1e-4) return;
        r.center = r.center.map((v, i) => v + right * x[i]! + up * y[i]!);
      }
    },
    glide(to, ms) {
      cancelAnimationFrame(gliding);
      const { yaw, pitch, span, center, stand } = r;
      const from = { yaw, pitch, span, ...placeOf(r) };
      const there = { yaw, pitch, span, center, stand, ...to };
      const goal = { yaw: there.yaw, pitch: there.pitch, span: there.span, ...placeOf(there) };
      const start = performance.now();
      const step = (now: number) => {
        const part = ms ? between(0, (now - start) / ms, 1) : 1;
        const soft = part * part * (3 - 2 * part);
        const at = (k: keyof typeof goal) => from[k] + (goal[k] - from[k]) * soft;
        Object.assign(r, { yaw: at('yaw'), pitch: at('pitch'), span: span * (goal.span / span) ** soft });
        r.center = centerOf(r, { x: at('x'), y: at('y'), deep: at('deep') });
        if (part < 1) gliding = requestAnimationFrame(step);
        e.draw();
      };
      if (ms) gliding = requestAnimationFrame(step);
      else step(start);
    },
    free() {
      for (const pointerId of fingers) cv.dispatchEvent(new PointerEvent('pointercancel', { pointerId }));
    },
  };
  r.onfiner = () => e.draw();
  beside(e);
  let half = halfOfCell(model);
  colourHalves(e.p, half);
  e.dress = async whole => {
    const usual = await wanted();
    const next = whole ? wholeOf(usual) : usual;
    if (next === model) return;
    model = next;
    e.p.setBody(model);
    held = { world: null, spots: [] };
    half = halfOfCell(model);
    colourHalves(e.p, half);
  };
  const hit = (x: number, y: number, cell = r.pick(x, y)): Hit | null => {
    const g = cell < 0 ? null : e.p.map.groupOf(cell);
    const side = /_([rl])$/.exec(model.structures.find(s => s.cell === cell)?.id ?? '')?.[1] as 'r' | 'l' | undefined;
    return g ? { g, half: half.get(cell), helper: e.p.map.helper(cell)?.id, cell, side: side ?? null } : null;
  };
  let zoomed = false;
  /** What the last two taps met. Two quick ones mean the first: the second may already have gone to the muscle under it. */
  let taps: (Hit | null)[] = [];
  /** How far two fingers have gone apart on two bodies. */
  let spread = 1;
  cv.addEventListener('pointerdown', o => {
    spread = 1;
    fingers.add(o.pointerId);
  });
  for (const end of ['pointerup', 'pointercancel'] as const) cv.addEventListener(end, o => fingers.delete(o.pointerId));
  const move = <A extends unknown[]>(f: (...a: A) => void) => {
    return (...a: A) => {
      if (e.two) return;
      cancelAnimationFrame(gliding);
      f(...a);
      if (e.whole) hold(r, e.whole, (r.view().k * cv.clientWidth) / 2);
      e.keep();
    };
  };
  const zoom = move((f: number, x?: number, y?: number) => r.zoom(e.whole ? Math.min(f, e.whole.span / r.span) : f, x, y));
  const second = (x: number) => e.two && x > cv.clientWidth / 2;
  const hand = {
    turn: move((d: number) => r.turn(d)),
    tilt: move((d: number) => r.tilt(d)),
    lift: move((d: number) => r.lift(d)),
    pan: move((x: number, y: number) => r.pan(x, y)),
    rest: () => r.rest(),
    zoom(f: number, x?: number, y?: number) {
      if (!e.two) return zoom(f, x, y);
      spread *= f;
      if (spread > CLOSER) return;
      // Once for these fingers: the next screen may not be there yet when they move again, and would open twice.
      spread = Infinity;
      const [top, bottom] = r.pad;
      const middle = (cv.clientHeight + top! - bottom!) / 2;
      e.on.closer(second(x ?? 0), r.center[1]! + (middle - (y ?? middle)) * r.view().k);
    },
  };
  controls(cv, hand, {
    changed(along, turned) {
      if (e.two) return;
      e.on.moved(!!along, !!turned);
      e.draw();
    },
    reset: () => e.on.reset(),
    following: () => zoomed,
    tap(x, y, double) {
      if (double && e.two) return;
      const h = double ? taps[0] : e.aside(second(x), () => hit(x, y));
      if (!double) {
        if (h) h.other = () => e.aside(second(x), () => hit(x, y, e.p.otherAt(x, y, h.cell)));
        taps = [...taps.slice(-1), h ?? null];
        return e.on.tap(h ?? null, x, y, second(x));
      }
      zoomed = !!h;
      if (h) e.on.twice(h);
    },
  });
  cv.addEventListener('webglcontextlost', forget); // the next screen builds a new one
  built = e;
  return e;
}
const between = (low: number, v: number, high: number) => Math.max(low, Math.min(high, v));
/** Two fingers this much further apart want to go closer. */
const CLOSER = 0.87;
/** Draws the second of two bodies over its half of the finished picture, room and floor included. */
function beside(e: Engine) {
  const { r } = e;
  const { gl, scene, edge } = r;
  let cut = false;
  r.scene = (style, box) => {
    scene.call(r, style, box);
    if (!e.two) return;
    const [, , w, h] = box;
    const half = Math.round(w / 2);
    // While a finger points at the second body, the camera is on that one, and the first is the one that is missing.
    const from = placeOf(r).x > 0 ? half : 0;
    const { cam } = r;
    e.aside(true, () => {
      r.cam = r.camera();
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(from, 0, from ? w - half : half, h);
      gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      cut = true;
      scene.call(r, style, box);
      cut = false;
      gl.disable(gl.SCISSOR_TEST);
    });
    r.cam = cam;
  };
  // The line round a selected muscle is prepared in pictures of another size.
  r.edge = (...a) => {
    if (cut) gl.disable(gl.SCISSOR_TEST);
    edge.apply(r, a);
    if (cut) gl.enable(gl.SCISSOR_TEST);
  };
}
let engine: Promise<Engine> | null = null;
let built: Engine | null = null;
export const forget = () => {
  engine = null;
  built = null;
};
export const body = () => {
  engine ??= build();
  return engine;
};
/** Runs when nothing else happens. */
const idle = (f: () => void) => (window.requestIdleCallback ?? ((g: () => void) => setTimeout(g, 200)))(f);
/** Whether there is a graphics chip. Without one the first drawing would block the screen for seconds. */
let chip: boolean | undefined;
function hasChip(): boolean {
  if (chip === undefined) {
    const probe = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    probe?.getExtension('WEBGL_lose_context')?.loseContext();
    chip = !!probe;
  }
  return chip;
}
/** A picture of the standing body in these colours, drawn out of sight. Null while a screen shows the body. */
async function portrait(colours: Record<string, number>): Promise<string | null> {
  const e = await body();
  await e.dress();
  if (e.cv.isConnected) return null;
  const box = document.createElement('div');
  box.className = 'out-of-sight';
  box.append(e.cv);
  document.body.append(box);
  const { view } = STAND;
  Object.assign(e.r, { yaw: view.yaw, pitch: 6, center: [0, view.y, 0], span: view.span, wide: 0.66, pad: [4, 4], bg: STAGE });
  Object.assign(e.r, { style: Number(styleNow()), ink: S.settings.outline, deep: S.settings.under, look: S.settings.look });
  e.p.show(STAND, 0);
  e.p.paint(colours, scaleNow());
  const url = still(e.cv);
  e.cv.remove();
  box.remove();
  return url;
}
/** Waits until no screen shows the body, which a new screen in front takes a moment to do. */
export async function unused(e: Engine): Promise<boolean> {
  for (let k = 0; k < 40 && e.cv.isConnected; k++) await new Promise(go => setTimeout(go, 25));
  return !e.cv.isConnected;
}
/** Asks for a portrait when the phone has time for it, and not at all where the first drawing would block the screen. */
export function whenIdle(colours: Record<string, number>, done: (url: string) => void) {
  const take = () => {
    if (!engine && !hasChip()) return;
    portrait(colours)
      .then(url => url && done(url))
      .catch(forget);
  };
  const id = setTimeout(() => idle(take), engine ? 0 : START);
  return () => clearTimeout(id);
}
/** The app is drawn and loaded by then, in milliseconds. */
const START = 2500;
/** Draws the body once out of sight, so that the first screen with it opens at once. */
export const prepare = () => void whenIdle({}, () => {});
/** The colour behind the body, --stage in theme.css. */
export const STAGE = [0.063, 0.071, 0.086];
/** What a canvas shows, as a picture. The figure has to be drawn again for it, because the graphics chip keeps nothing. */
export function still(cv: HTMLCanvasElement): string {
  if (built?.cv === cv) built.r.draw();
  return cv.toDataURL('image/jpeg', 0.85);
}
/** Takes the body off a screen. */
export function letGo(e: Engine) {
  e.free();
  e.glide({}, 0);
  e.on = nobody();
  e.two = false;
  e.whole = null;
  e.cv.remove();
}
