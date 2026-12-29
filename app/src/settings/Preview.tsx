// One live picture on top of a page of settings: it changes with every tap below it. All numbers are made up.
import { BAR_KG } from '../config';
import { num, t } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { S } from '../shared/store';
import { also, clock, LEFT, unit } from '../shared/words';
import { restFor } from '../workout/defaults';
import { onEachSide, platesHere } from '../workout/plates';
import { toShown } from '../workout/weight';
import { FlatBody } from './pictures';

const SQUAT = 'back-squat';
const PRESS = 'dumbbell-bench-press';
const KG = 100;
const REPS = 5;
/** A set as the workout shows it. */
export function SetPreview() {
  const s = S.settings;
  const plates = onEachSide((KG - BAR_KG) / 2, platesHere()).plates;
  return (
    <div class="tried-out" role="img" aria-label={t('settings.preview')}>
      <div class="tried-set">
        <b>{nameOf(SQUAT)}</b>
        <div class="tried-numbers">
          <span>
            <b>{num(toShown(KG, 'barbell', s.weight, BAR_KG))}</b>
            <small>{unit({ load: 'barbell' }, s.weight)}</small>
          </span>
          <span>
            <b>{num(REPS)}</b>
            <small>{t('reps')}</small>
          </span>
        </div>
        <small>{s.plates.on ? `${t('plates.each')} ${plates.map(kg => num(kg)).join(' + ')}` : also(SQUAT, KG, BAR_KG)}</small>
        <small>{`${nameOf(PRESS)}: ${`${num(24)} ${unit({ load: 'pair' }, s.weight)}`.replace(/ /g, '\u00a0')}`}</small>
        {s.ask !== 'never' && (
          <div class="tried-row">
            <small>{t(s.ask === 'every' ? 'settings.asks_every' : 'settings.asks_last')}</small>
            <small>{LEFT.map(n => n).join(' ')}</small>
          </div>
        )}
        {s.rest !== 'off' && (
          <div class="tried-row">
            <small>{t(s.rest === 'auto' ? 'settings.rests_auto' : 'settings.rests_hand')}</small>
            <span class="tried-btn">{clock((s.restSeconds || restFor(SQUAT, REPS)) * 1000)}</span>
          </div>
        )}
      </div>
    </div>
  );
}
const WORKED = { chest: 0.85, shoulders: 0.6, biceps: 0.45, abs: 0.3, quads: 1 };
/** A little of Home: the ground, the body and the main button. */
export const HomePreview = () => (
  <div class="tried-out" role="img" aria-label={t('settings.preview')}>
    <div class="tried-home">
      <svg viewBox="0 0 60 104" aria-hidden="true">
        <FlatBody side="front" x={30} y={2} worked={WORKED} />
      </svg>
      <div>
        <b>{t('home.week')}</b>
        <span class="tried-btn">{t('home.start')}</span>
      </div>
    </div>
  </div>
);
