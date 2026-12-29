// A workout takes its name from the template or the plan. A tap on it gives it another one, during the workout or later.
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { back, go } from '../shared/nav';
import { S } from '../shared/store';
import { Icon, Sheet } from '../shared/ui';
import { NAME_OF_WORKOUT, renameWorkout } from './actions';
import type { Workout } from './types';

/** The name in the head of a screen. id: one in the history, without it the open one. */
export const WorkoutName = ({ w, id, text = w.name }: { w: Workout; id?: string; text?: string }) => (
  <button
    type="button"
    class="named"
    aria-label={t('workout.rename', { name: w.name })}
    onClick={() => go({ at: 'nameWorkout', ...(id ? { id } : {}) })}
  >
    <span>
      {text}
      <Icon name="pen" />
    </span>
  </button>
);
export function WorkoutNameSheet({ id }: { id?: string | undefined }) {
  const w = id ? S.mine.find(o => o.id === id) : S.live?.workout;
  const [text, set] = useState(w?.name ?? '');
  const field = useRef<HTMLInputElement>(null);
  // Mostly the whole name is replaced, so typing does that.
  useEffect(() => field.current?.select(), []);
  if (!w) return null;
  const from = S.templates.find(o => o.id === w.template);
  return (
    <Sheet title={t('workout.name')}>
      <form
        class="stack"
        onSubmit={e => {
          e.preventDefault();
          if (!text.trim()) return;
          renameWorkout(text, id);
          back();
        }}
      >
        <input
          ref={field}
          type="text"
          value={text}
          maxLength={NAME_OF_WORKOUT}
          aria-label={t('name')}
          onInput={e => set(e.currentTarget.value)}
        />
        {from && <p class="dim">{t('workout.name_template', { name: from.name })}</p>}
        <button type="submit" class="btn main" disabled={!text.trim()}>
          {t('save')}
        </button>
      </form>
    </Sheet>
  );
}
