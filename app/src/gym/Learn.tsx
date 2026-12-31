// "Is this there?" after training in a gym whose equipment is not all known.
import { useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { gymName, partName } from '../i18n/names';
import { say } from '../shared/store';
import type { Workout } from '../workout/types';
import type { Gym } from './gym';
import { CARRIED, learn, used } from './used';

/** All of it is chosen already, so it takes one tap. */
export function Learn({ g, workouts }: { g: Gym | undefined; workouts: Workout[] }) {
  const [other, flip] = useState<string[]>([]);
  const [added, set] = useState(false);
  const parts = g && !added ? used(g, workouts) : [];
  // With nothing but what people carry there is nothing to ask.
  if (!g || parts.every(p => CARRIED.includes(p))) return null;
  const on = (p: string) => CARRIED.includes(p) === other.includes(p);
  const chosen = parts.filter(on);
  const add = () => {
    const back = learn(g.id, chosen);
    // What was left out is not asked again at once.
    set(true);
    say(t('gym.learned', { n: chosen.length, gym: gymName(g) }), () => {
      back();
      set(false);
    });
  };
  return (
    <section class="question">
      <h2>{t('gym.learn', { gym: gymName(g) })}</h2>
      <fieldset class="chips" aria-label={t('gym.equipment')}>
        {parts.map(p => (
          <button
            type="button"
            key={p}
            aria-pressed={on(p)}
            onClick={() => flip(other.includes(p) ? other.filter(o => o !== p) : [...other, p])}
          >
            {partName(p)}
          </button>
        ))}
      </fieldset>
      <button type="button" class="btn main" disabled={!chosen.length} onClick={add}>
        {t('gym.learn_add', { n: chosen.length })}
      </button>
      {!g.private && <p class="dim">{t('gym.learn_later')}</p>}
    </section>
  );
}
