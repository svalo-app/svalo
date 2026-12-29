// Who reads a message: the choice for people outside the official server, and the switch that keeps their name out of it.
import { useEffect } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { redraw } from '../shared/store';
import { Seg, Switch } from '../shared/ui';
import { signedIn } from '../sync/account';
import { ApiError } from '../sync/api';
import { type Choice, choice, choose, makersHost, mayChoose, receivers } from './makers';
import { askSent, hideName, hidesName, mayHide } from './outbox';

export function WhoReads() {
  const to = receivers();
  return (
    <>
      {mayChoose() && (
        <>
          <h3>{t('feedback.to')}</h3>
          <Seg
            label={t('feedback.to')}
            value={choice()}
            options={(['makers', 'owner', 'both'] as Choice[]).map(c => [c, t(`feedback.to_${c}`)])}
            onPick={c => {
              choose(c);
              redraw();
            }}
          />
        </>
      )}
      {to.includes('makers') && <p class="dim">{t('feedback.makers', { to: makersHost() })}</p>}
      {to.includes('owner') && <ShowsName />}
    </>
  );
}
function ShowsName() {
  const signed = !!signedIn() && !signedIn()!.out;
  const may = mayHide();
  useEffect(() => {
    // Asked until the server says that it can. An older one, or no connection: no switch.
    if (signed && !may)
      askSent().then(redraw, e => {
        if (!(e instanceof ApiError)) throw e;
      });
  }, [signed]);
  if (!signed) return <p class="dim">{t('feedback.no_account')}</p>;
  return (
    <>
      {may && (
        <Switch
          label={t('feedback.show_name')}
          on={!hidesName()}
          set={on => {
            hideName(!on);
            redraw();
          }}
        />
      )}
      <p class="dim">{t(hidesName() ? 'feedback.who_nameless' : 'feedback.who')}</p>
    </>
  );
}
