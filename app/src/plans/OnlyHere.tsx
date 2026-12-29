// The offer to take only what the gym has, on both screens that make templates: plans by goal and the ready-made ones.
import { type Answers, anything } from '../gym/gym';
import { t } from '../i18n/i18n';
import { gymName } from '../i18n/names';
import { go } from '../shared/nav';
import { gymNow, here, redraw } from '../shared/store';
import { Line, Switch } from '../shared/ui';

/** Kept while the app is open. On from the start, because a plan that cannot be done here helps nobody. */
let only = true;
/** Without a gym nothing is known to be missing. */
const known = () => !!gymNow().name;
/** What a plan may use now. */
export const kitForPlans = (): Answers => (only ? here() : anything());
/** Whether something may have been swapped for this gym. */
export const fitsHere = () => only && known();

export function OnlyHere() {
  const gym = gymNow();
  return (
    <div class="only-here">
      <Line label={t('plans.gym')} value={gymName(gym) || t('plans.any_gym')} own onClick={() => go({ at: 'gyms' })} />
      {known() ? (
        <Switch
          label={t('plans.only_here')}
          on={only}
          set={on => {
            only = on;
            redraw();
          }}
        />
      ) : (
        <p class="dim">{t('plans.no_gym')}</p>
      )}
    </div>
  );
}
