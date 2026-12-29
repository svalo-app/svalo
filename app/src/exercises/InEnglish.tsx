import { englishName } from '../i18n/names';

/** The English name under a translated one, so that a wrong translation can't hide which exercise is meant. Nothing when they are the same. */
export const InEnglish = ({ ex }: { ex: string }) => {
  const name = englishName(ex);
  return name ? (
    <small class="in-english" lang="en">
      {name}
    </small>
  ) : null;
};
