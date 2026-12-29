// Another exercise for one in a workout that came in words: the whole list, the closest ones first.
import { useState } from 'preact/hooks';
import { ExerciseList } from '../exercises/ExerciseList';
import { t } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { back } from '../shared/nav';
import { Bar } from '../shared/ui';
import { targetFor } from '../workout/plan';
import { settle } from './plain';
import { change, received } from './received';

export function PickReceived({ item, unclear }: { item?: number | undefined; unclear?: number | undefined }) {
  const [regions, setRegions] = useState<string[]>([]);
  const r = received();
  if (typeof r === 'string' || !('written' in r)) return null;
  const was = item == null ? undefined : r.items[item];
  const open = unclear == null ? undefined : r.unclear?.[unclear];
  if (!was && !open) return null;
  // The closest ones stand above as buttons, but the list hides what it is sorted by, and nobody would find that one here.
  const like = was?.ex;
  const pick = (ex: string) => {
    if (open) change(settle(r, unclear!, ex));
    else {
      const { target, ...rest } = was!;
      change({ ...r, items: r.items.map((p, k) => (k === item ? { ...rest, ex, ...targetFor(ex, was!.ex, target) } : p)) });
    }
    back();
  };
  return (
    <div class="screen">
      <Bar close title={t('pick.swap', { what: was ? nameOf(was.ex) : open!.name })} />
      <main class="scroll pad">
        <ExerciseList
          regions={regions}
          setRegions={setRegions}
          {...(like ? { like } : {})}
          guessed={!was}
          verb="pick.swap_to"
          icon="swap"
          onPick={pick}
          plain
        />
      </main>
    </div>
  );
}
