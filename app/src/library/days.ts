// A text or a link with workouts in words, parted into its days. What one line says is read in plain.ts.
import { MOST, type Received } from './link';
import { BULLET, bare, decoded, meant, read, workout } from './plain';
import { said, untabled } from './rows';

/** The readable part of a link: the first piece is the name. A chat app may write ; its own way. */
const LINK = /(?:\/t|\bsvalo:(?:\/\/)?t)\/?#([^\s#]*(?:;|%3B)[^\s#]*)/gi;
/** In a link ;; begins the next workout: Push;Dip_3x8;;Pull;Row_3x8. Written as [link](link) in Markdown it stands there twice. */
const piecesOf = (link: string) =>
  decoded(link.replace(/\]\(https?:.*$/i, ''))
    .replace(/_/g, ' ')
    .split(';');

/** What stands behind the # of a link that can be read, when the text holds one and only one. */
export function linkIn(text: string): string | null {
  const all = new Set([...text.matchAll(LINK)].map(m => m[1]!.replace(/\]\(https?:.*$/i, '')));
  return all.size === 1 ? [...all][0]! : null;
}
/** What can only be the name of a day. "Push" can also begin an exercise, so more words may follow it only after a sign. */
const END = '(?=\\s*(?:$|[:(–—])|\\s+-)';
const DATED = new RegExp(
  `^(?:${[
    '(?:mon|tues|wednes|thurs|fri|satur|sun)day',
    `(?:mon|tues?|wed|thu(?:rs)?|fri|sat|sun)${END}`,
    'pondělí|úterý|středa|čtvrtek|pátek|sobota|neděle|pondelok|utorok|streda|štvrtok|piatok|nedeľa',
    '(?:day|workout|session|den|deň|trénink|tréning)\\s*(?:\\d{1,2}|[a-g]|one|two|three|four|five|six|seven)',
    '\\d{1,2}\\.\\s*(?:den|deň|trénink|tréning)',
  ].join('|')})(?![\\p{L}\\d])`,
  'iu',
);
const SPLIT = new RegExp(
  `^(?:(?:push|pull|legs?|upper|lower|full)(?:[\\s-]*body)?(?:\\s*(?:day|workout))?(?:\\s*[a-g1-7])?|(?!next|every|each|same|another|one)[\\p{L}&+/, ]{2,40}\\sday)${END}`,
  'iu',
);
const WEEK = /^(?:week|týden|týždeň)\s*\d{1,2}(?![\p{L}\d])/iu;
const REST = /\b(?:rest|off|recovery)\b|odpočin|oddych|voln|voľn|pauza/iu;
/** What one exercise can have on lines of its own: Sets: 4. */
const LABEL =
  /^(sets?|reps?|repetitions|time|weight|load|rest|tempo|rpe|rir|notes?|séri[eí]|serie|opakov\p{L}*|váha|pauza|odpočinek|oddych)\s*:\s*(.+)$/iu;

const unmarked = (s: string) =>
  s
    .replace(BULLET, '')
    .replace(/^(?:\d\ufe0f?\u20e3|[^\p{L}\p{N}])+/u, '')
    .replace(/^(?:optional|bonus)\)?\s*[:–—-]?\s+(?=\S)/i, '');
const named = (s: string) => s.replace(/[\s:–—-]+$/, '');
/** The day that a line begins, and the exercise when it stands on the same line: "Monday: Bench press 3x8". */
function dayIn(s: string): { name: string; rest?: string } | null {
  if (s.length > 200) return null;
  const plain = unmarked(s);
  const dated = DATED.exec(s) ?? DATED.exec(plain);
  const m = dated ?? SPLIT.exec(plain);
  if (!m) return null;
  if (read(s)) {
    const rest = /^\s*[:–—-]\s*(.+)$/.exec(m.input.slice(m[0].length))?.[1];
    const r = rest && read(rest);
    if (r && 'ex' in meant(r.name, false)) return { name: m[0], rest };
    if (!dated) return null;
  }
  return plain.length <= MOST.name && !/[.!?]$/.test(plain) ? { name: named(m.input) } : null;
}
/** "Bench press 3x8, Dip 3x10": a hint that is an exercise with sets is the next exercise. */
function parted(s: string): string[] {
  const out: string[] = [];
  for (const piece of s.split(/(?<=[,;])\s+/)) {
    const r = out.length ? read(piece) : null;
    const m = r && meant(r.name, false);
    if (!out.length || (m && ('ex' in m || m.options.length))) out.push(piece);
    else out[out.length - 1] += ` ${piece}`;
  }
  return out.map((o, k) => (k < out.length - 1 ? o.replace(/[,;]$/, '') : o));
}
/** An exercise on one line and its sets on the next ones, as one line for each. */
function gathered(lines: string[]): string[] {
  const out: string[] = [];
  const sets = (s: string | undefined) => {
    const plain = s?.replace(BULLET, '') ?? '';
    return /^\d{1,2}(?:\s*[-–]\s*\d{1,2})?\s*(?:x|×|\*|sets?\b)/i.test(plain) && !read(plain) ? plain : '';
  };
  const label = (s: string | undefined) => LABEL.exec(s?.replace(BULLET, '') ?? '');
  for (let k = 0; k < lines.length; k++) {
    const s = lines[k]!;
    const next = lines[k + 1];
    const first = label(next);
    if ((!first && !sets(next)) || s.length > MOST.name || label(s) || sets(s) || read(s) || dayIn(s) || /[.!?]$/.test(s)) {
      out.push(s);
      continue;
    }
    const name = named(s);
    if (first) {
      const parts: [string, string][] = [];
      for (let m = label(lines[k + 1]); m; m = label(lines[++k + 1])) parts.push([m[1]!, m[2]!]);
      out.push(said(name, parts));
    } else for (let more = sets(lines[k + 1]); more; more = sets(lines[++k + 1])) out.push(`${name} ${more}`);
  }
  return out;
}
interface Part {
  name?: string;
  lines: string[];
  week?: string;
}
function inLink(link: string): Part[] {
  const parts: Part[] = [];
  let begins = true;
  for (const piece of piecesOf(link)) {
    const s = bare(piece);
    if (!s) {
      begins = true;
      continue;
    }
    // Without ;; a piece that plainly is a day begins one too.
    // An exercise right after ;; has no name before it, so it belongs to the workout that is open.
    const day = parts.length && !read(s) ? dayIn(s) : null;
    if (!parts.length || day || (begins && !read(s))) parts.push({ name: day?.name ?? s, lines: [] });
    else parts.at(-1)!.lines.push(s);
    begins = false;
  }
  return parts;
}
/** "# Upper body" over "## Chest" is the name of it all. */
function title(raw: string[]): string | undefined {
  const heads: [number, string][] = [];
  for (const s of raw) {
    if (read(bare(s))) break;
    const m = /^\s*(#{1,6})\s+(.+)/.exec(s);
    if (m) heads.push([m[1]!.length, bare(m[2]!)]);
  }
  const [top, ...rest] = heads;
  return top && rest.length && rest.every(([n]) => n > top[0]) && top[1].length <= MOST.name ? top[1] : undefined;
}
function inText(text: string): { parts: Part[]; none: string[] } {
  const raw = untabled(text.split(/\r?\n/), s => WEEK.test(s) || !!dayIn(bare(s)));
  const lines = gathered(raw.map(bare).filter(Boolean)).flatMap(parted);
  const weeks = new Set(lines.map(s => WEEK.exec(unmarked(s))?.[0].toLowerCase()).filter(Boolean)).size > 1;
  const parts: Part[] = [{ lines: [] }];
  let week = '';
  for (const s of lines) {
    const of = WEEK.exec(unmarked(s));
    if (of && !read(s)) {
      if (weeks) week = of[0];
      const day = dayIn(unmarked(s).slice(of[0].length));
      // Under "Week 1" the days follow, or the exercises at once. "Week 1, day 2" is both.
      if (day) parts.push({ name: day.name, lines: day.rest ? [day.rest] : [], ...(week ? { week } : {}) });
      else if (weeks) parts.push({ name: named(unmarked(s)), lines: [] });
      else parts.at(-1)!.lines.push(s);
      continue;
    }
    const day = dayIn(s);
    if (day) parts.push({ name: day.name, lines: day.rest ? [day.rest] : [], ...(week ? { week } : {}) });
    else parts.at(-1)!.lines.push(s);
  }
  const full = parts.filter(p => p.lines.some(o => read(o)));
  const told = full.flatMap(p => p.name?.toLowerCase() ?? []);
  // An overview, "Monday: Push", over the days themselves is no day without sets.
  const found = (name: string) =>
    name
      .toLowerCase()
      .split(/\s*[:–—]\s*|\s+-\s+/)
      .some(s => s.length > 2 && told.some(o => o.includes(s) || s.includes(o)));
  const none = parts.flatMap(p =>
    p.name && !full.includes(p) && !WEEK.test(p.name) && !REST.test(p.name) && !found(p.name) ? [p.name] : [],
  );
  if (full.length > 1) return { parts: full, none };
  const name = full[0]?.name ?? title(raw);
  return { parts: full.length ? [{ ...(name ? { name } : {}), lines: full[0]!.lines }] : [], none };
}
/** days: workouts in their order, one where nothing says that a second day begins. more: how many were over the limits. none: days without a single set in them. */
export function readDays(text: string): { days: Received[]; more: number; none: string[] } {
  if (text.length > MOST.text) return { days: [], more: 0, none: [] };
  const links = [...text.matchAll(LINK)].map(m => m[1]!);
  const { parts, none } = links.length ? { parts: links.flatMap(inLink), none: [] } : inText(text);
  const read: { r: Received; name: string; week: string }[] = [];
  const near = { left: MOST.near };
  const same = new Set<string>();
  let left: number = MOST.all;
  let more = 0;
  for (const { name, lines, week = '' } of parts) {
    // The same day of the next week, or a link that stands there twice, is one template.
    const key = JSON.stringify([name, lines]);
    if (same.has(key)) continue;
    same.add(key);
    const over = read.length >= MOST.days || left < 1;
    const r = workout(lines, links.length > 0, name, over ? 1 : Math.min(left, MOST.exercises), near);
    if (!r) continue;
    if (over) more++;
    else {
      left -= r.items.length + r.unclear!.length;
      read.push({ r, name: r.name, week });
    }
  }
  // The same name twice is told apart in the list of templates, by the week first.
  const count = (of: string[], s: string) => of.filter(o => o === s).length;
  const names = read.map(o => o.name);
  const long = read.map(o => (o.week && o.name && count(names, o.name) > 1 ? `${o.week}, ${o.name}` : o.name));
  return {
    days: read.map(({ r }, k) => {
      const name = long[k]!;
      const nth = count(long.slice(0, k + 1), name);
      const full = [...name].slice(0, MOST.name - 3).join('');
      return { ...r, name: name && count(long, name) > 1 ? `${full} ${nth}` : [...name].slice(0, MOST.name).join('') };
    }),
    more,
    none: none.slice(0, 10),
  };
}
