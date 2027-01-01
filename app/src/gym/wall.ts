// A gym inside a link or a code for its wall: https://<server>/t#g1<text><check>, packed like a template. No server is needed to read it.
// The text: name | id | street | town | country | day, then the equipment. The id is empty for a private gym. The day is in days since 1970.
// The equipment is one bit for each of WALL_PARTS, 5 to a letter.
import { cut, line, READ, type Refused, unwrap, wrap } from '../library/link';
import { type Answers, type Gym, has, isOpen, NO_GYM, only, PARTS, REST, stated, usualBars } from './gym';
import { MOST_PLACE, soundAddress } from './places';

const FORMAT = 'g1';
/** The order never changes, and nothing is ever taken out: codes hang on walls for years. New parts go to the end. */
export const WALL_PARTS =
  'dumbbells bench barbell flat-rack decline-bench rack smith ez-bar trap-bar kettlebells med-ball t-bar preacher seal-bench wrist-roller cable lat-seat row-seat rope single-handle wide-bar v-bar straight-bar ankle-cuff leg-press hack-squat lying-leg-curl leg-extension hip-thrust hip-abduction hip-adduction rotary-calf seated-calf standing-calf donkey-calf belt-squat glute-kickback preacher-machine triceps-machine delts-machine pec-deck chest-press incline-press decline-press shoulder-press supported-row row-machine high-row pulldown-machine pullover-machine dip-machine crunch-machine torso-rotation seated-leg-curl ghd back-extension back-machine rings box band pull-up-bar dip-stand assist-machine ab-wheel dip-belt ski-erg rest-unknown rower jump-rope'.split(
    ' ',
  );
const LETTERS = '0123456789abcdefghijklmnopqrstuv';
const DAY = 864e5;
/** Room for parts that come later: such a code opens here too, without them. */
const MOST_LETTERS = 100;

export interface OnWall {
  /** Empty when it was somebody's private gym. */
  id: string;
  gym: Gym;
  /** When the list was written into the code. */
  day: number;
}
export const isWall = (code: string) => /^g\d/.test(code);

export function wallCode(g: Gym, now = Date.now()): string {
  const all: Answers = { ...stated(g), [REST]: isOpen(g) ? 'here' : 'gone' };
  const bits = WALL_PARTS.map(id => (has(id, all) ? 1 : 0));
  let kit = '';
  for (let k = 0; k < bits.length; k += 5) kit += LETTERS[bits.slice(k, k + 5).reduce<number>((n, b, j) => n + (b << j), 0)];
  const head = [
    cut(g.name, MOST_PLACE.name),
    g.private ? '' : g.id,
    // Where somebody's own gym is stays with them.
    ...(g.address && !g.private
      ? [cut(g.address.street, MOST_PLACE.street), cut(g.address.town, MOST_PLACE.town), g.address.country]
      : ['', '', '']),
    String(Math.floor(now / DAY)),
  ];
  return wrap(FORMAT, `${head.join('|')}\n${kit}`);
}
/** Reads what a stranger may have written. One wrong value refuses all of it, and nothing here is kept. */
export function readWall(code: string): OnWall | Refused {
  if (!isWall(code)) return 'none';
  if (!code.startsWith(FORMAT)) return 'newer';
  if (code.length > READ) return 'wrong';
  const text = unwrap(FORMAT, code);
  if (text == null) return 'broken';
  const [head = '', kit = '', ...more] = text.split('\n');
  const [title = '', id = '', road = '', city = '', country = '', at = '', ...rest] = head.split('|');
  const [name, street, town] = [title, road, city].map(line) as [string, string, string];
  if (more.length || rest.length || !name || [...name].length > MOST_PLACE.name) return 'wrong';
  if (id !== '' && (!/^[\w-]{4,64}$/.test(id) || id === 'home' || id === NO_GYM.id)) return 'wrong';
  const address = { street, town, country };
  if ((street || town || country) && !soundAddress(address)) return 'wrong';
  if ([...street].length > MOST_PLACE.street || [...town].length > MOST_PLACE.town) return 'wrong';
  if (!/^\d{5}$/.test(at) || !/^[0-9a-v]+$/.test(kit) || kit.length > MOST_LETTERS) return 'wrong';
  const known = new Set([...PARTS.map(p => p.id), REST]);
  const parts = WALL_PARTS.filter((p, k) => known.has(p) && (LETTERS.indexOf(kit[Math.floor(k / 5)] ?? '0') >> (k % 5)) & 1);
  return {
    id,
    day: Number(at) * DAY,
    gym: {
      id,
      name,
      private: !id,
      answers: only(parts),
      bars: usualBars(),
      empty: {},
      ratio: {},
      ...(street ? { address } : {}),
    },
  };
}
