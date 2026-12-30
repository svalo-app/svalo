// Logging from the lock screen: a choice, only in the Android app. Android's own question comes when it is switched on, not before.
import { useEffect, useState } from 'preact/hooks';
import { APPLE, SHELL } from '../config';
import { lockAllowed, lockSettings } from '../data/phone';
import { t } from '../i18n/i18n';
import { S, type Settings, update } from '../shared/store';
import { More, Seg } from '../shared/ui';

export function LockChoice() {
  const { lock } = S.settings;
  const [blocked, block] = useState(false);
  useEffect(() => {
    if (!SHELL || APPLE) return;
    // Also after coming back from Android's settings.
    const look = () => {
      if (!document.hidden && S.settings.lock !== 'off') void lockAllowed().then(on => block(!on));
    };
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  if (!SHELL || APPLE) return null;
  const pick = async (v: Settings['lock']) => {
    update(s => {
      s.settings.lock = v;
    });
    block(v !== 'off' && !(await lockAllowed(true)));
  };
  return (
    <section>
      <h2>{t('lock.title')}</h2>
      <Seg
        label={t('lock.title')}
        value={lock}
        options={(['off', 'full', 'quiet'] as const).map(v => [v, t(`lock.${v}`)])}
        onPick={v => void pick(v)}
      />
      {blocked && lock !== 'off' ? (
        <div class="warn tip">
          <p>{t('lock.blocked')}</p>
          <button type="button" class="btn small" onClick={() => void lockSettings()}>
            {t('lock.allow')}
          </button>
        </div>
      ) : (
        lock !== 'off' && <p class="dim">{t(lock === 'full' ? 'lock.seen_full' : 'lock.seen_quiet')}</p>
      )}
      <More label={t('how_it_works')}>
        <p>{t('lock.what')}</p>
        <p>{t('lock.alone')}</p>
      </More>
    </section>
  );
}
