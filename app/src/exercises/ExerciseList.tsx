// The one list of exercises: what fits the gym first, the rest greyed at the bottom with a way out.
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Follower } from '../face/Kettlebell';
import { type Answers, lost, missing, nearness, possibleAs, substitutes } from '../gym/gym';
import { lacking, Take } from '../gym/Take';
import { realWeek, tired } from '../history/periods';
import { byName, day, facts, type Key, list, num, t } from '../i18n/i18n';
import { englishName, muscleName, nameOf, partName, regionName } from '../i18n/names';
import { go } from '../shared/nav';
import { useOpened } from '../shared/nav-context';
import { favourite, focusNow, here, isFavourite, lastTime, latest, S } from '../shared/store';
import { Icon, IconButton } from '../shared/ui';
import { setsText } from '../shared/words';
import { type Area, areas, recommend } from '../workout/complement';
import type { Planned } from '../workout/types';
import { type Exercise, exercise, guestsOffered, mainMuscle, OFFERED, offered, REGIONS, regionOf, trains } from './exercises';
import { KINDS, type Kind, toolOf } from './kinds';
import { arrived } from './made';
import { Picture, usePictures } from './Picture';
import { PracticeToo } from './Practice';
import { cardio, fame, find, listed } from './search';
import { baseId, KNOWN_VERSIONS } from './versions';

/** Versions with a row of their own are not offered or ticked in the row of the plain exercise. */
const rowOf = (id: string) => (KNOWN_VERSIONS.includes(id) ? id : baseId(id));

interface Props {
  regions: string[];
  setRegions: (r: string[]) => void;
  /** None: the list is only for looking things up. */
  onPick?: (ex: string) => void;
  /** The exercise as it is, not the version used last. */
  plain?: boolean;
  verb?: Key;
  icon?: string;
  /** In the plan already. */
  taken?: string[];
  /** Ticked now, not added yet. */
  chosen?: string[];
  /** Closest to this one first. */
  like?: string;
  /** `like` is only a guess, so it can be picked itself. */
  guessed?: boolean;
  /** What is in the workout already; the list is then sorted by what it misses. */
  plan?: Pick<Planned, 'ex' | 'sets'>[];
  /** Equipment of a client's gym. Their own exercises are offered then, not those of whoever plans. */
  kit?: Answers;
  /** What a new exercise of one's own is called at first, when nothing is typed. */
  naming?: string;
  /** Only these, whatever the gym has: for saying what something is, not for doing it now. */
  among?: Exercise[];
}
const habit = (e: Exercise) => (isFavourite(e.id) ? 2 : 0) + (lastTime(e.id) ? 1 : 0);
/** How soon an exercise should be offered. */
const rank = (e: Exercise, base: Exercise | null) => (base ? nearness(base, e) * 10 : 0) + habit(e);
/**
 * What fits best first. Of the same rank the best known comes first, then the alphabet.
 * Everything is looked up once for each exercise and not in every comparison: with 500 of them that is most of the time the list takes to open.
 */
const inOrder = (list: Exercise[], base: Exercise | null, fit: (e: Exercise) => number = () => 0) =>
  list
    .map(e => ({ e, fit: fit(e), rank: rank(e, base), fame: fame(e.id), name: nameOf(e.id) }))
    .sort((a, b) => b.fit - a.fit || b.rank - a.rank || a.fame - b.fame || byName(a.name, b.name))
    .map(o => o.e);
/** So many of each area until all are asked for. */
const FEW = 5;
/** So many of what was searched for: more names than that nobody reads. */
const FOUND = 8;

const AboutButton = ({ ex }: { ex: string }) => (
  <IconButton icon="info" label={t('list.about', { what: nameOf(ex) })} onClick={() => go({ at: 'exercise', ex })} />
);

export function ExerciseList({
  regions,
  setRegions,
  onPick,
  plain,
  verb = 'pick.add_what',
  icon = 'plus',
  taken = [],
  chosen = [],
  like,
  guessed = false,
  plan = [],
  kit,
  among,
  naming = '',
}: Props) {
  const has = kit ?? here();
  const opened = useOpened();
  const [q, setQ] = useState('');
  const [fav, setFav] = useState(false);
  const [kind, setKind] = useState<Kind | ''>('');
  usePictures();
  const words = q.trim();
  const chips = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  // They are one row that scrolls sideways: what is chosen already must be in sight.
  useLayoutEffect(() => {
    const on = chips.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (on) chips.current!.scrollLeft = on.offsetLeft - chips.current!.offsetLeft - 40;
  }, []);
  const [open, setOpen] = useState<string[]>([]);
  /** The one whose equipment is asked about: what the list of a gym lacks may be there all the same. */
  const [asked, ask] = useState('');
  const base = like ? exercise(like) : null;
  // Worked out again only for another question, so that nothing moves under the finger after a tick or a new favourite.
  // Equipment that is gone, on another device or in another window, is another question too. What was just added leaves everything in its place.
  const madeWith = useRef(has);
  const anew = useRef(0);
  if (lost(madeWith.current, has)) anew.current++;
  /** Equipment is offered once there is a question, a word or a part of the body. */
  const narrow = !!words || regions.length > 0 || fav || !!base;
  const { fits, not, outside, made, tips, sections, kinds } = useMemo(() => {
    madeWith.current = has;
    const can = (e: Exercise) => !!among || !!possibleAs(e, has);
    const pool = among ? among : kit ? [...OFFERED, ...guestsOffered()] : offered();
    const every = [...pool, ...(words && !among ? KNOWN_VERSIONS.map(exercise) : [])];
    const found = words
      ? find(
          words,
          every.map(e => e.id),
        )
      : null;
    // What the person does often stands higher, but not above one that was meant more clearly.
    const fit = (e: Exercise) =>
      found?.has(e.id) ? listed(e.id, found.get(e.id)!) + habit(e) * 0.4 + (base ? nearness(base, e) * 0.5 : 0) : 0;
    const chosenPart = (e: Exercise) => (!fav || isFavourite(e.id)) && (!regions.length || regions.some(r => trains(e, r)));
    const inside = (e: Exercise) => {
      if (found) return found.has(e.id);
      if (base && !regions.length) return (e.muscles[mainMuscle(base)] ?? 0) >= 0.7;
      return !regions.length || regions.some(r => trains(e, r));
    };
    const all = inOrder(
      every.filter(e => (!!found || !fav || isFavourite(e.id)) && (!like || guessed || e.id !== baseId(like)) && inside(e)),
      base,
      fit,
    );
    const sorted = !words && !base && !fav;
    const order = sorted ? areas(plan, realWeek(), tired(), focusNow()) : [];
    const mine = regions.length
      ? order.filter(a => regions.includes(a.region))
      : plan.length
        ? order
        : REGIONS.map(r => order.find(a => a.region === r.id)!).filter(Boolean);
    const home = (e: Exercise) => {
      const r = regionOf(mainMuscle(e))?.id;
      return r && mine.some(a => a.region === r) ? r : mine.find(a => trains(e, a.region))?.region;
    };
    const free =
      sorted && plan.length
        ? inOrder(
            pool.filter(e => can(e) && !taken.some(o => baseId(o) === e.id)),
            null,
          )
        : [];
    const offer = (a: Area) => {
      const l = free.filter(e => regionOf(mainMuscle(e))?.id === a.region);
      return [...l.filter(e => mainMuscle(e) === a.weak.muscle), ...l];
    };
    // A search looks at everything. What the filter leaves out stands below it, so that a wrong filter hides nothing.
    const inPart = found ? all.filter(chosenPart) : all;
    const count = new Map<Kind, number>();
    for (const e of inPart) count.set(toolOf(e), (count.get(toolOf(e)) ?? 0) + 1);
    // Its number says what there is, so the others need not stand below. One without any hides nothing.
    const ofKind = (e: Exercise) => !kind || !narrow || !count.get(kind) || toolOf(e) === kind;
    const within = inPart.filter(ofKind);
    const others = found && !(kind && count.get(kind)) ? all.filter(e => !chosenPart(e)) : [];
    const good = within.filter(can);
    return {
      kinds: narrow ? KINDS.filter(k => count.has(k) || k === kind).map(k => ({ k, n: count.get(k) ?? 0 })) : [],
      fits: good,
      not: [...within, ...others].filter(e => !can(e)),
      outside: others.filter(can),
      made: sorted ? good.filter(e => e.own) : [],
      tips: sorted && plan.length ? recommend(mine, offer) : [],
      sections: sorted
        ? mine.map(area => ({ area, all: good.filter(e => !e.own && home(e) === area.region) })).filter(o => o.all.length)
        : null,
    };
  }, [
    words,
    fav,
    kind,
    regions.join(),
    like,
    S.gymId,
    plan.length,
    !!kit,
    S.own,
    S.settings.focus,
    S.settings.easyGoals,
    anew.current,
  ]);
  const recent = tips.length ? realWeek() : {};
  const so = (sets: number) => (sets ? t('list.so_far', { n: Math.round(sets * 10) / 10 }) : t('list.nothing_yet'));

  /** In a gym with little on its list most of what was searched for stands under what is missing: then more of it is in sight. */
  const room = (key: string) =>
    key === 'not' && words ? Math.max(FEW, 10 - fits.length) : narrow && key !== 'not' && key !== 'outside' ? FOUND : FEW;
  /** Another question folds the lists again. */
  const question = (key: string) => [key, words, kind, ...regions].join('|');
  const whole = (key: string, l: Exercise[]) => open.includes(question(key)) || l.length <= room(key) + 1;
  const few = (key: string, l: Exercise[]) =>
    whole(key, l) ? l : l.filter((e, k) => k < room(key) || chosen.some(o => rowOf(o) === e.id));
  const rest = (key: string, l: Exercise[]) =>
    !whole(key, l) && (
      <button type="button" class="btn" onClick={() => setOpen([...open, question(key)])}>
        {t('list.all', { n: l.length })}
      </button>
    );
  const row = (b: Exercise, why?: string) => {
    const used = plain || b.id.includes('~') ? b.id : latest(b.id);
    const e = among ? b : possibleAs(exercise(rowOf(used) === b.id ? used : b.id), has)!;
    const last = lastTime(e.id);
    const on = chosen.some(o => rowOf(o) === b.id);
    const already = !on && taken.some(o => rowOf(o) === b.id);
    const what = nameOf(e.id);
    // Where something is picked the whole row picks it, and the page about it has a button of its own.
    const tap = () => (onPick ? onPick(e.id) : go({ at: 'exercise', ex: e.id }));
    const about = [
      englishName(e.id),
      e.own && t('own'),
      mainMuscle(e) && muscleName(mainMuscle(e)),
      base && e.practice && t('practice'),
      last ? t('list.last', { day: day(last.at), sets: setsText(last.item) }) : '',
    ];
    return (
      <li key={e.id}>
        <Picture ex={e.id} onClick={tap} />
        {!onPick && (
          <IconButton
            icon="star"
            fill={isFavourite(b.id)}
            pressed={isFavourite(b.id)}
            label={t('favourite_what', { what })}
            onClick={() => favourite(b.id)}
          />
        )}
        <button type="button" class="row-main" aria-current={opened('exercise', e.id)} onClick={tap}>
          <b>
            {what}
            {onPick && isFavourite(b.id) && <Icon name="star" fill />}
          </b>
          <small>{why ? facts(englishName(e.id), why) : facts(...about)}</small>
          {e.own && arrived(e.own) && <small>{t('own.now_here')}</small>}
          {already && <small>{t('list.already')}</small>}
        </button>
        {onPick && <AboutButton ex={e.id} />}
        {onPick && (
          <button type="button" class="pick" aria-label={t(verb, { what })} aria-pressed={on} onClick={() => onPick(e.id)}>
            <Icon name={on ? 'check' : icon} />
          </button>
        )}
      </li>
    );
  };
  const tipped = tips.length > 0 && (
    <section class="tips">
      <h3>{t('list.round_off')}</h3>
      <ul class="rows">
        {tips.map(o =>
          row(
            o.ex,
            t('list.why', {
              muscle: muscleName(o.area.weak.muscle),
              now: so(o.area.weak.sets),
              week: num(recent[o.area.weak.muscle] ?? 0, 1),
            }),
          ),
        )}
      </ul>
    </section>
  );
  /** Unless somebody made it their own exercise. */
  const runs = !made.length && cardio(words);
  return (
    <div class="finder">
      <label class="search">
        <Icon name="search" />
        <input
          type="search"
          ref={field}
          value={q}
          placeholder={t('list.search')}
          aria-label={t('list.search')}
          onInput={e => setQ(e.currentTarget.value)}
          onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </label>
      <div class="chips line-up" ref={chips}>
        <button type="button" aria-pressed={fav} onClick={() => setFav(!fav)}>
          <Icon name="star" fill={fav} />
          {t('list.favourites')}
        </button>
        {REGIONS.map(r => (
          <button
            type="button"
            key={r.id}
            aria-pressed={regions.includes(r.id)}
            onClick={() => setRegions(regions.includes(r.id) ? regions.filter(o => o !== r.id) : [...regions, r.id])}
          >
            {regionName(r.id)}
          </button>
        ))}
      </div>
      {kinds.length > 1 && (
        <div class="chips line-up kinds">
          {kinds.map(({ k, n }) => (
            <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(kind === k ? '' : k)}>
              {t(`kind.${k}`)} <small>{n}</small>
            </button>
          ))}
        </div>
      )}
      {!regions.length && tipped}
      {runs && (
        <>
          <p class="note">{t('list.cardio')}</p>
          <button type="button" class="btn" onClick={() => go({ at: 'running' })}>
            {t('running')}
          </button>
        </>
      )}
      {made.length > 0 && (
        <section class="area">
          <h3>{t(kit ? 'own.theirs' : 'own.yours')}</h3>
          <ul class="rows">{few('own', made).map(e => row(e))}</ul>
          {rest('own', made)}
        </section>
      )}
      {sections ? (
        sections.map(({ area, all }) => (
          <section class="area" key={area.region}>
            <h3>
              {regionName(area.region)} {plan.length > 0 && <small>{so(area.sets)}</small>}
            </h3>
            <ul class="rows">{few(area.region, all).map(e => row(e))}</ul>
            {rest(area.region, all)}
          </section>
        ))
      ) : (
        <>
          <ul class="rows">{few('fits', fits).map(e => row(e))}</ul>
          {rest('fits', fits)}
        </>
      )}
      {regions.length > 0 && tipped}
      {!fits.length && !not.length && !outside.length && words && !runs && <Follower field={field} text={q} />}
      {!fits.length && !outside.length && !runs && (
        <p class="empty">
          {t(
            not.length ? 'list.none_here' : fav && !words ? 'list.no_favourites' : !kit && !among ? 'list.none_own' : 'list.none',
          )}
        </p>
      )}
      {outside.length > 0 && (
        <section class="area">
          <h3>{t('list.outside')}</h3>
          <ul class="rows">{few('outside', outside).map(e => row(e))}</ul>
          {rest('outside', outside)}
        </section>
      )}
      {not.length > 0 && (
        <>
          <h3 class="off-title">{t('list.not_possible')}</h3>
          <ul class="rows off">
            {few('not', not).map(e => {
              const s = onPick && substitutes(e, has).find(o => o.id !== like);
              const lack = missing(e, has);
              const on = chosen.includes(e.id);
              const takes = !!onPick && !kit && !among;
              const take = () => (lack.length ? ask(asked === e.id ? '' : e.id) : onPick!(e.id));
              const tap = () => (takes ? take() : go({ at: 'exercise', ex: e.id }));
              return (
                <li key={e.id}>
                  <Picture ex={e.id} onClick={tap} />
                  <button type="button" class="row-main" aria-current={opened('exercise', e.id)} onClick={tap}>
                    <b>{nameOf(e.id)}</b>
                    <small>
                      {facts(
                        englishName(e.id),
                        lack.length ? t('missing', { parts: list(lack.map(partName)) }) : muscleName(mainMuscle(e)),
                      )}
                    </small>
                  </button>
                  {takes && <AboutButton ex={e.id} />}
                  {takes && (
                    <button
                      type="button"
                      class="pick"
                      aria-label={t(verb, { what: nameOf(e.id) })}
                      aria-pressed={on}
                      aria-expanded={asked === e.id}
                      onClick={take}
                    >
                      <Icon name={on ? 'check' : icon} />
                    </button>
                  )}
                  {onPick && asked === e.id && lack.length > 0 && (
                    <Take
                      groups={lacking(e.needs)}
                      onTaken={() => {
                        ask('');
                        onPick(e.id);
                      }}
                    />
                  )}
                  {s && lack.length > 0 && asked !== e.id && (
                    <button type="button" class="link" aria-pressed={chosen.includes(s.id)} onClick={() => onPick(s.id)}>
                      {chosen.includes(s.id) && <Icon name="check" />} {t('use_instead', { what: nameOf(s.id) })}
                      <PracticeToo ex={s.id} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {rest('not', not)}
        </>
      )}
      {!kit && !among && (
        <button
          type="button"
          class="btn"
          onClick={() => go({ at: 'own', ...(words || naming ? { name: words || naming } : {}) })}
        >
          <Icon name="plus" />
          {t('own.add')}
        </button>
      )}
    </div>
  );
}
