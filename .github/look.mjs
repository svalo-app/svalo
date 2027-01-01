// Looks at what a change adds: stops on private data, keys and hidden characters, and points at places worth a closer look.
//   node .github/look.mjs <commit before> <commit after>
// It only helps the reader. Whoever sends a change can change this file too, so it never replaces reading.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const NO_FILE = /\.(jks|keystore|p12|pem|key|db|sqlite|env|apk|aab|log|zip|tgz|fit|csv)$|(^|\/)(\.env|local\.properties|keystore\.properties|google-services\.json|node_modules|target|dist)(\/|$)/i;
const STOP = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY|\bgh[pousr]_[A-Za-z0-9]{30}|\bgithub_pat_\w{30}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{35}|\bsk-[A-Za-z0-9-]{20,}|\bsvalo_[a-z]+_[\w-]{30,}/, 'a key'],
  [/"app": ?"svalo", ?"v": ?\d+, ?"at": ?\d{9,}/, "somebody's backup of workouts"],
  // Also line ends of other kinds: a program goes on after them, on the screen it still looks like one line
  [/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u2800\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\u{e0000}-\u{e0fff}]|\r(?!$)/u, 'a hidden character'],
];
/** What is safe to say about a place, most important first. */
const PLACES = [
  [/^\.github\//, 'the tests and rules of this repository'],
  [/(^|\/)(package(-lock)?\.json|Cargo\.(toml|lock)|gradle-wrapper\.\w+|\w+\.gradle|gradlew(\.bat)?|build\.rs|gradle\.properties)$/, 'libraries or the build'],
  [/AndroidManifest\.xml$|res\/xml/, 'Android permissions or its backup'],
  [/^app\/ios\/(build\.mjs|apple\/.*|.*\.(pbxproj|xcconfig|xcscheme|entitlements|plist|xcprivacy|resolved)|.*Package\.swift)$/, 'the build or the rights of the iPhone app'],
  [/^server\/migrations\//, "the server's tables"],
  [/(^|[\/_.-])(auth|account|passkey|session|sign|oauth|pair|token|invite)/i, 'sign-in'],
  [/^app\/src\/(sync|data)\/|sync/, 'saved data or sync'],
  [/^(LICENSE|NOTICE\.md|SECURITY\.md|CONTRIBUTING\.md)$/, 'licence or rules'],
  [/(^|\/)(CLAUDE|AGENTS|GEMINI|SKILL)[^/]*\.md$|(^|\/)\.(claude|cursor|mcp|cline|windsurf)/i, 'orders for an AI'],
  [/(^|\/)\./, 'settings of git, an editor or a tool'],
  [/\.(cmd|bat|ps1|sh|exe|com|vbs|dll|so|jar)$/i, 'a program'],
  [/^(app|server|body-viewer)\/(tools|tests)\/|config[\w.-]*\.(json|[cm]?[jt]s)$|\/tests?\/java\//, 'runs on the computer of whoever builds or tests'],
];
const NETWORK = 'an address on the network';
const LINES = [
  // Ours and the examples are left out only as a whole name: https://w3.org@bad.com and https://localhost.bad.com lead elsewhere
  [/(?:(?:https?|wss?|ftp):[\\/]{2,}|["'`][\\/]{2}(?=[^\s"'`/]*\.))(?!(?:localhost|127\.0\.0\.1|10\.0\.2\.2|(?:www\.)?w3\.org|(?:www\.)?example\.(?:com|org|net)|[\w.-]*\.example(?:\.(?:com|org|net))?)(?::\d*)?(?:[$/?#"'`\s)>\],;&]|\.?$|\.\s))[^\s"'`/\\<>${}]+(?:[^\s"'`/]*[@\\][^\s"'`]*)?/i, NETWORK],
  [/\beval\s*\(|new Function\s*\(|child_process|\bunsafe\b|Runtime\.getRuntime|dangerouslySetInnerHTML|\.innerHTML\s*=/, 'code that can run or show anything'],
  [/"(pre|post)?install"\s*:|"prepare"\s*:/, 'a command that runs at the installation'],
  [/uses-permission/, 'an Android permission'],
  [/[\p{Script=Cyrillic}\p{Script=Greek}]/u, 'a letter that can look like another one'],
];
/** Lists of sources, nearly every line of them a link: one line for the file, with every host it did not know before. */
const SOURCES = new Set(['app/src/exercises/compared.json', 'app/src/workout/training-defaults.json', 'body-viewer/data/references.json', 'body-viewer/data/muscle-sources.json', 'body-viewer/data/muscle-uses.md', 'body-viewer/AUDIT.md']);
/** The host of every address in a text. null for one that is written so that it can lead elsewhere than it looks: https://good.com@bad.com */
const hosts = text => [...text.matchAll(/(?:\b[a-z][a-z\d+.-]*:|["'`(\s])[/\\]{2,}([^/\s"'`<>()[\]{}?#,|]*)/gi)].map(m => (/^https?:\/\//i.test(m[0].trim()) && /^[\w-]+(\.[\w-]+)+$/.test(m[1]) ? m[1].toLowerCase() : null));
/** In a text: what GitHub does not show, or shows so that nobody sees it. An AI reads it all the same. */
const UNSEEN = /<[!?](?!doctype\b)|\\\w*color\b|\\(h|v)?phantom\b|\stitle\s*=|display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0|opacity\s*:\s*0(?![.\d])|^[\s>]*\[[^\]]*\]:|^[\s>]*(`{3,}|~{3,})\s*[^\s`]+\s+\S|^[\s>]*%%|<[^<>]+\shidden(?=[\s=>])/i;
/** The only kinds of file that are not text. In any other one a reader would be shown nothing at all. */
const PICTURE = /\.(png|jpe?g|webp|gif|ico|woff2|bin|jar|wav)$/i;
const at = (f, n) => (n ? `${f}:${n}` : f);

/** files: [{ file, added: [[line number, text]], size, binary, link, before }], before being the text it had, asked for only for a list of sources. Gives what has to go, and what to look at. */
export function look(files) {
  const stop = [], note = [];
  for (const { file, added, size, binary, link, before } of files) {
    if (NO_FILE.test(file)) stop.push(`${file}: a kind of file that does not belong here`);
    for (const [r, what] of PLACES) if (r.test(file)) { note.push(`${file}: ${what}`); break; }
    if (binary) (PICTURE.test(file) ? note : stop).push(`${file}: not text, nobody can read it here`);
    if (link) stop.push(`${file}: a link to another place`);
    if (size > 200_000) note.push(`${file}: ${Math.round(size / 1024)} KB`);
    const known = SOURCES.has(file) ? new Set(hosts(before ?? '')) : null, fresh = new Set();
    let long = 0, links = 0;
    for (const [n, text] of added) {
      for (const [r, what] of STOP) if (r.test(text)) stop.push(`${at(file, n)}: ${what}`);
      if (/(^|\/)(package-lock\.json|Cargo\.lock)$/.test(file)) continue;
      const there = known ? hosts(text) : [], plain = known && !there.includes(null);
      if (plain) for (const h of there) { links++; if (!known.has(h)) fresh.add(h); }
      for (const [r, what] of LINES) { if (plain && what === NETWORK) continue; const m = r.exec(text); if (m) note.push(`${at(file, n)}: ${what}: ${m[0].slice(0, 80)}`); }
      if (/\.(md|markdown|txt|html?|ya?ml)$/i.test(file) && UNSEEN.test(text)) note.push(`${at(file, n)}: words that the page may not show: ${text.trim().slice(0, 80)}`);
      if (text.length > 500 && !long++) note.push(`${at(file, n)}: a line of ${text.length} characters`);
    }
    if (links) note.push(`${file}: ${links} links to sources, ${fresh.size ? `new: ${[...fresh].sort().join(', ')}` : 'no new site'}`);
  }
  return { stop: [...new Set(stop)], note: [...new Set(note)] };
}

/** The lines a unified diff without context adds, with their numbers. */
export function added(diff) {
  const out = [];
  let n = 0, inside = false;
  for (const l of diff.split('\n')) {
    const h = /^@@ -\S+ \+(\d+)/.exec(l);
    if (h) { n = Number(h[1]); inside = true; } else if (inside && l.startsWith('+')) out.push([n++, l.slice(1)]);
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [from, to] = process.argv.slice(2);
  // The rules for what is text come from the commit before: with its own .gitattributes a change could hide what it adds. Needs git 2.41
  const git = (...a) => execFileSync('git', [`--attr-source=${from}`, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const names = git('diff', '--name-only', '--no-renames', '--diff-filter=d', '-z', from, to).split('\0').filter(Boolean);
  const files = names.map(file => {
    const d = git('diff', '-U0', '--no-renames', '--no-ext-diff', '--no-textconv', from, to, '--', `:(literal)${file}`);
    const mode = git('ls-tree', to, '--', `:(literal)${file}`).slice(0, 6), link = mode === '120000' || mode === '160000';
    const before = SOURCES.has(file) && git('ls-tree', from, '--', `:(literal)${file}`) ? git('cat-file', 'blob', `${from}:${file}`) : '';
    return { file, link, before, added: added(d), binary: /^Binary files /m.test(d), size: mode === '160000' ? 0 : Number(git('cat-file', '-s', `${to}:${file}`)) };
  });
  const { stop, note } = look(files);
  // A name or a line comes from a stranger: nothing in it may be read as a command to GitHub or as formatting.
  const safe = s => s.replace(/[^\p{L}\p{N} .,:;()/_"'=@+-]/gu, '?').replace(/:(?=:)/g, ': ');
  const list = l => l.slice(0, 100).map(s => `    ${safe(s)}`).join('\n') + (l.length > 100 ? `\n    and ${l.length - 100} more` : '');
  const text = `${stop.length ? `Has to go:\n\n${list(stop)}\n\n` : ''}${note.length ? `Look closely:\n\n${list(note)}\n` : 'No sensitive place touched.\n'}`;
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  if (stop.length) process.exit(1);
}
