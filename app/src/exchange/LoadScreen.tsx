// Workouts from another app: what was understood, what was not, and one button to add them.

import { useMemo, useRef, useState } from 'preact/hooks';
import { ExerciseList } from '../exercises/ExerciseList';
import { InEnglish } from '../exercises/InEnglish';
import { openAt } from '../history/HistoryScreens';
import { date, facts, t } from '../i18n/i18n';
import { gymName, nameOf } from '../i18n/names';
import { back, go, tab } from '../shared/nav';
import { gymNow, redraw, S, say, update } from '../shared/store';
import { Bar, Icon, Seg } from '../shared/ui';
import { byHand, exercisesIn, helpOf, keep, type Links, link, minus, plan, readFiles } from './load';
import { guesses, title } from './match';
import type { Other, Unit } from './other';
import { saveTable } from './save';

/** The file being looked at. It stays while an exercise is picked on another screen. */
let now: { other: Other; links: Links; unit: Unit; gym: string; added?: () => void } | null = null;
/** Shows workouts of another app before they are added. added: after they were. */
export function lookAt(other: Other, added?: () => void) {
  const links = link(other, S.settings.matched);
  now = { other, links, unit: other.unit ?? 'kg', gym: gymNow().id, ...(added ? { added } : {}) };
  go({ at: 'load' });
}

/** The two buttons in the settings. */
export function Exchange() {
  const file = useRef<HTMLInputElement>(null);
  const load = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (!files.length) return;
    say(t('load.reading'));
    const other = await readFiles(files);
    if (file.current) file.current.value = '';
    if (!other) return say(t('load.nothing'));
    lookAt(other);
  };
  return (
    <section>
      <h2>{t('load.apps')}</h2>
      <div class="pair">
        <button type="button" class="btn" onClick={() => file.current?.click()}>
          {t('load.open')}
        </button>
        <button type="button" class="btn" disabled={!S.mine.length} onClick={() => void saveTable()}>
          {t('load.save')}
        </button>
      </div>
      <input
        ref={file}
        type="file"
        multiple
        accept=".csv,.fit,.zip,text/csv,application/zip,application/octet-stream"
        hidden
        onChange={e => void load(e.currentTarget.files)}
      />
    </section>
  );
}
const set = (f: (o: NonNullable<typeof now>) => void) => {
  if (now) f(now);
  redraw();
};
const pick = (name: string, ex: string) =>
  set(o => {
    o.links = { ...o.links, [name]: ex };
  });

export function LoadScreen() {
  const all = useMemo(() => (now ? exercisesIn(now.other) : []), [now?.other]);
  // What was not recognised at first stays on top while it is being answered, so that nothing jumps away under the finger.
  const asked = useMemo(() => new Set(all.filter(e => !now?.links[e.name]).map(e => e.name)), [all]);
  if (!now)
    return (
      <div class="screen">
        <Bar title={t('load.title')} />
        <main class="scroll pad">
          <p class="empty">{t('load.nothing')}</p>
        </main>
      </div>
    );
  const { other, links, unit, gym, added } = now;
  const p = plan(other, links, unit, gym);
  const fresh = p.workouts.length - p.more;
  const days = other.workouts.map(w => w.start);
  const month = (at: number) => date(at, { day: 'numeric', month: 'short', year: 'numeric' });
  const add = () => {
    const undo = keep(p.workouts);
    const before = S.settings.matched;
    update(s => {
      s.settings.matched = { ...before, ...byHand(links) };
    });
    now = null;
    added?.();
    // Usually they are older than this month, which would look as if nothing had come.
    openAt(Math.max(...p.workouts.map(w => w.start)));
    tab('history');
    say(fresh ? t('load.added', { n: fresh }) : t('load.updated', { n: p.more }), () => {
      undo();
      update(s => {
        s.settings.matched = before;
      });
    });
  };
  const row = ({ name, sets }: { name: string; sets: number }) => {
    const ex = links[name];
    return (
      <li key={name}>
        <button type="button" class="row-main" onClick={() => go({ at: 'loadPick', name })}>
          <b>{title(name)}</b>
          <small>{facts(t('count.sets', { n: sets }), ex ? nameOf(ex) : t('load.left_out'))}</small>
          {ex && <InEnglish ex={ex} />}
          {ex && minus(other, name, ex) && (
            <small>{t('load.minus', { what: helpOf(ex) ? nameOf(helpOf(ex)!) : t('weight.none') })}</small>
          )}
        </button>
        {ex ? (
          <button type="button" class="btn small" onClick={() => pick(name, '')}>
            {t('load.leave')}
          </button>
        ) : (
          <button type="button" class="btn small" onClick={() => go({ at: 'loadPick', name })}>
            {t('load.pick')}
          </button>
        )}
        {!ex && guesses(name).length > 0 && (
          <div class="chips guesses">
            {guesses(name).map(g => (
              <button type="button" key={g} onClick={() => pick(name, g)}>
                {nameOf(g)}
                <InEnglish ex={g} />
              </button>
            ))}
          </div>
        )}
      </li>
    );
  };
  const unknown = all.filter(e => asked.has(e.name));
  const sure = all.filter(e => !asked.has(e.name));
  return (
    <div class="screen">
      <Bar close title={t('load.title')} sub={`${month(Math.min(...days))} – ${month(Math.max(...days))}`} />
      <main class="scroll pad settings">
        <dl class="counts">
          <Count name={t('load.workouts')} n={fresh} />
          {p.more > 0 && <Count name={t('load.more')} n={p.more} />}
          <Count name={t('load.sets')} n={p.sets} />
          {p.here > 0 && <Count name={t('load.here')} n={p.here} />}
          {p.out > 0 && <Count name={t('load.out')} n={p.out} />}
          {other.warm > 0 && <Count name={t('load.warm')} n={other.warm} />}
          {other.unread > 0 && <Count name={t('load.unread')} n={other.unread} />}
        </dl>
        {!other.unit && (
          <section>
            <h2>{t('load.unit')}</h2>
            <Seg
              label={t('load.unit')}
              value={unit}
              options={[
                ['kg', 'kg'],
                ['lb', 'lb'],
              ]}
              onPick={u =>
                set(o => {
                  o.unit = u;
                })
              }
            />
          </section>
        )}
        <section>
          <h2>{t('gyms.title')}</h2>
          <div class="chips" role="group" aria-label={t('gyms.title')}>
            {[...S.gyms.map(g => [g.id, gymName(g)] as const), ['other', t('gym.other')] as const].map(([id, name]) => (
              <button
                type="button"
                key={id}
                aria-pressed={gym === id}
                onClick={() =>
                  set(o => {
                    o.gym = id;
                  })
                }
              >
                {name}
              </button>
            ))}
          </div>
        </section>
        {unknown.length > 0 && (
          <section>
            <h2>{t('load.unknown')}</h2>
            <ul class="rows links">{unknown.map(row)}</ul>
          </section>
        )}
        {sure.length > 0 && (
          <section>
            <h2>{t('load.known')}</h2>
            <ul class="rows links">{sure.map(row)}</ul>
          </section>
        )}
      </main>
      <div class="dock">
        <button type="button" class="btn main" disabled={!p.workouts.length} onClick={add}>
          <Icon name="plus" />
          {fresh || !p.more ? t('load.add', { n: fresh }) : t('load.update', { n: p.more })}
        </button>
      </div>
    </div>
  );
}
const Count = ({ name, n }: { name: string; n: number }) => (
  <div>
    <dt>{name}</dt>
    <dd>{n}</dd>
  </div>
);
/** Which of our exercises this one is. */
export function LoadPickScreen({ name }: { name: string }) {
  const [regions, setRegions] = useState<string[]>([]);
  return (
    <div class="screen">
      <Bar close title={title(name)} />
      <main class="scroll pad">
        <ExerciseList
          regions={regions}
          setRegions={setRegions}
          plain
          naming={title(name)}
          verb="load.pick_this"
          icon="check"
          onPick={ex => {
            pick(name, ex);
            back();
          }}
        />
      </main>
    </div>
  );
}
