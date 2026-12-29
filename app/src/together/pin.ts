// With a phone each, somebody else may give the turn away while a number is typed here. What was opened for one person stays with that person, exercise and set until it closes.
import { close, onScreens, routes } from '../shared/nav';
import { S, update } from '../shared/store';
import { nextSet } from '../workout/plan';
import type { Place } from '../workout/types';
import { deskId, type Pin, pinned, pinTo, placeOf } from './turns';

/** How many screens and sheets lie over the workout. */
const over = () => {
  const k = routes.findIndex(r => r.at === 'workout');
  return k < 0 ? 0 : routes.length - 1 - k;
};
/** Keeps the desk where it is while something lies over the workout. */
export function watchScreens() {
  onScreens(() => {
    if (!over()) {
      // What was chosen may be written only after its screen has closed.
      if (pinned()) queueMicrotask(() => over() || release());
    } else if (!pinned() && S.live?.together?.link) {
      const id = deskId(S.live);
      const p = placeOf(S.live, id);
      pinTo({ id, item: p.item, set: p.workout.items.find(i => i.id === p.item)?.sets[p.set]?.id });
    }
  });
}
function release() {
  const pin = pinned();
  const l = S.live;
  pinTo(null);
  if (!pin?.next || !l?.together?.order.includes(pin.id)) return;
  const { next } = pin;
  const p = placeOf(l, pin.id);
  const at = p.workout.items.find(i => i.id === p.item)?.sets[p.set]?.id;
  // A swap or another exercise chosen meanwhile is newer.
  if (p.item !== pin.item || at !== pin.set) return;
  update(() => stand(p, next));
}
function stand(p: Place, to: { item: string; set: number }) {
  const i = p.workout.items.find(o => o.id === to.item);
  if (!i && to.item !== 'warm') return;
  p.item = to.item;
  p.set = !i ? 0 : i.sets[to.set] ? to.set : nextSet(i);
}
/** Before news from other phones: where this person really is. */
export function unpin(p: Place, pin: Pin) {
  if (pin.next) stand(p, pin.next);
  delete pin.next;
}
/** After them: back to what is open here. Gone from the workout, there is nothing left to choose for. */
export function repin(p: Place, pin: Pin) {
  const i = p.workout.items.find(o => o.id === pin.item);
  const set = i && pin.set ? i.sets.findIndex(q => q.id === pin.set) : 0;
  if ((!i && pin.item !== 'warm') || set < 0) {
    pinTo(null);
    return close(over());
  }
  pin.next = { item: p.item, set: p.set };
  p.item = pin.item;
  p.set = set;
}
