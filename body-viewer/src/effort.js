// The app uses this file too, through app/src/workout/effort.js.
// Hard-set score: how much of one full hard set a logged set was worth, per muscle.
// No dependencies.

export const P = {
  freeRir: 2,        // up to this many reps in reserve costs nothing
  lossPerRir: 0.06,  // growth lost per further rep in reserve
  fullReps: 7,       // a set shorter than this counts in proportion
  lightFull: 60,     // possible reps up to which a light weight still counts fully (about 30% of 1RM)
  lightLow: 90,      // about 20% of 1RM ...
  lightLowValue: 0.2,// ... is worth this much
  lightZero: 120,    // so light that it counts as nothing
  easyTap: 5,        // the button "4 or more" is stored as this
  defaultRir: 2,     // used when nothing at all is known
  // [share of 1RM, reps possible]: average of all lifts, Nuzzo 2023, 269 studies.
  // The last two points lie below the studied range and continue the same trend.
  repsAt: [[1, 1], [0.95, 3.3], [0.9, 4.9], [0.85, 7.2], [0.8, 9.8], [0.75, 12.4], [0.7, 14.8], [0.65, 17.1], [0.6, 19.5], [0.5, 26], [0.4, 35.8], [0.3, 50.5], [0.2, 72.8], [0.1, 105], [0.05, 126]],
  weekFull: 15,      // hard sets in 7 days that give the full colour (20 until 25 December 2026)
  sessionFull: 11,   // hard sets in one workout that give the full colour
};

// The leg press allows more reps at the same share of 1RM (same source). For leg press sets, pass this
// as the last argument of fillRir, oneRepMax and possibleReps instead of P.
export const LEG_PRESS = {
  ...P,
  repsAt: [[1, 1], [0.95, 7], [0.9, 8.7], [0.85, 10.7], [0.8, 13.1], [0.75, 15.8], [0.7, 19], [0.65, 22.6], [0.6, 26.7], [0.5, 36.9], [0.4, 49.9], [0.3, 66.5], [0.2, 87.6], [0.1, 115], [0.05, 132]],
};

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Closeness to failure, 0..1. Squared, because growth follows the square root of sets. */
export const closeness = (rir, p = P) => clamp(1 - p.lossPerRir * Math.max(0, rir - p.freeRir), 0, 1) ** 2;

/** Very short sets, 0..1. */
export const length = (reps, p = P) => clamp(reps / p.fullReps, 0, 1);

/** Very light weights, 0..1, judged by how many reps would be possible. */
export function lightness(maxReps, p = P) {
  if (maxReps <= p.lightFull) return 1;
  if (maxReps <= p.lightLow) return 1 - (1 - p.lightLowValue) * (maxReps - p.lightFull) / (p.lightLow - p.lightFull);
  return clamp(p.lightLowValue * (p.lightZero - maxReps) / (p.lightZero - p.lightLow), 0, 1);
}

/** Score of one set, 0..1. rir = reps in reserve. */
export function setScore(reps, rir, p = P) {
  if (!(reps > 0)) return 0;
  const r = Math.max(0, rir ?? p.defaultRir);
  return closeness(r, p) * length(reps, p) * lightness(reps + r, p);
}

/** Share of the set a muscle gets, from the exercise's 0..1 load value: main 1, helper 0.5, else 0. */
export const role = (load) => (load >= 0.7 ? 1 : load >= 0.3 ? 0.5 : 0);

/** Share of the 1RM (0..1) at which this many reps are possible, read from the table in p.repsAt. */
function shareFor(reps, table) {
  const t = table, last = t.length - 1;
  if (reps <= t[0][1]) return t[0][0];
  for (let i = 1; i <= last; i++) if (reps <= t[i][1]) {
    const [s0, r0] = t[i - 1], [s1, r1] = t[i];
    return s0 + ((s1 - s0) * (reps - r0)) / (r1 - r0);
  }
  return t[last][0];
}
function repsFor(share, table) {
  const t = table, last = t.length - 1;
  if (share >= t[0][0]) return t[0][1];
  for (let i = 1; i <= last; i++) if (share >= t[i][0]) {
    const [s0, r0] = t[i - 1], [s1, r1] = t[i];
    return r0 + ((r1 - r0) * (share - s0)) / (s1 - s0);
  }
  return t[last][1];
}

/** Strength estimate from a set, and back: how many reps a weight allows. Both read the same table. */
export const oneRepMax = (weight, possibleReps, p = P) => weight / shareFor(possibleReps, p.repsAt);
export const possibleReps = (weight, max, p = P) => repsFor(weight / max, p.repsAt);

/**
 * Reps in reserve for every set of one exercise in one workout.
 * sets: [{ weight, reps, rir? }] in order. weight includes the moved part of body weight; use 1 if it never changes.
 * best: strength estimate from earlier workouts on the SAME machine, if any (shown weights differ between machines).
 * Order of trust: tapped > worked back from a tapped set today, or history if that shows more strength > history > default.
 */
export function fillRir(sets, best = null, p = P) {
  const rated = sets.map((s, i) => ({ ...s, i })).filter((s) => s.rir != null);
  // Tapping "4 or more" is a floor, not a number: history may say it was easier still.
  const said = (s) => (s.rir >= p.easyTap && best ? Math.max(s.rir, possibleReps(s.weight, best, p) - s.reps) : s.rir);
  const top = Math.max(...sets.map((s) => s.weight));
  return sets.map((s, i) => {
    if (s.rir != null) return said(s);
    let max = null;
    if (rated.length) {
      // nearest rated set; of two equally near the earlier one counts, so an unsure set is shown a little easier, not harder
      const near = rated.reduce((a, b) => (Math.abs(b.i - i) < Math.abs(a.i - i) ? b : a));
      max = oneRepMax(near.weight, near.reps + said(near), p);
      if (best && i < near.i) max = Math.max(max, best); // earlier sets were done fresher than the rated one
    } else if (best) max = best;
    if (max == null) {
      // nothing known: judge against the heaviest weight of today, so warm-ups still drop out
      const ref = sets.filter((x) => x.weight === top).reduce((a, b) => (b.reps > a.reps ? b : a));
      max = oneRepMax(top, ref.reps + p.defaultRir, p);
    }
    return Math.max(0, possibleReps(s.weight, max, p) - s.reps);
  });
}

/** Colour 0..1 from hard sets. Square root, so the first sets of a week change the colour most. */
export const colour = (sets, full) => Math.min(1, Math.sqrt(Math.max(0, sets) / full));
export const workoutColour = (sets, p = P) => colour(sets, p.sessionFull);
/** Week, month and year: one colour per 7 days, then the average of those colours. */
export const periodColour = (weeks, p = P) => weeks.reduce((s, w) => s + colour(w, p.weekFull), 0) / weeks.length;
