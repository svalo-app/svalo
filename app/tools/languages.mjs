// What a language has, lacks or has wrong. English is the measure. Used by tools/missing.mjs and tests/languages.test.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { L } from '../tests/app.mjs';

const src = f => new URL(`../src/${f}`, import.meta.url);
const read = f => JSON.parse(readFileSync(src(f), 'utf8'));
const once = all => [...new Set(all.filter(Boolean))];
const pick = (ids, text) => Object.fromEntries(ids.map(id => [id, text(id)]));

const choices = () => {
  const all = L.EXERCISES.flatMap(e => L.choices(e).flatMap(c => c.values));
  return once([...all, ...all.map(v => L.SAY[v] ?? v)]);
};
/** The parts of the app that everybody meets, by the first word of a key. What stands there and is short is translated first. */
const EVERYWHERE = new Set(
  (
    'app home week tab tabs day ago add all any cancel change choose close copied copy delete edit exercises how missing name off on optional ' +
    'pause play range remove rename reps said save seconds set sets show stop swap to undo use you more minutes hold done count muscles per amount ' +
    'workout finish summary aside warmup rest editor target superset left drop note keypad unit weight untick last leave take when goal dock pick ' +
    'sum up plan bar plates variant library list template templates plans send link exercise find favourite ' +
    'history month period progress strong body figure look picture share gym gyms settings accent update sync account news'
  ).split(' '),
);
/** Tabs, buttons, headings and labels of these parts. A language can start with them, the explanations may stay English for a while. */
export const isFirst = (key, text) => {
  const s = typeof text === 'string' ? text : text.other;
  return EVERYWHERE.has(key.split(/[._]/)[0]) && s.length <= 30 && !/[.!?]$/.test(s);
};
/** Kinds of files: where they lie, and the English of everything that belongs in them. */
export const KINDS = {
  /** Only a part of the file of the app, the one to begin with. */
  first: {
    file: l => `i18n/${l}.json`,
    english: () => Object.fromEntries(Object.entries(read('i18n/en.json')).filter(([k, v]) => isFirst(k, v))),
  },
  app: { file: l => `i18n/${l}.json`, english: () => read('i18n/en.json') },
  things: {
    file: l => `i18n/things/${l}.json`,
    english: () => {
      const { muscleName, muscleUse, regionName, helperLine, HALF, HELPERS } = L.names;
      L.i18n.speak('en');
      const { groups } = JSON.parse(readFileSync(new URL('../../body-viewer/data/muscles.json', import.meta.url), 'utf8'));
      return {
        muscles: pick([...Object.keys(groups), ...Object.keys(HALF), ...Object.keys(HELPERS)], muscleName),
        helpers: pick(Object.keys(HELPERS), helperLine),
        regions: pick(
          L.REGIONS.map(r => r.id),
          regionName,
        ),
        scales: pick(Object.keys(L.colors.SCALES), k => L.colors.SCALES[k].name),
        styles: Object.fromEntries(L.viewer.STYLES),
        uses: pick(Object.keys(groups), muscleUse),
      };
    },
  },
  equipment: {
    file: l => `exercises/equipment/${l}.json`,
    english: () => {
      L.i18n.speak('en');
      return {
        parts: pick(
          L.PARTS.map(p => p.id),
          L.names.partName,
        ),
        groups: pick(once([...L.PARTS.map(p => p.group), ...L.GROUPS.map(g => g.name)]), g => g),
      };
    },
  },
  names: {
    file: l => `exercises/names/${l}.json`,
    english: () => ({
      exercises: Object.fromEntries(L.EXERCISES.map(e => [e.id, e.name])),
      choices: pick(choices(), v => v),
    }),
  },
  steps: {
    file: l => `exercises/steps/${l}.json`,
    english: () =>
      Object.fromEntries(
        Object.entries(read('exercises/howto.json')).map(([id, { steps, versions }]) => [
          id,
          { steps, ...(versions ? { versions } : {}) },
        ]),
      ),
  },
};
/** The file of a language, or null when there is none yet. */
export const has = (kind, lang) => (existsSync(src(KINDS[kind].file(lang))) ? read(KINDS[kind].file(lang)) : null);

const TWO = ['things', 'equipment', 'names'];
/** Goes through the English, entry by entry: the way to it, the English, and theirs. */
const entries = (kind, theirs) =>
  Object.entries(KINDS[kind].english()).flatMap(([a, en]) =>
    TWO.includes(kind)
      ? Object.entries(en).map(([b, text]) => ({ at: [a, b], en: text, own: theirs?.[a]?.[b] }))
      : [{ at: [a], en, own: theirs?.[a] }],
  );
/** done, all: how many entries. left: the missing ones in English, in the shape of the file. */
export function missing(kind, theirs) {
  const all = entries(kind, theirs);
  const left = {};
  for (const { at, en, own } of all) {
    const lacks =
      kind === 'steps' && own?.steps
        ? Object.keys(en.versions ?? {}).some(k => !own.versions?.[k]) // only what a version changes
        : own === undefined;
    if (!lacks) continue;
    if (at.length === 1) left[at[0]] = en;
    else (left[at[0]] ??= {})[at[1]] = en;
  }
  const n = Object.values(left).reduce((a, v) => a + (TWO.includes(kind) ? Object.keys(v).length : 1), 0);
  return { all: all.length, done: all.length - n, left };
}
const BLANK = /\{\w+\}/g;
const blanks = s => once(s.match(BLANK) ?? []).sort();
/** A range of numbers may have the short dash, "30–45°". */
const written = s => {
  if (typeof s !== 'string' || !s.trim()) return 'is empty';
  return s !== s.trim() || /—|(?<!\d)–|–(?!\d)| {2}/.test(s) ? 'has a long dash or a space too much' : '';
};
/** One line for every mistake. Something missing is none. */
export function faults(kind, lang, theirs) {
  if (kind === 'first') return []; // the same file as app
  const out = [];
  const say = (at, what) => out.push(`${KINDS[kind].file(lang)}: ${at} ${what}`);
  const known = new Map(entries(kind, theirs).map(e => [e.at.join(' / '), e]));
  const given = Object.entries(theirs).flatMap(([a, v]) =>
    TWO.includes(kind) ? Object.entries(v).map(([b, text]) => [`${a} / ${b}`, text]) : [[a, v]],
  );
  for (const [at, own] of given) {
    const e = known.get(at);
    if (!e) say(at, 'belongs to nothing in the app');
    else if (kind === 'steps') steps(at, own, e.en, say);
    else if (kind === 'app') text(at, own, e.en, lang, say);
    else if (written(own)) say(at, written(own));
  }
  return out;
}
/** A text of the app: the same blanks, and every form its language counts with. */
function text(at, own, en, lang, say) {
  const forms = typeof own === 'string' ? [own] : Object.values(own);
  for (const f of forms) if (written(f)) say(at, written(f));
  const want = blanks(JSON.stringify(en));
  const got = blanks(JSON.stringify(own));
  if (want.join() !== got.join()) say(at, `needs the blanks ${want.join(' ') || '(none)'} and has ${got.join(' ') || '(none)'}`);
  if (typeof own === 'string') return;
  const need = new Intl.PluralRules(lang).resolvedOptions().pluralCategories;
  if ([...need].sort().join() !== Object.keys(own).sort().join()) say(at, `needs the forms ${need.join(', ')}`);
}
/** The steps of an exercise: whole sentences, and what a version changes is found exactly once, also with a second choice. */
function steps(id, own, en, say) {
  if (!Array.isArray(own.steps) || !own.steps.length) return say(id, 'has no steps');
  for (const s of own.steps) {
    if (written(s)) say(id, written(s));
    else if (!s.endsWith('.')) say(id, `needs a full stop: "${s}"`);
  }
  const versions = Object.entries(own.versions ?? {});
  for (const [k] of versions) if (!en.versions?.[k]) say(id, `has no version ${k} with other steps`);
  const apply = picked => {
    let all = own.steps.join('\n');
    for (const [, changes] of picked)
      for (const [was, now] of changes) {
        if (all.split(was).length !== 2) return say(id, `${picked.map(p => p[0]).join(' ')}: "${was}" is not there exactly once`);
        all = all.replace(was, () => now);
      }
  };
  const group = k => k.split(':')[0];
  // With one hand or on one leg, how wide the hands or feet are means nothing.
  const pairs = versions.filter(([k]) => k !== 'sides:one side');
  for (const v of versions) apply([v]);
  for (const [n, a] of pairs.entries()) for (const b of pairs.slice(n + 1)) if (group(a[0]) !== group(b[0])) apply([a, b]);
}
