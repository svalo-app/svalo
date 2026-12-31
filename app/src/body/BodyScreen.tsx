// The body in two ways: what was trained, and what got stronger.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Goals } from '../focus/Goals';
import { MadeUpNote } from '../history/MadeUpScreen';
import { monthStart, PERIODS, type Period, unitOf } from '../history/periods';
import { lifts, MONTH_NEEDS, together } from '../history/strength';
import { change, day, t } from '../i18n/i18n';
import { muscleName, nameOf } from '../i18n/names';
import { go } from '../shared/nav';
import { Icon, IconButton, Seg, TellButton } from '../shared/ui';
import type { Workout } from '../workout/types';
import { Figure, Legend, MissingLegend, StrongerLegend } from './Figure';
import { look, monthName, point, sharePicture, show, sides } from './look';
import { AllTogether, LiftList, setShort } from './Stronger';
import { view } from './share';
import { latest, share, useShown } from './shown';
import { Strip, Trained } from './Trained';

/** At the start of a month there is nothing to compare yet, so until then it is the month before. */
function compared(list: Workout[]) {
  const now = monthStart(Date.now());
  return list.filter(w => w.start >= now).length < MONTH_NEEDS ? monthStart(now, -1) : now;
}

export function BodyScreen() {
  // A muscle picked the last time the tab was open says nothing now.
  useState(() => {
    look.muscle = null;
  });
  const { list, trained, goals, wanted, now, all, strong, caption } = useShown();
  const { side, period: p, muscle: sel } = look;
  const at = look.month ?? latest(list);
  const showMonth = (m: number) => show({ month: m === latest(list) ? null : m });
  const below = useRef<HTMLElement>(null);
  // Another side or another muscle is another page, read from its top.
  useEffect(() => below.current?.scrollTo(0, 0), [side, sel]);

  const today = new Date().setHours(0, 0, 0, 0);
  const against = compared(list);
  const trend = useMemo(
    () => (trained || goals ? null : together(list, Date.now(), sel ?? undefined, against)),
    [list, today, trained, goals, sel, against],
  );

  const title = p === 'month' ? monthName(at) : now.last ? `${now.last.name}, ${day(now.last.start)}` : t(`period.${p}`);
  const send = async () => {
    const figure = await view();
    if (!figure) return;
    const risen = lifts(list, Date.now()).filter(l => l.says === 'up');
    const long = together(list, Date.now());
    // Next to an earlier month, what got stronger since would be mixed up with it.
    const fits = risen.length > 0 && (!trained || p !== 'month' || at === latest(list));
    const since = long?.year ? t('strong.up_since', { day: day(long.from, true) }) : t('strong.up_three');
    const span = long?.year ? t('strong.since', { day: day(long.from, true) }) : t('strong.three');
    const n = trained ? now.workouts.length : list.filter(w => w.start >= (long?.from ?? 0)).length;
    sharePicture({
      figure,
      words: {
        title: trained ? title : span,
        line: t('body.workouts', { n }),
        list: fits ? { head: since, rows: risen.map(l => [nameOf(l.ex), setShort(l, l.late.set)]) } : undefined,
      },
      percent: risen.map(l => [nameOf(l.ex), l.percent == null ? '' : change(l.percent)]),
    });
  };
  const steps = trained && p === 'month';
  return (
    <div class="screen body-screen">
      <div class="stage">
        <Figure
          open={({ second, close }) => go({ at: 'figure', back: second, ...(close === undefined ? {} : { close }) })}
          styled
          legend
          stronger={!trained && !goals}
          missing={goals}
          top={66}
          effort={trained ? now.colours : strong}
          selected={sel}
          caption={caption}
          label={t('body.map')}
        />
        <div class="stage-top">
          <Seg
            label={t('body.side')}
            value={side}
            options={sides().map(k => [k, t(`body.${k}`)])}
            onPick={k => show({ side: k })}
          />
          <TellButton />
        </div>
        <div class="stage-foot">
          {trained ? <Legend full={PERIODS[p].full} unit={unitOf(p)} /> : goals ? <MissingLegend /> : <StrongerLegend />}
        </div>
      </div>
      <main class="scroll pad" ref={below}>
        <MadeUpNote />
        {trained && (
          <Seg
            label={t('body.period')}
            value={p}
            options={(Object.keys(PERIODS) as Period[]).map(k => [k, t(`period.${k}`)])}
            onPick={k => show({ period: k })}
          />
        )}
        {goals ? (
          <Goals wanted={wanted} sel={sel} toggle={point} />
        ) : (
          <>
            <div class="body-head">
              {steps && <IconButton icon="back" label={t('history.earlier')} onClick={() => showMonth(monthStart(at, -1))} />}
              <div>
                <h2>{trained ? title : t(sel ? 'strong.muscle' : 'strong.all')}</h2>
                {trained ? (
                  <small>{t('body.workouts', { n: now.workouts.length })}</small>
                ) : (
                  trend && <small>{t('strong.compared', { n: trend.exercises })}</small>
                )}
              </div>
              {steps && at < monthStart(Date.now()) && (
                <IconButton icon="next" label={t('history.later')} onClick={() => showMonth(monthStart(at, 1))} />
              )}
              {(!trained || now.workouts.length > 0) && (
                <button type="button" class="btn small" onClick={send}>
                  <Icon name="share" />
                  {t('picture.share')}
                </button>
              )}
            </div>
            {sel && (
              <div class="picked one">
                <h2>{muscleName(sel)}</h2>
                <button type="button" class="btn small" onClick={() => point(null)}>
                  {t('body.all_muscles')}
                </button>
              </div>
            )}
            {steps && <Strip month={at} muscle={sel} onPick={showMonth} />}
            {trained ? (
              <Trained p={p} now={now} sel={sel} toggle={point} ask={() => show({ side: 'stronger' })} />
            ) : (
              <>
                <AllTogether trend={trend} month={against} />
                <LiftList all={sel ? all.filter(l => share(l, sel)) : all} />
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
