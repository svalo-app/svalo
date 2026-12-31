// The walks always happen between the 20th and the 26th of a month, on today's weekday and at today's hour. History shows one calendar month, so on the
// first and last days of one the workouts of a walk would lie in two. Imported before all others by run.mjs, since many walks count their days while they load.
// With a real server (server.mjs and its like) the day stays the real one, or the two would not agree.
/** Milliseconds: whole weeks, to a day from 20 to 26. */
export const SHIFT = 7 * 864e5 * Math.round((23 - new Date().getDate()) / 7);
/** Moves the clock of whatever runs it: these tests, and every page before the app starts. */
export function shift(by) {
  const Real = Date;
  function Moved(...a) {
    const d = a.length ? new Real(...a) : new Real(Real.now() + by);
    return new.target ? d : d.toString();
  }
  Moved.prototype = Real.prototype;
  Object.setPrototypeOf(Moved, Real); // Date.UTC and Date.parse
  // Not enumerable, or page.clock would copy it over its own.
  Object.defineProperty(Moved, 'now', { value: () => Real.now() + by, writable: true, configurable: true });
  globalThis.Date = Moved;
}
shift(SHIFT);
