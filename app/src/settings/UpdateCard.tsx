// Says that an update is needed, on the start screen, in You and in What is new. Never during a workout. Closed, it comes back with the next version.
import { useState } from 'preact/hooks';
import { VERSION } from '../config';
import { t } from '../i18n/i18n';
import { S, say, update } from '../shared/store';
import { IconButton, Line, Switch } from '../shared/ui';
import { apk, asksAt, fetching, fetchPages, lookNow, startNewer, strangeSource, updateNow } from '../sync/update';
import type { Update } from './newest';

const closed = (u: Update) => S.settings.updateClosed === u.id;
const title = (u: Update) => t(u.must ? 'update.must' : 'update.needed');
/** sent: the file is on its way, and Android waits for a tap on it. */
const text = (u: Update, sent: boolean) => {
  const server = u.how === 'file' && strangeSource();
  const whose = server ? ` ${t('update.from', { server: server.replace(/^https:\/\//, '') })}` : '';
  if (sent) return t('update.open_file') + whose;
  const mb = u.how === 'fetch' ? Math.max(0.1, Math.round(u.bytes / 1e5) / 10) : 0;
  if (u.how === 'fetch' && fetching) return t('update.coming', { mb });
  if (u.must) return t('update.must_why') + (mb ? ` ${t('update.large', { mb })}` : whose);
  if (mb) return t('update.safe', { why: t('update.large', { mb }) });
  const why = u.how === 'file' ? t('update.replaces', { version: u.version, old: VERSION }) : t('update.ready');
  return t('update.safe', { why }) + whose;
};
const looked = async () => {
  const found = await lookNow();
  if (found !== 'new') say(t(found === 'none' ? 'update.none' : 'update.silent'));
  else if (S.live) say(t('update.ready'));
};
function useTake(u: Update | null) {
  const [sent, setSent] = useState('');
  const take = () => {
    if (u?.how === 'start') return startNewer();
    if (u?.how === 'fetch') return void fetchPages();
    if (u?.how !== 'file') return void looked();
    setSent(u.id);
    window.open(apk(), '_blank');
  };
  return [sent !== '' && sent === u?.id, take] as const;
}

export function UpdateCard() {
  const u = updateNow();
  const [sent, take] = useTake(u);
  if (!u || S.live || closed(u)) return null;
  return (
    <section class="question update" role="status">
      <div class="split-row">
        <h2>{title(u)}</h2>
        <IconButton
          icon="close"
          label={t('app.hide')}
          onClick={() =>
            update(s => {
              s.settings.updateClosed = u.id;
            })
          }
        />
      </div>
      <p>{text(u, sent)}</p>
      {(u.how !== 'wait' || S.settings.noLook) && (
        <button type="button" class="btn main" disabled={u.how === 'fetch' && fetching} onClick={take}>
          {t(({ file: 'app.download', fetch: 'update.get', start: 'update.start', wait: 'update.look' } as const)[u.how])}
        </button>
      )}
    </section>
  );
}
/** In the settings, for whoever closed the card. */
export function UpdateLine() {
  const u = updateNow();
  const [sent, take] = useTake(u);
  return u && !S.live && closed(u) ? <Line label={title(u)} sub={text(u, sent)} onClick={take} /> : null;
}
/** The Android app only: a browser looks for its own newer files whatever is set here. */
export function LookForNewer() {
  const [busy, setBusy] = useState(false);
  const at = asksAt().map(a => a.replace(/^https:\/\//, ''));
  if (!at.length) return null;
  const off = !!S.settings.noLook;
  const ask = () => {
    setBusy(true);
    void looked().finally(() => setBusy(false));
  };
  return (
    <section>
      <UpdateCard />
      <Switch
        label={t('update.looks')}
        on={!off}
        set={v =>
          update(s => {
            if (v) delete s.settings.noLook;
            else s.settings.noLook = true;
          })
        }
      />
      <p class="dim">{off ? t('update.looks_off') : t('update.looks_at', { server: at.join(', ') })}</p>
      <button type="button" class="btn" disabled={busy} onClick={ask}>
        {t('update.look')}
      </button>
    </section>
  );
}
