import { day, facts, t } from '../i18n/i18n';
import { back, go } from '../shared/nav';
import { S } from '../shared/store';
import { Icon, Sheet } from '../shared/ui';
import { differences, keepBoth, keepMine, mineOf, takeOther } from './asides';

/** On the start screen until a choice is made. */
export const Asides = () => (
  <>
    {S.asides.map(a => (
      <button type="button" class="row-main card-row" key={a.id} onClick={() => go({ at: 'aside', id: a.id })}>
        <b>{t('aside.title', { name: mineOf(a)?.name ?? a.other.name })}</b>
        <small>{facts(a.kind === 'template' ? t('aside.template') : day(a.other.start), t('aside.choose'))}</small>
      </button>
    ))}
  </>
);
export function AsideSheet({ id }: { id: string }) {
  const a = S.asides.find(o => o.id === id);
  if (!a) return null;
  const rows = differences(a);
  const then = (f: typeof keepMine) => () => {
    back();
    f(a);
  };
  return (
    <Sheet title={t('aside.title', { name: mineOf(a)?.name ?? a.other.name })}>
      {rows.length ? (
        <table class="versus">
          <thead>
            <tr>
              <td />
              <th scope="col">{t('aside.here')}</th>
              <th scope="col">{t('aside.other')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.what}>
                <th scope="row">{r.what}</th>
                <td>{r.mine}</td>
                <td>{r.other}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>{t('aside.small')}</p>
      )}
      <button type="button" class="btn main" onClick={then(keepMine)}>
        <Icon name="check" />
        {t('aside.keep')}
      </button>
      <button type="button" class="btn" onClick={then(takeOther)}>
        {t('aside.take')}
      </button>
      {a.kind === 'template' && (
        <button type="button" class="btn" onClick={then(keepBoth)}>
          {t('aside.both')}
        </button>
      )}
    </Sheet>
  );
}
