// Draws Svalo's kettlebell from a few numbers, so that it can glide from any look into any other.
// Its face sits on a ball: glasses, eyes and mouth move together when it turns. It turns only to the right in the picture, away from the marks on its cheek.
import { BODY, HANDLE, MARKS, SHADE, SHINE } from './body';

export interface Look {
  /** Where the eyes look, in lens sizes: 0.3 is a third of a lens to the right, or down. */
  dx: number;
  dy: number;
  /** How far each upper lid is down: 0 open, 1 shut. */
  lids: readonly [number, number];
  /** How the edges of the lids lean, in degrees. */
  tilt: readonly [number, number];
  /** Size of the pupils, in lens sizes. */
  pupil: number;
  /** One raised brow over the right eye, 0 to 1. */
  brow: number;
  /** The crooked smile: 0 no mouth, 1 all of it. */
  smile: number;
  /** How far the glasses slid down its nose, 0 to 1. */
  slip: number;
  /** Degrees, 0 to 28. */
  turn: number;
  /** Where it stands, and how much it is pressed together. */
  x: number;
  y: number;
  squash: number;
}
export type Glasses = 'own' | 'big' | 'eight' | 'reading';
export interface Shape {
  d: string;
  fill?: string;
  stroke?: string;
  width?: number;
  opacity?: number;
  /** Only what lies inside this outline is seen. */
  inside?: 'body' | 'left' | 'right';
}
export interface Drawing {
  shapes: Shape[];
  /** The outlines that shapes lie inside of. */
  outlines: { body: string; left: string; right: string };
  /** For the group around everything. */
  transform: string;
}

// Its colours are in theme.css and the same in light and dark.
const GOLD = 'var(--bell-gold)';
const ORANGE = 'var(--bell-shade)';
const PALE = 'var(--bell-shine)';
const PAPER = 'var(--bell-paper)';
const GLASS = 'var(--bell-glass)';
const BLACK = 'var(--bell-line)';

/** r: size of a lens. w: thickness of the rims. gap: from the nose to the middle of a lens. */
const PAIRS: Record<Glasses, { r: number; w: number; gap: number }> = {
  own: { r: 8.1, w: 3.4, gap: 9.9 },
  big: { r: 9.3, w: 3.3, gap: 11 },
  eight: { r: 8.5, w: 3.2, gap: 10.1 },
  reading: { r: 8, w: 2.9, gap: 10 },
};
/** The middle and the size of the ball that the face sits on. */
const MIDDLE = 54;
const EYES = 59;
const BALL = 26;

const sin = (degrees: number) => Math.sin((degrees * Math.PI) / 180);
const cos = (degrees: number) => Math.cos((degrees * Math.PI) / 180);
/** The angle at which something sits on the ball that is so far from its middle. */
const angle = (far: number) => (Math.asin(Math.max(-1, Math.min(1, far / BALL))) * 180) / Math.PI;
const across = (degrees: number) => MIDDLE + BALL * sin(degrees);
/** Numbers into a path, with two digits. */
const path = (parts: TemplateStringsArray, ...n: number[]) =>
  parts.reduce((all, part, k) => all + Math.round(n[k - 1]! * 100) / 100 + part);

function oval(x: number, y: number, rx: number, ry: number) {
  const [kx, ky] = [rx * 0.5523, ry * 0.5523];
  return path`M${x} ${y - ry}C${x + kx} ${y - ry} ${x + rx} ${y - ky} ${x + rx} ${y}C${x + rx} ${y + ky} ${x + kx} ${y + ry} ${x} ${y + ry}C${x - kx} ${y + ry} ${x - rx} ${y + ky} ${x - rx} ${y}C${x - rx} ${y - ky} ${x - kx} ${y - ry} ${x} ${y - ry}Z`;
}
function eightCorners(x: number, y: number, rx: number, ry: number) {
  const [kx, ky] = [rx * 0.42, ry * 0.42];
  return path`M${x - kx} ${y - ry}L${x + kx} ${y - ry}L${x + rx} ${y - ky}L${x + rx} ${y + ky}L${x + kx} ${y + ry}L${x - kx} ${y + ry}L${x - rx} ${y + ky}L${x - rx} ${y - ky}Z`;
}
/** The low lens of the reading glasses, straight on top. */
function low(x: number, y: number, rx: number) {
  const k = rx / 8;
  return path`M${x - 8.6 * k} ${y + 1.3}L${x + 8.6 * k} ${y + 1.3}L${x + 8.6 * k} ${y + 3.5}C${x + 8.6 * k} ${y + 8} ${x + 4.9 * k} ${y + 10.8} ${x} ${y + 10.8}C${x - 4.9 * k} ${y + 10.8} ${x - 8.6 * k} ${y + 8} ${x - 8.6 * k} ${y + 3.5}Z`;
}
/** A bar across the eye, leaning round the point x, y. from and to are heights over that point. */
function bar(x: number, y: number, from: number, to: number, lean: number) {
  const at = (dx: number, dy: number) => [x + dx * cos(lean) - dy * sin(lean), y + dx * sin(lean) + dy * cos(lean)] as const;
  const [a, b, c, d] = [at(-16, from), at(16, from), at(16, to), at(-16, to)];
  return path`M${a[0]} ${a[1]}L${b[0]} ${b[1]}L${c[0]} ${c[1]}L${d[0]} ${d[1]}Z`;
}

const line = (d: string, width: number, more: Partial<Shape> = {}): Shape => ({ d, stroke: BLACK, width, ...more });
const STANDS: Shape[] = [
  { d: HANDLE, fill: BLACK, stroke: BLACK, width: 5 },
  { d: BODY, fill: BLACK, stroke: BLACK, width: 5 },
  { d: HANDLE, fill: GOLD },
  { d: BODY, fill: GOLD },
  { d: SHADE, fill: ORANGE },
  { d: MARKS, fill: BLACK },
  { d: SHINE, fill: PALE },
];

export function draw(look: Look, glasses: Glasses = 'own'): Drawing {
  const { r, w, gap } = PAIRS[glasses];
  const reading = glasses === 'reading';
  const turn = Math.max(0, look.turn);
  const y = EYES + 3.6 * look.slip;
  const seat = angle(gap);
  // The lens that turns away gets narrow, the other one hardly wider.
  const lenses = ([-seat, seat] as const).map(a => ({
    x: across(turn + a),
    rx: Math.max(1.5, Math.min(r * 1.04, (r * cos(turn + a)) / cos(seat))),
  })) as [{ x: number; rx: number }, { x: number; rx: number }];
  const shapes = [...STANDS, ...arms(), bridge()];
  const outlines = { body: BODY + HANDLE, left: '', right: '' };

  /** From the outer edge of each lens to the ear. */
  function arms(): Shape[] {
    const hooked = Math.min(1, turn / 6);
    return ([-1, 1] as const).flatMap(side => {
      const lens = lenses[side < 0 ? 0 : 1];
      const from = lens.x + side * lens.rx * 0.94;
      const top = y - (reading ? -2 : r * 0.24);
      const far = turn + side * 74;
      const ear = across(far);
      const high = y - 4.2 - 3 * look.slip;
      if (side * far > 92 || side * (ear - from) < 1.2) return [];
      const d =
        side < 0 && hooked > 0.05
          ? path`M${from} ${top}L${ear + 2.2 * hooked} ${high}C${ear} ${high - 0.7} ${ear - 0.6} ${high + 0.4} ${ear - 0.2} ${high + 2 * hooked}L${ear + 0.7} ${high + 6.4 * hooked}`
          : path`M${from} ${top}L${ear} ${high + 0.6}`;
      return [line(d, Math.min(3.2, w), { inside: 'body' })];
    });
  }
  function bridge(): Shape {
    const [from, to] = [lenses[0].x + lenses[0].rx * 0.96, lenses[1].x - lenses[1].rx * 0.96];
    const top = y - 1.6 + (reading ? 5 : 0);
    return line(path`M${from} ${top}Q${(from + to) / 2} ${top - 2} ${to} ${top}`, w);
  }
  lenses.forEach(({ x, rx }, k) => {
    const inside = k ? 'right' : 'left';
    // When the glasses slide down, the eyes stay up and are seen whole.
    const small = 1 - 0.26 * look.slip;
    const eye = y - 9.6 * look.slip - (reading ? 2.5 : 0);
    const [ex, ey] = [rx * small, r * small];
    const lens = reading ? low(x, y, rx) : glasses === 'eight' ? eightCorners(x, y, rx, r) : oval(x, y, rx, r);
    const slid = look.slip > 0.01;
    const outline = slid ? oval(x, eye, ex, ey) : lens;
    const lid = look.lids[k]!;
    const lean = look.tilt[k]!;
    outlines[inside] = outline;
    if (lid > 0.96) {
      shapes.push({ d: outline, fill: GOLD });
      const shut = reading ? y + 5 : eye;
      shapes.push(line(path`M${x - rx * 0.55} ${shut}Q${x} ${shut + r * 0.55} ${x + rx * 0.55} ${shut}`, 2.6, { inside }));
    } else {
      const pupil = r * small * look.pupil;
      shapes.push({ d: outline, fill: PAPER });
      shapes.push({ d: oval(x + (look.dx + turn / 140) * rx, eye + look.dy * ey, pupil, pupil), fill: BLACK, inside });
      if (lid > 0.01) {
        const edge = eye - ey + 2 * ey * lid;
        shapes.push({ d: bar(x, edge, -24, 0, lean), fill: GOLD, inside });
        shapes.push({ d: bar(x, edge, -1, 1.6, lean), fill: BLACK, inside });
      }
    }
    if (slid) {
      shapes.push(line(outline, 1.6 * look.slip));
      shapes.push({ d: lens, fill: GLASS, opacity: look.slip });
      shapes.push({
        ...line(path`M${x - rx * 0.4} ${y + r * 0.4}L${x + rx * 0.2} ${y - r * 0.2}`, 1.5),
        stroke: PAPER,
        opacity: look.slip,
      });
    }
    shapes.push(line(lens, w));
    if (reading) shapes.push(line(path`M${x - rx * 0.62} ${y - 3.6}Q${x} ${y - 6.6} ${x + rx * 0.62} ${y - 3.6}`, 1.6));
  });
  if (look.brow > 0.05) {
    const { x, rx } = lenses[1];
    const high = y - r - 1 - 3 * look.brow;
    shapes.push(
      line(path`M${x - rx * 0.6} ${high}Q${x + 1} ${high - 3 * look.brow} ${x + rx * 0.7} ${high + 0.6}`, 2.7, {
        opacity: Math.min(1, look.brow * 3),
      }),
    );
  }
  if (look.smile > 0.08) {
    const lower = look.slip + (glasses === 'big' ? 1.2 : 0) + (reading ? 2 : 0);
    // It opens from its own middle.
    const px = (dx: number) => across(angle(1.75 + (dx - 1.75) * look.smile) + turn * 0.85);
    const py = (at: number) => 72.25 + (at - 72.25) * look.smile + lower;
    shapes.push(line(path`M${px(-5.5)} ${py(73.3)}C${px(-0.5)} ${py(75.5)} ${px(5.5)} ${py(74.8)} ${px(9)} ${py(71.2)}`, 2.7));
  }
  return { shapes, outlines, transform: stand(look) };
}
/** Moved, and pressed together from its flat bottom up. */
function stand({ x, y, squash }: Look) {
  const moved = x || y ? path`translate(${x} ${y})` : '';
  return squash ? `${moved}${path`translate(54 83)scale(${1 + squash * 0.6} ${1 - squash})translate(-54 -83)`}` : moved;
}
