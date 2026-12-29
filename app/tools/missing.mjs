// What a language still lacks, for whoever translates.
//   npm run missing                       counts for every language
//   npm run missing sk                    the same for one, also before it is registered, with its mistakes
//   npm run -s missing sk first > sk.txt  the missing entries in English, ready to be translated and put into the file
// first: tabs, buttons and headings. app: all of the app. things: muscles and colours. equipment, names, steps: the exercises, a work of their own.
import { L } from '../tests/app.mjs';
import { faults, has, KINDS, missing } from './languages.mjs';

const [lang, kind] = process.argv.slice(2);
const { APP_LANGUAGES, EQUIPMENT, EXERCISE_LANGUAGES } = L.languages;
if (lang && !/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(lang)) stop(`"${lang}" is no code of a language, such as sk`);
if (kind && !Object.hasOwn(KINDS, kind)) stop(`"${kind}" is none of ${Object.keys(KINDS).join(', ')}`);
if (kind) console.log(JSON.stringify(missing(kind, has(kind, lang)).left, null, 1));
else {
  const all = lang ? [lang] : Object.keys({ ...APP_LANGUAGES, ...EXERCISE_LANGUAGES }).filter(l => l !== 'en');
  let wrong = 0;
  for (const l of all) {
    console.log(l);
    for (const [k, { file }] of Object.entries(KINDS)) {
      const own = has(k, l);
      const { all: n, done } = missing(k, own);
      const list = { names: EXERCISE_LANGUAGES, steps: EXERCISE_LANGUAGES, equipment: EQUIPMENT }[k] ?? APP_LANGUAGES;
      const at = Object.hasOwn(list, l);
      const note = !own ? ', no file yet' : at ? '' : ', not in src/i18n/languages.ts yet';
      console.log(`  ${k.padEnd(9)} ${String(done).padStart(4)} of ${n}  src/${file(l)}${note}`);
      if (!own) continue;
      for (const f of faults(k, l, own)) {
        wrong++;
        console.log(`    ${f}`);
      }
    }
  }
  if (wrong) process.exitCode = 1;
}
function stop(why) {
  console.error(why);
  process.exit(1);
}
