// Opens the built app in a phone-sized Chromium. BROWSER: another one, such as an old Chromium 83 to 87 from its public snapshots. Needs Playwright: installed here, or its folder in PLAYWRIGHT.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
export const PORT = 8123;

export async function serve(env = {}, port = PORT) {
  const p = spawn(process.execPath, [`${root}/tools/serve.mjs`, String(port)], {
    env: { ...process.env, ...env, WHILE_READ: '1' },
  });
  await new Promise((done, fail) => {
    p.stdout.once('data', done);
    p.once('exit', () => fail(new Error(`Port ${port} is taken`)));
  });
  return () => p.kill();
}
/** storage: what localStorage holds before the app starts. init: runs in every page before the app. */
/** Lines of several sentences on the screen of which the last has no full stop. What a person wrote is theirs, and a link at the end is a name. */
const halfSentences = () =>
  [...document.querySelectorAll('p, small, li, dd, span, button')]
    .filter(e => !e.closest('[data-own]') && !e.querySelector('p, small, li, dd, div, ul, button, a:last-child'))
    .map(e => e.textContent.trim())
    .filter(s => /(?<!\bvs)(?<=\p{L}{2})\. \S/u.test(s) && !/[.!?:…]["“”)]?$/.test(s));

/** Letters as large as somebody has set them on an Android phone: there only the letters grow, and what is measured in px stays. */
const largeLetters = by =>
  addEventListener('DOMContentLoaded', () => {
    const grow = rules => {
      for (const r of rules) {
        if (r.cssRules) grow(r.cssRules);
        const px = /^([\d.]+)px$/.exec(r.style?.fontSize ?? '');
        if (px) r.style.fontSize = `${px[1] * by}px`;
      }
    };
    for (const s of document.styleSheets) grow(s.cssRules);
    // Set together with the kind of letters, so not found above.
    document.body.style.fontSize = `${Number.parseFloat(getComputedStyle(document.body).fontSize) * by}px`;
  });
/** Words on the screen that something cuts off, and neighbours in a line that touch. */
export const cutOff = () => {
  const out = [];
  const seen = [];
  for (const e of document.querySelectorAll('.layer:not(.below) *, .sheet *, footer *')) {
    if (e.closest('svg, .strip, .one-line') || getComputedStyle(e).webkitLineClamp === '1' || !e.checkVisibility?.()) continue;
    for (const n of e.childNodes) {
      if (n.nodeType !== 3 || !n.data.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 2) continue;
        let hidden = false;
        // Only what is in sight can touch something.
        let seenTop = r.top;
        let seenEnd = r.bottom;
        let free = false;
        for (let p = e; p && p !== document.body; p = p.parentElement) {
          const { overflowX, overflowY, position } = getComputedStyle(p);
          // Something placed freely is cut by nothing between it and what it is placed in.
          if (free && position === 'static') continue;
          free = position === 'absolute';
          const b = p.getBoundingClientRect();
          const side =
            overflowX !== 'visible' && !p.closest('.chips, .tags, .scroll-x') && (r.right > b.right + 1 || r.left < b.left - 1);
          const under = overflowY === 'hidden' && (r.bottom > b.bottom + 3 || r.top < b.top - 3);
          if (side || under) {
            out.push(`cut off: ${n.data.trim()}`);
            break;
          }
          if (p.matches('button') && (r.right > b.right + 1 || r.left < b.left - 1)) {
            out.push(`wider than its button: ${n.data.trim()}`);
            break;
          }
          if (overflowY === 'auto' || overflowY === 'scroll') {
            // Scrolled away: it is under the head or the main button, and touches nothing there.
            hidden = r.bottom <= b.top + 1 || r.top >= b.bottom - 1;
            seenTop = Math.max(seenTop, b.top);
            seenEnd = Math.min(seenEnd, b.bottom);
            break;
          }
        }
        if (!hidden) seen.push({ n, r: { left: r.left, right: r.right, top: seenTop, bottom: seenEnd } });
      }
    }
  }
  for (const a of seen)
    for (const b of seen) {
      const line = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      const gap = b.r.left - a.r.right;
      if (
        a.n.parentElement !== b.n.parentElement &&
        // What is moved under the tabs, under the name at the top or lies under a sheet is no neighbour of theirs.
        ['footer', '.home-bar'].every(k => !a.n.parentElement.closest(k) === !b.n.parentElement.closest(k)) &&
        a.n.parentElement.closest('.sheet') === b.n.parentElement.closest('.sheet') &&
        line > 8 &&
        gap < 3 &&
        gap > -12 &&
        b.r.left > a.r.left &&
        !/\s$/.test(a.n.data) &&
        !/^[\s,.]/.test(b.n.data)
      )
        out.push(`touch: ${a.n.data.trim()} | ${b.n.data.trim()}`);
    }
  return [...new Set(out)];
};

export async function phone({
  dark = false,
  motion = false,
  width = 384,
  height = 780,
  /** Dots of the screen to a CSS pixel. */
  dots = 1.5,
  letters = 1,
  storage = {},
  locale = 'en-GB',
  worker = false,
  init,
  userAgent,
  /** A computer: a mouse and a keyboard instead of a finger. */
  mouse = false,
  shots,
  port = PORT,
  /** Runs before the first page is asked for, such as one that answers with other pages. */
  ways,
  /** A script and its argument that run on every page before all others, such as the moved clock of moved-day.mjs. */
  before,
  args = [],
} = {}) {
  const browser = await chromium.launch(
    process.env.BROWSER
      ? { executablePath: process.env.BROWSER, args: ['--headless', '--no-sandbox', '--use-gl=swiftshader', ...args] }
      : { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...args] },
  );
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dots,
    isMobile: !mouse,
    hasTouch: !mouse,
    colorScheme: dark ? 'dark' : 'light',
    reducedMotion: motion ? 'no-preference' : 'reduce',
    serviceWorkers: worker ? 'allow' : 'block',
    locale,
    ...(userAgent ? { userAgent } : {}),
  });
  if (before) await context.addInitScript(...before);
  if (Object.keys(storage).length)
    await context.addInitScript(s => {
      if (location.origin === 'null') return; // an empty page has no storage
      if (!localStorage.getItem('seeded')) for (const [k, v] of Object.entries({ ...s, seeded: '1' })) localStorage.setItem(k, v);
    }, storage);
  if (letters !== 1) await context.addInitScript(largeLetters, letters);
  if (init) await context.addInitScript(init);
  // No test reaches a real server, whatever the network here allows. With a service worker the browser's own cache is part of the test, and a route would switch it off.
  if (!worker) await context.route(/^https:/, r => r.abort());
  await ways?.(context);
  const page = await context.newPage();
  // The first picture of the body holds the page up for seconds without a graphics chip, more so with several browsers at once.
  const slow = Number(process.env.SLOW) || 1;
  page.setDefaultTimeout(10_000 * slow);
  // Without a graphics chip the first drawing of the body holds up a reload for seconds.
  page.setDefaultNavigationTimeout(20_000 * slow);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(`http://localhost:${port}/`);
  await page.locator('.screen').first().waitFor();
  if (shots) mkdirSync(shots, { recursive: true });
  return {
    browser,
    page,
    errors,
    tap: (name, exact = true) =>
      page.locator('.layer:not(.below), .scrim, footer, .toast').getByRole('button', { name, exact }).first().click(),
    shot: async name => {
      errors.push(...(await page.evaluate(halfSentences)).map(l => `${name}: the last full stop is missing: ${l}`));
      if (shots) await page.screenshot({ path: `${shots}/${name}.jpg`, type: 'jpeg', quality: 80 });
    },
    text: () => page.locator('#app').innerText(),
  };
}
