// The body as a flat drawing, front and back, small enough for a row in a list. Its outlines were made from our 3D body (README).
import { useId } from 'preact/hooks';
import { css } from '../../../body-viewer/src/colors.js';
import { heatNow, missingNow } from './colours';
import OUTLINES from './flat.json';

type Side = Record<string, string>;
const { front, back } = OUTLINES as unknown as { front: Side; back: Side };
/** done: full colour. planned: the same colours in stripes, so that nobody takes them for work that was done. missing: the colour of the goals. */
type How = 'done' | 'planned' | 'missing';
function Drawn({ of: { body, ...muscles }, colours, how }: { of: Side; colours: Record<string, number>; how: How }) {
  const id = useId();
  const seen = Object.keys(muscles).filter(m => (colours[m] ?? 0) >= 0.05);
  const shade = (m: string) => css((how === 'missing' ? missingNow : heatNow)(colours[m]!));
  return (
    <svg viewBox="28 16 76 212" aria-hidden="true">
      {how === 'planned' && (
        <defs>
          {seen.map(m => (
            <pattern key={m} id={`${id}${m}`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="2.3" height="4" style={{ fill: shade(m) }} />
            </pattern>
          ))}
        </defs>
      )}
      <path d={body} />
      {Object.entries(muscles).map(([m, d]) => (
        <path
          key={m}
          d={d}
          class="muscle"
          style={seen.includes(m) ? { fill: how === 'planned' ? `url(#${id}${m})` : shade(m), opacity: 1 } : undefined}
        />
      ))}
    </svg>
  );
}
/** colours: 0 to 1 for each muscle. The words beside it say the same, so a screen reader skips it. */
export const Flat = ({ colours, how = 'done' }: { colours: Record<string, number>; how?: How }) => (
  <span class="flat">
    <Drawn of={front} colours={colours} how={how} />
    <Drawn of={back} colours={colours} how={how} />
  </span>
);
