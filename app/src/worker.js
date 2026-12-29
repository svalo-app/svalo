// Serves the app from the phone, so that it opens without a connection. tools/build.mjs fills in the three constants.
const CACHE = '__CACHE__';
const FILES = ['__FILES__'];
/** Not everybody needs these. Once fetched they are kept, also over a new version that has the same ones. */
const LATER = ['__LATER__'];
const KEPT = 'svalo-later';

self.addEventListener('install', e => {
  // "reload": straight from the server, never an older copy the browser may have.
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches
      .keys()
      .then(all => Promise.all(all.filter(k => k.startsWith('svalo-') && k !== CACHE && k !== KEPT).map(k => caches.delete(k))))
      .then(() => caches.open(KEPT))
      .then(async c => {
        for (const r of await c.keys()) if (!LATER.some(f => r.url.endsWith(`/${f}`))) await c.delete(r);
      })
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('message', e => {
  if (e.data === 'start') self.skipWaiting();
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  const here = new URL(self.registration.scope);
  if (e.request.method !== 'GET' || url.origin !== here.origin || !url.pathname.startsWith(here.pathname)) return;
  const path = url.pathname.slice(here.pathname.length);
  if (/^svalo(-app)?\.(apk|json)$/.test(path)) return; // the Android app: always the newest, never kept here
  if (path.startsWith('api/') || path.startsWith('mcp') || path.startsWith('oauth/') || path.startsWith('.well-known/')) return;
  if (LATER.includes(path)) return e.respondWith(later(e.request));
  // Only the start page is the app, and /t, the address of templates sent by link. Every other page of the server is its own.
  const page = e.request.mode === 'navigate';
  if (page && !['', 'index.html', 't'].includes(path)) return;
  e.respondWith(
    caches
      .open(CACHE)
      .then(c => c.match(page ? './' : e.request, { ignoreSearch: page }))
      .then(hit => hit ?? fetch(e.request)),
  );
});
async function later(request) {
  const c = await caches.open(KEPT);
  const hit = await c.match(request);
  if (hit) return hit;
  const r = await fetch(request);
  if (r.ok) await c.put(request, r.clone());
  return r;
}
