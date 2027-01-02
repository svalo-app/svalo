// The small pictures in What is new: one large thing on dark, the same in both themes, and gold for what matters. Drawn, so they weigh little and work offline.
// Colour on a body means what it means everywhere: how hard a muscle worked. All numbers are made up.
import type { ComponentChildren } from 'preact';
import { css } from '../../../body-viewer/src/colors.js';
import { heatNow } from '../body/colours';
import { SHAPES } from './shapes';

type Side = keyof typeof SHAPES;
/** Both halves of a body, 100 high, its middle at x. worked: how hard each muscle worked, 0 to 1. */
export function FlatBody({ side, x, y = 0, size = 1, worked = {}, pick }: Fig) {
  const all = SHAPES[side] as Record<string, string>;
  const half = (
    <>
      <path class="shape" d={all.all} />
      {Object.entries(worked).map(([m, v]) => (
        <path key={m} d={all[m]} fill={css(heatNow(v))} />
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
/** By the name an entry in changes.json gives as `pic`, 160 x 100. */
const PICTURES: Record<string, () => ComponentChildren> = {
  goals: () => (
    <>
      <FlatBody side="front" x={38} y={0} pick="quads" />
      {[100, 62, 34].map((full, k) => (
        <g key={full}>
          <rect class="shape" x="80" y={18 + k * 24} width="66" height="14" rx="4" />
          <rect class={k === 2 ? 'gold' : 'ink'} x="80" y={18 + k * 24} width={full * 0.66} height="14" rx="4" />
        </g>
      ))}
    </>
  ),
  unknown: () => (
    <>
      <path class="ink line" d="M10 78L62 62L98 88L152 70M62 62L50 20M98 88L118 14" style={{ strokeWidth: 3, opacity: 0.45 }} />
      <path class="gold" d="M80 88C60 64 50 52 50 36A30 30 0 0 1 110 36C110 52 100 64 80 88Z" />
      <text class="on-gold" x="80" y="52" font-size="46" text-anchor="middle">
        ?
      </text>
    </>
  ),
  privacy: () => (
    <>
      <rect class="shape" x="14" y="8" width="72" height="84" rx="8" />
      {[24, 38, 52, 66].map((y, k) => (
        <rect key={y} class="ink" x="26" y={y} width={[48, 36, 36, 28][k]} height="5" rx="2.5" />
      ))}
      <path
        class="gold"
        d="M80 34H140A8 8 0 0 1 148 42V68A8 8 0 0 1 140 76H104L90 90V76H80A8 8 0 0 1 72 68V42A8 8 0 0 1 80 34Z"
      />
    </>
  ),
  week: () => (
    <>
      <rect class="shape" x="8" y="10" width="52" height="80" rx="6" />
      {[20, 29, 45, 54, 70, 79].map((y, k) => (
        <rect
          class="ink"
          key={y}
          x="16"
          y={y}
          width={k % 2 ? 28 : 36}
          height="3"
          rx="1.5"
          style={{ opacity: k % 2 ? 0.45 : 1 }}
        />
      ))}
      <path class="ink line" d="M66 50H80M75 44L81 50L75 56" style={{ strokeWidth: 3 }} />
      {[10, 38, 66].map(y => (
        <g key={y}>
          <rect class="shape" x="88" y={y} width="64" height="24" rx="5" />
          <rect class="gold" x="94" y={y + 6} width="12" height="12" rx="3" />
          <rect class="ink" x="112" y={y + 10} width="32" height="4" rx="2" />
        </g>
      ))}
    </>
  ),
  lifts: () => (
    <>
      <rect class="ink" x="6" y="47" width="148" height="6" rx="3" />
      {[
        [30, 60, 'gold'],
        [18, 40, 'shape'],
      ].map(([x, high, of]) =>
        [Number(x), 148 - Number(x)].map(at => (
          <rect key={at} class={of as string} x={at} y={50 - Number(high) / 2} width="12" height={high} rx="4" />
        )),
      )}
    </>
  ),
  abs: () => <FlatBody side="front" x={80} y={-28} size={1.6} worked={{ abs: 0.5 }} />,
  shares: () => (
    <>
      <FlatBody side="back" x={80} y={-14} size={2.1} worked={{ lats: 0.9, traps: 0.5 }} />
      {[1, -1].map(half => (
        <path
          key={half}
          class="gold"
          d="M9 37C13 31 21 28 28 28C30 35 21 45 13 48C11 45 9 41 9 37Z"
          transform={`translate(80 0) scale(${half} 1)`}
        />
      ))}
    </>
  ),
  display: () => (
    <>
      <rect class="shape" x="14" y="10" width="132" height="80" rx="10" />
      <text class="ink" x="80" y="42" font-size="26" text-anchor="middle">
        250 m
      </text>
      <text class="gold" x="80" y="76" font-size="26" text-anchor="middle">
        18 kcal
      </text>
    </>
  ),
};
export const DRAWN = Object.keys(PICTURES);

export const Picture = ({ of }: { of: string }) => (
  <svg class="shot" viewBox="0 0 160 100" aria-hidden="true">
    {PICTURES[of]?.()}
  </svg>
);
