// The body as a flat drawing, front and back, small enough for a row in a list. Its outlines were made from our 3D body (README).
import { css } from '../../../body-viewer/src/colors.js';
import { heatNow } from './colours';
import OUTLINES from './flat.json';

type Side = Record<string, string>;
const { front, back } = OUTLINES as unknown as { front: Side; back: Side };
const Drawn = ({ of: { body, ...muscles }, colours }: { of: Side; colours: Record<string, number> }) => (
  <svg viewBox="28 16 76 212" aria-hidden="true">
    <path d={body} />
    {Object.entries(muscles).map(([m, d]) => {
      const v = colours[m] ?? 0;
      return <path key={m} d={d} class="muscle" style={v >= 0.05 ? { fill: css(heatNow(v)), opacity: 1 } : undefined} />;
    })}
  </svg>
);
/** colours: 0 to 1 for each muscle. The words beside it say the same, so a screen reader skips it. */
export const Flat = ({ colours }: { colours: Record<string, number> }) => (
  <span class="flat">
    <Drawn of={front} colours={colours} />
    <Drawn of={back} colours={colours} />
  </span>
);
