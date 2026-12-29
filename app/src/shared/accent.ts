// The accent colour: gold, one of a few others, or any colour somebody likes. It goes on what carries a word (main button, open tab)
// and on ticked sets, never on bars, dots or lines, where colour means how hard a muscle worked.
import { S } from './store';

/** The ones on offer, in this order. Their colours are in theme.css as --offer-…, for the dark theme and for the light one. */
export const OFFERS = ['gold', 'none', 'violet', 'blue', 'teal'] as const;
export type Offer = (typeof OFFERS)[number];
type Theme = 'dark' | 'light';
/** Text of normal size needs this much against its ground, and the edge of a button that much (WCAG 2.2, 1.4.3 and 1.4.11). */
const TEXT = 4.5;
const EDGE = 3;
export const HEX = /^#[0-9a-f]{6}$/i;

/** How bright a colour is, 0 to 1 (WCAG 2.2). */
export function luminance(colour: string): number {
  const all = colour.length === 4 ? colour.replace(/[^#]/g, '$&$&') : colour;
  const [r, g, b] = [1, 3, 5].map(k => {
    const x = Number.parseInt(all.slice(k, k + 2), 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Reads a colour, or several, from theme.css. */
type Read = (name: string) => string;
const fromPage: Read = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export interface Accent {
  accent: string;
  /** Text and ticks on it. */
  on: string;
  /** Hardly seen on this theme's ground: it gets a thin edge, and the mark of the open tab stays as the text is. */
  faint: boolean;
}
export const isOffer = (choice: unknown): choice is Offer => OFFERS.includes(choice as Offer);
export function accentFor(choice: string | undefined, theme: Theme, read: Read = fromPage): Accent {
  const offer = read(`--offer-${isOffer(choice) ? choice : 'gold'}`).split(' ');
  const accent = choice && HEX.test(choice) ? choice : offer[theme === 'dark' ? 0 : 1]!;
  const best = (...texts: string[]) => texts.sort((a, b) => contrast(b, accent) - contrast(a, accent))[0]!;
  const usual = best(read('--on-light'), read('--on-deep'));
  return {
    accent,
    // A few middling colours leave the app's own black too little. Pure black or white is enough on every colour there is.
    on: contrast(usual, accent) >= TEXT ? usual : best(read('--on-any'), read('--on-deep')),
    faint: read(`--grounds-${theme}`)
      .split(' ')
      .some(g => contrast(g, accent) < EDGE),
  };
}
/** What theme.css takes for both themes. Gold is written there already. */
export function accentStyle(choice: string | undefined, read: Read = fromPage): Record<string, string> {
  return Object.fromEntries(
    (['dark', 'light'] as const).flatMap(theme => {
      const { accent, on, faint } = accentFor(choice, theme, read);
      return [
        [`--accent-${theme}`, accent],
        [`--on-accent-${theme}`, on],
        [`--accent-edge-${theme}`, faint ? 'var(--ink)' : 'transparent'],
        [`--accent-mark-${theme}`, faint ? 'var(--ink)' : accent],
      ];
    }),
  );
}
export const darkNow = () =>
  S.settings.theme === 'dark' || (S.settings.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
let shown: string | undefined;
/** Puts the chosen accent on the whole page. */
export function showAccent() {
  const { accent } = S.settings;
  if (accent === shown) return;
  shown = accent;
  for (const [name, value] of Object.entries(accentStyle(accent))) document.documentElement.style.setProperty(name, value);
}
