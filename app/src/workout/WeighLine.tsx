// Asks for the body weight in one line, where it helps. It never stands in the way.
import { useState } from 'preact/hooks';
import { num, t } from '../i18n/i18n';
import { KgField } from '../settings/BodyWeight';
import { back, go } from '../shared/nav';
import { S, say, update } from '../shared/store';
import { IconButton, Seg, Sheet, Switch } from '../shared/ui';
import { undecided } from '../sync/account';
import { offered } from './try';
import type { Workout } from './types';
import { asksWeight, skipWeight, stopAsking, weigh, weighBack } from './weigh';
import { bodyKnown } from './weight';

const save = (kg: number, finished?: string) => {
  const undo = weighBack(kg, finished);
  say(t('weigh.saved', { kg: num(kg) }), () => {
    undo();
  });
};
export function WeighLine({ w, after }: { w: Workout; after?: boolean }) {
  if (!asksWeight(w, after)) return null;
  const { bodyKg } = S.settings;
  const id = after ? w.id : undefined;
  return (
    <div class="weigh-line">
      <button type="button" class="row-main" onClick={() => go({ at: 'weigh', ...(id ? { id } : {}) })}>
        <b>{t('weigh.title')}</b>
        <small>{t('weigh.tap')}</small>
      </button>
      {bodyKnown && (
        <button type="button" class="btn small" data-own onClick={() => save(bodyKg, id)}>
          {t('weigh.still', { kg: num(bodyKg) })}
        </button>
      )}
      <IconButton icon="close" label={t('weigh.skip')} onClick={() => skipWeight(w.id)} />
    </div>
  );
}
export function WeighSheet({ id }: { id?: string | undefined }) {
  const w = id ? S.mine.find(o => o.id === id) : S.live?.workout;
  const [kg, set] = useState(bodyKnown ? S.settings.bodyKg : null);
  if (!w) return null;
  const here = !!w.gym && !!S.settings.weighAt[w.gym];
  return (
    <Sheet title={t('weigh.title')}>
      <KgField kg={kg} put={set} />
      <button
        type="button"
        class="btn main"
        disabled={kg == null}
        onClick={() => {
          back();
          save(kg!, id);
        }}
      >
        {t('save')}
      </button>
      <button
        type="button"
        class="link centre"
        onClick={() => {
          stopAsking(w);
          back();
        }}
      >
        {t(here ? 'weigh.stop_here' : 'weigh.stop')}
      </button>
    </Sheet>
  );
}
/** Once, before the first workout and after the set to try. Not while it is open whose data this is: the account may know the weight. */
export function WeighCard() {
  const [kg, set] = useState<number | null>(null);
  const close = () =>
    update(s => {
      s.settings.weighSeen = true;
    });
  if (bodyKnown || S.settings.weighSeen || S.live || undecided() || offered()) return null;
  return (
    <section class="question">
      <h2>{t('weigh.ask')}</h2>
      <p>{t('weigh.why')}</p>
      <KgField kg={kg} put={set} />
      <div class="pair">
        <button type="button" class="btn" onClick={close}>
          {t('weigh.later')}
        </button>
        <button type="button" class="btn" disabled={kg == null} onClick={() => weigh(kg!)}>
          {t('save')}
        </button>
      </div>
    </section>
  );
}
/** On the screen of a gym: whether a workout there asks, and when. */
export function WeighHere({ gym }: { gym: string }) {
  const at = S.settings.weighAt[gym];
  const put = (v?: 'start' | 'end') =>
    update(s => {
      const { [gym]: _, ...rest } = s.settings.weighAt;
      s.settings.weighAt = v ? { ...rest, [gym]: v } : rest;
    });
  return (
    <section>
      <h2>{t('weigh.title')}</h2>
      <Switch label={t('weigh.here')} on={!!at} set={v => put(v ? 'start' : undefined)} />
      {at && (
        <Seg
          label={t('weigh.when')}
          value={at}
          options={[
            ['start', t('weigh.at_start')],
            ['end', t('weigh.at_end')],
          ]}
          onPick={put}
        />
      )}
    </section>
  );
}
