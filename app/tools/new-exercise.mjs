// Begins a new exercise as a copy of the one that moves most like it, in every file that has to know it:
//   node app/tools/new-exercise.mjs goblet-reverse-lunge "Goblet reverse lunge" --like reverse-lunge
// It writes only what may be copied. What somebody has to look up or see for themselves it lists at the end: the source of the movement, the steps, the other names.
// The way after that is in body-viewer/README.md, "Adding an exercise".
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Where the value that begins here ends, in the text of a JSON file. */
function endOf(text, from) {
  let deep = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === '"') while (text[++i] !== '"') if (text[i] === '\\') i++;
    if ('{['.includes(text[i])) deep++;
    if ('}]'.includes(text[i])) deep--;
    if (deep <= 0 && /[}\]"\d\w]/.test(text[i]) && !/\w/.test(text[i + 1] ?? '')) return i + 1;
  }
  throw new Error('The file ends in the middle');
}
/** Puts another line or block behind the one of `like`, written the same way. change: gets the value as text. */
export function behind(text, like, id, change = v => v, within = '') {
  const from = within ? text.indexOf(`"${within}": {`) : 0;
  const m = from < 0 ? null : new RegExp(`\\n([ \\t]*)"${like}": ?`).exec(text.slice(from));
  if (!m) return null;
  const start = from + m.index;
  const value = start + m[0].length;
  const end = endOf(text, value);
  return `${text.slice(0, end)},${m[0].replace(`"${like}"`, () => `"${id}"`)}${change(text.slice(value, end))}${text.slice(end)}`;
}
/** The movement: in a list, not under its name. */
export function movement(text, like, id, name) {
  const at = text.indexOf(`\n   "id": "${like}",`);
  if (at < 0) return null;
  const start = text.lastIndexOf('{', at);
  const end = endOf(text, start);
  const copy = text
    .slice(start, end)
    .replace(/"id": "[^"]*"/, () => `"id": ${JSON.stringify(id)}`)
    .replace(/"name": "[^"]*"/, () => `"name": ${JSON.stringify(name)}`)
    // The entry of a public list with the same exercise: not known yet.
    .replace(/\n {3}"same": \[[^\]]*\],/, '');
  return `${text.slice(0, end)},\n  ${copy}${text.slice(end)}`;
}
/** Muscle values of `like` count for the new one as carried over, and say so. A guess stays a guess. */
function carried(value, like, likeName) {
  const o = JSON.parse(value);
  for (const [k, m] of Object.entries(o.muscles)) {
    if (m.kind === 'estimate') continue;
    const { value, kind, of = kind, like: first = like, note, note_cs, ...rest } = m;
    const again = kind === 'similar';
    o.muscles[k] = {
      value,
      kind: 'similar',
      of,
      ...(of === 'listed' ? {} : { like: first }),
      ...rest,
      note: again ? note : `Carried over from ${likeName}: ${note[0].toLowerCase()}${note.slice(1)}`,
      note_cs: again ? note_cs : `Podle cviku ${likeName}: ${note_cs[0].toLowerCase()}${note_cs.slice(1)}`,
    };
  }
  return JSON.stringify(o, null, 1).replaceAll('\n', '\n  ');
}

/** The new text of every file, by its path beside app/. Nothing is written yet. read: gives the text of a file. */
export function begin(read, id, name, like) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) throw new Error(`An id has small letters, digits and dashes: ${id}`);
  const list = JSON.parse(read('body-viewer/data/exercises.json')).exercises;
  if (list.some(e => e.id === id)) throw new Error(`${id} is there already`);
  const model = list.find(e => e.id === like);
  if (!model) {
    const near = list.map(e => e.id).filter(o => like.split('-').some(w => w.length > 3 && o.includes(w)));
    throw new Error(`There is no ${like}. ${near.length ? `Perhaps: ${near.slice(0, 12).join(', ')}` : ''}`);
  }
  const out = {};
  const missing = [];
  const put = (file, f) => {
    const now = f(read(file));
    if (now) out[file] = now;
    else missing.push(file);
  };
  put('body-viewer/data/exercises.json', t => movement(t, like, id, name));
  put('body-viewer/data/muscle-sources.json', t => behind(t, like, id, v => carried(v, like, model.name), 'exercises'));
  put('body-viewer/data/tempo.json', t => behind(t, like, id, undefined, 'exercises'));
  put('app/src/hurts/joints.json', t => {
    // One line for each way it is done.
    const ways = [...t.matchAll(new RegExp(`\\n +"${like}( [^"]+)?":`, 'g'))].map(m => m[1] ?? '');
    return ways.reduceRight((now, w) => now && behind(now, like + w, id + w), ways.length ? t : null);
  });
  put('app/src/workout/training-defaults.json', t => behind(t, like, id));
  put('app/src/exercises/more.ts', t => {
    const line = new RegExp(`^( +\\[)'${like}', (?:'(?:[^'\\\\]|\\\\.)*'|"[^"]*")(, .*)$`, 'm').exec(t);
    if (!line) return null;
    const copy = `${line[1]}'${id}', ${name.includes("'") ? JSON.stringify(name) : `'${name}'`}${line[2]}`;
    return t.replace(line[0], () => `${line[0]}\n${copy}`);
  });
  return { out, missing };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--like');
  const like = at < 0 ? '' : args.splice(at, 2)[1];
  const [id, name] = args;
  if (!id || !name || !like) {
    console.error('node app/tools/new-exercise.mjs <id> "<Name>" --like <id of the one that moves most like it>');
    process.exit(1);
  }
  const root = existsSync(join(APP, '../body-viewer/data')) ? join(APP, '..') : resolve('.');
  const path = f => (f.startsWith('app/') ? join(APP, f.slice(4)) : join(root, f));
  try {
    const { out, missing } = begin(f => readFileSync(path(f), 'utf8').replaceAll('\r', ''), id, name, like);
    for (const [f, text] of Object.entries(out)) writeFileSync(path(f), text);
    console.log(
      `Copied from ${like}, now make them yours:\n${Object.keys(out)
        .map(f => `  ${f}`)
        .join('\n')}`,
    );
    if (missing.length)
      console.log(`${like} is written in another way here, so add ${id} by hand:\n${missing.map(f => `  ${f}`).join('\n')}`);
    console.log(`Not copied, because it would be a claim nobody checked:
  body-viewer/data/references.json    what the movement was compared with. Without a published source leave the exercise out
  app/src/exercises/howto.json        the steps
  app/src/exercises/also.json         other names people search for, also the label on the machine
  app/assets/pictures.json            its small picture: node tools/pictures.mjs ${id}
The numbers in joints.json are a guess until they are measured: say so in the pull request.
Then the seven steps in body-viewer/README.md, "Adding an exercise", from: node tools/origins.mjs`);
  } catch (e) {
    console.error(`Nothing was written. ${e.message}`);
    process.exit(1);
  }
}
