// Muscles beside their goal: a full bar is a goal that is reached. Striped is what is only planned.
import { css } from '../../../body-viewer/src/colors.js';
import { heatNow } from '../body/colours';
import { t } from '../i18n/i18n';
import { muscleName } from '../i18n/names';
import { S } from '../shared/store';
import { periodColour } from '../workout/effort.js';
import { inWords, ofMark, type Part, type Sets } from './week';

/** plus: what a plan adds to the sets of a part. */
export function GoalBars({
  of,
  plus = {},
  selected,
  onPick,
  exact,
}: {
  of: Part[];
  plus?: Sets;
  selected?: string | null;
  onPick?: (m: string) => void;
  /** Numbers, also with easier goals: for one muscle somebody looks at. */
  exact?: boolean;
}) {
  const said = ({ sets, mark, muscle }: Part) =>
    (S.settings.easyGoals && !exact ? inWords : ofMark)(sets + (plus[muscle] ?? 0), mark);
  const names = of.map(p => muscleName(p.muscle)).join(' ');
  const numbers = of.map(said).join(' ');
  return (
    <div class={`bars to-goal ${selected ? 'one' : ''}`}>
      {of.map(p => {
        const more = plus[p.muscle] ?? 0;
        const part = (n: number) => Math.min(100, (100 * n) / p.mark);
        const shade = css(heatNow(periodColour([p.sets + more])));
        const inside = (
          <>
            <span data-all={names}>{muscleName(p.muscle)}</span>
            <span class="track">
              {p.sets >= 0.05 && <i style={{ width: `${part(p.sets)}%`, background: shade }} />}
              {more >= 0.05 && (
                <i
                  class="planned"
                  style={{ width: `${part(p.sets + more) - part(p.sets)}%`, '--of': shade } as Record<string, string>}
                />
              )}
            </span>
            <b data-all={numbers}>{said(p)}</b>
          </>
        );
        return onPick ? (
          <button type="button" key={p.muscle} aria-pressed={selected === p.muscle} onClick={() => onPick(p.muscle)}>
            {inside}
          </button>
        ) : (
          <div key={p.muscle}>{inside}</div>
        );
      })}
    </div>
  );
}
/** Muscles that get so much that more adds little. A fact, no warning: the sets count. */
export const Plenty = ({ of, plus, onPick }: { of: Part[]; plus?: Sets; onPick?: (m: string) => void }) =>
  of.length > 0 ? (
    <section>
      <h3>{t('goals.plenty')}</h3>
      <GoalBars of={of} {...(plus ? { plus } : {})} {...(onPick ? { onPick } : {})} />
      <p class="dim">{t('goals.plenty_what')}</p>
    </section>
  ) : null;
