// The body out of sight, in the size of a picture to share. It is drawn when a picture is asked for, one at a time.
import STAND from '../../../body-viewer/data/stand.json';
import { skin } from '../../../body-viewer/src/model.js';
import { S, styleNow } from '../shared/store';
import { APART, centerOf } from './camera';
import { closeUp, type Shown, type Spot, type View, wholeView } from './closeup';
import { scaleNow } from './colours';
import { body, STAGE, unused } from './engine';

export type Side = 'front' | 'back';
export interface Studio {
  /** Whether this side can be shown close up. */
  near(side: Side): boolean;
  /** Draws it and hands over the canvas, which keeps its picture only until f ends. Null while another screen shows the body. */
  take<T>(shown: Shown, f: (cv: HTMLCanvasElement) => T): T | null;
  /** Waits for the finer surface, when the last picture was near enough to show the difference. True: taken again it is better. */
  finer(): Promise<boolean>;
  close(): void;
}
/** Every so many points of the skin say where the camera goes. */
const EVERY = 5;
/** How long a picture waits for the finer surface, in milliseconds. The one without it can be shared meanwhile. */
const PATIENCE = 15_000;

/** colours: 0 to 1 for each muscle. wide and high: in dots. */
export async function openStudio(colours: Record<string, number>, wide: number, high: number): Promise<Studio> {
  const e = await body();
  await e.dress();
  if (!(await unused(e))) throw new Error('the body is in use');
  const { cv, r, p } = e;
  const dots = Math.min(window.devicePixelRatio || 1, 3);
  const box = document.createElement('div');
  box.className = 'out-of-sight';
  Object.assign(box.style, { width: `${wide / dots}px`, height: `${high / dots}px`, left: `${-wide}px` });
  document.body.append(box);
  const here = () => cv.parentNode === box;
  const enter = () => {
    if (!cv.isConnected) box.append(cv);
    if (!here() || r.gl.isContextLost()) return false;
    p.show(STAND, 0);
    return true;
  };
  let spots: Spot[] | null = null;
  const found = new Map<Side, View | null>();
  const near = (side: Side): View | null => {
    if (!found.has(side)) {
      if (!spots) {
        if (!enter()) return null;
        const cells = p.map.cells(colours);
        const part = p.model.parts.find(o => o.lod === 'lite')!;
        spots = skin(p.model, part, p.pose, p.world, EVERY).map(s => ({ p: s.p, n: s.n, work: cells.get(s.cell) ?? 0 }));
      }
      found.set(side, closeUp(spots, side === 'back'));
    }
    return found.get(side)!;
  };
  const viewOf = (shown: Shown): View => {
    const [side, close] = shown.split('-') as [Side | 'both', 'near' | undefined];
    if (side !== 'both') return (close && near(side)) || wholeView(STAND.view, side === 'back');
    const { yaw, y, span } = STAND.view;
    return { yaw, pitch: 6, center: centerOf({ yaw, stand: r.stand }, { x: APART, y, deep: 0 }), span, wide: 0.92 };
  };
  return {
    near: side => !!near(side),
    take(shown, f) {
      if (!enter()) return null;
      Object.assign(r, {
        bg: STAGE,
        pad: [0, 0],
        style: Number(styleNow()),
        ink: S.settings.outline,
        deep: S.settings.under,
        look: S.settings.look,
      });
      p.paint(colours, scaleNow());
      Object.assign(r, viewOf(shown));
      e.two = shown === 'both';
      try {
        r.draw(true);
        return f(cv);
      } finally {
        e.two = false;
      }
    },
    async finer() {
      if (!r.near || r.refining == null) return false;
      // The canvas is not to be drawn in between.
      r.onfiner = null;
      const end = performance.now() + PATIENCE;
      while (r.refining != null && here() && performance.now() < end) await new Promise(go => setTimeout(go, 50));
      r.onfiner = () => e.draw();
      return here() && r.refining == null;
    },
    close() {
      if (here()) cv.remove();
      box.remove();
    },
  };
}
