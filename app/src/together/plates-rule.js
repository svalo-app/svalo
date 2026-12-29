// Which plates go on the bar for the coming sets, so that the least work is needed between them. All about ONE side; the other side is the same.
// A load is a list of plates from the inside out. Only the outermost plate can be taken off, so two loads share what they have in common from the inside.
// Cases: tests/plates-cases.json

export const EASY = {
  touch: 1,          // work for one plate taken off or put on, whatever it weighs
  perKg: 1 / 20,     // and for its weight: a 20 is twice the work of an almost weightless one
  hidden: 0.25,      // only with bigFirst off: each plate with a bigger one outside it, fine if it saves something
  buried: 2,         // only with bigFirst off: at most so many of those on one side
  small: 5, big: 10, // a plate under `small` never goes under one from `big` on: nobody gets it out again
  onBar: 0.02,       // of two equal ways the one with fewer plates wins
  low: 50,           // in effect a ban: lifts from the floor without a full-size plate: the bar would lie too low
  fullSize: 20,      // from this weight on a plate counts as full size; with bumper plates every plate from 5 or 10 kg is
  most: 8,           // plates that fit on one side
  spare: 3,          // looks at loads with up to this many plates more than the fewest possible
  ahead: 16,         // looks at so many coming sets
  careful: 40,       // kg taken off one side before the other from which the app says to go plate by plate, left and right
};
/** Pairs in an ordinary gym: plate weight to how many go on ONE side. */
export const USUAL_PLATES = { 25: 4, 20: 4, 15: 2, 10: 2, 5: 2, 2.5: 2, 1.25: 1 };

const G = v => Math.round(v * 1000); // whole grams, or 0.1 + 0.2 spoils the sums
export const work = p => EASY.touch + p * EASY.perKg;
const sizes = have => Object.keys(have).map(Number).filter(p => p > 0 && have[p] > 0).sort((a, b) => b - a);

/** Fewest plates for every weight up to `top` grams; Infinity where it cannot be done. */
function fewest(have, top) {
  let best = new Map([[0, 0]]);
  for (const p of sizes(have)) {
    const next = new Map(best);
    for (const [w, n] of best) for (let k = 1; k <= have[p]; k++) {
      const v = w + k * G(p);
      if (v > top) break;
      if ((next.get(v) ?? Infinity) > n + k) next.set(v, n + k);
    }
    best = next;
  }
  return best;
}
/** How many plates have a bigger one somewhere outside them. */
const covered = load => load.filter((p, k) => load.some((q, j) => j > k && q > p)).length;
const fits = (load, bigFirst) => {
  const p = load[load.length - 1];
  return covered(load) <= (bigFirst ? 0 : EASY.buried) && !(p >= EASY.big && load.some(q => q < EASY.small));
};
/** Every sensible order of plates that gives this weight on one side. lying: how many plates are on the bar already. bigFirst: no plate has a bigger one outside it. */
export function loadsFor(kg, have = USUAL_PLATES, most = EASY.most, lying = 0, bigFirst = true) {
  const all = G(kg);
  if (all === 0) return [[]];
  const least = all > 0 ? fewest(have, all).get(all) : undefined;
  if (least === undefined || least > most) return [];
  const limit = Math.min(most, Math.max(least, lying) + EASY.spare), ps = sizes(have), left = { ...have }, out = [], now = [];
  const add = rest => {
    if (!fits(now, bigFirst)) return;
    if (rest === 0) return void out.push([...now]);
    if (now.length === limit) return;
    for (const p of ps) {
      if (!left[p] || G(p) > rest) continue;
      left[p]--; now.push(p);
      add(rest - G(p));
      now.pop(); left[p]++;
    }
  };
  add(all);
  return out;
}
/** What is not nice about a load, apart from the work of getting there. */
function fuss(load, floor, full) {
  let f = load.length * EASY.onBar + covered(load) * EASY.hidden;
  if (floor && !load.some(p => p >= full)) f += EASY.low;
  return f;
}
/** From one load to the next, in the order the hands do it: off from the outside in, on from the inside out. */
export function swap(from, to) {
  let k = 0;
  while (k < from.length && from[k] === to[k]) k++;
  const off = from.slice(k).reverse();
  return { off, on: to.slice(k), stay: to.slice(0, k), bySides: off.reduce((a, b) => a + b, 0) >= EASY.careful };
}
/** The nearest weights that can be loaded, for a bar of this weight. */
export function near(kg, bar, have = USUAL_PLATES, most = EASY.most) {
  const side = G(kg - bar) / 2, can = [...fewest(have, Math.max(0, side) + G(25))].filter(([, n]) => n <= most).map(([w]) => w);
  const below = can.filter(w => w <= side), above = can.filter(w => w >= side), total = w => bar + (2 * w) / 1000;
  return { below: below.length ? total(Math.max(...below)) : null, above: above.length ? total(Math.min(...above)) : null };
}
/**
 * now: what is on one side already. bar: which bar that is.
 * sets: the coming sets in their order: { kg, bar, load? }. load = an own combination somebody insists on.
 * bigFirst: the person's choice. true = always big to small, every plate easy to grip. false = fewest moves, up to `buried` plates may have a bigger one outside.
 * Gives one load per set, or null for a weight that cannot be loaded (see near); the others are planned around it.
 */
export function plan({ now = [], bar, sets, plates = USUAL_PLATES, floor = false, fullSize = EASY.fullSize, most = EASY.most, bigFirst = true }) {
  const known = new Map();
  const options = s => {
    const kg = (s.kg - s.bar) / 2;
    if (s.load && G(s.load.reduce((a, b) => a + b, 0)) === G(kg)) return [s.load];
    if (!known.has(kg)) known.set(kg, loadsFor(kg, plates, most, now.length, bigFirst));
    return known.get(kg);
  };
  // Best way to each load of each set. `ways` holds, for every inner part of the loads before, the least work to stand there with just that part on the bar.
  let ways = new Map();
  const strip = (load, cost, from) => {
    let c = cost;
    for (let n = load.length; n >= 0; n--) {
      const key = load.slice(0, n).join();
      const old = ways.get(key);
      if (!old || c < old.cost - 1e-9) ways.set(key, { cost: c, from });
      if (n) c += work(load[n - 1]);
    }
  };
  strip(now, 0, null);
  let on = bar ?? sets[0]?.bar;
  let last = null;
  const looked = sets.slice(0, EASY.ahead).map(s => ({ s, all: options(s) }));
  const possible = looked.filter(o => o.all.length);
  const canBeLow = kg => floor && kg >= fullSize;
  for (const o of possible) {
    if (o.s.bar !== on) ways = new Map([['', ways.get('')]]); // another bar starts empty
    on = o.s.bar;
    const low = canBeLow((o.s.kg - o.s.bar) / 2);
    const found = [];
    for (const load of o.all) {
      let best = null, add = 0;
      for (let n = load.length; n >= 0; n--) {
        const w = ways.get(load.slice(0, n).join());
        if (w && (!best || w.cost + add < best.cost - 1e-9)) best = { cost: w.cost + add, from: w.from };
        if (n) add += work(load[n - 1]);
      }
      found.push({ load, cost: best.cost + fuss(load, low, fullSize), from: best.from });
    }
    ways = new Map();
    for (const f of found) strip(f.load, f.cost, f);
    last = found;
  }
  // At the end somebody has to clear the bar as well.
  const end = last && ways.get('').from;
  const loads = [];
  for (let f = end; f; f = f.from) loads.unshift(f.load);
  let k = 0;
  return { loads: looked.map(o => (o.all.length ? loads[k++] : null)), cost: last ? ways.get('').cost : 0 };
}
