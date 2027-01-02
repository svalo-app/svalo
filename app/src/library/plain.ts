// A workout somebody or their AI wrote in words: "Bench press 3x8-10 60 kg". What it says is never guessed: an unclear name comes back as a question.
// Whole texts, tables and the links that can be read, https://<server>/t#Push;Bench_press_3x8-10_60kg, are taken apart in days.ts.
import { exercise, OFFERED } from '../exercises/exercises';
import { called, fame, find } from '../exercises/search';
import { baseId } from '../exercises/versions';
import { newId, tidy } from '../workout/plan';
import type { Planned, Target } from '../workout/types';
import { cut, ID, known, MOST, type Received, type Unclear } from './link';

const N = '\\d{1,4}(?:[.,]\\d{1,2})?';
const TO = '(?:\\s*(?:-|–|—|to)\\s*';
const UNIT = '(?:\\s*(seconds|secs?|s|minutes?|mins?)\\b)?';
/** 3x8, 3 × 8-10, 3 sets of 12, 3 sets x 30 s. Not "3 of 12": that is a week in a title. In "3x8 - 60 kg" the 60 is no number of reps. */
const SETS = new RegExp(
  `(?<![\\w.,])(\\d{1,2})\\s*(?:(?:sets?\\s*)?(?:x|×|\\*)|sets?\\s*of)\\s*(\\d{1,4})${TO}(\\d{1,4})(?![\\d.,]*\\s*(?:kg|lb|pound|%)))?${UNIT}(?![\\d])`,
  'i',
);
/** 3 x AMRAP, 3 sets to failure: how many is left open. */
const OPEN =
  /(?<![\w.,])(\d{1,2})\s*(?:sets?\b\s*)?(?:x|×|\*|of|to|until)\s*(amrap|max(?:imum)?|failure|as many as (?:possible|you can)|do selhání|do zlyhania)(?![\p{L}\d])(?:\s*reps?\b)?/iu;
/** 3 sets, 8-10 reps is 3x8-10. */
const APART = new RegExp(`(\\d{1,2})\\s*sets?\\s*[,:/]?\\s*(\\d{1,4}${TO}\\d{1,4})?)\\s*reps?\\b`, 'i');
/** Written like sets, so it is told when nothing could be read from it: 60kg x 8, 8/8/6, 3 sets. */
const LOOKS = /\d\s*(?:x|×|\*|sets?\b|kgs?\b|lbs?\b|pounds\b)|\d\s*[,/]\s*\d+\s*[,/]\s*\d|\bamrap\b/i;
/** The name of a way to train stands alone in a title: 5x5. */
const PROGRAMME = /^\d{1,2}\s*[x×]\s*\d{1,2}$/i;
/** 3-4 sets. More than six could be reps: 8-10 x 3. */
const SOME = /(?<![\w.,])([1-6])\s*(?:-|–|—|to)\s*([2-6])(?=\s*(?:sets?\b|x|×|\*))/i;
/** 3x12, 10, 8: each set its own. */
const EACH = /^(?:\s*[,/]\s*\d{1,3}(?![\d.]))+/;
/** What stands under such a heading are words about the plan, not exercises that could not be read. */
const TIPS =
  /^(?:(?:general |important |key |coaching |training |quick )?(?:tips?|notes?|guidelines|rules)|progress\p{L}*|how to|tipy|rady|poznámk\p{L}*|progres\p{L}*)(?![\p{L}])/iu;
/** 3x40 m, 3x400 metres: no reps and no time, and "m" could be either. */
const FAR = /^\s*(?:m|km|met(?:re|er)s?|kilomet(?:re|er)s?|ft|feet|yards?|yds?|miles?)\b/i;
/** 3x1:30 is 3x90 s, also 1:30-2:00. */
const CLOCK =
  /((?:x|×|\*|of|sets)\s*)(\d{1,2}):([0-5]\d)(?:\s*(?:-|–|—|to)\s*(\d{1,2}):([0-5]\d))?(?![\d:])(?:\s*(?:minutes?|mins?|m)\b)?/i;
const inSeconds = (s: string) =>
  s.replace(CLOCK, (_, x: string, m: string, sec: string, m2?: string, sec2?: string) => {
    const from = Number(m) * 60 + Number(sec);
    return `${x}${m2 ? `${from}-${Number(m2) * 60 + Number(sec2)}` : from} s`;
  });
const KG = new RegExp(`(?:@\\s*|\\b(?:at|with)\\s+)?(?<![\\w.,])(${N})${TO}(${N}))?\\s*(kgs?|lbs?|pounds)\\b`, 'i');
/** Said beside the numbers, and nothing to tell the person. */
const FILLER = /\b(?:reps?|repetitions|sets?|each(?: side| leg| arm)?|per (?:side|leg|arm)|bodyweight|bw|at|with)\b/gi;
export const BULLET = /^\s*(?:[-*•–]|\d{1,2}[.)])\s+/;
/** A1, A2: two exercises done in turns. */
const TURN = /^\s*([A-H])\d\s*[.):]?\s+/;
const TURNS = /\s\(?superset[ :]([a-z])\)?\s*$/i;
/** 3 série po 8 opakováních is 3x8 reps. */
const inEnglish = (s: string) =>
  s
    .replace(/(\d)\s*s[ée]ri\p{L}*\s*(?:po|x|×|\*)?\s*(?=\d|do\s|amrap|max)/giu, '$1x')
    .replace(/(\d)\s*opakov\p{L}*/giu, '$1 reps')
    .replace(/(\d)\s*(?:sekund|vteřin)\p{L}*/giu, '$1 s')
    .replace(/(\d)\s*min[uú]t\p{L}*/giu, '$1 min');
/** "Start with 2 sets of 10", "If 3x8 feels easy": said about the plan. Only asked of what is no known exercise. */
const SENTENCE =
  /^(?:if|do|perform|start|begin|aim|use|try|complete|keep|then|when|once|after|for|here|this|these|your|you|we|i|it|add|repeat|finish|all|every|each)\b|\b(?:with|for|of|to|at|by|as|and|or|is|are|the|an?|do|than|like|about|around|hit)$/i;
const number = (s: string) => Number(s.replace(',', '.'));
export const bare = (s: string) =>
  s
    .slice(0, 1000)
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .replace(/\*\*|__|`|^ ?#+\s*/g, '')
    .replace(/^\s*\d\ufe0f?\u20e3\s*/u, '')
    .trim();

/** More words than this are a sentence and no name. Looking for each of them in every exercise would stop the app for minutes. */
const NAME_WORDS = 8;
/** How many more times the whole list may be searched for names that are close. Each takes a moment, and a text can be full of them. */
export interface Searches {
  left: number;
}
/** The exercise that is meant, or those it could be. */
export function meant(name: string, near?: Searches): { ex: string; usual?: boolean } | { options: string[] } {
  const small = name.trim().toLowerCase();
  const [id = '', ...how] = small.split('~');
  const same = known(small) && ID.test(small) ? [id] : called(id);
  if (same.length === 1) {
    const full = [same[0]!, ...how.map(h => h.trim())].join('~');
    const e = ID.test(full) ? known(full) : null;
    return e ? e : { ex: same[0]!, usual: true };
  }
  if (same.length) return { options: same.slice(0, 3) };
  const best = (words: string) =>
    near!.left-- > 0
      ? [
          ...find(
            words,
            OFFERED.map(e => e.id),
          ),
        ]
          .sort((a, b) => b[1] - a[1] || fame(a[0]) - fame(b[0]))
          .slice(0, 3)
          .map(([ex]) => ex)
      : [];
  const words = id.split(/[\s-]+/).filter(Boolean);
  if (!near || words.length > NAME_WORDS || id.length > MOST.name) return { options: [] };
  let options = best(id);
  // Without one of its words, the first one first: "Zercher front squat" is close to a front squat.
  for (let k = 0; !options.length && words.length > 1 && k < words.length; k++)
    options = best(words.filter((_, j) => j !== k).join(' '));
  return { options };
}
const isFar = (s: string, sets: RegExpExecArray) => !sets[4] && FAR.test(s.slice(sets.index + sets[0].length));
/** The hints belong to the exercise, not to one line of it: where it stands twice, both are kept. */
const both = (was: string | undefined, now: string) =>
  !was || was === now ? now : was.split('; ').includes(now) ? was : cut(`${was}; ${now}`, MOST.words);
export interface Read {
  name: string;
  planned: Omit<Planned, 'ex'>;
  words: string;
}
/** One line, or null when it names no sets. */
export function read(line: string): Read | null {
  // "- A1. Curl": the bullet first, or the turn is not seen.
  const whole = line.replace(BULLET, '');
  const turn = TURN.exec(whole);
  const last = TURNS.exec(whole);
  let s = inSeconds(inEnglish(whole.slice(turn?.[0].length ?? 0, last?.index).replace(BULLET, ''))).replace(APART, '$1x$2');
  // "3-4 sets": the smaller number, and the hint says what was written.
  const some = SOME.exec(s);
  const several = some && some[1]! < some[2]! ? `${some[1]}-${some[2]} sets` : '';
  if (several) s = s.replace(SOME, '$1');
  // 60kg x 8 x 3 is mostly 3 sets of 8, sometimes 8 of 3.
  if (/\d\s*(?:kgs?|lbs?|pounds)\s*(?:x|×|\*)\s*\d/i.test(s)) return null;
  const counted = SETS.exec(s);
  const sets = counted ?? OPEN.exec(s);
  if (!sets || isFar(s, sets)) return null;
  let name = s.slice(0, sets.index);
  let after = s.slice(sets.index + sets[0].length);
  const run = counted && !sets[3] && !sets[4] ? EACH.exec(after)?.[0] : undefined;
  const each = run ? [sets[2]!, ...run.match(/\d+/g)!].map(Number) : [];
  const own = each.length === Number(sets[1]) ? each : [];
  if (own.length) after = after.slice(run!.length);
  s = name + after;
  const kg = KG.exec(s);
  // A weight nobody lifts, or one written in a way that is not read: better said than left out without a word.
  if (!kg && /\d\s*(?:kgs?|lbs?|pounds)\b/i.test(s)) return null;
  if (kg) [name, after] = [name.replace(kg[0], ' '), after.replace(kg[0], ' ')];
  // "3x8 bench press, slow": the name comes after the numbers.
  if (!/\p{L}/u.test(name)) {
    const [all, from] = /^[\s:–—-]*(?:reps?\b\s*)?(?:of\s+)?([^,;(@]*)/i.exec(after)!;
    [name, after] = [from!, after.slice(all.length)];
  }
  // "Lat pulldown (wide grip)": what stands in brackets is a remark.
  const aside = /\(([^)]*)\)/.exec(name)?.[1] ?? '';
  name = name
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[\s:,;@|–—-]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  // "each side, at 2 in reserve": what only repeats the numbers says nothing, everything else stays as it was written.
  const tells = after.replace(FILLER, ' ').replace(/[()]/g, ' ');
  const words = /\p{L}{3}|\d\s*%/u.test(tells)
    ? after
        .replace(/[()]/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[\s,.;:@/|–—-]*(?:reps?\b|repetitions\b)?[\s,.;:@/|–—-]*|[\s,;:@/|–—-]+$/g, '')
    : '';
  const by = sets[4]?.toLowerCase().startsWith('m') ? 60 : 1;
  const n: [number, number] | null = own.length
    ? [Math.min(...own), Math.max(...own)]
    : counted && [Number(sets[2]) * by, Number(sets[3] ?? sets[2]) * by];
  const target: Target = n ? { n } : {};
  if (kg) {
    const one = (v: string) => (/^k/i.test(kg[3]!) ? number(v) : Math.round(number(v) / 2.2046 / 0.5) * 0.5);
    target.kg = [one(kg[1]!), one(kg[2] ?? kg[1]!)];
    if (target.kg[0] > target.kg[1] || target.kg[1] > MOST.kg) return null;
  }
  const count = Number(sets[1]);
  if (!name || count < 1 || count > MOST.sets || (n && (n[0] < 1 || n[0] > n[1] || n[1] > MOST.reps))) return null;
  const ss = (turn?.[1] ?? last?.[1])?.toLowerCase();
  return {
    name,
    planned: { sets: count, target, ...(ss ? { ss } : {}) },
    words: cut([aside, several, own.join(', '), counted ? '' : sets[2], words].filter(Boolean).join(', '), MOST.words),
  };
}
export const decoded = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
/** An exercise without its sets is missed, every other line over some exercises is a heading. */
const names = (s: string) => {
  const m = meant(s);
  return 'ex' in m || m.options.length > 0;
};
/** One workout, null when no line of it names sets. Without a name the last line over its exercises is one. */
export function workout(
  lines: string[],
  link: boolean,
  name?: string,
  most = 30,
  near: Searches = { left: MOST.searches },
): Received | null {
  let title = name ?? '';
  let tips = false;
  const items: Planned[] = [];
  const unclear: Unclear[] = [];
  const lost: string[] = [];
  const said: Record<string, string> = {};
  const usual: string[] = [];
  const groups = new Map<string, string>();
  for (const s of lines) {
    const r = read(s);
    if (!r) {
      const plain = s.replace(BULLET, '');
      const first = !items.length && !unclear.length;
      const looks = LOOKS.test(plain) && !(first && PROGRAMME.test(plain));
      // Asking whether it is an exercise takes time, so only where the answer counts.
      const missed = !link && lost.length < 10 && plain.length <= 40 && names(plain);
      if (!link && !looks && first && !(missed && name != null)) {
        if (name == null && !BULLET.test(s) && plain.length <= MOST.name) title = plain;
        continue;
      }
      if (!BULLET.test(s)) tips = !link && !looks && TIPS.test(plain);
      if (tips || lost.length >= 10) continue;
      if (looks || link || BULLET.test(s) || missed) lost.push(cut(plain, MOST.name));
      continue;
    }
    if (!link && SENTENCE.test(r.name) && !('ex' in meant(r.name))) {
      if (lost.length < 10) lost.push(cut(s.replace(BULLET, ''), MOST.name));
      continue;
    }
    if (items.length + unclear.length >= most) {
      lost.push(cut(r.name, MOST.name));
      continue;
    }
    const { ss, ...rest } = r.planned;
    if (ss && !groups.has(ss)) groups.set(ss, newId());
    const planned = { ...rest, ...(ss ? { ss: groups.get(ss)! } : {}) };
    const m = meant(r.name, near);
    if ('ex' in m) {
      items.push(fitting(m.ex, planned));
      if (m.usual) usual.push(m.ex);
      if (r.words) said[baseId(m.ex)] = both(said[baseId(m.ex)], r.words);
    } else {
      unclear.push({ at: items.length, name: cut(r.name, MOST.name), options: m.options, planned, words: r.words });
    }
  }
  if (!items.length && !unclear.length) return null;
  if (!unclear.length) tidy(items);
  return {
    name: cut(title.replace(/[:\s]+$/, ''), MOST.name),
    items,
    ...(Object.keys(said).length ? { said } : {}),
    own: [],
    unknown: 0,
    usual,
    more: 0,
    written: true,
    unclear,
    lost: lost.filter(Boolean),
  };
}
/** Without a weight where the exercise has none to choose. */
function fitting(ex: string, p: Omit<Planned, 'ex'>): Planned {
  const e = exercise(ex);
  const { target, ...rest } = p;
  const n = target?.n;
  const kg = e.load === 'band' || e.aided ? undefined : target?.kg;
  return {
    ex,
    ...rest,
    ...(n || kg ? { target: { ...(kg ? { kg } : {}), ...(n ? { n } : {}) } } : {}),
    ...(kg ? { exact: true } : {}),
  };
}
/** The person said which exercise it is, or that it stays out. */
export function settle(r: Received, k: number, ex: string | null): Received {
  const u = r.unclear![k]!;
  const others = r.unclear!.filter((_, j) => j !== k);
  if (!ex) {
    const items = structuredClone(r.items);
    if (!others.length) tidy(items);
    return { ...r, items, unclear: others };
  }
  const items = structuredClone(r.items);
  items.splice(u.at, 0, fitting(ex, u.planned));
  if (!others.length) tidy(items);
  return {
    ...r,
    items,
    ...(u.words ? { said: { ...r.said, [baseId(ex)]: both(r.said?.[baseId(ex)], u.words) } } : {}),
    // Those written after it stand one further down now.
    unclear: r.unclear!.flatMap((o, j) => (j === k ? [] : [{ ...o, at: o.at + (j > k ? 1 : 0) }])),
  };
}
