// The body on Home, as a picture: drawn once for these colours and this style, and kept.
import { useEffect, useState } from 'preact/hooks';
import { useActive } from '../shared/nav-context';
import { portrait, S, styleNow } from '../shared/store';
import { Icon } from '../shared/ui';
import { scaleNow } from './colours';
import { whenIdle } from './engine';

interface Kept {
  of: string;
  url: string;
}
let text: string | null = null;
let kept: Kept | null = null;
/** Read again only when the text is another one, such as none after this phone was cleared. */
function read(): Kept | null {
  if (text === portrait()) return kept;
  text = portrait();
  try {
    kept = JSON.parse(text ?? 'null');
  } catch {
    kept = null;
  }
  return kept;
}
const seenAs = (colours: Record<string, number>) => {
  const { outline, look, figure } = S.settings;
  const shades = Object.entries(colours).map(([m, v]) => [m, Math.round(v * 50) / 50] as const);
  return { shades, of: JSON.stringify([shades.sort(), scaleNow(), styleNow(), outline, look, figure]) };
};
/** Until the right one is drawn, the last one stays. It is of the same person: another account starts without one. */
export function Portrait({ colours }: { colours: Record<string, number> }) {
  const active = useActive();
  const [, drawn] = useState('');
  const { shades, of } = seenAs(colours);
  const now = read();
  useEffect(() => {
    if (!active || read()?.of === of) return;
    return whenIdle(Object.fromEntries(shades), url => {
      portrait(JSON.stringify({ of, url }));
      drawn(of);
    });
  }, [of, active]);
  return now ? <img class="portrait" src={now.url} alt="" /> : <Icon name="body" />;
}
