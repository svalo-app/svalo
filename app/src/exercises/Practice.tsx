// The mark "Takes practice" (difficulty tags, 25 December).
import { t } from '../i18n/i18n';
import { exercise } from './exercises';

/** What an exercise asks for besides strength, in a few words. */
export const Practice = ({ ex }: { ex: string }) => {
  const why = exercise(ex).practice;
  return why ? (
    <p class="practice">
      <b>{t('practice')}</b> {t(`practice.${why}`)}
    </p>
  ) : null;
};
/** The same beside an exercise that is offered instead of another. */
export const PracticeToo = ({ ex }: { ex: string }) => (exercise(ex).practice ? <small> {t('practice')}</small> : null);
