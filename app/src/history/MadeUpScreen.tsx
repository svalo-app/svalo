import { useState } from 'preact/hooks';
import { date, t } from '../i18n/i18n';
import { plainName } from '../i18n/names';
import { back, go } from '../shared/nav';
import { S, samples, update } from '../shared/store';
import { Bar, Icon } from '../shared/ui';
import { doneSets } from '../workout/plan';
import { keepAll, removeAll, suspects } from './madeup';

/** On every screen that shows made-up workouts: what they are, and one tap that ends it. */
export const MadeUpNote = () =>
  samples() ? (
    <div class="made-up-note">
      <p>{t('sample.note')}</p>
      <button type="button" class="btn small" onClick={() => showSamples(false)}>
        {t('sample.remove')}
      </button>
    </div>
  ) : null;
const showSamples = (on: boolean) =>
  update(s => {
    s.sampleFrom = on ? Date.now() : null;
  });

/** On the start screen as long as there is something to decide. */
export function MadeUpCard() {
  const n = suspects().length;
  if (!n) return null;
  return (
    <button type="button" class="row-main card-row" onClick={() => go({ at: 'madeUp' })}>
      <b>{t('madeup.found', { n })}</b>
      <small>{t('madeup.look')}</small>
    </button>
  );
}
export function MadeUpScreen() {
  const all = suspects();
  /** What the person changed; until then the certain ones are ticked. */
  const [changed, change] = useState<Record<string, boolean>>({});
  const on = (id: string, sure: boolean) => changed[id] ?? sure;
  const ids = all.filter(o => on(o.w.id, o.sure)).map(o => o.w.id);
  const rest = all.map(o => o.w.id).filter(id => !ids.includes(id));
  return (
    <div class="screen">
      <Bar title={t('madeup')} />
      <main class="scroll pad">
        {all.length ? (
          <ul class="rows">
            {all.map(({ w, sure }) => (
              <li key={w.id}>
                <button type="button" class="row-main" onClick={() => go({ at: 'past', id: w.id })}>
                  <b>{w.name}</b>
                  <small>
                    {`${date(w.start, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}, ${t('count.sets', { n: doneSets(w) })}`}
                  </small>
                  <small>{w.items.map(i => plainName(i.ex)).join(', ')}</small>
                  <small class={sure ? '' : 'warn-text'}>{t(sure ? 'madeup.sure' : 'madeup.unsure')}</small>
                </button>
                <button
                  type="button"
                  class="pick"
                  aria-pressed={on(w.id, sure)}
                  aria-label={t('madeup.tick', { name: w.name })}
                  onClick={() => change({ ...changed, [w.id]: !on(w.id, sure) })}
                >
                  {on(w.id, sure) && <Icon name="check" />}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p class="empty">{t('madeup.none')}</p>
        )}
      </main>
      {all.length > 0 && (
        <div class="dock">
          <button
            type="button"
            class="btn main"
            disabled={!ids.length}
            onClick={() => {
              if (!rest.length) back();
              removeAll(ids);
            }}
          >
            {t('madeup.remove', { n: ids.length })}
          </button>
          {rest.length > 0 && (
            <button
              type="button"
              class="btn"
              onClick={() => {
                if (!ids.length) back();
                keepAll(rest);
              }}
            >
              {t('madeup.keep', { n: rest.length })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
/** Beside the other data: only while there is something to show or nothing of one's own. */
export const SampleButton = () =>
  !S.mine.length && !S.sampleFrom ? (
    <section class="made-up-note">
      <p>{t('sample.what')}</p>
      <button type="button" class="btn small" onClick={() => showSamples(true)}>
        {t('sample.show')}
      </button>
    </section>
  ) : null;
