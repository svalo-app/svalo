// Puts a version on GitHub Releases, with the same Android file that svalo.app offers. Run by workflows/release.yml.
// The file is built, tested and signed elsewhere, and the key is never here. So this only takes a file that is signed with our key.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const OURS = {
  site: 'https://my.svalo.app',
  id: 'app.svalo',
  /** The public fingerprint of our key. It is also in /.well-known/assetlinks.json of the site. */
  key: 'a5f94d4f706a007697ea12f5a52af20c15ffeb9948fb9780355dd6bd1fc4e662',
};
const MOST = 60 << 20;
/** Always the same name, so that .../releases/latest/download/svalo.apk is a link that never changes. */
const FILE = 'svalo.apk';
const sha = d => createHash('sha256').update(d).digest('hex');
const no = why => { throw new Error(why); };

/** What the changelog says about this version, without its heading. It begins after the first one, which has nothing before it to compare with. */
export function linesOf(changelog, version) {
  if (version === '0.3.0') return 'Initial version.';
  const part = changelog.split(/^(?=## )/m).find(p => p.startsWith(`## ${version} - `));
  return part ? part.split('\n').slice(1).join('\n').trim() : no(`app/CHANGELOG.md says nothing about ${version}`);
}
/** The version of the server in here. It stays the same while only the app changes. */
export const serverOf = cargo => /^\[package\][^[]*?^version = "(\d+\.\d+\.\d+)"$/m.exec(cargo)?.[1] ?? no('server/Cargo.toml names no plain version');
/** A release can't be changed later, so its name says from the start when it repairs a weak spot: a line of the changelog begins with "Security:". */
export const titleOf = (version, lines) => `Svalo ${version}${/^- Security:/m.test(lines) ? ' (security)' : ''}`;
async function get(url) {
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(120_000) });
  if (!r.ok) no(`${url} answers ${r.status}`);
  const parts = [];
  let size = 0;
  for await (const p of r.body) { size += p.length; if (size > MOST) no(`${url} is larger than ${MOST >> 20} MB`); parts.push(p); }
  return Buffer.concat(parts);
}
/** Fetches the file and reads out of the file itself what it is. Nothing the site says is believed without that. */
export async function fetchApk(version, { site, id, key }, folder, tools) {
  const said = JSON.parse((await get(`${site}/svalo-app.json`)).toString('utf8'));
  if (said.versionName !== version) no(`${site} offers ${String(said.versionName).slice(0, 20)}, not ${version}. First the version goes live there, then run this again`);
  const apk = await get(`${site}/svalo-app.apk`), sum = sha(apk);
  if (sum !== said.sha256) no('the file is not the one that svalo-app.json describes');
  const file = join(folder, FILE);
  writeFileSync(file, apk);
  const run = (cmd, ...a) => execFileSync(join(tools, cmd), a, { encoding: 'utf8', maxBuffer: 1 << 26 });
  // The signature first: nothing else reads a file that is not ours
  const signed = run('apksigner', 'verify', '--print-certs', '--min-sdk-version', '26', file);
  const keys = [...new Set([...signed.matchAll(/certificate SHA-256 digest: ([0-9a-f]{64})/g)].map(m => m[1]))];
  if (keys.length !== 1 || keys[0] !== key) no('the file is not signed with our key');
  const head = /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m.exec(run('aapt2', 'dump', 'badging', file));
  if (head?.[1] !== id || head[3] !== version) no(`the file is ${head?.[1]} ${head?.[3]}, not ${id} ${version}`);
  writeFileSync(`${file}.sha256`, `${sum}  ${FILE}\n`);
  return { file, sum, code: Number(head[2]) };
}
export const notes = (lines, { sum, code }, version, { site, key }) => `${lines}

## Android
\`${FILE}\` is the same file that ${site} offers (version code ${code}). It installs over the one from there, and the other way round.

- SHA-256: \`${sum}\`
- Signed with the key \`${key}\`

It is made from the source of this version, with the official app id, name and icon. Everything else is in this repository.
`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [step, folder] = process.argv.slice(2);
  const version = JSON.parse(readFileSync('app/package.json', 'utf8')).version;
  // 0.3.0-1 is a newer web part for the Android file of 0.3.0. Phones fetch it by themselves, so it is no release of its own
  if (step === 'fetch' && /^\d+\.\d+\.\d+-\d+$/.test(version)) { console.log(`${version} brings no new Android file.`); process.exit(0); }
  if (!/^\d+\.\d+\.\d+$/.test(version)) no(`${version} is not a plain version number`);
  const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8' });
  try {
    if (step === 'fetch') {
      const known = execFileSync('git', ['tag', '-l', `v${version}`], { encoding: 'utf8' }).trim() !== '';
      appendFileSync(process.env.GITHUB_OUTPUT, `new=${!known}\n`);
      if (known) { console.log(`v${version} is there already.`); process.exit(0); }
      const all = join(process.env.ANDROID_HOME, 'build-tools');
      const tools = join(all, readdirSync(all).filter(v => /^\d+\.\d+\.\d+$/.test(v)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1));
      mkdirSync(folder, { recursive: true });
      const lines = linesOf(readFileSync('app/CHANGELOG.md', 'utf8'), version);
      const got = await fetchApk(version, OURS, folder, tools);
      writeFileSync(join(folder, 'notes.md'), notes(lines, got, version, OURS));
      writeFileSync(join(folder, 'title'), titleOf(version, lines));
      // Servers of other people look at the name of this file, to tell their owner only about a new server
      const server = serverOf(readFileSync('server/Cargo.toml', 'utf8'));
      writeFileSync(join(folder, `server-${server}.json`), `${JSON.stringify({ version: server })}\n`);
      console.log(`${FILE} ${version}, ${got.sum}`);
    } else if (step === 'publish') {
      const files = [FILE, `${FILE}.sha256`, ...readdirSync(folder).filter(f => /^server-[\d.]+\.json$/.test(f))].map(f => join(folder, f));
      // Left over from a run that broke off. A finished release is never touched.
      const list = JSON.parse(gh('release', 'list', '--limit', '100', '--json', 'tagName,isDraft'));
      if (list.some(r => r.tagName === `v${version}` && !r.isDraft)) { console.log(`v${version} is there already.`); process.exit(0); }
      if (list.some(r => r.tagName === `v${version}`)) gh('release', 'delete', `v${version}`, '--yes');
      // The commit that brought this version, also when others came after it
      const commit = execFileSync('git', ['log', '-1', '--format=%H', '-G"version": "', '--', 'app/package.json'], { encoding: 'utf8' }).trim();
      console.log(gh('release', 'create', `v${version}`, ...files, '--target', commit, '--title', readFileSync(join(folder, 'title'), 'utf8'), '--notes-file', join(folder, 'notes.md')).trim());
    } else no('say fetch or publish, and a folder');
  } catch (e) {
    console.error(`::error::${e.message.split('\n')[0]}`);
    process.exit(1);
  }
}
