// The Body tab beside what matters to the person: what is still missing first, what is reached below, and one button that plans for it.
import { MuscleUse } from '../body/Figure';
import { show, spanNow } from '../body/look';
import { REGIONS, regionOf } from '../exercises/exercises';
import { mostAtOnce } from '../history/periods';
import { num, t } from '../i18n/i18n';
import { muscleName, regionName } from '../i18n/names';
import { go } from '../shared/nav';
import { S } from '../shared/store';
import { Icon, More, Seg } from '../shared/ui';
import { autoName, plan } from '../workout/actions';
import { focusWords } from './FocusScreen';
import { GoalBars, Plenty } from './GoalBars';
import { type Part, plenty, reached } from './week';

/** Parts of the body in one workout. More would be a long one. */
const AT_ONCE = 3;
/** Opens the list of exercises for these parts. Nothing is in the plan until the person adds it. */
function train(regions: string[]) {
  if (S.live) return go({ at: 'pick', for: 'workout', regions });
  plan({ name: autoName(regions), regions });
  go({ at: 'pick', for: 'draft', regions });
}
const regionsOf = (of: Part[]) =>
  [...new Set(of.flatMap(p => regionOf(p.muscle)?.id ?? []))].filter(id => REGIONS.some(r => r.id === id));

export function Goals({ wanted, sel, toggle }: { wanted: Part[]; sel: string | null; toggle: (m: string | null) => void }) {
  const left = wanted.filter(p => !reached(p));
  const atOnce = mostAtOnce(spanNow() === 'week' ? 7 : 28);
  const much = wanted.filter(p => plenty(p, atOnce) && reached(p));
  const there = wanted.filter(p => reached(p) && !much.includes(p));
  const one = wanted.filter(p => p.muscle === sel);
  const regions = regionsOf(sel ? one : left).slice(0, AT_ONCE);
  return (
    <>
      <Seg
        label={t('goals.span')}
        value={spanNow()}
        options={[
          ['week', t('home.week')],
          ['usual', t('goals.average')],
        ]}
        onPick={span => show({ span })}
      />
      <div class="body-head">
        <div>
          <h2>
            {sel
              ? muscleName(sel)
              : left.length
                ? S.settings.easyGoals
                  ? t('goals.next')
                  : t('goals.below', { n: num(left.length), all: num(wanted.length) })
                : t('goals.reached')}
          </h2>
          <small>{focusWords(S.settings.focus)}</small>
        </div>
        {sel ? (
          <button type="button" class="btn small" onClick={() => toggle(null)}>
            {t('body.all_muscles')}
          </button>
        ) : (
          <button type="button" class="btn small" onClick={() => go({ at: 'focus' })}>
            <Icon name="target" />
            {t('change')}
          </button>
        )}
      </div>
      {sel ? (
        <>
          <MuscleUse of={sel} />
          <GoalBars of={one} exact />
          {much.some(p => p.muscle === sel) && <p class="note">{t('goals.plenty_what')}</p>}
        </>
      ) : (
        <GoalBars of={left} onPick={toggle} />
      )}
      {regions.length > 0 && (
        <button type="button" class="btn strong" onClick={() => train(regions)}>
          {sel ? t(S.live ? 'body.add' : 'body.train', { what: regionName(regions[0]!) }) : t('goals.plan')}
        </button>
      )}
      {!sel && there.length > 0 && left.length > 0 && <h3>{t('goals.reached')}</h3>}
      {!sel && <GoalBars of={there} onPick={toggle} />}
      {!sel && <Plenty of={much} onPick={toggle} />}
      <More label={t('goals.how')}>
        <p>{t('goals.count')}</p>
        <p>{t(S.settings.easyGoals ? 'goals.easy_marks' : 'focus.marks')}</p>
      </More>
    </>
  );
}
