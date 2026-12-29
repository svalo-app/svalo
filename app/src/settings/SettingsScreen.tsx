import { useRef, useState } from 'preact/hooks';
import { REST_CHOICES } from '../config';
import { loadBackup, saveBackup } from '../data/backup';
import { TRASH_DAYS } from '../data/state';
import { ChangesGlasses } from '../face/Kettlebell';
import { MadeUpCard, MadeUpNote, SampleButton } from '../history/MadeUpScreen';
import { date, day, t } from '../i18n/i18n';
import { APP_LANGUAGES, EXERCISE_LANGUAGES, type ExerciseLanguageId, type Language } from '../i18n/languages';
import { go } from '../shared/nav';
import { gymNow, S, type Settings, say, update } from '../shared/store';
import { Bar, Line, Radio, Seg, Switch } from '../shared/ui';
import { clock } from '../shared/words';
import { me } from '../sync/account';
import { bringBack } from '../workout/actions';
import { PlateSizes } from '../workout/PlateSizes';
import { doneSets } from '../workout/plan';
import { WEIGHT_MODES } from '../workout/weight';
import { AccentChoice } from './AccentChoice';
import { CloudSwitch } from './Cloud';
import { CREDITS } from './credits';
import { deleteAll } from './deleteAll';
import { LockChoice } from './Lock';
import { HomePreview, SetPreview } from './Preview';
import { LookForNewer } from './UpdateCard';

const put = (f: (s: Settings) => void) => update(o => f(o.settings));
const set = <K extends keyof Settings>(k: K, v: Settings[K]) =>
  put(o => {
    o[k] = v;
  });

/** Only what is set once and changes how the app looks and behaves. What has content of its own is in You. */
export function SettingsScreen() {
  const s = S.settings;
  return (
    <div class="screen">
      <Bar title={t('settings')} />
      <main class="scroll pad settings">
        <section class="lines">
          <Line
            icon="timer"
            label={t('settings.training')}
            sub={t('settings.training_what')}
            opens="training"
            onClick={() => go({ at: 'training' })}
          />
          <Line
            icon="palette"
            label={t('settings.look')}
            sub={t('settings.look_what')}
            opens="look"
            onClick={() => go({ at: 'look' })}
          />
          <Line
            icon="body"
            label={t('settings.style')}
            sub={t('settings.style_what')}
            opens="style"
            onClick={() => go({ at: 'style' })}
          />
          <Line
            icon="language"
            label={t('settings.language')}
            value={languageName(s.language)}
            opens="language"
            onClick={() => go({ at: 'language' })}
          />
          <Line icon="data" label={t('data')} opens="data" onClick={() => go({ at: 'data' })} />
        </section>
        <LookForNewer />
      </main>
    </div>
  );
}
export function TrainingScreen() {
  const s = S.settings;
  return (
    <div class="screen">
      <Bar title={t('settings.training')} />
      <main class="scroll pad settings">
        <SetPreview />
        <section>
          <h2>{t('settings.weights')}</h2>
          <Seg
            label={t('settings.weights')}
            value={s.weight}
            options={WEIGHT_MODES.map(w => [w, t(`settings.weight_${w}`)])}
            onPick={v => set('weight', v)}
          />
        </section>
        <section>
          <h2>{t('settings.ask')}</h2>
          <Seg
            label={t('settings.ask')}
            value={s.ask}
            options={(['last', 'every', 'never'] as const).map(v => [v, t(`settings.ask_${v}`)])}
            onPick={v => set('ask', v)}
          />
        </section>
        <section>
          <h2>{t('settings.rest')}</h2>
          <Seg
            label={t('settings.rest')}
            value={s.rest}
            options={(['auto', 'hand', 'off'] as const).map(v => [v, t(`settings.rest_${v}`)])}
            onPick={v => set('rest', v)}
          />
          {s.rest !== 'off' && (
            <>
              <Seg
                label={t('settings.rest_time')}
                value={s.restSeconds}
                options={REST_CHOICES.map(n => [n, n ? clock(n * 1000) : t('settings.rest_by_exercise')])}
                onPick={v => set('restSeconds', v)}
              />
              <Switch label={t('settings.sound')} on={s.sound} set={v => set('sound', v)} />
            </>
          )}
        </section>
        <Switch label={t('plates.show')} on={s.plates.on} set={v => set('plates', { ...s.plates, on: v })} />
        <PlateSizes gym={gymNow()} />
        <LockChoice />
      </main>
    </div>
  );
}
export function LookScreen() {
  const s = S.settings;
  return (
    <div class="screen">
      <Bar title={t('settings.look')} />
      <main class="scroll pad settings">
        <HomePreview />
        <section>
          <h2>{t('settings.theme')}</h2>
          <Seg
            label={t('settings.theme')}
            value={s.theme}
            options={(['auto', 'light', 'dark'] as const).map(v => [v, t(`settings.theme_${v}`)])}
            onPick={v => set('theme', v)}
          />
        </section>
        <section>
          <h2>{t('settings.accent')}</h2>
          <AccentChoice />
        </section>
      </main>
    </div>
  );
}
const languageName = (v: Settings['language']) =>
  Object.hasOwn(APP_LANGUAGES, v) ? APP_LANGUAGES[v as Language].name : t('settings.theme_auto');
export function LanguageScreen() {
  const s = S.settings;
  const exercises = Object.entries(EXERCISE_LANGUAGES) as [ExerciseLanguageId, { name: string }][];
  return (
    <div class="screen">
      <Bar title={t('settings.language')} />
      <main class="scroll pad settings">
        <SetPreview />
        <section>
          <h2>{t('settings.language_app')}</h2>
          <Radio
            ours
            label={t('settings.language_app')}
            value={s.language}
            options={(['auto', ...Object.keys(APP_LANGUAGES)] as Settings['language'][]).map(id => ({
              id,
              name: languageName(id),
            }))}
            onPick={v => set('language', v)}
          />
        </section>
        <section>
          <h2>{t('settings.language_exercises')}</h2>
          <Radio
            ours
            label={t('settings.language_exercises')}
            value={s.exerciseLanguage}
            options={[
              { id: 'app' as Settings['exerciseLanguage'], name: t('settings.language_same') },
              ...exercises.map(([id, l]) => ({ id, name: l.name })),
            ]}
            onPick={v => set('exerciseLanguage', v)}
          />
          <p class="note">{t('settings.language_missing')}</p>
        </section>
      </main>
    </div>
  );
}
/** Backup, examples, and starting over. */
export function DataScreen() {
  const file = useRef<HTMLInputElement>(null);
  const load = async (f: File | undefined) => {
    if (!f) return;
    const n = await loadBackup(f);
    say(n == null ? t('data.not_backup') : t('data.loaded', { n }));
    if (file.current) file.current.value = '';
  };
  const [sure, ask] = useState(false);
  const reset = () => {
    if (S.mine.length && !sure) return ask(true);
    ask(false);
    deleteAll();
  };
  return (
    <div class="screen">
      <Bar title={t('data')} />
      <main class="scroll pad settings">
        <section>
          <h2>{t('data.backup')}</h2>
          <div class="pair">
            <button type="button" class="btn" onClick={() => void saveBackup()}>
              {t('data.save')}
            </button>
            <button type="button" class="btn" onClick={() => file.current?.click()}>
              {t('data.load')}
            </button>
          </div>
          {S.buddies.length > 0 && <p class="dim">{t('buddies.in_file')}</p>}
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={e => void load(e.currentTarget.files?.[0])}
          />
        </section>
        <CloudSwitch />
        {S.settings.maps && (
          <Switch
            label={t('settings.maps')}
            on
            set={v =>
              update(s => {
                s.settings.maps = v;
              })
            }
          />
        )}
        <MadeUpNote />
        <MadeUpCard />
        <SampleButton />
        {/* Signed in it would delete on every phone; there signing out offers to clear this one. */}
        {!me() && (
          <section>
            <button type="button" class="btn wide danger" onClick={reset}>
              {sure ? t('data.really', { n: S.mine.length }) : t('data.delete_all')}
            </button>
          </section>
        )}
      </main>
    </div>
  );
}

/** Opened at the end of History. */
export function TrashScreen() {
  return (
    <div class="screen">
      <Bar title={t('data.deleted')} sub={t('data.kept_days', { n: TRASH_DAYS })} />
      <main class="scroll pad">
        {S.trash.length ? (
          <ul class="rows">
            {S.trash.map(o => (
              <li key={o.workout.id}>
                <div class="row-main">
                  <b>{o.workout.name}</b>
                  <small>{`${date(o.workout.start, { day: 'numeric', month: 'long' })}, ${t('count.sets', { n: doneSets(o.workout) })}`}</small>
                  <small>{t('data.deleted_on', { day: day(o.at) })}</small>
                </div>
                <button type="button" class="btn small" onClick={() => bringBack(o.workout.id)}>
                  {t('data.bring_back')}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p class="dim">{t('data.none_deleted')}</p>
        )}
      </main>
    </div>
  );
}

export function CreditsScreen() {
  return (
    <div class="screen">
      <Bar title={t('credits')} />
      <main data-app class="scroll pad settings">
        <ChangesGlasses />
        {CREDITS.map(c => (
          <section key={c.what}>
            <h2>{t(`credits.${c.what}`)}</h2>
            <p lang="en">{c.text}</p>
            <p class="links">
              {[...c.sources, [t('credits.licence'), c.licence] as const].map(([name, url]) => (
                <a key={url} class="source" href={url} target="_blank" rel="noreferrer">
                  {name}
                </a>
              ))}
            </p>
          </section>
        ))}
        <section class="lines">
          <Line label={t('licences')} opens="licences" onClick={() => go({ at: 'licences' })} />
        </section>
      </main>
    </div>
  );
}
