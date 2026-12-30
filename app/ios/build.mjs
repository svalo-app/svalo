// Prepares the iPhone app for Xcode, on any computer: node ios/build.mjs [upload]
// Makes the pages, puts them and the plugins into xcode/, and writes the version. upload: which try of this version, because the App Store takes every build number only once.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const app = join(here, '..');
/** "0.3.1-2" is 0.3.1 for Apple, which allows only numbers and dots. The build number stays the app's own: 75, then 75.1, 75.2. */
export function versionFor(version, build, upload = '') {
  const three = /^\d+\.\d+\.\d+/.exec(version)?.[0];
  if (!three || !Number.isInteger(build) || !/^([1-9]\d*)?$/.test(upload)) throw new Error(`no version for Apple in ${version}, ${build}, ${upload}`);
  return `MARKETING_VERSION = ${three}\nCURRENT_PROJECT_VERSION = ${build}${upload && `.${upload}`}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { version, build } = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
  const text = versionFor(version, build, process.argv[2]);
  if (!existsSync(join(here, 'node_modules'))) throw new Error('run "npm ci" in ios/ first');
  const run = (args, cwd) => execFileSync(process.execPath, args, { cwd, stdio: 'inherit' });
  run(['tools/build.mjs', 'shell', 'iphone'], app);
  run(['node_modules/@capacitor/cli/bin/capacitor', 'sync', 'ios'], here);
  writeFileSync(join(here, 'xcode/version.xcconfig'), text);
  console.log(text);
}
