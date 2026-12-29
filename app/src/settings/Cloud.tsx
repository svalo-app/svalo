// Google's backup of the Android app: asked once with nothing picked, changed in the settings, needed by nothing.
import { useMemo, useState } from 'preact/hooks';
import { chooseCloud, cloudTooBig } from '../data/backup';
import { t } from '../i18n/i18n';
import { S } from '../shared/store';
import { More, Switch } from '../shared/ui';
import { androidNow } from '../shared/version';
import { undecided } from '../sync/account';

/** Android 8 cannot ask for encryption, so there it is not offered. Nor while it is open whose data this is. In a browser the version is ''. */
const cloudAble = () => Number.parseInt(androidNow(), 10) >= 9 && !undecided();

export function CloudCard() {
  if (!cloudAble() || S.settings.cloud) return null;
  return (
    <section class="question">
      <h2>{t('cloud.ask')}</h2>
      <p>{t('cloud.what')}</p>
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
  const big = useMemo(() => cloud === 'yes' && cloudTooBig(), [cloud]);
  if (!cloudAble()) return null;
  return (
    <section>
      <Switch
        label={t('cloud.label')}
        on={cloud === 'yes'}
        set={v => {
          end(!v);
          void chooseCloud(v);
        }}
      />
      {big ? <p class="warn">{t('cloud.big')}</p> : ended && cloud !== 'yes' && <p class="dim">{t('cloud.off')}</p>}
      <More label={t('how_it_works')}>
        <p>{t('cloud.when')}</p>
        <p>{t('cloud.what')}</p>
      </More>
    </section>
  );
}
