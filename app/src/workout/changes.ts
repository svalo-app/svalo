import { num, t } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { targetText } from '../shared/words';
import type { Planned, Template } from './types';

/** What a coach changed in a template, one line each. */
export function changes(before: Template | null | undefined, after: Template | null | undefined): string[] {
  if (!before || !after) return [];
  const target = (p: Planned) => (p.target ? targetText(p.ex, p.target) : t('any'));
  const out: string[] = [];
  const left = [...before.items];
  for (const p of after.items) {
    const what = nameOf(p.ex);
    const k = left.findIndex(o => o.ex === p.ex);
    const [old] = k < 0 ? [] : left.splice(k, 1);
    if (!old) out.push(t('notice.added', { what }));
    else {
      if (old.sets !== p.sets) out.push(t('notice.sets', { what, from: num(old.sets), to: t('count.sets', { n: p.sets }) }));
      if (target(old) !== target(p)) out.push(t('notice.sets', { what, from: target(old), to: target(p) }));
      if (p.coach && old.coach !== p.coach) out.push(`${what}: ${p.coach}`);
    }
  }
  for (const p of left) out.push(t('undo.removed', { what: nameOf(p.ex) }));
  const kept = (a: Template, b: Template) => a.items.map(p => p.ex).filter(x => b.items.some(o => o.ex === x));
  if (kept(before, after).join() !== kept(after, before).join()) out.push(t('notice.order'));
  if (before.name !== after.name) out.unshift(t('log.change', { from: before.name, to: after.name }));
  return out;
}
