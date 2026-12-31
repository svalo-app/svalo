// Finding a gym in the list of a country, and looking at one before training there: from the list, or from a code on a wall.
import { useEffect, useRef, useState } from 'preact/hooks';
import { SHELL } from '../config';
import { day, facts, t } from '../i18n/i18n';
import { groupName, gymName, partName } from '../i18n/names';
import { InsideChat, OtherSvalo } from '../library/Elsewhere';
import { clean } from '../library/received';
import type { Spot, TheMap, Town } from '../map/start';
import { close, go, routes, tab } from '../shared/nav';
import { chosenGym, gymNow, S, say, update } from '../shared/store';
import { Bar, Icon, IconButton } from '../shared/ui';
import { me } from '../sync/account';
import { insideApp } from '../sync/passkey';
import type { SharedGym } from '../sync/types';
import { useBusy } from '../sync/waits';
import { newId } from '../workout/plan';
import { Say } from './Care';
import { choose } from './choose';
import { NEAR, Places, usePlaces } from './finder';
import { AskMap, Streets } from './GymMap';
import { has, inside, isOpen, PARTS, possibleCount, stated } from './gym';
import { type Had, keepListed, known, listed } from './known';
import { addSeen, countries, fromList, gymsIn, mineLike, NOWHERE, type Seen, see, seen } from './list';
import { addGym, metres } from './Place';
import { likelyCountry, search, whereIs } from './places';
import { CountryField } from './SharedGym';

/** Rows drawn at once. More typing finds the rest. */
const MOST = 50;
/** With more countries than this the list of each is a download too many. */
const ELSEWHERE = 8;

const gymsFor = async (country: string, all: Had['all']) =>
  (await Promise.all([country, all[NOWHERE] ? NOWHERE : ''].filter(Boolean).map(gymsIn))).flat();

/** The map of a country with its gyms, where the map is allowed, and the same gyms as a list below. */
export function FindGymScreen() {
  const [busy, run] = useBusy();
  const [, draw] = useState(0);
  const map = useRef<TheMap | null>(null);
  const [large, setLarge] = useState(false);
  const [picked, pick] = useState('');
  const had = listed();
  const maps = S.settings.maps;
  const keep = (o: Partial<Had>) => {
    keepListed(o);
    draw(n => n + 1);
  };
  const dots = () => known().flatMap(g => (g.at && !g.closed ? [{ id: g.id, name: g.name, at: g.at }] : []));
  const showAll = () => {
    const at = dots().map(o => o.at);
    if (at.length) map.current?.fit(at);
    else map.current?.land(listed()?.country || likelyCountry());
  };
  /** At the own gym, or else so that every gym is in sight. */
  const settle = () => {
    const { at, address } = gymNow();
    if (at && address?.country === listed()?.country) map.current?.go(at, NEAR);
    else showAll();
  };
  const still = () => {
    const m = map.current;
    // The list may have come long before anybody allowed the map.
    if (m && listed()) {
      if (!listed()!.view) settle();
      keepListed({ view: { at: m.middle(), zoom: m.zoom() } });
    }
    draw(n => n + 1);
  };
  const open = (country: string) =>
    run(async () => {
      const gyms = await gymsFor(country, had?.all ?? {});
      pick('');
      keep({ country, gyms, text: '', rest: undefined });
      showAll();
    });
  const begin = () =>
    run(async () => {
      const all = await countries();
      const codes = Object.keys(all).filter(c => c !== NOWHERE);
      const own = gymNow().address?.country ?? likelyCountry();
      const country = codes.includes(own) ? own : codes.length === 1 ? codes[0]! : '';
      const gyms = await gymsFor(country, all);
      keep({ all, country, gyms });
      settle();
    });
  // Whoever has an account talks to this server already. Anybody else is told first.
  useEffect(() => {
    if (me() && !had) begin();
  }, [!had]);
  useEffect(() => map.current?.gyms(dots()), [had?.gyms]);
  const text = had?.text ?? '';
  const type = (v: string) => {
    keep({ text: v });
    pick('');
  };
  const found = usePlaces(text, map, had?.country || likelyCountry(), 2);
  const jump = (o: Town | Spot, zoom: number) => {
    keep({ text: '' });
    map.current?.go(o.at, zoom);
  };
  const look = (g: SharedGym) => {
    see(fromList(g, g.address?.country || NOWHERE));
    go({ at: 'gymSeen' });
  };
  const here = had ? search(had.gyms, text) : [];
  const missing = !!me() && !!had && text.trim().length > 1 && !here.length;
  // Not in this country, but perhaps in another one. The question names no gym.
  useEffect(() => {
    if (!missing || had.rest) return;
    const others = Object.keys(had.all).filter(c => c !== had.country && c !== NOWHERE);
    if (others.length > ELSEWHERE) return;
    Promise.all(others.map(gymsIn))
      .then(l => listed()?.country === had.country && keep({ rest: l.flat() }))
      .catch(() => {});
  }, [missing]);
  const all = missing ? search(had.rest ?? [], text) : here;
  // Without words the list says what the map shows. Gyms without a pin stand below, or nobody would find them.
  const m = maps && !text ? map.current : null;
  const seen = m ? all.filter(g => g.at && m.shows(g.at)) : all;
  if (m && m.zoom() >= NEAR) {
    const middle = m.middle();
    seen.sort((a, b) => metres(a.at!, middle) - metres(b.at!, middle));
  }
  const unpinned = m ? all.filter(g => !g.at) : [];
  const one = picked ? known().find(g => g.id === picked) : undefined;
  const row = (g: SharedGym) => (
    <li key={g.id}>
      <button type="button" class="row-main" onClick={() => look(g)}>
        <b>{g.name}</b>
        <small>{whereIs(g)}</small>
      </button>
      <Icon name="next" />
    </li>
  );
  const near = () => (map.current && map.current.zoom() >= NEAR ? map.current.middle() : undefined);
  const some = had && Object.keys(had.all).length > 0;
  const codes = Object.keys(had?.all ?? {}).filter(c => c !== NOWHERE);
  return (
    <div class="screen">
      <Bar title={t('gyms.find')} />
      {maps && (
        <div class={large ? 'find-map large' : 'find-map'}>
          <Streets
            map={map}
            start={() => {
              const { address, at } = gymNow();
              return {
                ...(had?.view ?? (!had?.country || had.country === address?.country ? { at, zoom: NEAR } : {})),
                country: had?.country || address?.country || likelyCountry(),
                gyms: dots(),
              };
            }}
            still={still}
            picked={pick}
            corner={
              <IconButton
                icon={large ? 'close' : 'large'}
                label={t(large ? 'find.small' : 'find.large')}
                onClick={() => setLarge(!large)}
              />
            }
          />
        </div>
      )}
      <main class={maps ? 'scroll pad under' : 'scroll pad'}>
        {one ? (
          <div class="read">
            <p data-own>
              <b>{one.name}</b>
              <small>{whereIs(one)}</small>
            </p>
            <button type="button" class="btn small" onClick={() => look(one)}>
              {t('gym.is_there_open')}
            </button>
          </div>
        ) : null}
        {!had && !me() && (
          <section class="question">
            <p>{t('find.what')}</p>
            <button type="button" class="btn main" disabled={busy} onClick={begin}>
              {t('find.show')}
            </button>
          </section>
        )}
        {!maps && <AskMap />}
        {had && !some && <p>{t('find.none_yet')}</p>}
        {some && (
          <>
            <label class="search">
              <Icon name="search" />
              <input
                type="search"
                value={text}
                aria-label={t('find.search_map')}
                placeholder={t('find.search_map')}
                onInput={e => type(e.currentTarget.value)}
              />
            </label>
            {!!seen.length && (
              <ul class="rows" data-own>
                {seen.slice(0, MOST).map(row)}
              </ul>
            )}
            {(found.towns.length > 0 || found.spots.length > 0) && (
              <Places found={found} town={o => jump(o, 12)} spot={o => jump(o, 16)} />
            )}
            {seen.length > MOST && <p class="dim">{t('find.more', { n: seen.length - MOST })}</p>}
            {had.country && !busy && !seen.length && !found.towns.length && !found.spots.length && (
              <p>{t(m ? 'find.none_here' : 'find.nothing')}</p>
            )}
            {!!unpinned.length && (
              <section>
                <h3>{t('find.no_pin')}</h3>
                <ul class="rows" data-own>
                  {unpinned.slice(0, MOST).map(row)}
                </ul>
              </section>
            )}
            {codes.length > 0 && <CountryField value={had.country} codes={codes} set={open} />}
          </>
        )}
        <button type="button" class="btn wide" onClick={() => go(addGym(near(), text.trim()))}>
          <Icon name="plus" />
          {t(maps && me() ? 'find.add_here' : 'gyms.add')}
        </button>
      </main>
    </div>
  );
}
export function GymSeenScreen() {
  const o = seen();
  // The last one is gone when the app started again.
  if (!o) return <FindGymScreen />;
  return <GymSeen from={o} title={t('gyms.find')} done={() => (S.live ? close(routes.length - 1) : tab('home'))} />;
}
/** A gym that came by link. Its words are a stranger's, so this screen is never drawn into a report. */
export function ReceivedGym({ from }: { from: Seen }) {
  const inside = insideApp();
  return (
    <GymSeen
      from={from}
      title={t('gym.for_you')}
      hidden={inside}
      top={inside && <InsideChat />}
      end={!SHELL && !inside && <OtherSvalo />}
      done={() => {
        clean();
        if (S.live || routes.length > 2) close();
        else tab('home');
      }}
    />
  );
}
function GymSeen({
  from,
  title,
  done,
  hidden,
  top,
  end,
}: {
  from: Seen;
  title: string;
  done: () => void;
  hidden?: boolean;
  top?: preact.ComponentChildren;
  end?: preact.ComponentChildren;
}) {
  const mine = mineLike(from);
  const g = mine ?? from.gym;
  const all = inside(g);
  const there = stated(g);
  const train = () => {
    const before = chosenGym();
    const id = mine?.id ?? (from.gym.id || newId());
    if (!mine) addSeen(from, id);
    choose(id);
    done();
    say(t('gym.train_here_now', { gym: gymName(g) }), () => {
      choose(before);
      if (!mine)
        update(s => {
          s.gyms = s.gyms.filter(o => o.id !== id);
        });
    });
  };
  const groups = [...new Set(PARTS.map(p => p.group))]
    .map(name => ({ name, parts: PARTS.filter(p => p.group === name && has(p.id, there)) }))
    .filter(o => o.parts.length);
  return (
    <div class="screen">
      <Bar title={title} />
      <main class="scroll pad">
        {top}
        <div data-own>
          <h2>{gymName(g)}</h2>
          {whereIs(g) && <p>{whereIs(g)}</p>}
        </div>
        <p>
          {facts(
            t(isOpen(g) ? 'gym.open' : 'gym.possible', { n: possibleCount(all) }),
            from.day !== undefined && !mine && t('gym.list_of', { day: day(from.day, true) }),
          )}
        </p>
        {mine && <p class="dim">{t('gym.have')}</p>}

        {groups.map(o => (
          <section key={o.name}>
            <h3>{groupName(o.name)}</h3>
            <p>{o.parts.map(p => partName(p.id)).join(', ')}</p>
          </section>
        ))}
        {end}
        {!g.private && g.id && <Say gym={g.id} name={gymName(g)} />}
      </main>
      {!hidden && (
        <div class="dock">
          <button type="button" class="btn main" onClick={train}>
            {t('gym.train_here')}
          </button>
        </div>
      )}
    </div>
  );
}
