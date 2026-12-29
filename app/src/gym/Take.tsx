// Equipment that isn't on the gym's list can be used all the same: nothing in the app is a dead end because a list is short.
import { useState } from 'preact/hooks';
import { list, t } from '../i18n/i18n';
import { gymName, partName } from '../i18n/names';
import { gymNow, here, S, update } from '../shared/store';
import { edit } from './edits';
import { has } from './gym';

/** What is lacking of what an exercise needs. One of each group would do. */
export const lacking = (needs: string[][]): string[][] => {
  const all = here();
  return needs.filter(g => !g.some(id => has(id, all)));
};
/** From now on it is on the list of this gym. In a shared gym that is one person's word, like every change there. */
const add = (parts: string[]) => {
  for (const p of parts) edit(gymNow().id, 'part', p, 'here');
};
/** Changes nothing in the gym, and ends with the workout. */
const today = (parts: string[]) =>
  update(s => {
    if (s.live) s.live.got = [...new Set([...(s.live.got ?? []), ...parts])];
  });
/** The buttons that stand where the one button to use something would be. onTaken follows at once, so there is no tap more. */
export function Take({ groups, onTaken }: { groups: string[][]; onTaken: () => void }) {
  const [kinds, pick] = useState<Record<string, string>>({});
  const parts = groups.map(g => kinds[g.join()] ?? g[0]!);
  const bands = parts.join() === 'band';
  const take = (f: () => void) => () => {
    f();
    onTaken();
  };
  return (
    <div class="take">
      <p class="dim">
        {t(bands ? 'take.bands' : 'take.not_listed', { gym: gymName(gymNow()), parts: list(parts.map(partName)) })}
      </p>
      {groups
        .filter(g => g.length > 1)
        .map(g => (
          <div class="chips" role="group" aria-label={t('take.which')} key={g.join()}>
            {g.map(id => (
              <button
                type="button"
                key={id}
                aria-pressed={(kinds[g.join()] ?? g[0]) === id}
                onClick={() => pick({ ...kinds, [g.join()]: id })}
              >
                {partName(id)}
              </button>
            ))}
          </div>
        ))}
      {bands ? (
        <button
          type="button"
          class="btn main"
          onClick={take(() =>
            update(s => {
              s.settings.myBands = true;
            }),
          )}
        >
          {t('take.mine')}
        </button>
      ) : (
        <button type="button" class="btn main" onClick={take(() => add(parts))}>
          {t('take.add')}
        </button>
      )}
      <div class="acts">
        {bands && (
          <button type="button" class="btn" onClick={take(() => add(parts))}>
            {t('take.gym_has')}
          </button>
        )}
        {S.live && (
          <button type="button" class="btn" onClick={take(() => today(parts))}>
            {t('take.today')}
          </button>
        )}
      </div>
    </div>
  );
}
