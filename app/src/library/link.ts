// A template inside a link: https://<server>/t#1<text><check>. Nothing behind the # is ever sent to a server.
// The text is one line for the name, then a line for each exercise: exercise with version | sets | superset | reps | kg | instruction.
// Exercises the sender made follow after an empty line, see ownLine(). An app that does not know them leaves them out.
// Format 1 stays readable for good: people keep links for years.
import { exercise } from '../exercises/exercises';
import { isOwn, LOADS, MOST_OWN, newOwnId, type OwnExercise, realMuscle } from '../exercises/own';
import { baseId, choiceOf, choices, joinedId, versionId } from '../exercises/versions';
import { PARTS } from '../gym/gym';
import { bytesOf, letters } from '../shared/secret';
import { hereHost } from '../sync/address';
import { newId, tidy } from '../workout/plan';
import type { Planned, Target, Template } from '../workout/types';

const FORMAT = '1';
/** Characters of a whole link. Longer ones get lost in some chats. */
export const LONGEST = 2000;
/** A QR code with more is hard to scan from a phone: 85 squares a side. */
export const QR_LONGEST = 640;
export const READ = 8000;
/** days, all: workouts in one link or text, and their exercises together. searches: how often the whole list is gone through for names close to unclear ones, up to nine times for each. */
export const MOST = {
  exercises: 30,
  sets: 20,
  name: 80,
  words: 500,
  reps: 3600,
  kg: 1000,
  text: READ,
  days: 14,
  all: 120,
  searches: 60,
} as const;
/** An exercise that got another id keeps its old one here, old: new. */
const RENAMED: Record<string, string> = {};

/** What goes along besides name, exercises, sets and reps. Both are the sender's choice, each time. */
export interface Along {
  kg?: boolean;
  words?: boolean;
}
export type Sendable = Pick<Template, 'name' | 'items' | 'said'>;
export interface Received {
  name: string;
  items: Planned[];
  /** The sender's instructions, by exercise. Never `coach`: that field is read by the coach's and the AI's tools. */
  said?: Record<string, string>;
  /** Exercises the sender made. They are among the items already. */
  own: OwnExercise[];
  /** Exercises this version of the app does not know. They are left out. */
  unknown: number;
  /** Exercises whose version it does not know. They come as the usual version. */
  usual: string[];
  /** More templates in the same link, which this version does not open. */
  more: number;
  /** Written in words, by a person or their AI, see plain.ts. */
  written?: true;
  /** What it says there without being clear. The person chooses. */
  unclear?: Unclear[];
  /** Lines of it that name no sets. */
  lost?: string[];
}
export interface Unclear {
  /** How many of the exercises stand before it. */
  at: number;
  name: string;
  /** The closest ones, none if nothing is like it. */
  options: string[];
  planned: Omit<Planned, 'ex'>;
  words: string;
}
/** none: no template in there at all. */
export type Refused = 'none' | 'broken' | 'newer' | 'wrong';

/** The same characters the server takes out of texts, see shared/text.rs. */
const ODD =
  /\u034f|[\ufe00-\ufe0d]|[\u180b-\u180f]|[\p{Cc}\u00ad\u061c\u115f\u1160\u17b4\u17b5\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff9-\ufffb\u{1d173}-\u{1d17a}\u{e0000}-\u{e0fff}]/gu;
/** Somebody's words on one line, without characters nobody sees. */
export const line = (s: string) =>
  s
    .replace(/[|\s]+/g, ' ')
    .replace(ODD, '')
    .replace(/ +/g, ' ')
    .trim();
export const cut = (s: string, most: number) => [...line(s)].slice(0, most).join('').trim();
/** What somebody else wrote beside this exercise in the template: the coach, or whoever sent it. */
export const wordsFor = (o: Pick<Template, 'said'>, p: Planned) => p.coach ?? o.said?.[baseId(p.ex)] ?? '';

const range = (r: [number, number] | undefined, least: number, step: number) => {
  if (!r || r.some(n => !Number.isFinite(n) || n < least)) return '';
  const [a, b] = r.map(n => String(Math.round(n * step) / step));
  return a === b ? a! : `${a}-${b}`;
};
/** Starts the exercises the sender made. The name of a template never has this sign, so nothing older can look like it. */
const OWN = '|own';
const FLAGS = { t: 'timed', s: 'sides', l: 'lifts' } as const;
/** Own exercises in the order they turn up. In a link they are called own-a, own-b and so on: the real id is nobody else's business. */
const ownIn = (o: Pick<Template, 'items'>) => [
  ...new Map(o.items.flatMap(p => exercise(p.ex).own ?? []).map(own => [own.id, own])).values(),
];
const short = (k: number) => `own-${k < 26 ? '' : 'a'}${String.fromCharCode(97 + (k % 26))}`;
/** id|name|load|flags|needs|muscles|similar one|other equipment|how it is done. Needs: groups with a comma, alternatives with a slash. Muscles: in hundredths. */
export function ownLine(o: OwnExercise, id: string, along: Along): string {
  const fields = [
    id,
    cut(o.name, MOST_OWN.name),
    o.load,
    Object.entries(FLAGS)
      .filter(([, k]) => o[k])
      .map(([f]) => f)
      .join(''),
    o.needs.map(g => g.join('/')).join(),
    Object.entries(o.muscles)
      .map(([m, v]) => m + Math.max(1, Math.round(v * 100)))
      .join(),
    o.like ?? '',
    cut(o.other?.name ?? '', MOST_OWN.other),
    along.words ? cut(o.note ?? '', MOST_OWN.note) : '',
  ];
  while (!fields.at(-1)) fields.pop();
  return fields.join('|');
}
const PARTS_KNOWN = new Set(PARTS.map(p => p.id));
/** Null when it is not an exercise. Muscles and equipment this app does not know are left out. */
export function readOwnLine(row: string): [string, OwnExercise] | null {
  const [id = '', name = '', load = '', flags = '', needs = '', muscles = '', like = '', other = '', note = '', ...rest] =
    row.split('|');
  const words = line(name);
  const how = line(note);
  const kit = line(other);
  if (rest.length || !/^own-[a-z]{1,2}$/.test(id) || !words || [...words].length > MOST_OWN.name) return null;
  if (!LOADS.includes(load as OwnExercise['load']) || !/^t?s?l?$/.test(flags) || [...how].length > MOST_OWN.note) return null;
  if ([...kit].length > MOST_OWN.other) return null;
  const groups = needs ? needs.split(',').map(g => g.split('/')) : [];
  if (groups.length > MOST_OWN.groups || groups.some(g => g.length > MOST_OWN.parts || g.some(p => !/^[a-z0-9-]{1,40}$/.test(p))))
    return null;
  const values = muscles ? muscles.split(',').map(m => /^([a-z_]{1,40})(\d{1,3})$/.exec(m)) : [];
  if (values.length > MOST_OWN.muscles || values.some(m => !m || Number(m[2]) < 1 || Number(m[2]) > 100)) return null;
  const similar = like && known(like);
  const o: OwnExercise = {
    id: newOwnId(),
    name: words,
    load: load as OwnExercise['load'],
    needs: groups.map(g => g.filter(p => PARTS_KNOWN.has(p))).filter(g => g.length),
    muscles: Object.fromEntries(values.filter(m => realMuscle(m![1]!)).map(m => [m![1]!, Number(m![2]) / 100])),
    ...(similar && !isOwn(similar.ex) ? { like: baseId(similar.ex) } : {}),
    // Where it stands is for the one who adds it to say.
    ...(kit ? { other: { name: kit, gyms: [] } } : {}),
    ...(how ? { note: how } : {}),
    from: 'link',
  };
  for (const [f, k] of Object.entries(FLAGS)) if (flags.includes(f)) o[k as 'timed'] = true;
  return [id, o];
}
/** Whether two of them are the same exercise, whoever has them. */
export const sameOwn = (a: OwnExercise, b: OwnExercise) => ownLine(a, '', { words: true }) === ownLine(b, '', { words: true });
/** Written field by field, so that whatever a template learns later stays out until somebody decides otherwise. */
function linesOf(o: Sendable, along: Along): string[] {
  const letters = new Map<string, string>();
  const own = ownIn(o);
  return [
    cut(o.name, MOST.name),
    ...o.items.map(p => {
      if (p.ss && !letters.has(p.ss)) letters.set(p.ss, String.fromCharCode(97 + letters.size));
      const fields = [
        exercise(p.ex).own ? short(own.findIndex(q => q.id === p.ex)) : joinedId(p.ex),
        String(p.sets),
        p.ss ? letters.get(p.ss)! : '',
        range(p.target?.n, 1, 1),
        // A band's "weight" is only the place of its colour in a list.
        along.kg && exercise(p.ex).load !== 'band' ? range(p.target?.kg, 0, 100) : '',
        along.words ? cut(wordsFor(o, p), MOST.words) : '',
      ];
      while (!fields.at(-1)) fields.pop();
      return fields.join('|');
    }),
    ...(own.length ? ['', OWN, ...own.map((q, k) => ownLine(q, short(k), along))] : []),
  ];
}
/** 24 bits of FNV-1a. It finds accidents, such as a link cut short. It proves nothing about who made it. */
function check(bytes: Uint8Array): Uint8Array {
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  h = (h >>> 24) ^ (h & 0xffffff);
  return Uint8Array.of(h >>> 16, h >>> 8, h);
}
/** A text as the part of a link behind the #. The format stands in front. */
export function wrap(format: string, text: string): string {
  const bytes = new TextEncoder().encode(text);
  return format + letters(bytes) + letters(check(bytes));
}
/** The text again, or null when something of it is missing. */
export function unwrap(format: string, code: string): string | null {
  const body = code.slice(format.length, -4);
  try {
    const bytes = bytesOf(body);
    if (!bytes.length || letters(bytes) !== body || letters(check(bytes)) !== code.slice(-4)) return null;
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}
/** The address that opens a code in any Svalo, or null when it is too long for some chats. */
export const address = (code: string) => {
  const link = `${hereHost()}/t#${code}`;
  return link.length > LONGEST ? null : link;
};
const written = (o: Sendable, along: Along) => wrap(FORMAT, linesOf(o, along).join('\n'));
/** The link, or null when the template does not fit into one. */
export function templateLink(o: Sendable, along: Along = {}): string | null {
  const { items } = o;
  if (!line(o.name) || !items.length || items.length > MOST.exercises) return null;
  if (items.some(p => p.sets < 1 || p.sets > MOST.sets || exercise(p.ex).unknown)) return null;
  const code = written(o, along);
  // Read back at once: what a friend's app would refuse is never sent.
  return typeof readTemplate(code) === 'string' ? null : address(code);
}
/** Opens the same template in the installed app, whatever server it belongs to. */
export const appLink = (link: string) => `svalo:t${link.slice(link.indexOf('#'))}`;

/** The part behind the # of a template's address, in a text somebody pasted or in the address the app was opened with. */
export function codeOf(text: string): string {
  return /(?:\/t|\bsvalo:(?:\/\/)?t)\/?#([\w-]+)/.exec(text)?.[1] ?? '';
}
export function numbers(s: string, least: number, most: number, whole: boolean): [number, number] | null {
  const n = whole ? '\\d{1,4}' : '\\d{1,4}(?:\\.\\d{1,2})?';
  const m = new RegExp(`^(${n})(?:-(${n}))?$`).exec(s);
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])];
  return a >= least && b <= most && a <= b ? [a, b] : null;
}
/** An exercise with its version. */
export const ID = /^[a-z0-9-]{1,80}(~[a-z]{1,20}:[a-z0-9 ]{1,60}){0,12}$/;
/** The exercise this app knows for an id, and whether its version is known as well. */
export function known(id: string): { ex: string; usual: boolean } | null {
  const was = baseId(id);
  const e = exerciseOrNull(Object.hasOwn(RENAMED, was) ? RENAMED[was]! : was);
  if (!e) return null;
  const parts = id.split('~').slice(1);
  if (!parts.length) return { ex: e.id, usual: false };
  const groups = choices(e);
  const right = parts.every(p => {
    const [g, v, ...rest] = p.split(':');
    return !rest.length && !!v && groups.some(o => o.id === g && o.values.includes(v));
  });
  return right ? { ex: versionId(e, choiceOf(id)), usual: false } : { ex: e.id, usual: true };
}
const exerciseOrNull = (id: string) => {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) return null;
  const e = exercise(id);
  return e.unknown ? null : e;
};
/** Reads what a stranger may have written. One wrong value refuses all of it, and nothing here is kept. */
export function readTemplate(code: string): Received | Refused {
  if (!code || !/^\d/.test(code)) return 'none';
  if (code[0] !== FORMAT) return 'newer';
  if (code.length > READ) return 'wrong';
  const text = unwrap(FORMAT, code);
  if (text == null) return 'broken';
  const [first, ...rest] = text.split(/\n\n+/);
  const theirs = rest.find(b => b.startsWith(`${OWN}\n`));
  const own = theirs ? theirs.split('\n').slice(1).map(readOwnLine) : [];
  if (own.length > MOST.exercises || own.includes(null)) return 'wrong';
  return understood(first!.split('\n'), new Map(own as [string, OwnExercise][]), rest.length - (theirs ? 1 : 0));
}
function understood([title = '', ...rows]: string[], own: Map<string, OwnExercise>, more: number): Received | Refused {
  const name = line(title);
  if (!name || title.includes('|') || [...name].length > MOST.name) return 'wrong';
  if (!rows.length || rows.length > MOST.exercises) return 'wrong';
  const items: Planned[] = [];
  const usual: string[] = [];
  const said = new Map<string, string>();
  const groups = new Map<string, string>();
  let unknown = 0;
  for (const row of rows) {
    const [id = '', sets = '', ss = '', reps = '', kg = '', words = '', ...rest] = row.split('|');
    const target: Target = {};
    const count = numbers(sets, 1, MOST.sets, true);
    if (rest.length || !count || count[0] !== count[1] || sets.includes('-') || !/^[a-z]?$/.test(ss)) return 'wrong';
    if (!ID.test(id)) return 'wrong';
    if (reps) {
      const n = numbers(reps, 1, MOST.reps, true);
      if (!n) return 'wrong';
      target.n = n;
    }
    if (kg) {
      const n = numbers(kg, 0, MOST.kg, false);
      if (!n) return 'wrong';
      target.kg = n;
    }
    const text = line(words);
    if ([...text].length > MOST.words) return 'wrong';
    const made = own.get(id);
    const e = made ? { ex: made.id, usual: false } : isOwn(id) ? null : known(id);
    if (!e) {
      unknown++;
      continue;
    }
    if (e.usual) usual.push(e.ex);
    if (ss && !groups.has(ss)) groups.set(ss, newId());
    items.push({
      ex: e.ex,
      sets: count[0],
      ...(ss ? { ss: groups.get(ss)! } : {}),
      ...(target.n || target.kg ? { target } : {}),
    });
    if (text) {
      const key = baseId(e.ex);
      const had = said.get(key);
      said.set(key, had && had !== text ? `${had} ${text}` : text);
    }
  }
  // A definition nobody uses is not kept either.
  const used = [...own.values()].filter(o => items.some(p => p.ex === o.id));
  tidy(items);
  return { name, items, own: used, ...(said.size ? { said: Object.fromEntries(said) } : {}), unknown, usual, more };
}
/** Whether two templates would make the same link. */
export const sameTemplate = (a: Sendable, b: Sendable) =>
  written(a, { kg: true, words: true }) === written(b, { kg: true, words: true });
