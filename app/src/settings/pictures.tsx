// The small pictures in What is new: one large thing on dark, the same in both themes, and gold for what matters. Drawn, so they weigh little and work offline.
// Colour on a body means what it means everywhere: how hard a muscle worked. All numbers are made up.
import type { ComponentChildren } from 'preact';
import { css, heat } from '../../../body-viewer/src/colors.js';
import { S } from '../shared/store';
import { SHAPES } from './shapes';

type Side = keyof typeof SHAPES;
/** Both halves of a body, 100 high, its middle at x. worked: how hard each muscle worked, 0 to 1. */
export function FlatBody({ side, x, y = 0, size = 1, worked = {}, pick }: Fig) {
  const all = SHAPES[side] as Record<string, string>;
  const half = (
    <>
      <path class="shape" d={all.all} />
      {Object.entries(worked).map(([m, v]) => (
        <path key={m} d={all[m]} fill={css(heat(S.settings.scale, v))} />
      ))}
      {pick && <path class="pick" d={all[pick]} />}
    </>
  );
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      {half}
      <g transform="scale(-1 1)">{half}</g>
    </g>
  );
}
interface Fig {
  side: Side;
  x: number;
  y?: number;
  size?: number;
  worked?: Record<string, number>;
  pick?: string;
}
/** By the name an entry in changes.json gives as `pic`, 160 x 100. Empty while there are no news. */
const PICTURES: Record<string, () => ComponentChildren> = {};
export const DRAWN = Object.keys(PICTURES);

export const Picture = ({ of }: { of: string }) => (
  <svg class="shot" viewBox="0 0 160 100" aria-hidden="true">
    {PICTURES[of]?.()}
  </svg>
);
