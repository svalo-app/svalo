// Tells the app's own words from what a person wrote. Everything it does not know counts as a person's, so a new text can only be covered too much, never too little.
import USES from '../../../body-viewer/data/muscle-uses.json';
import MUSCLES from '../../../body-viewer/data/muscles.json';
import { APP_NAME } from '../config';
import { EXERCISES, REGIONS } from '../exercises/exercises';
import { ALL_CHOICES, SAY } from '../exercises/versions';
import { PARTS } from '../gym/gym';
import { exercisesNow, locale, namedExercise, wordsNow } from './i18n';
import {
  choiceName,
  englishMuscle,
  englishName,
  englishPart,
  groupName,
  HALF,
  HELPERS,
  helperLine,
  muscleName,
  muscleUse,
  partName,
  plainName,
  regionName,
} from './names';

/** A stretch of a text. The covered ones are a person's words, or cannot be told apart from them. */
interface Stretch {
  text: string;
  own: boolean;
}
/** Sentences whose fillings give away the body weight or are always a person's. */
const NEVER = new Set(['also.body', 'history.note', 'coach.says', 'said']);
const UNITS = new Set(['kg', 'lb', 'min', 's', 'h', 'ms', 'fps', 'mb', 'x', '×', 'am', 'pm']);

interface Pattern {
  key: string;
  /** The app's own words of it, small. */
  parts: string[];
  re?: RegExp;
}
interface Index {
  of: string;
  /** The word, small, to its key or id. */
  plain: Map<string, string>;
  patterns: Pattern[];
  dates: Set<string>;
}
let index: Index | null = null;
const small = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** How a sentence of the app is found in a text. Looked for as plain words first: a browser from 2020 took two seconds for a thousand expressions, at every tap. */
function match(p: Pattern, text: string, lower: string): RegExpExecArray | null {
  let at = 0;
  for (const w of p.parts) {
    const k = lower.indexOf(w, at);
    if (k < 0) return null;
    at = k + w.length;
  }
  p.re ??= new RegExp(`^${p.parts.map(literal).join('(.+?)')}$`, 'iu');
  return p.re.exec(text);
}

function build(): Index {
  const plain = new Map<string, string>();
  const patterns: Pattern[] = [];
  const add = (text: string, key: string) => {
    const s = small(text);
    if (s && !plain.has(s)) plain.set(s, key);
  };
  for (const [key, forms] of wordsNow())
    for (const text of forms) {
      if (!text.includes('{')) {
        add(text, key);
        continue;
      }
      const parts = text.split(/\{\w+\}/);
      if (!/\p{L}{2}|[×→]/u.test(parts.join(''))) continue; // nothing to know it by
      patterns.push({ key, parts: parts.map(p => p.toLowerCase()) });
    }
  // First those whose words are never the app's: nothing in them has to be looked into. Then the most telling sentence.
  const first = (p: (typeof patterns)[number]) => Number(NEVER.has(p.key));
  const long = (p: Pattern) => p.parts.map(literal).join('(.+?)').length;
  patterns.sort((a, b) => first(b) - first(a) || long(b) - long(a));
  add(APP_NAME, 'app');
  for (const e of EXERCISES) {
    add(plainName(e.id), `exercise:${e.id}`);
    add(englishName(e.id), `exercise:${e.id}`);
  }
  for (const id of [...Object.keys(MUSCLES.groups), ...Object.keys(HALF), ...Object.keys(HELPERS)]) {
    add(muscleName(id), `muscle:${id}`);
    add(englishMuscle(id), `muscle:${id}`);
  }
  for (const id of Object.keys(HELPERS)) add(helperLine(id), 'muscle.use');
  for (const id of Object.keys(USES.groups)) add(muscleUse(id), 'muscle.use');
  for (const r of REGIONS) add(regionName(r.id), `region:${r.id}`);
  for (const p of PARTS) {
    add(partName(p.id), `part:${p.id}`);
    add(englishPart(p.id), `part:${p.id}`);
    add(groupName(p.group), 'gym.group');
  }
  for (const v of ALL_CHOICES) {
    add(choiceName(v), 'version.choice');
    add(v, 'version.choice'); // the English name stands beside a translated one
  }
  for (const v of Object.values(SAY)) {
    add(namedExercise('choices', v, v), 'version.choice');
    add(v, 'version.choice');
  }
  const dates = new Set<string>();
  for (const o of [
    { month: 'long' },
    { month: 'short' },
    { weekday: 'long' },
    { weekday: 'short' },
    { weekday: 'narrow' },
    { day: 'numeric', month: 'long' },
    { day: 'numeric', month: 'short' },
  ] as Intl.DateTimeFormatOptions[]) {
    const f = new Intl.DateTimeFormat(locale(), o);
    // A day of every month, then every day of a week.
    for (let k = 0; k < 19; k++)
      for (const w of f.format(k < 12 ? new Date(2026, k, 1) : new Date(2026, 0, k)).match(/\p{L}+/gu) ?? [])
        dates.add(w.toLowerCase());
  }
  return { of: spoken(), plain, patterns, dates };
}
const spoken = () => `${locale()} ${exercisesNow()}`;
const now = () => {
  if (index?.of !== spoken()) index = build();
  return index!;
};
const plainOf = (s: string) => now().plain.get(small(s)) ?? now().plain.get(small(s).replace(/[.:!?…]+$/, ''));
/** Numbers, their units, signs between them, and the names of days and months. */
const counts = (s: string) =>
  (s.match(/\p{L}+/gu) ?? []).every(w => UNITS.has(w.toLowerCase()) || now().dates.has(w.toLowerCase()));
/** Seven digits and more in a row, with the signs people put between them, are a telephone number or a code. Dates and times are not. */
const DATED = /\d{1,2}[./]\s?\d{1,2}[./]\s?\d{4}|\d{4}-\d\d-\d\d|\d{1,2}[:.]\d\d(?!\d)/g;
const isCode = (s: string) => /\d(?:[\s().\-/+]*\d){6,}/.test(s.replace(DATED, '|'));
/** Names of people and gyms on this phone. One of them can be a word of the app or a month as well, such as May. */
let names: () => string[] = () => [];
export const namesFrom = (f: typeof names) => {
  // A name that is no text, from a damaged record, must not stop a report.
  names = () => f().filter(n => typeof n === 'string');
};
const isName = (s: string) => names().some(n => small(n) === small(s));
/** What stands between two pieces of a line. */
const BETWEEN = [/((?<=[.?!])\s+|\s+·\s+|\s*\n\s*)/u, /(,\s+|:\s+|;\s+|\s+[–→]\s+|\s\(|\)|\s+(?:and|a)\s+)/iu];

const covered = (l: Stretch[]) => l.reduce((n, o) => n + (o.own ? o.text.length : 0), 0);
/** Pieces of a line, every second one a part of the app's own sentence. A number beside a person's words is most likely theirs too. */
function read(pieces: string[], depth: number, never = false): Stretch[] {
  const out = pieces.map((p, k) =>
    k % 2 ? (never && p ? [{ text: p, own: true }] : explain(p, depth + 1)) : p ? [{ text: p, own: false }] : [],
  );
  const theirs = out.flat().some(o => o.own);
  return out.flatMap((o, k) =>
    theirs && k % 2 && /\d/.test(pieces[k]!) && counts(pieces[k]!) ? [{ text: pieces[k]!, own: true }] : o,
  );
}
/** Whatever a text was read as: where a name stands in it, that is covered. */
function withoutNames(l: Stretch[]): Stretch[] {
  const text = l.map(s => s.text).join('');
  const found = names()
    .map(n => n.trim())
    .filter(Boolean)
    .flatMap(n => [
      ...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${literal(n).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'giu')),
    ])
    .map(m => [m.index, m.index + m[0].length] as const);
  if (!found.length) return l;
  const out: Stretch[] = [];
  let at = 0;
  for (const s of l)
    for (const c of s.text) {
      const own = s.own || found.some(([a, b]) => at >= a && at < b);
      const last = out.at(-1);
      if (last?.own === own) last.text += c;
      else out.push({ text: c, own });
      at += c.length;
    }
  return out;
}
/** Somebody else's words can be made to fall into pieces without end. After so many the rest counts as theirs and is covered. */
const MOST_PIECES = 1500;
let looked = 0;
export function stretches(text: string): Stretch[] {
  looked = 0;
  return withoutNames(explain(text, 0));
}
/** Of all ways to read a text as the app's own, the one that explains most of it. */
function explain(text: string, depth: number): Stretch[] {
  if (!text) return [];
  if (!text.trim()) return [{ text, own: false }];
  const all = [{ text, own: true }];
  if (isName(text)) return all;
  if (plainOf(text)) return [{ text, own: false }];
  if (counts(text)) return isCode(text) ? all : [{ text, own: false }];
  if (depth > 5 || ++looked > MOST_PIECES) return all;
  const [, before, core, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  let best = all;
  const lower = core!.toLowerCase();
  for (const p of now().patterns) {
    const m = match(p, core!, lower);
    if (!m) continue;
    // Cut at the fillings, which come in order.
    const pieces = [before!];
    let at = 0;
    for (const filling of m.slice(1)) {
      const k = core!.indexOf(filling, at);
      pieces[pieces.length - 1] += core!.slice(at, k);
      pieces.push(filling, '');
      at = k + filling.length;
    }
    pieces[pieces.length - 1] += core!.slice(at) + after!;
    if (NEVER.has(p.key)) return read(pieces, depth, true);
    const found = read(pieces, depth);
    if (covered(found) < covered(best)) best = found;
  }
  for (const between of BETWEEN) {
    const split = text.split(between);
    if (split.length < 2) continue;
    const found = read(['', ...split, ''], depth);
    if (covered(found) < covered(best)) best = found;
  }
  return best;
}
/** The key of a word or sentence of the app, or the id of the thing it names. Nothing for a person's words. */
export function keyOf(text: string): string {
  const s = text.trim();
  return s && !isName(s) ? (plainOf(s) ?? now().patterns.find(p => match(p, s, s.toLowerCase()))?.key ?? '') : '';
}
