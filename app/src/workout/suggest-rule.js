// The rule alone, without the app around it. Cases: tests/suggest-cases.json.
// What to try next time, or null when there is no good reason to say anything.
// Only a suggestion: the person taps it, nothing changes by itself.
import { P, LEG_PRESS, oneRepMax, possibleReps } from './effort.js';

export const RULE = {
  smallJump: 0.05,     // share of the whole load moved: up to here the guideline's trigger is enough; above, the step is earned with reps
  maxJump: 0.10,       // the guideline's largest step; above it the reps left count for less
  bigJump: 0.35,       // the largest step ever suggested
  bigJumpReps: 7,      // reps that must still be possible after an earned step, judged by the weaker of two workouts
  bigLeft: 1,          // reps that must be left both times before an earned step
  midCredit: 2,        // reps done are facts, reps left are a guess: count at most this many of them for a step up to maxJump
  bigCredit: 1,        // and this many for a larger one
  failedReps: 5,       // fewer possible reps than this straight after a larger step: go back
  enough: 2,           // reps left that count as room for more weight
  vague: 4,            // "4 or more" is read as exactly this, the least it can mean
  repsWanted: 8,       // the new weight must allow at least this many, or as many as last time if that was fewer
  topReps: 20,         // above this, more reps are not suggested
  freshDays: 21,       // longer ago than this counts as a break
  easeDays: 56,        // a break up to here: easeShort lighter, then easeLong lighter
  tooLongDays: 182,    // longer ago than this: say nothing
  easeShort: 0.10, easeLong: 0.20,
  oddStrength: 0.15,   // strength cannot change this much between two workouts: wrong entry or odd day
  oddWeight: 0.10,     // a workout this much lighter than the one before was meant to be light
  worseReps: 3,        // this many possible reps fewer than last time: a bad day
  fade: 4,             // reps lost from first to last set that count as too heavy
};

/** The usual dumbbells in a new gym: 1 kg steps to 10 kg, then 2 kg. A second rack by 2.5 kg can be added. */
export function dumbbells(secondRack = false, top = 40) {
  const all = [];
  for (let kg = 1; kg <= top; kg += kg < 10 ? 1 : 2) all.push(kg);
  if (secondRack) for (let kg = 2.5; kg <= top; kg += 2.5) all.push(kg);
  return [...new Set(all)].sort((a, b) => a - b);
}

/**
 * thing:   { load, step, least, weights?, body?, timed?, legPress? }
 *          step = smallest jump this equipment allows, least = lightest weight, body = moved body weight in kg
 *          weights = the weights this gym really has, if known; then step and least are not used
 * history: newest first, same exercise and version, and for machines the same machine only:
 *          [{ daysAgo, sets: [{ kg, n, rir?, drop? }], pain? }]   only sets that were done
 * target:  { kg?: [from, to], n?: [from, to] } from the plan
 * Returns null, or { kind, kg, from, reps?, left?, jump?, bigger?, goal?, beyond?, why }.
 *   bigger = { kg, reps, needs, jump }: only with up and weights: the next weight above the suggested one.
 *            The person may pick it instead. Show reps, what to expect now: often only 1 to 3. needs = reps at `from` that would earn it.
 *   goal = { kg, reps }: the next step, and the reps that earn it, done twice in a row with 1 more left. Change only sets planned at `from`.
 *   up: more weight. rep: one more rep. same: as last time. down: less weight. lighter: less weight after a break.
 */
export function suggest(thing, history, target = {}, r = RULE) {
  if (thing.timed || thing.load === 'band') return null;
  const p = thing.legPress ? LEG_PRESS : P, body = thing.body ?? 0;
  const [now, before] = history.slice(0, 2).map((w) => read(w, body, p, r));
  if (!now || now.pain || now.days > r.tooLongDays) return null;
  const { kg, reps, left } = now, base = { kg, from: kg };
  const real = thing.weights?.length ? [...thing.weights].sort((a, b) => a - b) : null;
  const above = (w) => (real ? real.find((x) => x > w + 1e-9) : w + thing.step); // the next weight, if there is one
  const lower = (share) => { // at least one step down, never below the lightest weight
    if (real) return real.filter((x) => x < kg - 1e-9 && x <= Math.max((kg + body) * (1 - share) - body, real[0]) + 1e-9).at(-1) ?? null;
    const to = Math.min(kg - thing.step, Math.floor(((kg + body) * (1 - share) - body) / thing.step + 1e-9) * thing.step);
    return to >= thing.least && to + body > 0 ? to : null;
  };

  if (now.days > r.freshDays) {
    const to = lower(now.days > r.easeDays ? r.easeLong : r.easeShort);
    return to == null ? { ...base, kind: 'same', why: 'break' } : { ...base, kind: 'lighter', kg: to, why: 'break' };
  }

  // The workout before only counts if it was not itself before a break.
  const prev = before && before.days - now.days <= r.freshDays ? before : null;
  if (prev) {
    if (kg + body < (prev.kg + body) * (1 - r.oddWeight)) return null;
    const step = (kg - prev.kg) / (prev.kg + body), back = step > r.maxJump + 1e-9 && step <= r.bigJump + 1e-9;
    if (back && now.possible < r.failedReps) return { ...base, kind: 'down', kg: prev.kg, why: 'step too large' };
    if (Math.abs(now.max / prev.max - 1) > r.oddStrength) return null;
    if (kg === prev.kg && now.possible <= prev.possible - r.worseReps && !(prev.hard && now.hard)) return { ...base, kind: 'same', why: 'bad day' };
  }

  if (left <= 0) {
    const tooHeavy = (w) => w.hard && (target.n ? w.reps < target.n[0] : w.first - w.reps >= r.fade);
    const to = prev && kg === prev.kg && tooHeavy(now) && tooHeavy(prev) ? lower(0) : null;
    return to == null ? { ...base, kind: 'same', why: 'nothing left' } : { ...base, kind: 'down', kg: to, why: 'too heavy twice' };
  }

  /** Strength shown by a workout when only some of the reps left are believed. */
  const sure = (w, jump) => oneRepMax(kg + body, w.reps + Math.min(w.left, jump > r.maxJump + 1e-9 ? r.bigCredit : r.midCredit), p);
  /** How many reps at this weight, with 1 more left, earn the step to another weight. */
  const earns = (to) => {
    for (let n = 1; n <= r.topReps + r.vague; n++) if (possibleReps(to + body, oneRepMax(kg + body, n, p), p) + 1e-9 >= (target.n?.[0] ?? r.bigJumpReps)) return n - 1;
    return null;
  };
  /** The way to the next weight when it has to be earned, so that the person sees it. */
  const goal = () => {
    const to = above(kg), jump = to == null ? 0 : (to - kg) / (kg + body);
    if (jump <= r.smallJump + 1e-9 || jump > r.bigJump + 1e-9 || (target.kg && to > target.kg[1])) return {};
    const need = earns(to);
    return need == null ? {} : { goal: { kg: to, reps: need } };
  };
  /** The weight after the suggested one, for people who feel up to it. */
  const bigger = (next) => {
    const to = real && above(next), jump = to ? (to - kg) / (kg + body) : 0;
    if (!to || jump > r.bigJump + 1e-9 || (target.kg && to > target.kg[1])) return {};
    return { bigger: { kg: to, reps: Math.min(reps, Math.floor(possibleReps(to + body, Math.min(sure(now, jump), sure(prev, jump)), p) + 1e-9)), needs: earns(to), jump } };
  };
  const up = () => {
    if (!prev || prev.kg !== kg || prev.pain) return null; // both workouts at this weight
    const to = above(kg);
    if (to == null) return null;
    const jump = (to - kg) / (kg + body), big = jump > r.smallJump + 1e-9;
    // Adding reps uses up the reps left, so an earned step asks for only 1 left.
    if (Math.min(left, prev.left) < (big ? r.bigLeft : r.enough)) return null;
    if (now.count < prev.count || now.possible < prev.possible - 1) return null;        // on no less work, no worse
    if (target.n && reps < target.n[1]) return null;                                    // fill the planned reps first
    if (target.kg && to > target.kg[1]) return null;
    const expect = Math.floor(possibleReps(to + body, big ? Math.min(sure(now, jump), sure(prev, jump)) : now.max, p) + 1e-9);
    if (big) { if (jump > r.bigJump + 1e-9 || expect < (target.n?.[0] ?? r.bigJumpReps)) return null; }
    else if (expect < (target.n?.[0] ?? Math.min(reps, r.repsWanted))) return null;
    return { ...base, kind: 'up', kg: to, reps: Math.min(expect, reps), left, jump, ...bigger(to), why: big ? 'enough reps for the step' : 'room twice' };
  };
  const way = goal();
  // An earned step may need more reps than the planned range has; beyond says so.
  const more = Math.min(r.topReps, Math.max(target.n?.[1] ?? Infinity, way.goal ? way.goal.reps : 0));
  return up() ?? (reps < more
    ? { ...base, kind: 'rep', reps: reps + 1, left, why: 'room for a rep', ...way, ...(target.n && reps >= target.n[1] ? { beyond: true } : {}) }
    : { ...base, kind: 'same', why: 'enough reps' });
}

/** One past workout in the few numbers the rule needs, or null when its entries cannot be trusted. */
function read(workout, body, p, r) {
  const sets = workout.sets.filter((s) => !s.drop), last = sets.at(-1);
  if (!last || last.rir == null || last.kg == null || !(last.n > 0)) return null;
  const total = last.kg + body, top = Math.max(...sets.map((s) => (s.kg ?? 0) + body));
  if (!(total > 0) || total < top * (1 - r.oddWeight)) return null; // the answer belongs to a lighter set, not to the main ones
  const others = sets.slice(0, -1).map((s) => (s.kg ?? 0) + body);
  if (others.length && total > Math.max(...others) * 1.5) return null; // the last weight does not fit the others
  const same = sets.filter((s) => s.kg === last.kg), left = Math.min(last.rir, r.vague), possible = last.n + left;
  return { days: workout.daysAgo, pain: !!workout.pain, kg: last.kg, reps: last.n, left, hard: left <= 0, possible, first: same[0].n, count: same.length, max: oneRepMax(total, possible, p) };
}
