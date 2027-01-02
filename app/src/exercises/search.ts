// Finds exercises by what people type: other names, plurals, joined words, no accents, one wrong letter.
import { PARTS } from '../gym/gym';
import { languageNow } from '../i18n/i18n';
import {
  choiceName,
  englishMuscle,
  englishPart,
  inEvery,
  muscleName,
  namesOf,
  partName,
  plainText,
  regionName,
} from '../i18n/names';
import ALSO from './also.json';
import { exercise, offered, REGIONS } from './exercises';
import { baseId, choices, SAY } from './versions';

/** The best known first, from common gym use. Our own judgement; what the person uses still goes before it. */
const KNOWN = `bench-press back-squat deadlift pull-up push-up overhead-press lat-pulldown barbell-row dumbbell-bench-press
  incline-dumbbell-press incline-bench-press leg-press romanian-deadlift dumbbell-curl barbell-curl lateral-raise
  seated-cable-row triceps-pushdown rope-pushdown leg-extension lying-leg-curl seated-leg-curl barbell-hip-thrust hip-thrust dip chin-up
  split-squat calf-raise seated-calf-raise plank crunch hanging-leg-raise hammer-curl cable-fly machine-chest-press pec-deck
  seated-dumbbell-press one-arm-dumbbell-row dumbbell-row rowing-machine dumbbell-fly skullcrusher overhead-rope-extension goblet-squat forward-lunge
  reverse-lunge hack-squat rope-face-pull t-bar-row shrug dumbbell-shrug front-raise arnold-press preacher-curl
  concentration-curl incline-curl cable-curl ez-bar-curl sumo-deadlift trap-bar-deadlift good-morning kettlebell-swing burpee jump-rope
  glute-bridge step-up hip-abduction hip-adduction back-extension russian-twist ab-wheel side-plank bicycle-crunch sit-up
  machine-shoulder-press reverse-fly cable-lateral-raise dumbbell-romanian-deadlift smith-squat smith-bench-press
  bodyweight-squat box-squat upright-row single-leg-calf-raise bench-dip decline-bench-press neutral-grip-pull-up
  cable-kickback seated-overhead-dumbbell-extension one-arm-cable-row dumbbell-hip-thrust dumbbell-calf-raise decline-crunch diamond-push-up
  band-pull-apart`
  .trim()
  .split(/\s+/);
const place = new Map(KNOWN.map((id, k) => [id, k]));
/** Smaller is better known. A version stands right behind its exercise. */
export const fame = (id: string): number =>
  place.get(id) ?? (id.includes('~') ? fame(baseId(id)) + 0.5 : KNOWN.length + (exercise(id).rare ? 1 : 0));
/** 1 for the best known, 0 for one that is not on the list. */
export const renown = (id: string) => Math.max(0, 1 - fame(id) / KNOWN.length);

const SMALL = new Set(['a', 'an', 'and', 'the', 'with', 'on', 'of', 'in', 'na', 's', 'so', 'se', 'v', 've', 'pro', 'pre']);
/** Slovak and Czech say these in one word or in two. */
const TOGETHER: [RegExp, string][] = [
  [/\bv sed[ei]\b/g, 'vsede'],
  [/\bve? stoj[ei]\b/g, 'vstoje'],
  [/\bv (lahu|leze)\b/g, 'vleze'],
];
const split = (s: string) =>
  TOGETHER.reduce((o, [from, to]) => o.replace(from, to), plainText(s))
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
const SHORT: Record<string, string> = { db: 'dumbbell', dbs: 'dumbbell', bb: 'barbell', kb: 'kettlebell', bw: 'bodyweight' };
/** Without its ending: "dips" and "dip" are one word, "kladka" and "kladky" too, "press" stays. */
const stem = (w: string) =>
  SHORT[w] ??
  (w === 'ups' || (w.length > 3 && /[^s]s$/.test(w))
    ? w.slice(0, -1)
    : w.length > 6 && /[ei]e$/.test(w)
      ? w.slice(0, -2)
      : w.length > 4 && /[aeiy]$/.test(w)
        ? w.slice(0, -1)
        : w);
/** Words that say the same, by how they begin. Slovak ones lead to the Czech names, words for equipment to the English ones. */
const SAME: [RegExp, string][] = [
  [/^(single|1|jednou)$/, 'one'],
  [/^(fl[iy]e|flye?s|flies)$/, 'fly'],
  [/^presse$/, 'press'],
  [/^crunche$/, 'crunch'],
  [/^calve$/, 'calf'],
  [/^abdom/, 'abs'],
  [/^(jednoruck|jednorucek|dumbel|dumbell)/, 'dumbbell'],
  [/^(os[aouy]|osou|barbel)$/, 'barbell'],
  [/^(kladk|kladc|kladek|pulley)/, 'cable'],
  [/^(stroj|machin)/, 'machine'],
  [/^(multipres|smithov|smithuv)/, 'smith'],
  [/^(gum[aouy]?|gumou|expander)$/, 'band'],
  [/^(lan[aou]|lanem|lanom|provaz)/, 'rope'],
  [/^zhyb/, 'shyb'],
  [/^kluk/, 'klik'],
  [/^(brusak|skracovac)/, 'zkracovacky'],
  [/^(chrbat|chrbt)/, 'zada'],
  [/^hrudnik/, 'prsa'],
  [/^prsi/, 'prsa'],
  [/^bruch/, 'bricho'],
  [/^zadok|^zadek|^zadk/, 'hyzde'],
  [/^bicak/, 'biceps'],
  [/^tricak/, 'triceps'],
  [/^ramien/, 'ramen'],
  [/^pritahov/, 'pritahy'],
  [/^(dvihani|zdvihan)/, 'zvedani'],
  [/^lavick/, 'lavice'],
  [/^predlakti/, 'predlokti'],
];
const same = (w: string) => SAME.find(([like]) => like.test(w))?.[1] ?? w;

interface Entry {
  words: string[];
  /** Each name from each of its words on, without spaces and hyphens, so that "benchpress" and "pullup" are found. */
  joined: string[];
  /** Those that end one letter into the next word. That letter may as well be a mistake: "squatt" is not the start of "squat to curl". */
  cut: Set<string>;
  /** Each name with single spaces, also one before it. */
  names: string[];
  /** Muscles and body parts it mainly trains. They count less than the name. */
  trains: string[];
  /** What it is done with, and the ways it can be done: "wide grip", "underhand". They count least. */
  uses: string[];
}
const LEGS = ['quads', 'hamstrings', 'glutes', 'calves'];
const KIND: Record<string, string> = { Cables: 'cable', Machines: 'machine' };
const groupOf = new Map(PARTS.map(p => [p.id, p.group]));
const seen = new Map<string, Entry>();
function entry(id: string): Entry {
  const shown = namesOf(id);
  const key = `${id}|${languageNow()}|${shown.join('|')}`; // the names change with the languages
  let e = seen.get(key);
  if (!e) {
    const x = exercise(id);
    const names = [...shown, ...((ALSO as Record<string, string[]>)[id] ?? [])];
    if (/\brow\b/i.test(x.name)) names.push('veslování', 'rowing');
    // Each name once more in the words that all languages share.
    const lists = names.map(split).flatMap(n => {
      const other = n.map(same);
      return other.some((w, k) => w !== n[k]) ? [n, other] : [n];
    });
    const main = Object.keys(x.muscles).filter(m => x.muscles[m]! >= 0.7);
    const parts = REGIONS.filter(r => r.muscles.some(m => main.includes(m)));
    const trains = [
      // In English too, whatever the app speaks.
      ...main.flatMap(m => [muscleName(m), englishMuscle(m), ...inEvery('muscles', m)]),
      ...parts.flatMap(r => [regionName(r.id), r.name, ...inEvery('regions', r.id)]),
      ...(parts.some(r => LEGS.includes(r.id)) ? ['legs', 'nohy'] : []),
    ].flatMap(split);
    const kit = x.needs.flatMap(n => n.slice(0, 1));
    const uses = [
      ...kit.flatMap(p => [partName(p), englishPart(p), KIND[groupOf.get(p) ?? ''] ?? '']),
      ...(x.load === 'pair' || (x.load === 'single' && kit.includes('dumbbells')) ? ['dumbbells'] : []),
      ...(x.load === 'body' ? ['bodyweight'] : []),
      ...(id.includes('~') ? [] : choices(x).flatMap(g => g.values.filter(Boolean).flatMap(v => [SAY[v] ?? v, choiceName(v)]))),
    ].flatMap(split);
    e = {
      words: [...new Set(lists.flat())],
      cut: new Set(
        lists.flatMap(n => n.flatMap((_, k) => n.slice(k + 1).map((next, j) => n.slice(k, k + 1 + j).join('') + next[0]))),
      ),
      joined: lists.flatMap(n => n.map((_, k) => n.slice(k).join(''))),
      names: lists.map(n => ` ${n.join(' ')}`),
      trains: [...new Set([...trains, ...trains.map(same)])],
      uses: [...new Set([...uses, ...uses.map(same)])],
    };
    seen.set(key, e);
  }
  return e;
}
/** True when one letter added, left out, changed or swapped with its neighbour makes them the same. */
export function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let k = 0;
  while (k < a.length && a[k] === b[k]) k++;
  const [p, q] = [a.slice(k), b.slice(k)];
  return (
    p.slice(1) === q.slice(1) ||
    p.slice(1) === q ||
    p === q.slice(1) ||
    (p[0] === q[1] && p[1] === q[0] && p.slice(2) === q.slice(2))
  );
}
/** How much each kind of match is worth. */
const NAME = 2;
const TRAINS = 1.5;
const USES = 1.2;
/** A word in the name, a muscle it trains, what it is done with, or 0. */
function exact(w: string, e: Entry): number {
  const half = w.length > 4 && e.cut.has(w) && !e.words.some(o => o.startsWith(w));
  if (!half && e.joined.some(o => o.startsWith(w))) return NAME;
  if (e.trains.some(o => o.startsWith(w))) return TRAINS;
  return e.uses.some(o => o.startsWith(w)) ? USES : 0;
}
function mistyped(w: string, e: Entry, typed: string, alone: boolean): number {
  const fit = exact(w, e);
  if (fit) return fit;
  // Beside other words four letters are enough to be a mistake.
  // As it was typed too: the letter that is wrong can be the one taken off as an ending.
  const long = [w, typed].filter(o => o.length > (alone ? 4 : 3));
  // The end may not be typed yet, so the beginning of a longer word counts too.
  const like = (o: string) => long.some(l => near(l, o) || near(l, o.slice(0, l.length)));
  if (e.words.some(like) || e.joined.some(like)) return NAME;
  return e.trains.some(like) ? TRAINS : e.uses.some(like) ? USES : 0;
}
/** What was found out in this moment. A pasted plan says "press" on many lines, and a name that is not known is looked for again without each of its words. */
let now: { names?: Called; loose: Map<string, Map<Entry, number>> } | null = null;
function moment() {
  // Later the language or the person's own exercises may have changed.
  if (!now)
    queueMicrotask(() => {
      now = null;
    });
  now ??= { loose: new Map() };
  return now;
}
function loose(w: string, e: Entry, typed: string, alone = true): number {
  const { loose: all } = moment();
  const key = `${w} ${typed} ${alone}`;
  let found = all.get(key);
  if (!found) all.set(key, (found = new Map()));
  let fit = found.get(e);
  if (fit == null) found.set(e, (fit = mistyped(w, e, typed, alone)));
  return fit;
}
/** Said about an exercise rather than naming it. When hardly anything fits, the search goes on without them. */
const ABOUT = new Set(
  `machine cable barbell dumbbell bodyweight weighted assisted seated standing lying grip wide close narrow neutral reverse underhand overhand
  iso lateral converging diverging plate loaded walking paused pause tempo heavy light strict slow one arm two both side
  vsede vstoje vleze dopomoci dopomocou uchop uchopem uchopom uzky uzkym siroky sirokym`.split(/\s+/),
);
/** How well the words fit one exercise: each on its own, or two of them written as one. 0 when one is missing. */
function together(words: string[], said: string[], e: Entry, fits: typeof loose): number {
  const alone = words.length === 1;
  const each = words.map((w, k) => Math.max(fits(w, e, said[k]!, alone), same(w) === w ? 0 : fits(same(w), e, same(w), alone)));
  // "pull down" is a pulldown, "dead lift" a deadlift.
  for (let k = 0; k + 1 < words.length; k++) {
    const pair = said[k]! + words[k + 1]!;
    if (pair.length > 5 && Math.min(each[k]!, each[k + 1]!) < NAME && e.joined.some(o => o.startsWith(pair)))
      each[k] = each[k + 1] = NAME;
  }
  if (!each.every(Boolean)) return 0;
  if (!each.length) return NAME; // nothing typed: everything
  // One word alone may well mean the muscle, so that counts the same.
  if (each.length === 1) return each[0] === TRAINS ? NAME : each[0]!;
  return each.reduce((a, b) => a + b, 0) / each.length;
}
const plain = (s: string) => split(s).map(stem).join('');
/** Every name without endings, hyphens and short forms, and whose it is. First those of the English name and the id, then those in any language. */
type Called = [Map<string, string[]>, Map<string, string[]>];
function allNames(): Called {
  const known = moment();
  if (known.names) return known.names;
  const made: Called = [new Map(), new Map()];
  const put = (to: Map<string, string[]>, name: string, id: string) => {
    const was = to.get(name);
    if (!was) to.set(name, [id]);
    else if (!was.includes(id)) was.push(id);
  };
  for (const { id, name } of offered()) {
    for (const n of [name, id]) put(made[0], plain(n), id);
    for (const n of entry(id).names) put(made[1], plain(n), id);
  }
  known.names = made;
  return made;
}
/** Those with exactly this name in any language on the screen, apart from endings, hyphens and short forms: "DB rows" is a dumbbell row. */
export function called(typed: string): string[] {
  const want = plain(typed);
  const [own, any] = allNames();
  return want ? (own.get(want) ?? any.get(want) ?? []) : [];
}
/** The ids that fit, in the order given, each with how well it fits. Typing mistakes are allowed only when nothing fits without. */
export function find(typed: string, ids: string[]): Map<string, number> {
  const all = split(typed);
  const telling = all.filter(w => !SMALL.has(w));
  const said = telling.length ? telling : all;
  const words = said.map(stem);
  // Words that stand together in a name, as in "push press", mean that name.
  const phrases = [...new Set([all, all.map(stem), all.map(stem).map(same)].map(l => ` ${l.join(' ')}`))];
  const main = words
    .map((_, k) => k)
    .filter(k => !ABOUT.has(words[k]!) && !ABOUT.has(same(words[k]!)) && !/^\d+$/.test(words[k]!));
  const bare =
    main.length && !words.some(w => /^\p{L}$/u.test(w)) && main.length < words.length
      ? [main.map(k => words[k]!), main.map(k => said[k]!)]
      : null;
  const fitting = (some: string[], asSaid: string[], fits: typeof loose) => {
    const out = new Map<string, number>();
    for (const id of ids) {
      const e = entry(id);
      const fit = together(some, asSaid, e, fits);
      if (!fit) continue;
      const whole = e.names.some(n => phrases.includes(n));
      const inside = all.length > 1 && phrases.some(p => e.names.some(n => n.includes(p)));
      out.set(id, fit + (whole ? 1.5 : inside ? 0.5 : 0));
    }
    return out;
  };
  for (const fits of [exact, loose]) {
    const out = fitting(words, said, fits);
    // One letter fits half of the list: "t-bar" is not every bar in an exercise with a t.
    if (words.some(w => w.length === 1) && [...out.values()].some(v => v > NAME))
      for (const [id, v] of out) if (v <= NAME) out.delete(id);
    // Hardly any: those without words like "standing" stand below.
    if (bare && out.size < 3) for (const [id, v] of fitting(bare[0]!, bare[1]!, fits)) if (!out.has(id)) out.set(id, v - NAME);
    if (out.size || !words.length) return out;
  }
  return new Map();
}
/** What people look for that Svalo has no exercise for, by how it begins, and words that only stand beside it. */
const CARDIO =
  /^(treadmill|run(s|ning)?$|jog|bike|biking|cycl(e|ing)$|bicycle$|spinning|elliptical|stairmaster|stair|cardio|swim|beh(a.*)?$|bezeck|bezky$|rotoped|bicykl|bicykel|kol[aoe]$|kardio|orbitre|eliptic|schody$|plavan|plavec)/;
const BESIDE = /^(exercise|stationary|machine|trainer|climber|walking|indoor|pas|trenazer|stacionarn[iy]|na)$/;
/** Somebody looks for running or a bike: Svalo says where runs go instead of finding nothing. */
export function cardio(typed: string): boolean {
  const all = split(typed);
  return all.some(w => CARDIO.test(w)) && all.every(w => CARDIO.test(w) || BESIDE.test(w));
}
/** Where one that fits stands in the list: the best known count for more, so that "cable biceps curl" begins with the plain one. */
export const listed = (id: string, fit: number) => fit + renown(id) * 0.6;
