// A plan from an AI or a friend says one weight, the last times say another: both stand there, and the person taps the one that counts.
import { t } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { targetText, weightText } from '../shared/words';
import { twoKg } from './two-weights';
import type { Planned } from './types';

export function TwoWeights({ p, set }: { p: Planned; set: (exact: boolean) => void }) {
  const two = twoKg(p);
  if (!two) return null;
  const one = (exact: boolean, kg: string, from: string) => (
    <button type="button" aria-pressed={!!p.exact === exact} onClick={() => set(exact)}>
      <b>{kg}</b>
      <small>{from}</small>
    </button>
  );
  return (
    <fieldset class="two-weights" aria-label={t('weights.which', { what: nameOf(p.ex) })}>
      {one(true, targetText(p.ex, { kg: two.planned }), t('weights.planned'))}
      {one(false, weightText(p.ex, two.own), t('weights.own'))}
    </fieldset>
  );
}
