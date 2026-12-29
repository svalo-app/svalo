// Which template is next.

/** Not done for this many days, a template counts as put aside. Our own choice: a month, so that weekly plans never fall out. */
const ASIDE = 28;
/** New ones first, then the one done longest ago, and at the end what has not been done for a month. */
export function inTurn<T>(templates: T[], done: (o: T) => number | undefined, now: number): T[] {
  const group = (at: number | undefined) => (at === undefined ? 0 : now - at <= ASIDE * 864e5 ? 1 : 2);
  return templates
    .map((o, k) => ({ o, k, at: done(o) }))
    .sort((a, b) => group(a.at) - group(b.at) || (a.at ?? 0) - (b.at ?? 0) || a.k - b.k)
    .map(({ o }) => o);
}
