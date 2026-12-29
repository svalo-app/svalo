import { useState } from 'preact/hooks';
import { ExerciseList } from '../exercises/ExerciseList';
import { t } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { back } from '../shared/nav';
import { S, update } from '../shared/store';
import { Bar, Icon } from '../shared/ui';
import { kitFor } from '../sync/coaching';
import { addExercises, addToPlan, autoName, type Desk, desk, doLater, startEmpty, swap, swapInPlan } from './actions';
import { TodaysPart } from './PathScreen';

interface Props {
  for: Desk | 'workout' | 'new';
  swap?: string | undefined;
  /** The place in a plan that gets another exercise. */
  k?: number | undefined;
  join?: string | undefined;
  regions?: string[] | undefined;
}
/** Picks one or several exercises. Nothing in the list moves while it is open. */
export function PickScreen({ for: to, swap: swapId, k, join, regions: first = [] }: Props) {
  const [regions, setRegions] = useState(first);
  const [chosen, choose] = useState<string[]>([]);
  const w = desk()?.workout;
  const fresh = to === 'new';
  const d = to === 'workout' || fresh ? null : S[to];
  if (!fresh && (to === 'workout' ? !w : !d)) return null;
  const now = w && to === 'workout' ? w.items.map(i => ({ ex: i.ex, sets: i.sets.length })) : (d?.items ?? []);
  const old = k === undefined ? w?.items.find(i => i.id === (swapId ?? join)) : d?.items[k];
  const swapping = !!swapId || k !== undefined;
  const add = () => {
    if (fresh) return startEmpty(chosen);
    if (to === 'workout') addExercises(chosen, join);
    else {
      if (!d!.goal && !d!.template && d!.name === autoName(d!.regions))
        update(() => {
          d!.regions = regions;
          d!.name = autoName(regions);
        });
      addToPlan(to, chosen);
    }
    back();
  };
  const forClient = d?.goal?.kind === 'client';
  const one = swapping || !!join;
  const pick = (ex: string) => {
    if (swapId) {
      swap(swapId, ex);
      return back();
    }
    if (k !== undefined) {
      swapInPlan(to as Desk, k, ex);
      return back();
    }
    if (join) {
      addExercises([ex], join);
      return back();
    }
    choose(chosen.includes(ex) ? chosen.filter(o => o !== ex) : [...chosen, ex]);
  };
  const what = old ? nameOf(old.ex) : '';
  return (
    <div class="screen">
      <Bar close title={swapping ? t('pick.swap', { what }) : join ? t('pick.join', { what }) : t('pick.title')} />
      <main class="scroll pad">
        {swapId && w && w.items.length > 1 && w.items.at(-1)?.id !== swapId && (
          <button
            type="button"
            class="card-row row-main"
            onClick={() => {
              doLater(swapId);
              back();
            }}
          >
            <b>{t('pick.later')}</b>
            <small>{t('pick.later_sub', { what })}</small>
          </button>
        )}
        {!one && !forClient && !fresh && <TodaysPart to={to} />}
        <ExerciseList
          regions={regions}
          setRegions={setRegions}
          {...(swapping ? {} : { plan: now })}
          {...(swapping && old ? { like: old.ex } : {})}
          taken={swapping ? [] : now.map(i => i.ex)}
          chosen={chosen}
          verb={swapping ? 'pick.swap_to' : 'pick.add_what'}
          icon={swapping ? 'swap' : 'plus'}
          onPick={pick}
          {...(forClient ? { plain: true, kit: kitFor(to as Desk) } : {})}
        />
      </main>
      {!one && (
        <div class="dock">
          <button type="button" class="btn main" disabled={!chosen.length} onClick={add}>
            {!fresh && <Icon name="plus" />}
            {fresh
              ? chosen.length
                ? t('plan.start', { n: chosen.length })
                : t('home.start')
              : chosen.length
                ? t('pick.add', { n: chosen.length })
                : t('pick.add_one')}
          </button>
        </div>
      )}
    </div>
  );
}
