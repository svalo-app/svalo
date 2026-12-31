// A change to a gym in words: what it is about, and what a value means there.
import { num, t } from '../i18n/i18n';
import { partName } from '../i18n/names';
import type { Spot } from './edits';
import type { Address, Bar } from './gym';
import { addressLine } from './places';

export const ratioText = (r: number) => `${num(r)} : 1`;

/** A part without an answer is only not on the list: it may be there all the same. */
export const valueText = (field: Spot['field'], v: unknown): string => {
  if (field === 'closed') return t(v ? 'gym.is_closed' : 'gym.is_open');
  if (field === 'removed') return t(v === false ? 'gym.on_list' : 'gym.unlisted');
  if (field === 'home') return t(v ? 'gym.at_home' : 'gym.not_home');
  if (v == null || v === '') return t(field !== 'part' ? 'log.none' : 'gym.unlisted');
  switch (field) {
    case 'part':
      return t(v === 'here' ? 'gym.here' : 'gym.not_here');
    case 'bar':
      return `${num((v as Bar).kg)} kg`;
    case 'empty':
      return `${num(Number(v))} kg`;
    case 'ratio':
      return ratioText(Number(v));
    case 'address':
      return addressLine(v as Address);
    case 'at':
      return t('gym.pin_set');
    default:
      return String(v);
  }
};
/** bar: any value of the change, for a bar that is gone. */
export const spotText = ({ field, key = '' }: Spot, bar?: unknown): string => {
  switch (field) {
    case 'bar':
      return partName((bar as Bar | null | undefined)?.part ?? 'barbell');
    case 'empty':
      return t('gym.empty_of', { what: partName(key) });
    case 'ratio':
      return t('ratio.title', { what: partName(key) });
    case 'part':
      return partName(key);
    case 'place':
      return t('gym.place');
    case 'address':
    case 'home':
      return t('gym.address');
    case 'at':
      return t('gym.map');
    case 'closed':
    case 'removed':
      return t('gym');
    default:
      return t('name');
  }
};
