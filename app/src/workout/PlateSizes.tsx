// The plates a gym has, to tap on and off: beside the switch in the settings and among the weights of the gym.
import { num, t } from '../i18n/i18n';
import { gymName } from '../i18n/names';
import { S } from '../shared/store';
import { platesHere, SIZES, switchPlate } from './plates';

/** Nothing until somebody wants to see which plates go on. */
export function PlateSizes({ gym }: { gym: { id: string; name: string } }) {
  if (!S.settings.plates.on) return null;
  const name = gymName(gym);
  const here = platesHere(gym.id);
  return (
    <section>
      <h2>{name ? t('plates.in', { gym: name }) : t('plates.there')}</h2>
      <div class="chips sizes" role="group" aria-label={t('plates.there')}>
        {SIZES.map(kg => (
          <button type="button" key={kg} aria-pressed={here.includes(kg)} onClick={() => switchPlate(kg, gym.id)}>
            {num(kg)}
          </button>
        ))}
      </div>
    </section>
  );
}
