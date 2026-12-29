// The accent colours to pick from. Each stands there as the main button would look in it.
import { t } from '../i18n/i18n';
import { type Accent, accentFor, darkNow, HEX, isOffer, OFFERS } from '../shared/accent';
import { S, update } from '../shared/store';

const pick = (accent: string) =>
  update(s => {
    s.settings.accent = accent;
  });
const look = ({ accent, on, faint }: Accent) => ({
  background: accent,
  color: on,
  borderColor: faint ? 'var(--ink)' : 'transparent',
});
export function AccentChoice() {
  const { accent } = S.settings;
  const theme = darkNow() ? 'dark' : 'light';
  const own = accent && HEX.test(accent) ? accent : '';
  const now = own ? '' : isOffer(accent) ? accent : 'gold';
  const colour = (choice: string) => accentFor(choice, theme);
  return (
    <div class="accents" role="group" aria-label={t('settings.accent')}>
      {OFFERS.map(o => (
        <button type="button" key={o} aria-pressed={o === now} style={look(colour(o))} onClick={() => pick(o)}>
          {t(`accent.${o}`)}
        </button>
      ))}
      <label class={own ? 'on' : ''} style={own ? look(colour(own)) : undefined}>
        {t('accent.own')}
        <input type="color" value={own || colour('gold').accent} onInput={e => pick(e.currentTarget.value)} />
      </label>
    </div>
  );
}
