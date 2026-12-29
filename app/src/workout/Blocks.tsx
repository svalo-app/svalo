import { best, S } from '../shared/store';
import { effortColour } from '../shared/words';
import { bestFor, judge } from './score';
import type { Item, Workout } from './types';
import { bodyIn } from './weight';

/** How hard each ticked set was, in order. */
export const judged = (item: Item, w: Workout) =>
  judge(
    item.ex,
    item.sets.filter(s => s.done),
    // The owner's records say nothing about somebody else.
    S.live?.together?.people.some(p => p.workout === w) ? null : band => bestFor(best(), item.ex, w.start, w.gym, band),
    w.end == null ? w.bodyKg : bodyIn(w),
  );
/** One block per set. A done set takes the colour of how hard it was. */
export function Blocks({ item, w }: { item: Item; w: Workout }) {
  const left = judged(item, w);
  let k = 0;
  return (
    <span class="blocks">
      {item.sets.map((s, n) => (
        <i
          key={n}
          class={`${s.done ? 'on' : ''} ${s.drop ? 'drop' : ''}`}
          style={s.done ? { background: effortColour(left[k++]!.rir) } : undefined}
        />
      ))}
    </span>
  );
}
