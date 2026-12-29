// A picture of the page for a report. The page is written anew from what may be seen, and everything else is a solid box:
// what is not known as the app's own word is taken for the person's (i18n/known.ts). Nothing of it exists outside this phone until it is sent.
import { still } from '../body/engine';
import { hurting } from '../hurts/today';
import { stretches } from '../i18n/known';
import { accentStyle } from '../shared/accent';
import { isSheet, type Route, routes } from '../shared/nav';
import { S } from '../shared/store';
import { fileBeside } from '../sync/api';
import { isOpen } from './trail';

const XHTML = 'http://www.w3.org/1999/xhtml';
const SVG = 'http://www.w3.org/2000/svg';
/** All else an element carries can hold words, so it is left out. */
const KEPT = new Set(
  'class type role disabled inert aria-pressed aria-current aria-checked aria-selected aria-expanded data-theme viewBox d fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray x y x1 x2 y1 y2 cx cy r rx ry dx dy width height transform points opacity text-anchor preserveAspectRatio min max step rows'.split(
    ' ',
  ),
);
/** Wide enough to be seen, and too rough to count letters. */
const wide = (text: string) => Math.min(24, Math.max(3, Math.ceil(text.trim().length / 4) * 4));
function box(style: string): Element {
  const b = document.createElementNS(XHTML, 'span');
  b.setAttribute('style', `display:inline-block;background:currentColor;opacity:.55;border-radius:3px;${style}`);
  return b;
}
const line = (text: string) => box(`width:${wide(text)}ch;max-width:100%;height:.72em`);

function words(text: string, inSvg: boolean): Node[] {
  return stretches(text).map(s =>
    s.own ? (inSvg ? document.createTextNode('') : line(s.text)) : document.createTextNode(s.text),
  );
}
/** Only what is typed on the number keys may be read. */
const isNumber = (e: HTMLInputElement) => ['numeric', 'decimal'].includes(e.inputMode) && !e.closest('[data-own]');

function write(e: Element): Node | null {
  const css = getComputedStyle(e);
  // The box itself lies unseen over its switch, and says whether that is on.
  const ticks = e instanceof HTMLInputElement && ['checkbox', 'radio'].includes(e.type);
  if (
    css.display === 'none' ||
    css.visibility === 'hidden' ||
    (css.opacity === '0' && !ticks) ||
    e.matches('.toast, .kettlebell, script, style, .out-of-sight')
  )
    return null;
  const { width, height } = e.getBoundingClientRect();
  // The figure, alive or as the picture on Home.
  if (e instanceof HTMLCanvasElement || e instanceof HTMLImageElement) {
    const img = document.createElementNS(XHTML, 'img');
    img.setAttribute('src', e instanceof HTMLImageElement ? e.src : still(e));
    img.setAttribute('style', `width:${width}px;height:${height}px`);
    img.setAttribute('class', e.className);
    return img;
  }
  const svg = e.namespaceURI === SVG;
  const out = document.createElementNS(e.namespaceURI, e.localName);
  for (const a of e.attributes) if (KEPT.has(a.name)) out.setAttribute(a.name, a.value);
  if (e.id === 'app') out.id = 'app'; // the styles hang on it
  let style = [...(e as HTMLElement).style].map(p => `${p}:${(e as HTMLElement).style.getPropertyValue(p)}`).join(';');
  // Marked in the code as the person's: a note, the body weight, a chart that contains it.
  if (e.hasAttribute('data-own')) {
    if (svg) return null;
    out.append(box(`display:block;width:100%;height:${Math.max(8, height - 16)}px`));
    return out;
  }
  if (e instanceof HTMLInputElement) {
    if (e.checked) out.setAttribute('checked', '');
    if (e.type === 'range') out.setAttribute('value', e.value);
    else if (!ticks) {
      if (e.value)
        out.setAttribute('value', isNumber(e) || ['date', 'time'].includes(e.type) ? e.value : '█'.repeat(wide(e.value)));
      else if (stretches(e.placeholder).every(s => !s.own)) out.setAttribute('placeholder', e.placeholder);
    }
  } else if (e instanceof HTMLTextAreaElement) {
    if (e.value) out.append('█'.repeat(wide(e.value)));
    else if (stretches(e.placeholder).every(s => !s.own)) out.setAttribute('placeholder', e.placeholder);
    style += `;height:${height}px`;
  } else {
    const trusted = !!e.closest('[data-app]');
    for (const n of e.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) out.append(...(trusted ? [n.cloneNode()] : words(n.nodeValue ?? '', svg)));
      else if (n instanceof Element) {
        const child = write(n);
        if (child) out.append(child);
      }
    }
  }
  if (e.scrollTop || e.scrollLeft)
    for (const child of out.children)
      child.setAttribute(
        'style',
        `${child.getAttribute('style') ?? ''};transform:translate(${-Math.round(e.scrollLeft)}px,${-Math.round(e.scrollTop)}px)`,
      );
  if (style) out.setAttribute('style', style);
  return out;
}
export interface Page {
  html: string;
  width: number;
  height: number;
  theme: string;
}
/** The page as it is this moment. Nothing when a screen is in sight that may hold more than training. */
export function readPage(): Page | null {
  const app = document.getElementById('app');
  const base = routes.findLastIndex(r => !isSheet(r));
  // What hurts is nobody else's business: while something does, no screen is drawn at all, or a covered place would tell.
  if (!app || hurting().length || !routes.slice(base).every(isOpen)) return null;
  // On a wide screen another one stands beside it, which may be private although this one is not.
  const shown = [...app.querySelectorAll<HTMLElement>('.layer:not(.below)')];
  if (!shown.every(e => !e.dataset.at || isOpen({ at: e.dataset.at } as Route))) return null;
  // Just after midnight nothing hurts any more, but the page may still show yesterday's marks. A past workout may say what hurt then.
  if (app.querySelector('.hurts-mark, .hurts-today, .hurts-told')) return null;
  const body = write(app);
  if (!body) return null;
  const { theme } = document.documentElement.dataset;
  const dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  return {
    html: new XMLSerializer().serializeToString(body),
    width: innerWidth,
    height: innerHeight,
    theme: dark ? 'dark' : 'light',
  };
}

const base64 = async (b: Blob) => {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  return btoa(s);
};
/** The app's own styles with its letters inside, because a picture may not fetch anything. */
let look: Promise<string> | null = null;
async function styles(): Promise<string> {
  const css = Array.from(document.styleSheets, s => Array.from(s.cssRules, r => r.cssText).join('\n')).join('\n');
  const files = [...new Set([...css.matchAll(/url\("?([\w.-]+\.woff2)"?\)/g)].map(m => m[1]!))];
  // Without a connection the letters may not be there. The picture then has those of the phone.
  const letters = (f: string) => fileBeside(f).then(base64, () => '');
  const put = new Map(await Promise.all(files.map(async f => [f, await letters(f)] as const)));
  if ([...put.values()].includes('')) look = null;
  return css.replace(/url\("?([\w.-]+\.woff2)"?\)/g, (_, f: string) => `url(data:font/woff2;base64,${put.get(f)})`);
}
/** The server takes 300 KB. */
const MOST = 200_000;
const WIDEST = 720;
/** JPEG in base64. Nothing when this browser cannot draw a page, which is no reason to stop a report. */
export async function draw(p: Page): Promise<string | null> {
  try {
    look ??= styles().catch(e => {
      look = null;
      throw e;
    });
    const still = '*,*::before,*::after{animation:none!important;transition:none!important}::-webkit-scrollbar{display:none}';
    const accent = Object.entries(accentStyle(S.settings.accent))
      .map(o => o.join(':'))
      .join(';');
    const size = `width="${p.width}" height="${p.height}"`;
    const page = `<svg xmlns="${SVG}" ${size} data-theme="${p.theme}" style="${accent}"><style>${(await look).replace(/[<&]/g, c => (c === '<' ? '&lt;' : '&amp;'))}${still}</style><foreignObject ${size}><body xmlns="${XHTML}" style="width:${p.width}px;height:${p.height}px">${p.html}</body></foreignObject></svg>`;
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(page)}`;
    await img.decode();
    const cv = document.createElement('canvas');
    const scale = Math.min(WIDEST / p.width, Math.max(1, Math.min(2, devicePixelRatio)));
    cv.width = Math.round(p.width * scale);
    cv.height = Math.round(p.height * scale);
    const c = cv.getContext('2d')!;
    c.drawImage(img, 0, 0, cv.width, cv.height);
    for (const quality of [0.8, 0.6, 0.4]) {
      const file = await new Promise<Blob | null>(done => cv.toBlob(done, 'image/jpeg', quality));
      if (file && file.size <= MOST) return await base64(file);
    }
  } catch {
    // Safari refuses to give back a drawn page, and an old browser may not draw it.
  }
  return null;
}
