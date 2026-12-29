// "This hurts today": tapping what hurts, the line in the plan, the fact at each exercise, and others to do instead.

import MUSCLES from '../../../body-viewer/data/muscles.json';
import { Figure, type Spot } from '../body/Figure';
import { exercise } from '../exercises/exercises';
import { InEnglish } from '../exercises/InEnglish';
import { PracticeToo } from '../exercises/Practice';
import { list, t } from '../i18n/i18n';
import { muscleName, nameOf, plainName } from '../i18n/names';
import { back, go } from '../shared/nav';
import { here, redraw, S } from '../shared/store';
import { Bar, IconButton, More, Sheet } from '../shared/ui';
import { personOf } from '../together/turns';
import { desk, removeFromPlan, removeItem, swap, swapInPlan } from '../workout/actions';
import type { Item, Place } from '../workout/types';
import { WhoSees } from './CoachLine';
import { fact, isJoint, JOINT_IDS, leftOut, others, partLabel, partNames, usedBy } from './parts';
import { hurting, setHurting } from './today';

/** Where each joint is on the standing body: the names of the skeleton, and which of the two pictures shows it. */
const SPOTS: Record<string, { bones: string[]; behind?: true }> = {
  shoulder: { bones: ['upper_arm_r', 'upper_arm_l'] },
  elbow: { bones: ['forearm_r', 'forearm_l'] },
  wrist: { bones: ['hand_r', 'hand_l'] },
  lower_back: { bones: ['spine_02'], behind: true },
  hip: { bones: ['thigh_r', 'thigh_l'] },
  knee: { bones: ['shin_r', 'shin_l'] },
  ankle: { bones: ['foot_r', 'foot_l'] },
};
const OTHER_MUSCLES = Object.keys(MUSCLES.groups).filter(m => !isJoint(m));

/** Only today's own training: not a plan for somebody else, a template, or a day that is over. */
export const isToday = (l: Place) => !l.later && !l.was && !personOf(l);
/** The exercises still to do today, from the workout or from the plan. */
function toDo(): string[] {
  const l = desk();
  if (l && isToday(l)) return l.workout.items.filter(i => i.sets.some(s => !s.done)).map(i => i.ex);
  return S.draft?.items.map(p => p.ex) ?? [];
}
const using = () => {
  const all = toDo();
  return { n: all.length, used: all.filter(ex => usedBy(exercise(ex), hurting()).length).length };
};
const lower = (muscles: string[]) => list(muscles.map(m => muscleName(m).toLowerCase()));

export function HurtsScreen() {
  const hurts = hurting();
  const toggle = (p: string) => {
    setHurting(hurts.includes(p) ? hurts.filter(o => o !== p) : [...hurts, p]);
    redraw();
  };
  const { n, used } = using();
  const chip = (p: string) => (
    <button type="button" key={p} aria-pressed={hurts.includes(p)} onClick={() => toggle(p)}>
      {partLabel(p)}
    </button>
  );
  const spots = JOINT_IDS.map((id): Spot => ({ id, label: partLabel(id), on: hurts.includes(id), ...SPOTS[id]! }));
  const muscles = hurts.filter(p => !isJoint(p));
  return (
    <div class="screen hurts" data-health>
      <Bar title={t('hurts.title')} sub={t('hurts.tap')} />
      <main class="scroll">
        <div class="stage">
          <Figure
            effort={Object.fromEntries(muscles.map(m => [m, 1]))}
            spots={spots}
            onSpot={toggle}
            onTap={m => m && toggle(m)}
            label={t('body.map')}
          />
        </div>
        <div class="pad">
          <div class="chips">{[...JOINT_IDS, ...muscles].map(chip)}</div>
          <More label={t('hurts.muscles')}>
            <div class="chips">{OTHER_MUSCLES.filter(m => !muscles.includes(m)).map(chip)}</div>
          </More>
          <p class="dim">
            {t('hurts.promise')} <WhoSees />
          </p>
        </div>
      </main>
      <div class="dock">
        <button type="button" class="btn main" onClick={back}>
          {!hurts.length ? t('hurts.nothing') : used ? t('hurts.show', { n, used }) : t('hurts.show_none')}
        </button>
      </div>
    </div>
  );
}

/** At the top of today's plan. */
export function HurtsLine() {
  const hurts = hurting();
  if (!hurts.length)
    return (
      <button type="button" class="link hurts-ask" data-health onClick={() => go({ at: 'hurts' })}>
        {t('hurts.ask')}
      </button>
    );
  const { n, used } = using();
  return (
    <div class="card-row hurts-today" data-health>
      <button type="button" class="row-main" onClick={() => go({ at: 'hurts' })}>
        <b>{t('hurts.today', { parts: partNames(hurts) })}</b>
        <small>{used ? t('hurts.count', { n, used }) : t('hurts.count_none')}</small>
      </button>
      <IconButton
        icon="close"
        label={t('hurts.forget')}
        onClick={() => {
          setHurting([]);
          redraw();
        }}
      />
    </div>
  );
}
const Facts = ({ ex }: { ex: string }) => (
  <>
    {usedBy(exercise(ex), hurting()).map(p => (
      <small class="hurts-fact" key={p}>
        {fact(exercise(ex), p)}
      </small>
    ))}
  </>
);
/** At an exercise that uses what hurts: the facts, and the way to others. Nothing changes by itself. */
export function HurtsMark({ ex, k, item }: { ex: string; k?: number; item?: string }) {
  if (!usedBy(exercise(ex), hurting()).length) return null;
  return (
    <div class="hurts-mark" data-health>
      <Facts ex={ex} />
      <button
        type="button"
        class="link"
        aria-label={t('hurts.others_for', { what: nameOf(ex) })}
        onClick={() => go({ at: 'instead', ...(item ? { item } : { k: k! }) })}
      >
        {t('hurts.others')}
      </button>
    </div>
  );
}

/** k: a place in the plan. item: an exercise of the workout. */
export function InsteadSheet({ k, item }: { k?: number | undefined; item?: string | undefined }) {
  const w = desk()?.workout;
  const now: Pick<Item, 'ex'> | undefined = item ? w?.items.find(i => i.id === item) : S.draft?.items[k!];
  if (!now) return null;
  const e = exercise(now.ex);
  const hurts = hurting();
  const taken = (item ? (w?.items ?? []) : (S.draft?.items ?? [])).map(i => i.ex);
  const { rest, goal, list: found } = others(e, hurts, here(), taken);
  const name = goal ? muscleName(goal).toLowerCase() : '';
  const head = found.length ? (rest ? 'hurts.rest' : 'hurts.less') : goal ? 'hurts.none' : 'hurts.none_at_all';
  const act = (f: () => void) => () => {
    back();
    f();
  };
  return (
    <Sheet title={plainName(now.ex)}>
      <div class="instead" data-health>
        <Facts ex={now.ex} />
        <p>{t(head, { goal: name })}</p>
        <div class="menu">
          {found.map(o => {
            const lost = leftOut(e, o, hurts);
            return (
              <button type="button" key={o.id} onClick={act(() => (item ? swap(item, o.id) : swapInPlan('draft', k!, o.id)))}>
                <span>
                  <b>{plainName(o.id)}</b>
                  <InEnglish ex={o.id} />
                  <PracticeToo ex={o.id} />
                  {hurts.map(p => (
                    <small key={p}>{fact(o, p)}</small>
                  ))}
                  {lost.length > 0 && <small>{t('hurts.left_out', { muscles: lower(lost) })}</small>}
                </span>
              </button>
            );
          })}
          <button type="button" onClick={act(() => (item ? removeItem(item) : removeFromPlan('draft', k!)))}>
            {t('hurts.skip')}
          </button>
          <button type="button" onClick={back}>
            {t('hurts.keep')}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
