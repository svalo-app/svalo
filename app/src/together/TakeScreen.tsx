// Sets a friend logged for this person, from a link or a code: to look at, and to add or not. A stranger may have written them, so this is never drawn into a report.
import { SHELL } from '../config';
import { day, list, t, time } from '../i18n/i18n';
import { plainName } from '../i18n/names';
import { InsideChat, OtherSvalo } from '../library/Elsewhere';
import { clean } from '../library/received';
import { back, close, routes, tab } from '../shared/nav';
import { gymNow, S, say, update } from '../shared/store';
import { Bar } from '../shared/ui';
import { insideApp } from '../sync/passkey';
import { doneSets } from '../workout/plan';
import { knows } from '../workout/weight';
import { SetsOf } from './BuddiesScreen';
import { type Handed, overlapping, sameSets } from './hand';

/** Into the person's own history. A second reading of the same code finds the workout by its id. */
function add({ workout }: Handed) {
  const old = S.mine.find(o => o.id === workout.id);
  const gym = S.gyms.some(g => g.id === workout.gym) ? workout.gym : gymNow().id;
  const { gym: _, ...rest } = workout;
  const bodyKg = old?.bodyKg ?? (knows(S.settings) ? S.settings.bodyKg : undefined);
  const w = { ...rest, ...(gym ? { gym } : {}), ...(bodyKg == null ? {} : { bodyKg }), ...(old?.hurt ? { hurt: old.hurt } : {}) };
  const { sampleFrom } = S;
  update(s => {
    s.mine = old ? s.mine.map(o => (o === old ? w : o)) : [w, ...s.mine];
    s.sampleFrom = null;
  });
  clean();
  say(t('take.added'), () =>
    update(s => {
      s.mine = old ? s.mine.map(o => (o.id === w.id ? old : o)) : s.mine.filter(o => o.id !== w.id);
      s.sampleFrom ??= sampleFrom;
    }),
  );
}
export function TakeScreen({ from }: { from: Handed }) {
  const { workout: w, unknown, usual } = from;
  const mine = S.mine.find(o => o.id === w.id);
  const same = mine && sameSets(mine, w);
  const other = mine ? undefined : overlapping(w);
  const inside = insideApp();
  const take = () => {
    add(from);
    if (S.live || routes.length > 2) close();
    else tab('history');
  };
  return (
    <div class="screen">
      <Bar title={t('take')} sub={`${day(w.start)} ${time(w.start)}`} />
      <main class="scroll pad">
        <p>{t('take.what', { n: doneSets(w) })}</p>
        {inside && <InsideChat />}
        {same && <p>{t('take.have')}</p>}
        {mine && !same && <p class="warn">{t('take.changed')}</p>}
        {other && <p class="warn">{t('take.overlaps', { time: time(other.start) })}</p>}
        {unknown > 0 && <p class="warn-text">{t('received.unknown', { n: unknown })}</p>}
        {usual.length > 0 && <p class="warn-text">{t('received.usual', { what: list(usual.map(plainName)) })}</p>}
        <h2 data-own>{w.name}</h2>
        <SetsOf w={w} />
        {!SHELL && !inside && <OtherSvalo />}
      </main>
      {!inside && w.items.length > 0 && !same && (
        <div class="dock">
          <button type="button" class="btn main" onClick={take}>
            {t(mine ? 'take.replace' : 'take.add')}
          </button>
          <button type="button" class="link centre" onClick={() => (routes.length > 1 ? back() : tab('home'))}>
            {t('take.no')}
          </button>
        </div>
      )}
    </div>
  );
}
