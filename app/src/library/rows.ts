// Rows of a table in a pasted plan as plain lines: | Bench press | 3 | 8-10 | 60 kg | is "Bench press 3x8-10, 60 kg".
// The heads of the columns say what a number is. Without them only the usual order counts: name, sets, reps, the rest.

const BOTH = /(?:sets?|séri[eí]|serie).*(?:x|×|\*|\/|&|\+|\band\b|\ba\b).*(?:reps?|opak)/iu;
const SETS = /^(?:working |počet |počet)?(?:sets?|séri[eí]|serie|sérií)(?![\p{L}])/iu;
const REPS = /^(?:reps?|repetitions|opakov|reps?\s*\/|time|duration|čas)/iu;
const KG = /^(?:(?:working |target |start(?:ing)? )?(?:weight|load)|kgs?|lbs?|váh|záťaž|zátěž|závaží)/iu;
const WEEK = /^(?:week|týden|týždeň)$/iu;
const DAY = /^(?:day|weekday|den|deň)$/iu;
const NAME = /^(?:exercises?|movements?|lifts?|name|cvik|cviky|cvičení|cvičenie)(?![\p{L}])/iu;
const NOTE = /^(?:notes?|cues?|comments?|tips?|details?|how|poznámk)/iu;
/** Numbers of the rows, and what the app knows better. */
const NEEDLESS =
  /^(?:#|no\.?|nr\.?|order|č\.|(?:target |primary |main )?muscles?.*|target|focus|equipment|type|sval.*|vybavení|vybavenie)?$/iu;
const nothing = (v: string) => /^[-–—\s]*$/.test(v) || /^n\/?a$/i.test(v);

/** What is said about one exercise, each part with its label, as a line that can be read. */
export function said(name: string, parts: [label: string, value: string][]): string {
  let sets = '';
  let reps = '';
  const more: string[] = [];
  for (const [label, v] of parts) {
    if (nothing(v)) continue;
    if (BOTH.test(label)) sets = v;
    else if (SETS.test(label) && !sets) sets = v;
    else if (REPS.test(label) && !reps) reps = v;
    else if (KG.test(label) && /^\d+(?:[.,]\d+)?(?:\s*[-–—]\s*\d+(?:[.,]\d+)?)?$/.test(v)) {
      const unit = /\b(kg|lb)s?\b/i.exec(label)?.[1];
      // A number without its unit is never taken for kilograms.
      more.push(unit ? `${v} ${unit}` : `${label.toLowerCase()} ${v}`);
    } else if (KG.test(label) || NOTE.test(label)) more.push(v);
    else if (!NEEDLESS.test(label)) more.push(`${label.toLowerCase()} ${v}`);
  }
  const counted = reps ? (sets ? `${sets.replace(/\s*(?:sets?|sérií|série|serie)\s*$/iu, '')}x${reps}` : `${reps} reps`) : sets;
  return [[name, /^\d+$/.test(counted) ? `${counted} sets` : counted].filter(Boolean).join(' '), ...more].join(', ');
}
const cellsOf = (s: string) => {
  if (!/^\s*\|/.test(s)) return s.split('\t').map(c => c.trim());
  return s
    .replace(/\|\s*$/, '')
    .split('|')
    .slice(1)
    .map(c => c.replace(/\*\*|__|`/g, '').trim());
};
const COUNTED = /\d\s*(?:x|×|sets?\b)/i;
const BREAK = /\s*<br\s*\/?>\s*/i;
/** Days or weeks beside each other, as their lines one after the other. The first column can hold the exercises: | Bench press | 3x8 | 3x6 |. */
function besides(heads: string[], rows: string[][], isDay: (s: string) => boolean): string[] {
  const at = heads.findIndex(c => NAME.test(c));
  return heads.flatMap((head, k) =>
    isDay(head) ? [head, ...rows.flatMap(r => (r[k] ? r[k].split(BREAK).map(c => `${(at >= 0 && r[at]) || ''} ${c}`) : []))] : [],
  );
}
/** All lines, those of tables as plain ones. A column for the day gives a line of its own where the day changes. isDay: whether a text is the name of a day or a week. */
export function untabled(all: string[], isDay: (s: string) => boolean): string[] {
  let heads: string[] | null = null;
  let day = '';
  let week = '';
  const lines: string[] = [];
  for (let k = 0; k < all.length; k++) {
    const s = all[k]!;
    const cells = cellsOf(s);
    if (cells.length < 2) {
      lines.push(...s.split(BREAK));
      continue;
    }
    const rows: string[][] = [];
    if (cells.length <= 20 && !cells.some(c => COUNTED.test(c)) && cells.filter(isDay).length > 1)
      for (let j = k + 1; j < all.length && cellsOf(all[j]!).length > 1; j++) rows.push(cellsOf(all[j]!));
    if (rows.some(r => r.some(c => COUNTED.test(c)))) {
      lines.push(...besides(cells, rows, isDay));
      k += rows.length;
    } else lines.push(s);
  }
  return lines.flatMap(s => {
    const cells = cellsOf(s);
    if (!/^\s*\|/.test(s) && cells.length < 2) {
      if (s.trim()) heads = null;
      return s;
    }
    if (/^[-:=\s|]+$/.test(s)) return [];
    if (cells.some(c => BOTH.test(c) || SETS.test(c) || REPS.test(c)) && !cells.some(c => /^\d/.test(c))) {
      heads = cells;
      day = '';
      week = '';
      return [];
    }
    if (!heads && isDay(cells[0]!)) {
      // | Monday | Push | Bench press 3x8<br>Dip 3x10 |
      const from = cells.findIndex((c, k) => k > 0 && COUNTED.test(c));
      if (from > 0) return [cells.slice(0, from).filter(Boolean).join(' – '), ...cells.slice(from).flatMap(c => c.split(BREAK))];
    }
    if (!heads) {
      const [name = '', sets = '', reps = '', ...rest] = cells;
      return /^\d{1,2}$/.test(sets) && /^\d/.test(reps)
        ? `${name} ${sets}x${reps} ${rest.filter(Boolean).join(', ')}`
        : cells.filter(Boolean).join(' ');
    }
    const h = heads;
    const full = cells.filter(Boolean);
    // A row with one cell is a heading inside the table.
    if (full.length < 2) return full;
    const at = h.findIndex(c => NAME.test(c));
    const name = at < 0 ? h.findIndex(c => ![WEEK, DAY, SETS, REPS, KG, NEEDLESS].some(k => k.test(c))) : at;
    const on = cells[h.findIndex(c => DAY.test(c))] ?? '';
    const of = cells[h.findIndex(c => WEEK.test(c))] ?? '';
    const turns = of && of !== week;
    if (turns) [week, day] = [of, ''];
    const begins = on && on !== day;
    if (begins) day = on;
    const line = said(
      cells[Math.max(name, 0)] ?? '',
      h.flatMap((c, k): [string, string][] => (k === name || DAY.test(c) || WEEK.test(c) ? [] : [[c, cells[k] ?? '']])),
    );
    return [
      ...(turns ? [/^\d+$/.test(of) ? `Week ${of}` : of] : []),
      ...(begins ? [/^\d+$/.test(on) ? `Day ${on}` : on] : []),
      line,
    ];
  });
}
