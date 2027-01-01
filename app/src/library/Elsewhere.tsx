// What came by link, opened where it does not belong: inside a chat app, or in a browser although Svalo is somewhere else.
import { APP_NAME } from '../config';
import { t } from '../i18n/i18n';
import { copyText } from '../shared/copy';
import { usualBrowser } from '../sync/passkey';
import { appLink } from './link';
import { receivedLink } from './received';

/** What is saved in a chat app's small browser gets lost. */
export const InsideChat = ({ link = receivedLink() }: { link?: string | null }) => (
  <section class="advice">
    <p>{t('received.inside', { browser: usualBrowser() })}</p>
    {link && (
      <button type="button" class="btn" onClick={() => void copyText(link)}>
        {t('invite.copy_link')}
      </button>
    )}
  </section>
);
/** Somebody whose Svalo is an app, or runs on another server, wants the template there. */
export function OtherSvalo() {
  const link = receivedLink();
  if (!link || matchMedia('(display-mode: standalone)').matches) return null;
  const apple = usualBrowser() === 'Safari';
  return (
    <section>
      <h2>{t('received.elsewhere', { app: APP_NAME })}</h2>
      <p class="dim">{t('received.paste')}</p>
      <div class="pair">
        <button type="button" class="btn" onClick={() => void copyText(link)}>
          {t('invite.copy_link')}
        </button>
        {!apple && (
          <a class="btn" href={appLink(link)}>
            {t('received.app')}
          </a>
        )}
      </div>
    </section>
  );
}
