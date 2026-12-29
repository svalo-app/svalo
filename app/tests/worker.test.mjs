// The service worker answers only for the app itself. Everything the server does under the same address goes past it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const HOME = 'https://svalo.example/';
function answered(path, mode = 'navigate', method = 'GET') {
  const on = {};
  const self = { addEventListener: (name, f) => (on[name] = f), registration: { scope: HOME }, location: { href: HOME } };
  const caches = { open: async () => ({ match: async () => 'kept' }) };
  vm.runInNewContext(readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8'), {
    self,
    caches,
    URL,
    fetch: async () => 'fetched',
  });
  let taken = false;
  on.fetch({
    request: { url: new URL(path, HOME).href, mode, method },
    respondWith: r => {
      taken = true;
      void r;
    },
  });
  return taken;
}
test('a page of the server is opened by the server, also the one Google sends people back to', () => {
  for (const p of [
    'api/google/back?code=1&state=2',
    'oauth/authorize?a=1',
    '.well-known/assetlinks.json',
    'privacy',
    'intervals',
    'app',
  ])
    assert.equal(answered(p), false, p);
  for (const p of ['api/me', 'svalo-app.json', 'svalo-app.apk', 'web/1.2.18.json'])
    assert.equal(answered(p, 'cors'), p.startsWith('web/'), p);
  assert.equal(answered('', 'cors', 'POST'), false);
});
test('the app and links to templates open without a connection', () => {
  for (const p of ['', 'index.html', 't', '?x=1']) assert.equal(answered(p), true, p);
  assert.equal(answered('app-1.js', 'no-cors'), true);
});
