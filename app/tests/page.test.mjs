// The page and what is around it: a new version of the website, and the safety copy of the installed app.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { smallStorage } from './app.mjs';
import { scratch } from './scratch.mjs';

const src = f => JSON.stringify(fileURLToPath(new URL(`../src/${f}`, import.meta.url)).replaceAll('\\', '/'));
const dir = scratch();
async function bundle(name, contents, shell, plugins = []) {
  const outfile = join(dir, `${name}.mjs`);
  const define = { __SHELL__: String(shell), __HOME__: '""' };
  await build({ stdin: { contents, resolveDir: '/' }, bundle: true, format: 'esm', define, outfile, plugins, logLevel: 'error' });
  return pathToFileURL(outfile);
}
const soon = ms => new Promise(ok => setTimeout(ok, ms));

test('two safety copies at the same time leave a whole one', async () => {
  // Like a disk: a file keeps its content when it is renamed while it is still being written.
  const disk = new Map();
  const slow = [];
  globalThis.testDisk = {
    writeFile: async o => {
      const f = disk.get(o.path) ?? {};
      f.data = '';
      disk.set(o.path, f);
      await soon(slow.shift() ?? 1);
      f.data = o.data;
    },
    deleteFile: async o => {
      if (!disk.delete(o.path)) throw new Error('none');
    },
    rename: async o => {
      const f = disk.get(o.from);
      if (!f) throw new Error('none');
      disk.delete(o.from);
      disk.set(o.to, f);
    },
    readFile: async o => {
      if (!disk.has(o.path)) throw new Error('none');
      return { data: disk.get(o.path).data };
    },
  };
  const fake = {
    name: 'fake',
    setup(b) {
      b.onResolve({ filter: /^@capacitor\// }, () => ({ path: 'p', namespace: 'fake' }));
      b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({
        contents:
          "export const Directory = { Data: 'd', Cache: 'c' }, Encoding = { UTF8: 'utf8' }, CapacitorHttp = {}, App = {}, Filesystem = globalThis.testDisk;",
      }));
    },
  };
  const phone = await import(await bundle('phone', `export * from ${src('data/phone.ts')};`, true, [fake]));
  await phone.writeCopy('old');
  slow.push(60, 60);
  const first = phone.writeCopy('first');
  await soon(30);
  await Promise.all([first, phone.writeCopy('second')]);
  assert.equal(await phone.readCopy(), 'second');
});

const site = await bundle(
  'site',
  `export { watchForUpdates, startNewer } from ${src('sync/update.ts')}; export * as store from ${src('shared/store.ts')};`,
  false,
);
/** A page that is open while a new version comes, and "Update" is tapped. Returns how often it opened again. */
async function update(controlled) {
  let opened = 0;
  const worker = Object.assign(new EventTarget(), { controller: controlled ? {} : null });
  const at = Object.assign(new EventTarget(), { waiting: null, installing: null, update: async () => {} });
  worker.register = async () => at;
  const was = Object.getOwnPropertyDescriptors(globalThis);
  const every = globalThis.setInterval;
  const put = (k, value) => Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
  put('navigator', { serviceWorker: worker, language: 'en', userAgent: '' });
  put('document', Object.assign(new EventTarget(), { hidden: false }));
  put('location', { reload: () => opened++, origin: 'https://gym.example.com', pathname: '/', hash: '', search: '' });
  put('caches', { keys: async () => [] });
  put('localStorage', smallStorage());
  put('setInterval', () => 0);
  try {
    const app = await import(`${site}?${controlled}`);
    await app.store.open();
    app.watchForUpdates();
    await soon(5);
    const takesOver = () => {
      worker.controller = {};
      worker.dispatchEvent(new Event('controllerchange'));
    };
    if (!controlled) takesOver();
    assert.equal(opened, 0, 'the very first worker changes nothing on the screen');
    at.waiting = { postMessage: m => m === 'start' && takesOver() };
    app.startNewer();
    await soon(20);
    return opened;
  } finally {
    for (const k of ['navigator', 'document', 'location', 'caches', 'localStorage'])
      if (was[k]) Object.defineProperty(globalThis, k, was[k]);
      else delete globalThis[k];
    globalThis.setInterval = every;
  }
}
test('Update opens the new version for somebody who came back', async () => assert.equal(await update(true), 1));
test('and on a page that is open since the very first visit', async () => assert.equal(await update(false), 1));
