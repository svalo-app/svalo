// The licences of everybody's work inside the app, for the row in Credits. MIT, BSD, ISC, OFL and Apache ask that their words travel with each copy, and the build takes the comments out.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Packages that ship no file with their licence: who made them, read by hand. A new one stops the build. */
const BY_HAND = { 'murmurhash-js': ['MIT', 'Copyright (c) 2011 Gary Court'] };
/** Inside the Android file as well, and fetched by Gradle, so there is no folder to read them from. Their licence was read in their .pom files on 27 December 2026. Look again when a Capacitor plugin joins. */
const ANDROID = [
  'AndroidX (androidx.*) and ListenableFuture of Guava (com.google.guava), © The Android Open Source Project and Google LLC',
  'Kotlin and its coroutines (org.jetbrains.kotlin, org.jetbrains.kotlinx) and annotations, © JetBrains s.r.o. and contributors',
  'JSpecify (org.jspecify), © The JSpecify Authors',
];
/** The same licence as a package that is here. */
const LIKE = { '@capacitor/filesystem': 'ionfilesystem-android (io.ionic.libs), © Ionic' };
const FILE = /^(licen[cs]e|copying|notice)([.-].*)?$/i;

/** [names, words] for every licence. at: another folder, for the test. */
export function licences(at = root) {
  const { packages } = JSON.parse(readFileSync(join(at, 'package-lock.json'), 'utf8'));
  const texts = new Map();
  const missing = [];
  const add = (words, name) => texts.set(words, [...(texts.get(words) ?? []), name]);
  // What only builds or tests the app is not in it. Too many are named rather than too few: some of these leave no trace in our files.
  for (const [path, p] of Object.entries(packages)) {
    if (!path || p.dev || p.optional) continue;
    const name = path.split('node_modules/').at(-1);
    const folder = join(at, path);
    if (!existsSync(folder)) throw new Error(`${name} is not installed: npm ci`);
    const words =
      readdirSync(folder)
        .filter(f => FILE.test(f))
        .sort()
        .map(f => readFileSync(join(folder, f), 'utf8').replaceAll('\r', '').trim())
        .join('\n\n') || BY_HAND[name]?.join('. ');
    if (!words) missing.push(name);
    else {
      add(words, `${name} ${p.version} (${p.license.replace(/^\(|\)$/g, '')})`);
      if (LIKE[name]) add(words, LIKE[name]);
    }
  }
  if (missing.length)
    throw new Error(`No licence found for ${missing.join(', ')}: read it and add it to BY_HAND in tools/licences.mjs`);
  const ours = f =>
    readFileSync(join(root, 'tools/licences', f), 'utf8')
      .replaceAll('\r', '')
      .trim();
  add(ours('hypertrophica-mit.txt'), 'Hypertrophica, steps of exercises in Czech (MIT)');
  for (const name of ANDROID) add(ours('apache-2.0.txt'), `${name} (Apache-2.0)`);
  return [...texts].map(([words, names]) => [names, words]);
}
