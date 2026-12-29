// The picture somebody sends to friends: the body from the angle on the screen, and a few words under it.
import { LOGO, LOGO_BOX } from '../face/logo';
import { themeColour, upShade } from './colours';
import { body } from './engine';

const W = 1080;
const H = 1350;
const EDGE = 60;
const FONT = '"Barlow Semi Condensed",sans-serif';
/** Part of the stage at the top that lies under the buttons. */
const COVERED = 0.13;
/** Rows that fit under the figures. */
const ROWS = 4;
/** Height of the logo in the corner. */
const LOGO_TALL = 128;

export interface Words {
  title: string;
  line: string;
  /** One more line, for example the muscles. */
  more?: string;
  /** For example what got stronger. */
  list?: { head: string; rows: [string, string][] } | undefined;
}
/** So many frames a figure may take until it has a size, about two seconds. */
const SOON = 120;
/** The bodies as they stand on the screen, one or two. Null when none is there. */
export async function view(): Promise<HTMLCanvasElement | null> {
  const { cv, r } = await body();
  for (let n = 0; n < SOON && !(cv.isConnected && cv.clientWidth); n++) await new Promise(requestAnimationFrame);
  if (!cv.clientWidth) return null;
  r.draw(true);
  // The graphics chip keeps nothing, so it is copied at once.
  const to = document.createElement('canvas');
  Object.assign(to, { width: cv.width, height: cv.height });
  to.getContext('2d')!.drawImage(cv, 0, 0);
  return to;
}
/** Draws the logo with its right edge and its foot there. Gives back how wide it is. */
function logo(c: CanvasRenderingContext2D, right: number, foot: number): number {
  const [x, y, w, h] = LOGO_BOX;
  const k = LOGO_TALL / h;
  c.save();
  c.translate(right - w * k, foot - LOGO_TALL);
  c.scale(k, k);
  c.translate(-x, -y);
  for (const [fill, d] of LOGO) {
    c.fillStyle = themeColour(fill);
    c.fill(new Path2D(d));
  }
  c.restore();
  return w * k;
}
/** covered: part of the figure's picture at the top that is left out. */
export function picture(v: HTMLCanvasElement, { title, line, more, list }: Words, covered = COVERED): HTMLCanvasElement {
  const out = document.createElement('canvas');
  Object.assign(out, { width: W, height: H });
  const c = out.getContext('2d')!;
  const [ground, ink, dim] = ['--stage', '--on-stage', '--stage-dim'].map(themeColour) as [string, string, string];
  c.fillStyle = ground;
  c.fillRect(0, 0, W, H);
  const rows = list?.rows.slice(0, ROWS) ?? [];
  const room = H - 190 - (more ? 54 : 0) - (rows.length ? 80 + rows.length * 54 : 0);
  const top = Math.round(v.height * covered);
  const tall = v.height - top;
  const scale = room / tall;
  // On a wide screen the edges stay out, on a narrow one the room behind the body runs on to them.
  const w = Math.min(v.width, W / scale);
  const gap = (W - w * scale) / 2;
  if (gap > 0) {
    c.drawImage(v, 1, top, 2, tall, 0, 0, gap + 1, room);
    c.drawImage(v, v.width - 3, top, 2, tall, W - gap - 1, 0, gap + 1, room);
  }
  c.drawImage(v, (v.width - w) / 2, top, w, tall, gap, 0, w * scale, room);
  let y = room + 70;
  const beside = W - 2 * EDGE - 30 - logo(c, W - EDGE, y + 56 + (more ? 54 : 0) + 8);
  const write = (text: string, colour: string, { size = 42, right = false, most = 700 } = {}) => {
    const font = (px: number) => `${size > 50 ? 700 : 500} ${px}px ${FONT}`;
    c.font = font(size);
    // Long names are set smaller, and past that narrower, so that they never meet what stands on the right.
    c.font = font(Math.max(size * 0.7, Math.min(size, (size * most) / c.measureText(text).width)));
    c.fillStyle = colour;
    c.textAlign = right ? 'right' : 'left';
    c.fillText(text, right ? W - EDGE : EDGE, y, most);
  };
  write(title, ink, { size: 76, most: beside });
  y += 56;
  write(line, dim, { most: beside });
  if (more) {
    y += 54;
    write(more, dim, { most: beside });
  }
  if (rows.length) {
    y += 74;
    write(list!.head, upShade());
    for (const [name, value] of rows) {
      y += 54;
      write(name, ink);
      write(value, ink, { right: true });
    }
  }
  return out;
}
export const asJpeg = (c: HTMLCanvasElement) => new Promise<Blob | null>(done => c.toBlob(done, 'image/jpeg', 0.9));
