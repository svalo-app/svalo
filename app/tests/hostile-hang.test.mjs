// Texts and files made to hang the app.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { L } from './app.mjs';

test('words that came with a template do not freeze a report', () => {
  const words = 'q → q × q to q or q: q, '.repeat(20).trim(); // took more than 3 minutes
  const got = L.link.readTemplate(L.link.wrap('1', `Legs\nback-squat|3||||${words}`));
  assert.equal(got.said['back-squat'], words, 'the link is taken');
  L.known.stretches('warm');
  const from = performance.now();
  L.known.stretches(L.i18n.t('said', { text: words }));
  assert.ok(performance.now() - from < 300, `${Math.round(performance.now() - from)} ms`);
});
test('entries of a zip that are too large count against the limit of the whole file', async () => {
  const packed = deflateRawSync(Buffer.alloc((64 << 20) + 1), { level: 9 });
  const name = Buffer.from('a.csv');
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0);
  head.writeUInt16LE(name.length, 26);
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(8, 10);
  entry.writeUInt32LE(packed.length, 20);
  entry.writeUInt16LE(name.length, 28);
  const n = 40;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(n, 10);
  end.writeUInt32LE(head.length + name.length + packed.length, 16);
  const all = Buffer.concat([head, name, packed, ...Array(n).fill([entry, name]).flat(), end]);
  let opened = 0;
  const Real = globalThis.DecompressionStream;
  globalThis.DecompressionStream = class extends Real {
    constructor(f) {
      super(f);
      opened++;
    }
  };
  try {
    await L.load.readFiles([new File([all], 'x.zip')]);
  } finally {
    globalThis.DecompressionStream = Real;
  }
  assert.ok(opened <= 9, `${opened} times 64 MB unfolded, 512 MB is the limit`);
});
test('a name full of commas in a table does not freeze the app', async () => {
  const text = `"Exercise Name",Date,"Set Order",Weight,Reps\n"${'a, '.repeat(1000)}b",2026-01-01 10:00:00,1,10,5\n`;
  const o = await L.load.readFiles([new File([text], 'x.csv')]);
  L.load.exercisesIn(o);
  const from = performance.now();
  L.load.link(o);
  assert.ok(performance.now() - from < 300, `${Math.round(performance.now() - from)} ms`);
});
test('a name of a template made to fall apart does not freeze a report either', () => {
  L.known.stretches('warm');
  const from = performance.now();
  L.known.stretches('q → q × q to q or q: q, '.repeat(20));
  assert.ok(performance.now() - from < 2000, `${Math.round(performance.now() - from)} ms`);
});
