import { exercise } from '../exercises/exercises';
import { missing } from '../gym/gym';
import { list, t } from '../i18n/i18n';
import { plainName } from '../i18n/names';
import { fitted } from '../plans/fit';
import { fitsHere, OnlyHere } from '../plans/OnlyHere';
import { go } from '../shared/nav';
import { here, S, say, update } from '../shared/store';
import { Bar, Icon } from '../shared/ui';
import { deleteTemplate, editTemplate } from '../workout/actions';
import { lacking } from '../workout/HomeScreen';
import type { Planned } from '../workout/types';
import { GROUPS, idOf, READY, readyName, templateOf } from './ready';

const lacks = (items: Planned[]) => items.filter(i => missing(exercise(i.ex), here()).length).map(i => plainName(i.ex));

/** Adds templates and nothing else: no workouts, no weights. */
export function ReadyScreen() {
  /** As this gym allows it, when that is wanted. */
  const forHere = (r: (typeof READY)[number]) => (fitsHere() ? fitted(r.items, here()) : { items: r.items, swapped: 0 });
  const add = (r: (typeof READY)[number]) => {
    const o = { ...templateOf(r), items: structuredClone(forHere(r).items) };
    update(s => {
      s.templates = [...s.templates, o];
    });
    say(t('ready.added', { name: o.name }), () => {
      update(s => {
        s.templates = s.templates.filter(q => q.id !== o.id);
      });
    });
  };
  return (
    <div class="screen">
      <Bar title={t('ready')} />
      <main data-app class="scroll pad">
        <OnlyHere />
        {GROUPS.map(g => (
          <section key={g}>
            <h2>{t(`ready.group_${g}`)}</h2>
            {g === 'goal' && <p class="dim">{t('ready.one_goal')}</p>}
            <ul class="rows">
              {READY.filter(r => r.group === g).map(r => {
                // What was added stays as it is, whatever gym is chosen now. It may have been changed since, so a report covers it.
                const mine = S.templates.find(o => o.id === idOf(r));
                const on = !!mine;
                const { items, swapped } = mine ? { items: mine.items, swapped: 0 } : forHere(r);
                const no = lacking({ items });
                const what = (
                  <>
                    <b>{readyName(r)}</b>
                    {r.times && <small>{t('ready.times', { n: r.times })}</small>}
                    <small data-own={on || undefined}>{items.map(i => `${plainName(i.ex)} ${i.sets}×`).join(', ')}</small>
                    {swapped > 0 && <small>{t('ready.swapped', { n: swapped })}</small>}
                    {no > 0 && (
                      <small class="warn-text">
                        {fitsHere() && !mine
                          ? t('plans.none_close', { what: list(lacks(items)) })
                          : t('home.not_here', { n: no })}
                      </small>
                    )}
                  </>
                );
                return (
                  <li key={r.id}>
                    {mine ? (
                      <button type="button" class="row-main" onClick={() => editTemplate(mine)}>
                        {what}
                      </button>
                    ) : (
                      <label class="row-main" for={`ready-${r.id}`}>
                        {what}
                      </label>
                    )}
                    <button
                      type="button"
                      class="pick"
                      id={`ready-${r.id}`}
                      aria-pressed={on}
                      aria-label={t('ready.add', { name: readyName(r) })}
                      onClick={() => (on ? deleteTemplate(idOf(r)) : add(r))}
                    >
                      <Icon name={on ? 'check' : 'plus'} />
                    </button>
                  </li>
                );
              })}
            </ul>
            {g === 'goal' && (
              <button type="button" class="btn" onClick={() => go({ at: 'plans' })}>
                {t('plans')}
              </button>
            )}
          </section>
        ))}
      </main>
    </div>
  );
}
