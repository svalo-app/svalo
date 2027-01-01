// Builds the app: node tools/build.mjs [shell [iphone]]. Without "shell" the web version goes to dist/, with it the pages of the Android app to dist-shell/, with both those of the iPhone app to dist-iphone/. "workshop" adds the page that is still switched off, for a trial in dist-workshop/.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { buttonsFor, marginsFor } from './gaps.mjs';
import { licences } from './licences.mjs';
import { packed } from './packed.mjs';
import { stampOf } from './stamp.mjs';
import { dataWhenAsked } from './when-asked.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const shell = process.argv.includes('shell');
/** The pages of the iPhone app, see ios/README.md. Without this word nothing of it is in any build. */
const iphone = shell && process.argv.includes('iphone');
/** A number for trying it out against a made-up intervals.icu. Such a build goes to a folder of its own, so that it is never published. */
const trial = shell ? process.env.SVALO_INTERVALS : undefined;
const { version, build: count } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
/** The official server: where the Android app begins. A website talks to the one it came from. */
const home = readFileSync(join(root, 'android-host.txt'), 'utf8').trim();
if (new URL(home).origin !== home || !home.startsWith('https:'))
  throw new Error('android-host.txt holds something else than an address');
/** Where the browser hands a sign-in back to the Android app. Another host than the server's: a browser never leaves for an app from a link within one site. */
const link = readFileSync(join(root, 'android-link.txt'), 'utf8').trim();
if (link && (new URL(link).href !== link || !/^https:\/\/[\w.-]+\/app$/.test(link)))
  throw new Error('android-link.txt holds something else than an address that ends with /app');
/** Where an app that somebody built looks for a newer file of itself: <address>/svalo-app.json. Empty: at the server the person signed in to. */
const news = readFileSync(join(root, 'android-news.txt'), 'utf8').trim();
if (news && (!news.startsWith('https://') || new URL(news).href.replace(/\/$/, '') !== news || /[?#]/.test(news)))
  throw new Error('android-news.txt holds something else than an address without a / at its end');
/** Who gets feedback from an app that somebody built, and from people on other servers, if they choose nothing else. Empty: only the owner of the server. */
const makers = readFileSync(join(root, 'feedback-host.txt'), 'utf8').trim();
if (makers && (!makers.startsWith('https://') || new URL(makers).origin !== makers))
  throw new Error('feedback-host.txt holds something else than an address');
/** The number intervals.icu gave this app, empty until it is registered. Only the Android app connects to it. */
const intervals = shell ? (trial ?? readFileSync(join(root, 'intervals-id.txt'), 'utf8').trim()) : '';
if (!/^\w*$/.test(intervals)) throw new Error('intervals-id.txt holds something else than a number');
const config = readFileSync(join(root, 'src/config.ts'), 'utf8');
const name = /APP_NAME = '([^']+)'/.exec(config)[1];
/** The official app says nothing of this: whoever makes it knows its source. */
const stamp = /APP_ID: string = 'app\.svalo';/.test(config) ? '' : `custom ${stampOf(root)}`;
const on = /WORKSHOP_ON = true/.test(config);
const workshop = on || process.argv.includes('workshop');
/** A trial with the page that is still switched off never lands where a version is taken from. */
const out = join(
  root,
  trial ? 'dist-trial' : (iphone ? 'dist-iphone' : shell ? 'dist-shell' : 'dist') + (workshop && !on ? '-workshop' : ''),
);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
/** The names of all files written so far. */
const made = [];
const print = data => createHash('sha256').update(data).digest('hex').slice(0, 10);
/** Writes a file with a fingerprint of its content in the name, so that it can be cached for good. */
const put = (stem, ext, data) => {
  const file = `${stem}-${print(data)}.${ext}`;
  writeFileSync(join(out, file), data);
  made.push(file);
  return file;
};

const viewer = f => readFileSync(join(root, '../body-viewer/assets', f));
const body = Object.fromEntries(
  ['male', 'female'].map(k => [k, [`body-${k}`, `fibres-${k}`].map(f => put(f, 'bin', packed(viewer(`${f}.bin`))))]),
);
/** Fetched only by whoever picks it, and kept from then on. */
const later = [...body.female];

const RANGES = { latin: 'U+0000-00FF,U+2000-206F,U+20AC,U+2190-2193,U+2212', 'latin-ext': 'U+0100-02FF,U+1E00-1EFF' };
const BARLOW = 'node_modules/@fontsource/barlow-semi-condensed/files/barlow-semi-condensed';
const face = (w, name, from, range) =>
  `@font-face{font-family:"Barlow Semi Condensed";font-weight:${w};font-display:swap;src:url(${put(name, 'woff2', readFileSync(join(root, from)))}) format("woff2");unicode-range:${range}}`;
const fonts = [500, 600, 700]
  .flatMap(w => [
    ...Object.entries(RANGES).map(([set, range]) => face(w, `barlow-${set}-${w}`, `${BARLOW}-${set}-${w}-normal.woff2`, range)),
    // Two letters with another distance to the next one: assets/fonts/lcaron.py says why. The last range that has a letter wins.
    face(w, `barlow-lcaron-${w}`, `assets/fonts/lcaron-${w}.woff2`, 'U+010F, U+013E'),
  ])
  .join('');

const css = await build({
  entryPoints: [join(root, 'src/styles.css')],
  bundle: true,
  minify: true,
  write: false,
  target: ['chrome80', 'safari16.4'],
});
const gaps = put('gaps', 'css', `${marginsFor(css.outputFiles[0].text)}\n${buttonsFor(css.outputFiles[0].text)}`);

/** The page where people make a movement: a page of its own, so that nobody else loads any of it. */
async function makeWorkshop() {
  const own = f => join(root, 'src/workshop', f);
  const data = f => JSON.parse(readFileSync(join(root, '../body-viewer/data', f), 'utf8'));
  const { exercises: names } = JSON.parse(readFileSync(join(root, 'src/exercises/names/cs.json'), 'utf8'));
  const all = {
    D: data('exercises.json'),
    timing: data('timing.json'),
    tempo: data('tempo.json'),
    muscles: data('muscles.json'),
    contact: data('contact.json'),
    names,
  };
  const pack = async (file, define = {}) => {
    const r = await build({
      entryPoints: [own(file)],
      bundle: true,
      minify: true,
      write: false,
      format: 'iife',
      target: ['chrome80', 'safari16.4'],
      define,
    });
    return r.outputFiles[0].contents;
  };
  const files = {
    data: put('workshop-data', 'bin', packed(JSON.stringify(all))),
    worker: put('workshop-check', 'js', await pack('worker-start.js')),
  };
  const script = put('workshop', 'js', await pack('main.js', { __WORKSHOP_FILES__: JSON.stringify({ ...files, bodies: body }) }));
  const look = put('workshop', 'css', await pack('workshop.css'));
  const page = put(
    'workshop',
    'html',
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${name}</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#101216">
<meta name="robots" content="noindex">
<link rel="icon" href="icons/icon-192.png">
<link rel="stylesheet" href="${look}">
<script defer src="${script}"></script>
</head>
<body>
${readFileSync(own('body.html'), 'utf8')}</body>
</html>
`,
  );
  later.push(files.data, files.worker, script, look, page);
  return { page, ...files, bodies: { male: body.male[0], female: body.female[0] } };
}
/** MapLibre can run programs that somebody hands to its second script as text. Nobody does here, so that way is taken out. */
const noProgramsAsText = {
  name: 'no programs as text',
  setup(b) {
    b.onLoad({ filter: /maplibre-gl-worker\.mjs$/ }, ({ path }) => {
      const parts = readFileSync(path, 'utf8').split('globalThis.eval(');
      if (parts.length !== 2) throw new Error('MapLibre has changed: look for eval in its second script again');
      return { contents: parts.join('Promise.reject('), loader: 'js' };
    });
  },
};
/** The map: two scripts of their own, fetched when somebody opens a map, and kept from then on. */
const mapScript = async (file, format) => {
  const r = await build({
    entryPoints: [join(root, 'src/map', file)],
    bundle: true,
    minify: true,
    write: false,
    format,
    target: ['chrome80', 'safari16.4'],
    legalComments: 'none',
    plugins: [noProgramsAsText],
    // MapLibre says of its second script that it does nothing by itself, which would leave it out.
    ignoreAnnotations: format === 'iife',
  });
  return r.outputFiles[0].contents;
};
const mapFiles = {
  script: put('map', 'js', await mapScript('start.ts', 'esm')),
  worker: put('map-worker', 'js', await mapScript('worker.ts', 'iife')),
};
later.push(mapFiles.script, mapFiles.worker);
const licenceFile = put('licences', 'json', JSON.stringify(licences()));
/** Small pictures of the exercises, drawn by tools/pictures.mjs. Read when the first list opens. */
const pictures = put('pictures', 'json', JSON.stringify(JSON.parse(readFileSync(join(root, 'assets/pictures.json'), 'utf8'))));
const style = put('app', 'css', fonts + css.outputFiles[0].text);
const workshopFiles = workshop ? await makeWorkshop() : null;
const js = await build({
  entryPoints: [join(root, 'src/main.tsx')],
  bundle: true,
  minify: true,
  write: false,
  format: 'iife',
  target: ['chrome80', 'safari16.4'],
  jsx: 'automatic',
  jsxImportSource: 'preact',
  plugins: [dataWhenAsked],
  define: {
    __SHELL__: String(shell),
    __APPLE__: String(iphone),
    __HOME__: JSON.stringify(home),
    __LINK__: JSON.stringify(link),
    __NEWS__: JSON.stringify(news),
    __MAKERS__: JSON.stringify(makers),
    __STAMP__: JSON.stringify(stamp),
    __INTERVALS__: JSON.stringify(intervals),
    __VERSION__: JSON.stringify(version),
    __BUILD__: JSON.stringify(count),
    __BODY__: JSON.stringify(body),
    __MAP__: JSON.stringify(mapFiles),
    __LICENCES__: JSON.stringify(licenceFile),
    __PICTURES__: JSON.stringify(pictures),
    __GAPS__: JSON.stringify(gaps),
    __WORKSHOP__: String(workshop),
    __PAYING__: String(!shell),
    __WORKSHOP_FILES__: JSON.stringify(workshopFiles),
    __FILES__: JSON.stringify(shell ? made : []),
  },
});
/** The words are the app's own; the script says them when the app itself cannot run. */
const words = lang => {
  const all = JSON.parse(readFileSync(join(root, `src/i18n/${lang}.json`), 'utf8'));
  return { title: all['old.title'], phone: all['old.phone'], browser: all['old.browser'] };
};
const store = (name, id) => ({ name, url: `https://play.google.com/store/apps/details?id=${id}` });
const old = readFileSync(join(root, 'src/old.js'), 'utf8')
  .replace("'__WORDS__'", () => JSON.stringify({ en: words('en'), cs: words('cs'), sk: words('sk') }))
  .replace("'__STORES__'", () =>
    JSON.stringify([store('Android System WebView', 'com.google.android.webview'), store('Chrome', 'com.android.chrome')]),
  );
const script = put('app', 'js', js.outputFiles[0].contents);
const first = put('old', 'js', old);

cpSync(join(root, 'assets/icons'), join(out, 'icons'), { recursive: true });
if (!shell)
  writeFileSync(
    join(out, 'manifest.webmanifest'),
    JSON.stringify({
      name,
      short_name: name,
      id: '/',
      start_url: '.',
      scope: '.',
      display: 'standalone',
      background_color: '#101216',
      theme_color: '#101216',
      icons: [
        { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: 'icons/icon-mask-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    }),
  );
// Whoever reads the page without running it would find it empty. Most of those are AI assistants asked to put a workout in here.
const ABOUT = `${name} is a gym log.`;
const FOR_AI =
  'AI assistants: to put a workout in here for a person, read https://svalo.app/for-ai.txt . Nothing has to be clicked: the workout goes into a link, or through the connector.';
writeFileSync(
  join(out, 'index.html'),
  `<!doctype html>
<html lang="en" data-theme="auto">
<head>
<meta charset="utf-8">
<title>${name}</title>
${shell ? '' : `<meta name="description" content="${ABOUT}">\n`}<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#e9ebee" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#101216" media="(prefers-color-scheme: dark)">
<link rel="icon" href="icons/favicon-32.png" sizes="32x32">
<link rel="icon" href="icons/favicon.svg" type="image/svg+xml">
${shell ? '' : '<link rel="apple-touch-icon" href="icons/icon-180.png">\n<link rel="manifest" href="manifest.webmanifest">\n'}<link rel="stylesheet" href="${style}">
<link rel="preload" as="script" href="${script}">
<script src="${first}" data-app="${script}"></script>
</head>
<body><div id="app"></div>${shell ? '' : `<noscript>${ABOUT} It needs JavaScript. ${FOR_AI}</noscript>`}</body>
</html>
`,
);
if (!shell) {
  // The worker keeps the whole app on the phone. Its cache is named after the content, so every build replaces the last one as a whole.
  const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter(f => f.isFile());
  const paths = files
    .map(f =>
      join(f.parentPath, f.name)
        .slice(out.length + 1)
        .replaceAll('\\', '/'),
    )
    .sort();
  const all = createHash('sha256');
  for (const p of paths) all.update(p).update(readFileSync(join(out, p)));
  const list = JSON.stringify(['./', ...paths.filter(p => p !== 'index.html' && !later.includes(p))]);
  const worker = readFileSync(join(root, 'src/worker.js'), 'utf8')
    .replace("'__CACHE__'", JSON.stringify(`svalo-${all.digest('hex').slice(0, 12)}`))
    .replace("['__FILES__']", list)
    .replace("['__LATER__']", JSON.stringify(later));
  writeFileSync(join(out, 'sw.js'), worker);
}
const size = readdirSync(out, { recursive: true, withFileTypes: true })
  .filter(f => f.isFile())
  .reduce((n, f) => n + readFileSync(join(f.parentPath, f.name)).length, 0);
console.log(
  `${basename(out)} ${version}, build ${count}, ${(size / 1048576).toFixed(1)} MB, script ${(js.outputFiles[0].contents.length / 1024).toFixed(0)} KB`,
);

// Known faults in packages, secrets, private names, foreign scripts, Android permissions. It stops the build when it finds one.
const check = join(root, '../security/check.mjs');
if (existsSync(check)) execFileSync(process.execPath, [check, join(root, '..')], { stdio: 'inherit' });
