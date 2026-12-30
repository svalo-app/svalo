// Google's backup of the Android app, or the iPhone's own backup: asked once with nothing picked, changed in the settings, needed by nothing.
import { useMemo, useState } from 'preact/hooks';
import { APPLE } from '../config';
import { chooseCloud, cloudTooBig } from '../data/backup';
import { t } from '../i18n/i18n';
import { S } from '../shared/store';
import { More, Switch } from '../shared/ui';
import { androidNow } from '../shared/version';
import { undecided } from '../sync/account';

/** Android 8 cannot ask for encryption, so there it is not offered. Nor while it is open whose data this is. In a browser the version is ''. */
const cloudAble = () => (APPLE || Number.parseInt(androidNow(), 10) >= 9) && !undecided();
/** The same questions in the words of the phone. */
const words = (key: 'ask' | 'label' | 'off' | 'what') => t(APPLE ? `cloud.iphone_${key}` : `cloud.${key}`);

export function CloudCard() {
  if (!cloudAble() || S.settings.cloud) return null;
  return (
    <section class="question">
      <h2>{words('ask')}</h2>
      <p>{words('what')}</p>
      <div class="pair">
        <button type="button" class="btn" onClick={() => void chooseCloud(false)}>
          {t('cloud.no')}
        </button>
        <button type="button" class="btn" onClick={() => void chooseCloud(true)}>
          {t('cloud.yes')}
        </button>
      </div>
    </section>
  );
}
export function CloudSwitch() {
  const { cloud } = S.settings;
  const [ended, end] = useState(false);
  const big = useMemo(() => !APPLE && cloud === 'yes' && cloudTooBig(), [cloud]);
  if (!cloudAble()) return null;
  return (
    <section>
      <Switch
        label={words('label')}
        on={cloud === 'yes'}
        set={v => {
          end(!v);
          void chooseCloud(v);
        }}
      />
      {big ? <p class="warn">{t('cloud.big')}</p> : ended && cloud !== 'yes' && <p class="dim">{words('off')}</p>}
      <More label={t('how_it_works')}>
        <p>{t('cloud.when')}</p>
        <p>{words('what')}</p>
      </More>
    </section>
  );
}
