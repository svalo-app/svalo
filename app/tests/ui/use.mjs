// One phone in a scenario: presses buttons by their text, and checks after every step what must never show.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { phone } from './lib.mjs';

const texts = Object.fromEntries(
  ['en', 'cs', 'sk'].map(l => [l, JSON.parse(readFileSync(new URL(`../../src/i18n/${l}.json`, import.meta.url), 'utf8'))]),
);
export const shots = process.env.SHOTS ?? join(tmpdir(), 'svalo-shots');

/** `CZECH=sk-SK npm run test:ui` goes the Czech walks in another language the app has. */
const other = o => (o.locale === 'cs-CZ' && process.env.CZECH ? { ...o, locale: process.env.CZECH } : o);
export async function open(name, asked = {}) {
  const o = other(asked);
  const x = await phone({ ...o, shots: join(shots, name) });
  const { page } = x;
  const lang = Object.hasOwn(texts, o.locale?.slice(0, 2)) ? o.locale.slice(0, 2) : 'en';
  const words = (key, p = {}) => {
    const e = texts[lang][key];
    assert.ok(e, key);
    const s = typeof e === 'string' ? e : e[new Intl.PluralRules(lang).select(p.n)];
    return s.replace(/\{(\w+)\}/g, (all, k) => p[k] ?? all);
  };
  const top = page.locator('.layer:not(.below)').last();
  const sheet = page.locator('.sheet').last();
  let n = 0;
  /** After every step: a picture, and the things that must never show. */
  const look = async what => {
    await page.waitForTimeout(80);
    await x.shot(`${String(++n).padStart(2, '0')}-${what}`);
    const bad = await page.evaluate(
      keys => {
        const out = [];
        // biome-ignore lint/performance/useDomNodeTextContent: only what is seen counts
        const text = document.body.innerText;
        for (const w of ['undefined', 'NaN', '[object', '{', 'Invalid Date']) if (text.includes(w)) out.push(`shows ${w}`);
        for (const k of keys) if (new RegExp(`(^|\\s)${k.replace('.', '\\.')}(\\s|$)`, 'm').test(text)) out.push(`raw key ${k}`);
        const wide = document.documentElement.clientWidth;
        for (const e of document.querySelectorAll('.layer:not(.below) *, .sheet *, footer *')) {
          const r = e.getBoundingClientRect();
          const scrolls = e.closest('.strip, .chips, .tags, .scroll-x, svg');
          if (r.width && !scrolls && (r.right > wide + 1 || r.left < -1))
            out.push(`${e.tagName}.${e.className} goes off the side: ${e.textContent.slice(0, 40)}`);
        }
        for (const b of document.querySelectorAll('.layer:not(.below) .seg button, .sheet .seg button'))
          if (b.scrollWidth > b.clientWidth + 1) out.push(`too long for its button: ${b.textContent}`);
        for (const b of document.querySelectorAll('.layer:not(.below) button, .sheet button, footer button'))
          if (b.offsetParent && !b.textContent.trim() && !b.getAttribute('aria-label'))
            out.push(`button without a name: ${b.outerHTML.slice(0, 90)}`);
        // Old browsers get the distances as margins (tools/gaps.mjs), and a bare text can't have one.
        for (const e of document.querySelectorAll('.layer:not(.below) *, .sheet *, footer *')) {
          if (!e.firstElementChild || ![...e.childNodes].some(o => o.nodeType === 3 && o.data.trim())) continue;
          const { display, columnGap } = getComputedStyle(e);
          const [only, second] = e.children;
          const known = !second && (only.matches('small') || (only.matches('svg, i') && e.firstChild === only));
          if (/flex/.test(display) && Number.parseFloat(columnGap) > 0 && !known)
            out.push(`bare text in a row: ${e.outerHTML.slice(0, 120)}`);
        }
        return out;
      },
      Object.keys(texts.en).filter(k => k.includes('.')),
    );
    assert.deepEqual(bad.slice(0, 5), [], `${name}: ${what}`);
    assert.deepEqual(x.errors, [], `${name}: ${what}`);
  };
  /** Presses the button with these words, on the top sheet or else the top screen. */
  const press = async (key, p, exact = true) => {
    // On Home a template is picked first.
    if (key === 'home.start_now') await top.locator('.today .row-main', { hasText: p.name }).first().click();
    const where = (await page.locator('.sheet').count()) ? sheet : page.locator('.layer:not(.below), footer, .toast');
    await where
      .getByRole('button', { name: words(key, p), exact })
      .first()
      .click();
  };
  /** The equipment has no tab, it opens from You. */
  const tab = async t => {
    for (let i = 0; i < 6 && (await page.evaluate(() => history.state?.d > 0)); i++) {
      await page.goBack();
      await page.waitForTimeout(60);
    }
    const at = t === 'gym' ? 'you' : t;
    await page
      .locator('footer nav')
      .getByRole('button', { name: words(`tab.${at}`), exact: true })
      .click();
    if (t === 'gym') await press('you.gyms', {}, false);
  };
  /** The page of a gym begins folded. Everything opens, so that its parts can be pressed. */
  const unfold = async () => {
    await top.locator('details').first().waitFor();
    for (let k = 0; k < 3; k++)
      for (const o of await top.locator('details:not([open]) > summary').all()) if (await o.isVisible()) await o.click();
  };
  /** Says whether the gym has this, on its page with everything open. */
  const stands = async (name, yes = true) => {
    const one = top.locator('.parts li', { hasText: name }).first().getByRole('switch');
    if ((await one.isChecked()) !== yes) await one.click({ force: true });
  };
  const back = async () => {
    await page.goBack();
    await page.waitForTimeout(60);
  };
  const next = () => top.locator('.dock .btn.main').first().click();
  // The screen below stays in the page, hidden, and may have the same words.
  const saw = (key, p) => page.getByText(words(key, p)).filter({ visible: true }).first().waitFor();
  const reload = async () => {
    await page.reload();
    await page.locator('.screen').first().waitFor();
  };
  /** An empty workout with the first exercises of the picker. */
  const begin = async (many = 2) => {
    await press('home.start_empty');
    for (let i = 0; i < many; i++) await top.locator('.rows .pick').nth(i).click();
    await next();
  };
  /** Opens a template from Home to look over and change, the one on top without a name. */
  const openPlan = async (hasText = '') => {
    await top.locator('.today .row-main', { hasText }).first().click();
    await top.locator('.inside .link').last().click();
    await top.locator('.sortable').waitFor();
  };
  return { ...x, name, words, top, sheet, look, press, tab, unfold, stands, back, next, saw, reload, begin, openPlan };
}
