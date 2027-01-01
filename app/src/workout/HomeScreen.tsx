import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { css, REST } from '../../../body-viewer/src/colors.js';
import { heatNow } from '../body/colours';
import { Portrait } from '../body/Portrait';
import { APP_NAME } from '../config';
import { text } from '../data/records';
import { WaitingCard } from '../exchange/IntervalsScreen';
import { exercise, REGIONS, region } from '../exercises/exercises';
import { markFor } from '../focus/focus';
import { missing, possibleCount } from '../gym/gym';
import { GymNewsLine } from '../gym/SharedGym';
import { MadeUpCard, MadeUpNote, SampleButton } from '../history/MadeUpScreen';
import { period, week } from '../history/periods';
import { date, day, facts, num, t } from '../i18n/i18n';
import { gymName, plainName, regionName } from '../i18n/names';
import { RaceCard, RunningRow } from '../running/RunningScreen';
import { NewsCard } from '../settings/ChangesScreen';
import { CloudCard } from '../settings/Cloud';
import { PhoneAppCard } from '../settings/PhoneApp';
import { UpdateCard } from '../settings/UpdateCard';
import { back, go, tab } from '../shared/nav';
import { room } from '../shared/panes';
import { type Draft, focusNow, gymNow, here, logged, S, say } from '../shared/store';
import { NotSaved } from '../shared/Trouble';
import { Bar, Icon, IconButton, Sheet, TellButton, useNow } from '../shared/ui';
import { sinceText } from '../shared/words';
import { Asides } from '../sync/AsideSheet';
import { me, news } from '../sync/account';
import { FriendsLine } from '../sync/friends';
import { Away } from '../sync/MoveScreen';
import { AgreeLine } from '../sync/Plan';
import { CameIn, OpenKey } from '../sync/SpareKey';
import { WayBackCard } from '../sync/WayBack';
import {
  addToWorkout,
  autoName,
  beginFor,
  dropDraft,
  forgotten,
  fromTemplate,
  fromWorkout,
  plan,
  planShort,
  repeat,
  start,
} from './actions';
import { setsLine, setsOf } from './begin';
import { eased, easier, endEasier, startEasier } from './busy-week';
import { periodColour } from './effort.js';
import type { Easier as Way } from './light';
import { inTurn } from './next-template';
import { myPath, PathRow } from './PathScreen';
import { doneSets } from './plan';
import { TryCard } from './TryScreen';
import type { Planned, Template } from './types';
import { WeighCard } from './WeighLine';

const names = (l: { ex: string }[]) => l.map(i => plainName(i.ex)).join(', ');

/** What only a wide screen puts together. On a phone all of it is one column. */
const Group = ({ name, children }: { name: string; children: ComponentChildren }) =>
  room === 2 ? <div class={name}>{children}</div> : children;

export function HomeScreen() {
  const busy = !!S.live;
  const n = news();
  const draft = S.draft?.items.length ? S.draft : null;
  const [, seen] = useState(picked);
  const all = busy ? [] : choices();
  const now = all.find(o => o.id === picked) ?? all[0];
  const pick = (id: string) => {
    picked = id;
    seen(id);
  };
  return (
    <div class="screen">
      <header class="home-bar">
        <b>{APP_NAME}</b>
        <span class="grow" />
        {me() && (
          <button
            type="button"
            class="icon-btn badge"
            aria-label={n ? t('news.open', { n }) : t('news')}
            onClick={() => go({ at: 'notices' })}
          >
            <Icon name="bell" />
            {n > 0 && <i>{num(n)}</i>}
          </button>
        )}
        <TellButton />
        <IconButton icon="gear" label={t('settings')} onClick={() => go({ at: 'settings' })} />
      </header>
      <main class="scroll pad home">
        <Group name="tells">
          <NotSaved />
          <Away />
          <Forgotten />
          <CameIn />
          <OpenKey />
          <UpdateCard />
          <NewsCard />
          <Asides />
          <WaitingCard />
          <MadeUpCard />
          <FriendsLine />
          <PhoneAppCard />
          <TryCard />
          <WeighCard />
          <WayBackCard />
          <AgreeLine />
          {logged().length > 0 && <CloudCard />}
          <Easier />
          <RaceCard />
          {!busy && draft?.on != null && (
            <div class="card-row">
              <button type="button" class="row-main" onClick={() => go({ at: 'plan', desk: 'draft' })}>
                <b>{t('home.continue_plan')}</b>
                <small>{t('home.plan_so_far', { name: draft.name, n: draft.items.length })}</small>
              </button>
              <IconButton icon="close" label={t('home.drop_plan')} onClick={dropDraft} />
            </div>
          )}
        </Group>
        <Group name="around">
          <BodyCard />
          <MadeUpNote />
          <GymCard />
          <GymNewsLine />
          <RunningRow />
        </Group>
        {busy ? <AddTo /> : <Today all={all} now={now} pick={pick} />}
        {!busy && <SampleButton />}
      </main>
      {!busy && <Dock now={now} />}
    </div>
  );
}
/** A workout from before that was never finished. Without a word, the next one would be added to it. */
function Forgotten() {
  const now = useNow(6e4);
  const l = forgotten(now);
  if (!l) return null;
  return (
    <section class="question">
      <h2>{t('finish.title')}</h2>
      <p>{facts(l.workout.name, sinceText(l.workout.start, now, true), t('count.sets', { n: doneSets(l.workout) }))}</p>
      <button type="button" class="btn main" onClick={() => go({ at: 'finish' })}>
        {t('finish')}
      </button>
    </section>
  );
}
/** Every part of the body with the sets of its most trained muscle. */
const regionSets = () => {
  const sets = week();
  return REGIONS.map(r => ({ id: r.id, sets: Math.max(...region(r.id).muscles.map(m => sets[m] ?? 0)) }));
};
/** How many of the least trained parts are listed. */
const LEAST = 3;
function BodyCard() {
  const all = regionSets();
  // What matters little to somebody is no gap, but its sets are sets. Where nothing matters more, all parts count.
  const mark = markFor(focusNow(), 1);
  const wanted = all.filter(r => region(r.id).muscles.some(mark));
  const gaps = wanted.length ? wanted : all;
  const least = all.some(r => r.sets >= 0.05) ? gaps.sort((a, b) => a.sets - b.sets).slice(0, LEAST) : [];
  return (
    <button type="button" class="body-card" onClick={() => tab('body')}>
      <Portrait colours={period('week').colours} />
      <span>
        <b>{t('home.week')}</b>
        <small>{t(least.length ? 'home.least' : 'body.nothing')}</small>
        {least.map(r => (
          <span key={r.id}>
            {regionName(r.id)} <b>{num(r.sets, 1)}</b>
          </span>
        ))}
      </span>
    </button>
  );
}
function GymCard() {
  const gym = gymNow();
  const change = () => go({ at: 'gyms' });
  return (
    <div class="gym-line">
      <button type="button" class="row-main" onClick={() => (gym.name ? go({ at: 'gym' }) : change())}>
        <Icon name="gym" />
        <span class="beside">
          <b>{gymName(gym) || t('gyms.title')}</b>
          <small>{gym.name ? t('gym.possible', { n: possibleCount(here()) }) : t('gym.none')}</small>
        </span>
      </button>
      <button type="button" class="link" onClick={change}>
        {t(gym.name ? 'change' : 'choose')}
      </button>
    </div>
  );
}
/** Templates listed on Home. The others are in the library. */
const LISTED = 4;
const doneAt = (o: Template) => logged().find(w => w.template === o.id)?.start;
/** What one tap on Start can begin. */
interface Choice {
  id: string;
  name: string;
  sub: string;
  draft: Draft;
  /** Opens it, to look closer or to change something. */
  change: () => void;
}
const sameAs = (a: Draft, b: Draft) =>
  text({ name: a.name, items: a.items, ...beginFor(a) }) === text({ name: b.name, items: b.items, ...beginFor(b) });
/** The plan for today, then the templates in their turn, then the last workout that came from none of them. */
function choices(): Choice[] {
  const { draft, templates } = S;
  const from = templates.find(o => o.id === draft?.template);
  // Opened and left as it was, it is still only the template.
  const planned = draft?.items.length && draft.on == null && !(from && sameAs(draft, fromTemplate(from))) ? draft : null;
  const turn = inTurn(
    templates.filter(o => !planned || o !== from),
    doneAt,
    Date.now(),
  ).slice(0, LISTED - (planned ? 1 : 0));
  const past = logged().filter(w => w.items.length && !templates.some(o => o.id === w.template));
  return [
    ...(planned
      ? [
          {
            id: 'plan',
            name: planned.name,
            sub: t('home.planned'),
            draft: planned,
            change: () => go({ at: 'plan', desk: 'draft' }),
          },
        ]
      : []),
    ...turn.map(o => {
      const at = doneAt(o);
      return {
        id: o.id,
        name: o.name,
        sub: at ? t('home.last', { day: day(at) }) : '',
        draft: fromTemplate(o),
        change: () => plan(fromTemplate(o)),
      };
    }),
    ...past.slice(0, templates.length ? 1 : LISTED - 1).map(w => ({
      id: w.id,
      name: w.name,
      sub: t('home.last', { day: day(w.start) }),
      draft: fromWorkout(w),
      change: () => repeat(w),
    })),
  ];
}
/** What was picked stays picked on the way through other screens. */
let picked = '';

/** What to train today. */
function Today({ all, now, pick }: { all: Choice[]; now: Choice | undefined; pick: (id: string) => void }) {
  return (
    <section>
      <div class="split-row">
        <h2 id="today">{t('home.today')}</h2>
        {S.templates.length > 0 && (
          <button type="button" class="link" onClick={() => tab('library')}>
            {t('home.all_templates')}
          </button>
        )}
      </div>
      {now && (
        <ul class="rows today" aria-labelledby="today">
          {all.map(o => (
            <li key={o.id}>
              <button type="button" class="row-main" aria-pressed={o === now} onClick={() => pick(o.id)}>
                <i />
                <span>
                  <b>{o.name}</b>
                  <small>{o.sub}</small>
                </span>
              </button>
              {o === now && <Inside o={o} />}
            </li>
          ))}
        </ul>
      )}
      {!S.templates.length && (
        <button type="button" class={now ? 'btn quiet' : 'btn strong'} onClick={() => go({ at: 'ready' })}>
          {t('ready')}
        </button>
      )}
      <Path />
      <div class="pair">
        <button type="button" class="btn quiet" onClick={() => go({ at: 'muscles' })}>
          {t('muscles')}
        </button>
        <button type="button" class="btn quiet" onClick={() => go({ at: 'week' })}>
          {t('week')}
        </button>
      </div>
    </section>
  );
}
/** The two ways to begin, always in the same place. */
const Dock = ({ now }: { now: Choice | undefined }) => (
  <div class={now ? 'dock start-dock' : 'dock'}>
    {now && (
      <button type="button" class="btn main" onClick={() => start(now.draft)}>
        <Icon name="play" fill />
        <span>{t('home.start_now', { name: now.name })}</span>
      </button>
    )}
    <button type="button" class="btn two-lines" aria-label={t('home.start_empty')} onClick={() => go({ at: 'pick', for: 'new' })}>
      {t('home.start_empty')}
      <small>{t('home.empty_sub')}</small>
    </button>
  </div>
);
/** Home is the way to repair a broken record, so one must not take it away. */
const setsIn = (d: Draft, p: Planned) => {
  try {
    return setsLine(setsOf(d, p));
  } catch {
    return '';
  }
};
/** The exercises of the choice, as they begin. */
function Inside({ o }: { o: Choice }) {
  const no = lacking(o.draft);
  return (
    <div class="inside">
      {o.draft.items.map((p, k) => (
        <p key={k}>
          <span>{plainName(p.ex)}</span>
          <small>{setsIn(o.draft, p)}</small>
        </p>
      ))}
      {no > 0 && <small class="warn-text">{t('home.not_here', { n: no })}</small>}
      <div class="inside-links">
        {o.id === 'plan' && (
          <button type="button" class="link" onClick={dropDraft}>
            {t('home.drop_plan')}
          </button>
        )}
        <button type="button" class="link" aria-label={t('home.change', { name: o.name })} onClick={o.change}>
          {t('change')}
        </button>
      </div>
    </div>
  );
}
const Path = () =>
  myPath() && (
    <ul class="rows">
      <li>
        <PathRow />
      </li>
    </ul>
  );

/** While a workout runs: what can be added to it. */
function AddTo() {
  // The one that is running would be added a second time.
  const free = S.templates.filter(o => o.id !== S.live?.workout.template);
  return (
    <section>
      <h2>{t('home.add_to_this')}</h2>
      {free.length > 0 && (
        <ul class="rows">
          {inTurn(free, doneAt, Date.now())
            .slice(0, LISTED)
            .map(o => (
              <li key={o.id}>
                <TemplateRow o={o} />
              </li>
            ))}
        </ul>
      )}
      <Path />
      {free.length > LISTED && (
        <button type="button" class="btn" onClick={() => tab('library')}>
          {t('home.all_templates')}
        </button>
      )}
      <button type="button" class="btn quiet" onClick={() => go({ at: 'muscles' })}>
        {t('muscles')}
      </button>
    </section>
  );
}

/** Picks what to train by the part of the body. */
export function MusclesScreen() {
  const busy = !!S.live;
  const [picked, set] = useState<string[]>([]);
  const toggle = (r: string) => set(picked.includes(r) ? picked.filter(p => p !== r) : [...picked, r]);
  const choose = () => {
    if (busy) return go({ at: 'pick', for: 'workout', regions: picked });
    plan({ name: autoName(picked), regions: picked });
    go({ at: 'pick', for: 'draft', regions: picked });
  };
  const all = () => {
    if (busy) return go({ at: 'pick', for: 'workout' });
    plan({});
    go({ at: 'pick', for: 'draft' });
  };
  return (
    <div class="screen">
      <Bar title={t('muscles')} sub={t('muscles.unit')} />
      <main class="scroll pad">
        <div class="regions">
          {regionSets().map(({ id, sets }) => (
            <button type="button" key={id} aria-pressed={picked.includes(id)} onClick={() => toggle(id)}>
              <i style={{ background: sets >= 0.05 ? css(heatNow(periodColour([sets]))) : REST }} />
              <span>{regionName(id)}</span>
              <small>{num(sets, 1)}</small>
            </button>
          ))}
        </div>
      </main>
      <div class="dock">
        <button type="button" class="btn main" onClick={picked.length ? choose : all}>
          {t(picked.length ? 'home.choose' : 'home.plan_all')}
        </button>
      </div>
    </div>
  );
}

/** For weeks that are too full or too hard. Both wait to be asked for. */
export function WeekSheet() {
  const less = (how: Way) => {
    back();
    startEasier(how);
    say(t('week.easier_on'), () => {
      endEasier();
    });
  };
  return (
    <Sheet title={t('week')}>
      <ul class="rows sunk">
        <li>
          <button type="button" class="row-main" onClick={planShort}>
            <b>{t('week.short')}</b>
            <small>{t('week.short_what')}</small>
          </button>
        </li>
        {easier() && (
          <li>
            <button
              type="button"
              class="row-main"
              onClick={() => {
                endEasier();
                back();
              }}
            >
              <b>{t('week.easier_end')}</b>
            </button>
          </li>
        )}
      </ul>
      {!easier() && (
        <>
          <h3>{t('week.easier_days')}</h3>
          <ul class="rows sunk">
            {(['sets', 'kg', 'both'] as const).map(how => (
              <li key={how}>
                <button type="button" class="row-main" onClick={() => less(how)}>
                  <b>{t(`week.${how}`)}</b>
                  <small>{t(`week.${how}_what`)}</small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Sheet>
  );
}
/** On top for as long as the easier week lasts, because it changes every plan. */
function Easier() {
  const on = easier();
  if (!on) return null;
  return (
    <div class="card-row">
      <div class="row-main">
        <b>{t('week.easier')}</b>
        <small>
          {t(`week.until_${on.how ?? 'sets'}`, { day: date(on.until - 1, { weekday: 'long', day: 'numeric', month: 'long' }) })}
        </small>
      </div>
      <IconButton icon="close" label={t('week.easier_end')} onClick={endEasier} />
    </div>
  );
}

/** Says how many exercises of a template this gym cannot do. */
export const lacking = (o: Pick<Template, 'items'>) => {
  const has = here();
  return o.items.filter(i => missing(exercise(i.ex), has).length).length;
};
function TemplateRow({ o }: { o: Template }) {
  const last = doneAt(o);
  const no = lacking(o);
  const add = () => addToWorkout(eased(o.items));
  return (
    <>
      <button type="button" class="row-main" onClick={add}>
        <b>{o.name}</b>
        <small class="one-line">{last ? t('home.last', { day: day(last) }) : names(o.items)}</small>
        {no > 0 && <small class="warn-text">{t('home.not_here', { n: no })}</small>}
      </button>
      <button type="button" class="pick" aria-label={t('home.add_template', { name: o.name })} onClick={add}>
        <Icon name="plus" />
      </button>
    </>
  );
}
