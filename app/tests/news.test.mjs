// What is new in the app, the full list of changes in git, and when an update is needed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { L } from './app.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const { version } = JSON.parse(read('package.json'));

/** "## 1.2.9 - 2026-12-25" starts a version, "- " a line of it. */
const versionsIn = f => {
  const out = [];
  for (const row of read(f).split('\n')) {
    const head = /^## (\d+(?:\.\d+)+(?:-[1-9]\d*)?) - (\d{4}-\d\d-\d\d)$/.exec(row);
    if (head) out.push({ version: head[1], date: head[2], lines: [] });
    else if (row.startsWith('- ')) out.at(-1)?.lines.push(row);
  }
  return out;
};
const FULL = 'CHANGELOG.md';
/** The first public version. The lists begin after it, and are empty until then. */
const FIRST = '0.3.0';

test('the full list names the version being built', () => {
  assert.equal(JSON.parse(read('package-lock.json')).version, version);
  const en = versionsIn(FULL);
  if (version !== FIRST) assert.equal(en[0]?.version, version, 'add it to CHANGELOG.md');
  assert.ok(
    en.every(v => L.isAfter(v.version, FIRST)),
    'what came before stays in git',
  );
  for (const [k, v] of en.entries()) {
    assert.ok(v.lines.length && !Number.isNaN(Date.parse(v.date)), v.version);
    if (k) assert.ok(L.isAfter(en[k - 1].version, v.version), `${v.version} stands in the wrong place`);
  }
});
test('every line of it belongs to a version or is a heading, so nothing is lost by a typing mistake', () => {
  const rows = read(FULL).trim().split('\n').slice(3).filter(Boolean);
  const list = versionsIn(FULL);
  assert.equal(
    rows.length,
    list.reduce((n, v) => n + 1 + v.lines.length, 0),
  );
});
test('the short news stay short, have a picture and belong to a version of the full list', () => {
  const list = JSON.parse(read('src/i18n/changes.json'));
  const known = versionsIn(FULL).map(v => v.version);
  assert.ok(list.every((v, k) => known.includes(v.version) && (!k || L.isAfter(list[k - 1].version, v.version))));
  for (const v of list) {
    assert.ok(v.items.length > 0 && v.items.length <= 3, `${v.version}: at most three, the rest is in the full list`);
    for (const { pic, en } of v.items) {
      assert.ok(L.pictures.DRAWN.includes(pic), pic);
      const [title, text, ...more] = en;
      assert.equal(more.length, 0);
      assert.ok(title.length <= 30 && !/[.!]$/.test(title), title);
      assert.ok(text.length <= 100 && text.endsWith('.') && !text.includes('!'), text);
      assert.ok(text.split(/[.?] /).length <= 3, text);
    }
  }
});
test('news are those since the version last seen', () => {
  const all = ['1.2.10', '1.2.10', '1.2.9', '1.2.4'].map((v, k) => ({ version: v, title: String(k) }));
  const since = v => L.newsSince(all, v).map(n => n.title);
  assert.deepEqual(since('1.2.8'), ['0', '1', '2']);
  assert.deepEqual(since('1.2.9'), ['0', '1']);
  assert.deepEqual(since('1.2.10'), []);
  assert.deepEqual(since('1.3.0'), []);
  assert.deepEqual(since(''), ['0', '1'], 'somebody from before this was kept gets the newest only');
  assert.ok(L.isAfter('1.2.10', '1.2.9') && L.isAfter('1.0', '0.9.9') && !L.isAfter('1.2.9', '1.2.9'));
});
test('the version last seen and the notice that was closed stay on this device', () => {
  const s = L.fresh();
  Object.assign(s.settings, { newsSeen: '1.2.9', updateClosed: '90' });
  const kinds = L.split(s).filter(p => p.body?.newsSeen !== undefined || p.body?.updateClosed !== undefined);
  assert.deepEqual(
    kinds.map(p => p.kind),
    ['device'],
  );
});
test('an update is needed when a newer one is there or the server refuses this one', () => {
  const newer = { versionName: '1.2.11', versionCode: 90, size: 1 };
  const of = o => L.updateFor({ shell: false, build: 0, newest: null, waiting: '', refused: false, ...o });
  assert.equal(of({}), null);
  assert.deepEqual(of({ waiting: 'b' }), { how: 'start', id: 'b', must: false });
  assert.deepEqual(of({ refused: true }), { how: 'start', id: '!', must: true });
  assert.equal(of({ newest: newer }), null, 'a website never offers the Android file as its update');
  const phone = o => of({ shell: true, build: 80, ...o });
  assert.equal(phone({}), null, 'without a connection nothing is said');
  assert.equal(phone({ newest: { ...newer, versionCode: 80 } }), null);
  assert.equal(phone({ newest: { ...newer, versionCode: 79 } }), null, 'after a version was withdrawn');
  assert.equal(phone({ newest: newer, build: 0 }), null, 'the phone did not say what is installed');
  assert.deepEqual(phone({ newest: newer }), { how: 'file', version: '1.2.11', id: '90', must: false });
  assert.deepEqual(phone({ newest: newer, refused: true }), { how: 'file', version: '1.2.11', id: '90!', must: true });
  assert.deepEqual(phone({ refused: true }), { how: 'wait', id: '80!', must: true });
});
test('a server that understands this version again takes the notice back', () => {
  L.update.serverRefuses(true);
  assert.equal(L.update.updateNow()?.must, true);
  L.update.serverRefuses(false);
  assert.equal(L.update.updateNow(), null);
});
