// A phone for each: the code that the others read, and whether the phones hear of each other.
import { useState } from 'preact/hooks';
import { canGive } from '../data/phone';
import { t } from '../i18n/i18n';
import { Code } from '../library/ShareSheets';
import { shareLink } from '../shared/copy';
import { close, go } from '../shared/nav';
import { S } from '../shared/store';
import { attempt, signedIn } from '../sync/account';
import { closeRoom, newer, openRoom, roomLink, status } from './room';
import { canSeal } from './seal';

export function PhoneEach() {
  const [busy, setBusy] = useState(false);
  const link = S.live?.together?.link;
  if (!canSeal() || S.live?.later) return null;
  if (!link)
    return (
      <section class="stack">
        <h3>{t('sync.title')}</h3>
        <p>{t('sync.what')}</p>
        {signedIn() ? (
          <button
            type="button"
            class="btn wide"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await attempt(openRoom);
              setBusy(false);
            }}
          >
            {t('sync.start')}
          </button>
        ) : (
          <button type="button" class="btn wide" onClick={() => go({ at: 'account' })}>
            {t('sync.account')}
          </button>
        )}
      </section>
    );
  const text = roomLink(link);
  return (
    <section class="stack">
      <h3>{t('sync.title')}</h3>
      <p role="status">{t(`sync.${status}`)}</p>
      {newer && <p class="warn-text">{t('sync.newer')}</p>}
      {status !== 'over' && status !== 'gone' && (
        <>
          <p>{t('sync.scan')}</p>
          <Code text={text} />
          <button type="button" class="btn wide" onClick={() => void shareLink(text)}>
            {t(canGive() ? 'hand.share' : 'invite.copy_link')}
          </button>
          <p class="dim">{t('sync.all')}</p>
        </>
      )}
      <button
        type="button"
        class="link danger"
        onClick={() => {
          closeRoom();
          close();
        }}
      >
        {t(link.starter ? 'sync.end' : 'sync.leave')}
      </button>
    </section>
  );
}
