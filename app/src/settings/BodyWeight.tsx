import { useState } from 'preact/hooks';
import { num, t } from '../i18n/i18n';
import { S } from '../shared/store';
import { Icon } from '../shared/ui';
import { weigh } from '../workout/weigh';
import { bodyKnown } from '../workout/weight';

const LEAST = 30;
const MOST = 300;
/** A weight in kg: up or down with the buttons, or typed at once. null: nobody said it yet. first: where the buttons begin then. */
export function KgField({
  kg,
  put,
  first = 80,
  label = t('settings.body_weight'),
}: {
  kg: number | null;
  put: (kg: number) => void;
  first?: number;
  label?: string;
}) {
  /** What is being typed, until it is a weight somebody can have. */
  const [text, set] = useState<string | null>(null);
  const step = (by: number) => {
    set(null);
    put(kg == null ? first : Math.min(MOST, Math.max(LEAST, Math.round((kg + by) * 10) / 10)));
  };
  return (
    <div class="stepper wide">
      <button type="button" aria-label={t('settings.kg_less')} disabled={kg != null && kg <= LEAST} onClick={() => step(-1)}>
        <Icon name="minus" />
      </button>
      <label data-own>
        <input
          type="text"
          inputMode="decimal"
          aria-label={label}
          placeholder="?"
          value={text ?? (kg == null ? '' : num(kg))}
          onFocus={e => e.currentTarget.select()}
          onInput={e => {
            const v = e.currentTarget.value;
            const n = Number(v.replace(',', '.'));
            set(v);
            if (n >= LEAST && n <= MOST) put(Math.round(n * 10) / 10);
          }}
          onBlur={() => set(null)}
        />
        <b>kg</b>
      </label>
      <button type="button" aria-label={t('settings.kg_more')} disabled={kg != null && kg >= MOST} onClick={() => step(1)}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
/** The person's weight today, saved as it is typed. */
export const BodyWeight = () => <KgField kg={bodyKnown ? S.settings.bodyKg : null} put={kg => weigh(kg)} />;
