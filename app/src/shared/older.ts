// What browsers before 2023 lack and the app uses. The build lowers the language itself to Chrome 80, but not these. Must be the first import.
const add = (to: object, name: string, value: unknown) => {
  if (!(name in to)) Object.defineProperty(to, name, { value, writable: true, configurable: true });
};
function at(this: ArrayLike<unknown>, k: number) {
  const n = Math.trunc(k) || 0;
  return this[n < 0 ? this.length + n : n];
}
type Test = (v: unknown, k: number, all: unknown[]) => unknown;
function findLastIndex(this: unknown[], f: Test) {
  for (let k = this.length - 1; k >= 0; k--) if (f(this[k], k, this)) return k;
  return -1;
}
function findLast(this: unknown[], f: Test) {
  return this[findLastIndex.call(this, f)];
}
function changed(this: unknown[], k: number, v: unknown) {
  const next = [...this];
  next[k] = v;
  return next;
}
function toReversed(this: unknown[]) {
  return [...this].reverse();
}
function toSorted(this: unknown[], by?: (a: unknown, b: unknown) => number) {
  return [...this].sort(by);
}
/** Enough for what the app replaces: plain text, or an expression with g. */
function replaceAll(this: string, what: string | RegExp, by: string | ((s: string) => string)) {
  if (typeof what !== 'string') return this.replace(what, by as string);
  return this.split(what).join(typeof by === 'string' ? by : by(what));
}
/** The app copies only its own records: lists, plain objects, numbers and text. */
function copy<T>(v: T): T {
  if (Array.isArray(v)) return v.map(copy) as T;
  if (typeof v !== 'object' || v === null) return v;
  if (Object.getPrototypeOf(v) !== Object.prototype) throw new TypeError('Only plain records can be copied');
  return Object.fromEntries(Object.entries(v).map(([k, o]) => [k, copy(o as unknown)])) as T;
}
function randomUUID() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 15) | 64;
  b[8] = (b[8]! & 63) | 128;
  const s = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-');
}
function timeout(ms: number) {
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}
function replaceChildren(this: Element, ...by: (Node | string)[]) {
  while (this.lastChild) this.lastChild.remove();
  this.append(...by);
}
export function fillIn() {
  for (const p of [Array.prototype, String.prototype, Object.getPrototypeOf(Uint8Array.prototype) as object]) add(p, 'at', at);
  add(Array.prototype, 'findLastIndex', findLastIndex);
  add(Array.prototype, 'findLast', findLast);
  add(Array.prototype, 'with', changed);
  add(Array.prototype, 'toReversed', toReversed);
  add(Array.prototype, 'toSorted', toSorted);
  add(String.prototype, 'replaceAll', replaceAll);
  add(Object, 'hasOwn', (o: object, k: PropertyKey) => Object.getOwnPropertyDescriptor(o, k) !== undefined);
  add(globalThis, 'structuredClone', copy);
  if (typeof Element !== 'undefined') add(Element.prototype, 'replaceChildren', replaceChildren); // not beside the page
  add(crypto, 'randomUUID', randomUUID);
  add(AbortSignal, 'timeout', timeout);
}
fillIn();
