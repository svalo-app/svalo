import { canGive, copySecret, giveLink } from '../data/phone';
import { t } from '../i18n/i18n';
import { say } from './store';

/** Whether it is in the clipboard now. A short message says it. secret: Android does not show it on the screen. */
export async function copyText(text: string, secret = false): Promise<boolean> {
  try {
    if (!(secret && (await copySecret(text)))) await navigator.clipboard.writeText(text);
    say(t('copied'));
    return true;
  } catch {
    say(t('copy_failed'));
    return false;
  }
}
/** Opens the phone's own window for sharing. Where there is none, or it was refused, the link is copied. */
export async function shareLink(link: string) {
  if (!canGive() || !(await giveLink(link))) await copyText(link);
}
