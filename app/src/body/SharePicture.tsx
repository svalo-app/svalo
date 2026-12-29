// The picture of a finished workout: the body with the muscles that worked, from the side the person chose, and a few words. Nothing leaves the phone without a tap.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { sendPicture, storePicture } from '../data/phone';
import { REGIONS } from '../exercises/exercises';
import { date, facts, t } from '../i18n/i18n';
import { regionName } from '../i18n/names';
import { best, history, musclesIn, S, update } from '../shared/store';
import { Bar, Seg } from '../shared/ui';
import { minutes } from '../shared/words';
import { doneSets } from '../workout/plan';
import type { Workout } from '../workout/types';
import { SHOWN, type Shown } from './closeup';
import { workoutColours } from './colours';
import { pictureName } from './look';
import { asJpeg, picture, type Words } from './share';
import { openStudio, type Side, type Studio } from './studio';

const W = 1080;
/** The room above the words, see share.ts. */
const HIGH = 1106;
/** So many parts of the body are named, those that did most. */
const NAMED = 3;
const inside = (name: string) => name[0]!.toLocaleLowerCase() + name.slice(1);
function wordsFor(w: Workout, sets: Record<string, number>): Words {
  const hard = REGIONS.map(r => [regionName(r.id), Math.max(...r.muscles.map(m => sets[m] ?? 0))] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  return {
    title: w.name,
    line: facts(date(w.start, { day: 'numeric', month: 'long' }), minutes(w), t('count.sets', { n: doneSets(w) })),
    more: hard
      .slice(0, NAMED)
      .map(([name], k) => (k ? inside(name) : name))
      .join(', '),
  };
}
export function WorkoutPictureScreen({ id }: { id: string }) {
  const w = history().find(o => o.id === id);
  const frame = useRef<HTMLDivElement>(null);
  const [studio, setStudio] = useState<Studio | null>(null);
  const [file, setFile] = useState<Blob | null>(null);
  const [said, say] = useState('');
  const sets = useMemo(() => {
    best(); // keeps the scores of the muscles up to date
    return w ? musclesIn(w) : {};
  }, [id]);
  const [side, close] = (S.settings.picture ?? SHOWN[0]).split('-') as [Side | 'both', string?];
  /** Close up only where that is possible. The choice stays for the next workout. */
  const canClose = side !== 'both' && !!studio?.near(side);
  const shown: Shown = side !== 'both' && canClose && close ? `${side}-near` : side;
  useEffect(() => {
    if (!w) return;
    let gone = false;
    let opened: Studio | null = null;
    openStudio(workoutColours(sets), W, HIGH).then(
      s => {
        opened = s;
        if (gone) s.close();
        else setStudio(s);
      },
      () => gone || say(t('picture.not_drawn')),
    );
    return () => {
      gone = true;
      opened?.close();
    };
  }, [id]);
  useEffect(() => {
    if (!w || !studio) return;
    let gone = false;
    const make = async () => {
      // On the screen as soon as it is drawn. The file takes longer.
      const drawn = studio.take(shown, cv => picture(cv, wordsFor(w, sets), 0));
      if (!drawn) return say(t('picture.not_drawn'));
      frame.current?.replaceChildren(drawn);
      const blob = await asJpeg(drawn);
      if (!gone) setFile(blob);
    };
    setFile(null);
    say('');
    void make().then(async () => {
      if (!gone && (await studio.finer()) && !gone) await make();
    });
    return () => {
      gone = true;
    };
  }, [studio, shown]);
  const pick = (v: Shown) =>
    update(s => {
      s.settings.picture = v;
    });
  const give = (how: typeof sendPicture) => async () => {
    if (!file) return;
    say('');
    const done = await how(pictureName('workout', Date.now()), file);
    say(done === 'sent' ? '' : t(`picture.${done}`));
  };
  return (
    <div class="screen">
      <Bar title={t('picture.workout')} />
      <main class="scroll pad">
        <div class="shared" role="img" aria-label={t('picture.alt')} ref={frame} />
        <Seg
          label={t('picture.shown')}
          value={side}
          options={[
            ['both', t('picture.both')],
            ['front', t('picture.front')],
            ['back', t('picture.back')],
          ]}
          onPick={v => pick(v !== 'both' && close ? `${v}-near` : v)}
        />
        {side !== 'both' && canClose && (
          <Seg
            label={t('picture.how_close')}
            value={close ? 'near' : 'whole'}
            options={[
              ['whole', t('picture.whole')],
              ['near', t('picture.near')],
            ]}
            onPick={v => pick(v === 'near' ? `${side}-near` : side)}
          />
        )}
        <p class="dim" role="status">
          {said}
        </p>
      </main>
      <div class="dock two-btn">
        <button type="button" class="btn main" disabled={!file} onClick={give(sendPicture)}>
          {t('picture.share')}
        </button>
        <button type="button" class="btn" disabled={!file} onClick={give(storePicture)}>
          {t('save')}
        </button>
      </div>
    </div>
  );
}
