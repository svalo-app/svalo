// Shows dist/ on this computer: npm run dev [port]. DIST=dist-shell shows what is inside the Android app. With API=http://localhost:8787 the server behind /api is used as well.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL(`../${process.env.DIST ?? 'dist'}/`, import.meta.url));
const port = Number(process.argv[2] ?? 8080);
// Started by a test: it ends with the test, also when that is stopped halfway.
if (process.env.WHILE_READ) process.stdin.on('close', () => process.exit()).resume();
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
createServer((q, a) => {
  const { pathname } = new URL(q.url, 'http://x');
  if (process.env.API && /^\/(api|mcp|\.well-known)(\/|$)/.test(pathname)) {
    const to = new URL(q.url, process.env.API);
    const on = request(to, { method: q.method, headers: q.headers }, r => {
      a.writeHead(r.statusCode, r.headers);
      r.pipe(a);
    });
    on.on('error', () => a.writeHead(502).end());
    return q.pipe(on);
  }
  const file = join(root, normalize(pathname === '/' || pathname === '/t' ? 'index.html' : decodeURIComponent(pathname)));
  if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) return a.writeHead(404).end();
  a.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
  createReadStream(file).pipe(a);
}).listen(port, () => console.log(`http://localhost:${port}`));
