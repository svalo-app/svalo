// The accent colour a person chooses: src/shared/accent.ts and theme.css.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { L } from './app.mjs';
import { styles } from './styles.mjs';

const { accentFor, accentStyle, contrast, luminance, OFFERS } = L.accent;
const file = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const theme = file('theme.css');
/** The first block of theme.css is the light one, with everything that is the same in both. */
const read = name => theme.match(new RegExp(`\\s${name}: ([^;]+);`))[1];
const block = start => theme.slice(theme.indexOf(start)).split('}')[0];
const value = (css, name) => css.match(new RegExp(`\\s${name}: ([^;]+);`))[1];

test('contrast as WCAG 2.2 counts it', () => {
  assert.equal(luminance('#000000'), 0);
  assert.ok(Math.abs(luminance('#fff') - 1) < 1e-9);
  assert.ok(Math.abs(contrast('#ffffff', '#000') - 21) < 1e-9);
  // Known pair: #767676 is the lightest grey that text on white may have.
  assert.ok(contrast('#767676', '#ffffff') >= 4.5 && contrast('#777777', '#ffffff') < 4.5);
});
test('text on the accent can be read, whatever colour somebody picks, in both themes', () => {
  let least = 21;
  const two = n => n.toString(16).padStart(2, '0');
  // Every 15th step of red, green and blue: 5832 colours.
  for (let r = 0; r < 256; r += 15)
    for (let g = 0; g < 256; g += 15)
      for (let b = 0; b < 256; b += 15)
        for (const t of ['dark', 'light']) {
          const { accent, on } = accentFor(`#${two(r)}${two(g)}${two(b)}`, t, read);
          least = Math.min(least, contrast(accent, on));
        }
  assert.ok(least >= 4.5, `${least}`);
  for (const o of OFFERS)
    for (const t of ['dark', 'light']) {
      const { accent, on } = accentFor(o, t, read);
      assert.ok(contrast(accent, on) >= 5.5, `${o} ${t} ${contrast(accent, on)}`);
    }
});
test('a colour that is hardly seen on the ground gets an edge, and the open tab is marked as before', () => {
  assert.equal(accentFor('gold', 'dark', read).faint, false);
  assert.equal(accentFor('gold', 'light', read).faint, true);
  assert.equal(accentFor('#101216', 'dark', read).faint, true);
  assert.equal(accentFor('#ffffff', 'light', read).faint, true);
  for (const o of OFFERS.slice(1))
    for (const t of ['dark', 'light']) assert.equal(accentFor(o, t, read).faint, false, `${o} ${t}`);
  const style = accentStyle('#101216', read);
  assert.equal(style['--accent-edge-dark'], 'var(--ink)');
  assert.equal(style['--accent-mark-dark'], 'var(--ink)');
  assert.equal(style['--accent-edge-light'], 'transparent');
  assert.equal(style['--accent-mark-light'], '#101216');
});
test('gold is what theme.css starts with, and whatever nobody knows is gold', () => {
  const gold = accentStyle(undefined, read);
  for (const [name, is] of Object.entries(gold)) assert.equal(read(name), is, name);
  for (const odd of ['gold', '', 'pinkish', '#12345', 'red;--ink:red', 'url(x)', 7, null])
    assert.deepEqual(accentStyle(odd, read), gold);
});
test('the grounds it is measured against are those of the themes', () => {
  const six = c => (c.length === 4 ? c.replace(/[^#]/g, '$&$&') : c);
  const dark = [block(':root[data-theme="dark"]'), block('  :root[data-theme="auto"]')];
  for (const css of dark) {
    assert.equal(`${value(css, '--ground')} ${value(css, '--surface')}`, read('--grounds-dark'));
    for (const n of ['accent', 'on-accent', 'accent-edge', 'accent-mark']) assert.equal(value(css, `--${n}`), `var(--${n}-dark)`);
  }
  assert.equal(`${read('--ground')} ${six(read('--surface'))}`, read('--grounds-light'));
});
test('the accent is only where a word is, and on ticked sets', () => {
  const css = styles().replace(/\/\*.*?\*\//gs, '');
  const used = [...css.matchAll(/([^{}]+)\{([^{}]*var\(--(?:on-)?accent[^{}]*)\}/g)].map(m => m[1].trim().replace(/\s+/g, ' '));
  assert.deepEqual(
    used.sort(),
    [
      '.btn.main',
      '.tick.done',
      '.variant-list li.on',
      '.btn.variant',
      '.tabs [aria-current]',
      '.tried-btn',
      '.btn.strong',
      'a.btn.main',
    ].sort(),
  );
});
test('it belongs to the phone', () => {
  const s = L.fresh();
  s.settings.accent = '#123456';
  const [device, me] = ['device', 'settings'].map(kind => L.split(s).find(r => r.kind === kind).body);
  assert.equal(device.accent, '#123456');
  assert.ok(!('accent' in me));
});
