// A file that the reader accepts can still have numbers that do not work together. Whoever shows a movement asks here first.
import { pick } from '../../../body-viewer/src/exercises.js';
import { qinv, qrot } from '../../../body-viewer/src/math.js';
import { props } from '../../../body-viewer/src/props.js';
import { solve } from '../../../body-viewer/src/solver.js';
import { exercise } from './file.js';

const real = o => (typeof o === 'number' ? Number.isFinite(o) : !o || typeof o !== 'object' || Object.values(o).every(real));
/** The movement as the player takes it, after a trial of five poses. Throws when there is no pose. sk: the skeleton, track: its pace, when known. */
export function posed(sk, file, D, tempo, track) {
  const ex = pick({ exercises: [exercise(file, D, tempo)], ...(track ? { timing: { own: { ...track } } } : {}) }, 'own');
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const q = solve(sk, ex, t);
    if (!real([q.q, q.root, props(sk, ex, q)])) throw new Error('no pose');
  }
  return ex;
}

export const bentBar = file => file.props.some(p => p.kind === 'barbell' && p.ez);
const SLANT = (25 * Math.PI) / 180;
const POINTS = 8;
/** An EZ bar is held where it slants by 25 degrees, and that slant turns with the forearms. So the thumbs follow from the arms, and nobody has to work them out. sk: always the same skeleton, whichever body is shown. */
export function bentThumbs(sk, file, D, tempo) {
  const { arms } = file.body;
  const side = Math.sign([arms.thumb?.x ?? -1].flat()[0]) || -1;
  let thumb = arms.thumb;
  // The hands move a little with the thumbs, so it settles in a few rounds.
  for (let round = 0; round < 4; round++) {
    const ex = posed(sk, { ...file, body: { ...file.body, arms: { ...arms, ...(thumb ? { thumb } : {}) } } }, D, tempo);
    const y = [];
    const z = [];
    for (let k = 0; k <= POINTS; k++) {
      const { info } = solve(sk, ex, [[k / POINTS, 1]]);
      const [, up, front] = info.wrist.map((q, c) => q - info.elbow[c]);
      const long = Math.hypot(up, front) || 1;
      let t = [side * Math.cos(SLANT), (Math.sin(SLANT) * front) / long, (-Math.sin(SLANT) * up) / long];
      if (arms.frame === 'chest') t = qrot(qinv(info.chest), t);
      y.push(+t[1].toFixed(4));
      z.push(+t[2].toFixed(4));
    }
    thumb = { x: +(side * Math.cos(SLANT)).toFixed(4), y, z };
  }
  return { ...file, body: { ...file.body, arms: { ...arms, thumb } } };
}
