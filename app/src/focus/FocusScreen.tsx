// "What matters to you": goals as chips, and a level for each muscle by a tap on the body or in the list. What it moves and what never: focus.ts.
import { useState } from 'preact/hooks';
import MUSCLES from '../../../body-viewer/data/muscles.json';
import { LEVEL, levelShades } from '../body/colours';
import { Figure } from '../body/Figure';
import { look } from '../body/look';
import { REGIONS } from '../exercises/exercises';
import { HALVES } from '../exercises/halves';
import { t } from '../i18n/i18n';
import { muscleName } from '../i18n/names';
import { KINDS, type Kind } from '../plans/goals';
import { tab } from '../shared/nav';
import { S, say, update } from '../shared/store';
import { Bar, Icon, More, Seg } from '../shared/ui';
import {
  BIG,
  type Focus,
  isSet,
  type Level,
  raised,
  shownLevels,
  takenBack,
  tapped,
  toggleKind,
  wantedBy,
  withoutGoals,
} from './focus';

const LEVELS: Level[] = ['more', 'normal', 'little'];
/** The order of the body, from the top down, and whatever belongs to no area at the end. */
const inAreas = REGIONS.flatMap(r => r.muscles);
const ALL = [...inAreas, ...Object.keys(MUSCLES.groups).filter(m => !inAreas.includes(m))];

/** The goals that are on, for the line in a list. */
export const focusWords = (f: Focus | null) =>
  !isSet(f) ? t('focus.no_goal') : f.kinds.length ? f.kinds.map(k => t(`goal.${k}`)).join(', ') : t('focus.by_hand');

/** The level, and where it comes from: a pick of one's own, a goal, or nothing. */
const levelWords = (f: Focus | null, m: string) => {
  const level = t(`focus.${shownLevels(f)[m] ?? 'little'}`);
  return f && m in f.hand ? t('focus.your_pick', { level }) : wantedBy(f, m) ? t('focus.from_goals', { level }) : level;
};

const put = (f: Focus | null) => {
  update(s => {
    s.settings.focus = f;
  });
  // What was just picked is what the body shows next.
  if (isSet(f)) look.side = 'goals';
};

export function FocusScreen() {
  const [last, setLast] = useState<string | null>(null);
  const f = S.settings.focus;
  const now = shownLevels(f);
  const level = (m: string): Level => now[m] ?? 'little';
  const shades = levelShades();
  const shade: Record<Level, string | undefined> = { more: shades.more, normal: shades.usual, little: undefined };
  const tap = (id: string) => {
    // A finger on the body can land on a part of a muscle.
    const m = HALVES.find(h => h.id === id)?.of ?? id;
    put(tapped(f, m));
    setLast(m);
  };
  const chip = (k: Kind) => (
    <button type="button" key={k} aria-pressed={!!f?.kinds.includes(k)} onClick={() => put(toggleKind(f, k))}>
      {t(`goal.${k}`)}
    </button>
  );
  const row = (m: string) => (
    <button type="button" key={m} class={f && m in f.hand ? 'mine' : ''} onClick={() => tap(m)}>
      <i style={{ background: shade[level(m)] }} />
      <span>
        {muscleName(m)}
        <small>{levelWords(f, m)}</small>
      </span>
    </button>
  );
  // Not by a tap: the row would jump away under the finger. Every pick stands above the list anyway.
  const listed = (m: string) => m in BIG || wantedBy(f, m);
  const mine = f ? ALL.filter(m => m in f.hand) : [];
  return (
    <div class="screen focus">
      <Bar title={t('focus.title')} sub={t('focus.tap')} />
      <div class="stage">
        <Figure
          effort={Object.fromEntries(Object.entries(now).flatMap(([m, l]) => (l === 'little' ? [] : [[m, LEVEL[l]]])))}
          levels
          legend
          spots={[]}
          onTap={m => m && tap(m)}
          label={t('body.map')}
        />
        <p class="told" role="status">
          {last && t('focus.now', { muscle: muscleName(last), level: levelWords(f, last) })}
        </p>
        {S.settings.legend && (
          <div class="legend">
            {LEVELS.map(l => (
              <span key={l}>
                <i style={{ background: shade[l] }} />
                {t(`focus.${l}`)}
              </span>
            ))}
          </div>
        )}
      </div>
      <main class="scroll pad">
        <section>
          <div class="split-row">
            <h2>{t('plans.goals')}</h2>
            {isSet(f) && (
              <button
                type="button"
                class="btn small"
                onClick={() => {
                  put(null);
                  setLast(null);
                  say(t('focus.cleared'), () => {
                    put(f);
                  });
                }}
              >
                <Icon name="undo" />
                {t('focus.reset')}
              </button>
            )}
          </div>
          <div class="chips" role="group" aria-label={t('plans.goals')}>
            <button type="button" aria-pressed={!f?.kinds.length} onClick={() => put(f && withoutGoals(f))}>
              {t('focus.no_goal')}
            </button>
            {KINDS.map(chip)}
          </div>
          {!f?.kinds.length && <p class="note">{t(mine.length ? 'focus.why_only_mine' : 'focus.why_none')}</p>}
          {f?.kinds.map(k => (
            <p key={k} class="note">
              <b>{t(`goal.${k}`)}</b> {t(`focus.why_${k}`)}
            </p>
          ))}
          {isSet(f) && (
            <>
              <Seg
                label={t('goals.how_much')}
                value={S.settings.easyGoals ? 'easy' : 'full'}
                options={[
                  ['easy', t('goals.easy')],
                  ['full', t('goals.full')],
                ]}
                onPick={v => {
                  update(s => {
                    s.settings.easyGoals = v === 'easy';
                  });
                  // A single week says little where there is one workout in it.
                  look.span = null;
                }}
              />
              <p class="dim">{t(S.settings.easyGoals ? 'goals.easy_what' : 'goals.full_what')}</p>
            </>
          )}
          {f?.kinds.includes('muscle') && raised(f.hand) && <p class="dim">{t('focus.others_normal')}</p>}
        </section>
        <section>
          <h2>{t('focus.your_picks')}</h2>
          {f && mine.length ? (
            <div class="chips" role="group" aria-label={t('focus.your_picks')}>
              {mine.map(m => (
                <button
                  type="button"
                  key={m}
                  aria-label={t('focus.take_back', { muscle: muscleName(m) })}
                  onClick={() => {
                    put(takenBack(f, m));
                    // Its level would stand over the body as if it had just been picked.
                    setLast(null);
                  }}
                >
                  <i style={{ background: shade[level(m)] }} />
                  <span>{t('focus.now', { muscle: muscleName(m), level: t(`focus.${level(m)}`) })}</span>
                  <Icon name="close" />
                </button>
              ))}
            </div>
          ) : (
            <p class="dim picks-none">{t('focus.no_picks')}</p>
          )}
        </section>
        <section>
          <div class="levels">{ALL.filter(listed).map(row)}</div>
          <More label={t('focus.small')}>
            <div class="levels">{ALL.filter(m => !listed(m)).map(row)}</div>
          </More>
        </section>
        <More label={t('focus.what')}>
          <p>{t('focus.marks')}</p>
          <p>{t('focus.moves')}</p>
          <p>{t('focus.ours')}</p>
        </More>
      </main>
      {isSet(f) && (
        <div class="dock">
          <button type="button" class="btn main" onClick={() => tab('body')}>
            {t('goals.see')}
          </button>
        </div>
      )}
    </div>
  );
}
