// People who trained along on this phone: their sets, to hand over by link or code, and to delete.

import { useState } from 'preact/hooks';
import { canGive } from '../data/phone';
import { exercise } from '../exercises/exercises';
import { InEnglish } from '../exercises/InEnglish';
import { day, list, t } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { QR_LONGEST } from '../library/link';
import { Code } from '../library/ShareSheets';
import { shareLink } from '../shared/copy';
import { go } from '../shared/nav';
import { S } from '../shared/store';
import { Bar, Sheet } from '../shared/ui';
import { setsText } from '../shared/words';
import { doneSets } from '../workout/plan';
import type { Workout } from '../workout/types';
import { buddy, forget, known } from './buddies';
import { handLink } from './hand';

/** So many past trainings of one person are listed. */
const SHOWN = 5;
export const SetsOf = ({ w }: { w: Workout }) => (
  <ul class="plain done-sets">
    {known(w).map(i => (
      <li key={i.id}>
        <b>{nameOf(i.ex)}</b>
        <InEnglish ex={i.ex} />
        <small>{setsText(i)}</small>
      </li>
    ))}
  </ul>
);
export function BuddiesScreen() {
  return (
    <div class="screen">
      <Bar title={t('turns')} sub={t('buddies')} />
      <main class="scroll pad settings">
        <p class="dim">{t(S.buddies.length ? 'buddies.what' : 'buddies.none')}</p>
        {S.buddies.map(b => (
          <section key={b.id}>
            <h2 data-own>{b.name}</h2>
            <div class="lines">
              {b.past.slice(0, SHOWN).map(w => (
                <button type="button" class="line" key={w.id} onClick={() => go({ at: 'hand', buddy: b.id, id: w.id })}>
                  <span class="two">
                    {day(w.start)}
                    <small>{t('count.sets', { n: doneSets(w) })}</small>
                  </span>
                  <b>{t('hand')}</b>
                </button>
              ))}
            </div>
            <button type="button" class="link danger" onClick={() => forget(b)}>
              {t('delete')} <span data-own>{b.name}</span>
            </button>
          </section>
        ))}
      </main>
    </div>
  );
}
/** After a training: who else trained, with the way to give them their sets. */
export function TrainedAlong({ w }: { w: Workout }) {
  const all = S.buddies.flatMap(b =>
    b.past.filter(o => o.start < (w.end ?? w.start) && (o.end ?? o.start) > w.start).map(o => ({ b, o })),
  );
  if (!all.length) return null;
  return (
    <section class="pad settings">
      <h2>{t('hand.others')}</h2>
      <div class="lines">
        {all.map(({ b, o }) => (
          <button type="button" class="line" key={o.id} onClick={() => go({ at: 'hand', buddy: b.id, id: o.id })}>
            <span class="two">
              <span data-own>{b.name}</span>
              <small>{t('count.sets', { n: doneSets(o) })}</small>
            </span>
            <b>{t('hand')}</b>
          </button>
        ))}
      </div>
    </section>
  );
}
export function HandSheet({ buddy: id, id: which }: { buddy: string; id: string }) {
  const [qr, setQr] = useState(true);
  const b = buddy(id);
  const w = b?.past.find(o => o.id === which);
  if (!b || !w) return null;
  const link = handLink(w);
  const own = w.items.filter(i => exercise(i.ex).own).map(i => nameOf(i.ex));
  return (
    <Sheet title={t('hand.title', { name: b.name })}>
      <p>{t('hand.how')}</p>
      {link && qr && (link.length > QR_LONGEST ? <p>{t('hand.qr_long')}</p> : <Code text={link} />)}
      {link ? (
        <div class="pair">
          <button type="button" class="btn" onClick={() => void shareLink(link)}>
            {t(canGive() ? 'hand.share' : 'invite.copy_link')}
          </button>
          <button type="button" class="btn" aria-expanded={qr} onClick={() => setQr(!qr)}>
            {t('send.qr')}
          </button>
        </div>
      ) : (
        <p class="warn-text">{t('hand.too_long')}</p>
      )}
      {own.length > 0 && <p class="warn-text">{t('hand.own', { what: list(own) })}</p>}
      <SetsOf w={w} />
      <p class="dim">{t('hand.forever')}</p>
    </Sheet>
  );
}
