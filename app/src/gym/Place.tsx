// Where a gym is: the pin on the map first, and the address is read from there. Typing stays for whoever wants no map.
// One screen for a new gym, for a private one that is about to be shared, and for changing one that everyone has.
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { gymName } from '../i18n/names';
import type { Reading, Spot, TheMap } from '../map/start';
import { back, go, replace } from '../shared/nav';
import { S, say } from '../shared/store';
import { Bar, Icon, Switch } from '../shared/ui';
import { me, signedIn } from '../sync/account';
import { fetchGym } from '../sync/engine';
import { useBusy } from '../sync/waits';
import { edit, same } from './edits';
import { Places, usePlaces } from './finder';
import { AskMap, CLOSE, neighbour, Pin, Streets, script } from './GymMap';
import type { Address, Gym } from './gym';
import { known } from './known';
import { fromList, see } from './list';
import { addressLine, soundAddress } from './places';
import { agreed } from './rules';
import { AddressFields, emptyAddress, homeWaits, tidyAddress, WhoSees } from './SharedGym';
import { IsIt, type Like, shareAs } from './share';

/** Closer than this it is most likely the same gym. The server asks at the same distance. */
const SAME_M = 100;
export const metres = (a: readonly [number, number], b: readonly [number, number]) =>
  Math.hypot((a[0] - b[0]) * 111_320, (a[1] - b[1]) * 111_320 * Math.cos((a[0] * Math.PI) / 180));
/** Further apart an address and a pin are not the same door. */
const APART_M = 250;
/** A finger that only touches the map does not move the pin. */
const MOVED_M = 8;

type From = { near?: [number, number] | undefined; text?: string | undefined };
export function GymPlaceScreen({ id, near, text }: From & { id?: string | undefined }) {
  const g = S.gyms.find(o => o.id === id);
  if (id && !g) return null;
  return <Place g={g} near={near} text={text} />;
}
function Place({ g, near, text }: From & { g: Gym | undefined }) {
  const map = useRef<TheMap | null>(null);
  const [a, set] = useState<Address>(g?.address ?? emptyAddress());
  /** Words of a person, or of a gym as it is known: the map never writes over them by itself. */
  const [own, setOwn] = useState(!!g?.address);
  const [open, setOpen] = useState(false);
  const [read, setRead] = useState<Reading | null>(null);
  const [at, setAt] = useState<[number, number] | undefined>(g?.at);
  const [close, setClose] = useState(!!g?.at);
  /** Where the map knows the address that a person typed or picked. */
  const [spot, setSpot] = useState<Spot | null>(null);
  /** The map stands in the right street and nobody has shown it the house yet. */
  const [rough, setRough] = useState<[number, number] | null>(null);
  /** What was searched for and is no place: most likely the name of the gym. */
  const [called, setCalled] = useState('');
  const [home, setHome] = useState(false);
  /** Without a connection there is no map, and typing is what is left. */
  const [broken, setBroken] = useState(false);
  const [like, setLike] = useState<Like[] | null>(null);
  const [busy, run] = useBusy();
  const shared = !!g && !g.private;
  const maps = S.settings.maps && !home;
  // Whether this person may take the address off at once comes only with the gym itself.
  useEffect(() => {
    if (shared && signedIn()) void fetchGym(g.id).catch(() => {});
  }, []);

  const still = () => {
    const m = map.current;
    if (!m) return;
    const deep = m.zoom() >= CLOSE;
    setClose(deep);
    if (!deep) return;
    const to = m.middle();
    if (!at || metres(at, to) > MOVED_M) setAt(to);
    if (rough && metres(rough, to) > MOVED_M) setRough(null);
    const r = m.read();
    setRead(r);
    if (r && !own) set({ street: r.street, town: r.town, country: r.country || a.country });
  };
  const type = (next: Address) => {
    setOwn(true);
    set(next);
    setSpot(null);
  };
  const show = (o: Spot) => {
    setSpot(o);
    setRough(o.house ? null : o.at);
    map.current?.go(o.at, o.house ? 18 : 17);
  };
  /** Picked from the search: a street is the address, and at a gym the address is read from the map. */
  const picked = (o: Spot) => {
    const street = o.kind === 'street';
    setOwn(street);
    if (street) set({ street: o.name, town: o.town || read?.town || a.town, country: o.country || a.country });
    show(o);
  };
  const take = (street: string) => {
    if (!read) return;
    setOwn(false);
    set({ street, town: read.town, country: read.country || a.country });
  };
  const tidy = tidyAddress(a);
  const sound = soundAddress(tidy);
  /** Only a pin that somebody saw among the houses. */
  const pin = maps && close ? (rough ? undefined : at) : g?.at;
  const there = !shared && pin ? known().find(o => o.at && o.id !== g?.id && metres(o.at, pin) < SAME_M) : undefined;
  const typed = own && sound ? addressLine(tidy) : '';
  // Whoever types an address gets the map to go there. A pin that somebody has set already stays until they say so.
  useEffect(() => {
    if (!maps || !typed || spot || same(tidy, g?.address)) return;
    let gone = false;
    const wait = setTimeout(async () => {
      const [o] = await script()
        .then(m => m.find(`${tidy.street}, ${tidy.town}`, tidy.country))
        .catch(() => []);
      if (gone || o?.kind !== 'street' || o.country !== tidy.country) return;
      if (close && !rough) setSpot(o);
      else show(o);
    }, 900);
    return () => {
      gone = true;
      clearTimeout(wait);
    };
  }, [typed, maps, spot]);
  const elsewhere = spot && own && pin && metres(spot.at, pin) > APART_M ? spot : null;
  const says =
    read &&
    own &&
    !rough &&
    !(spot && pin && metres(spot.at, pin) < APART_M) &&
    read.street &&
    !same(tidy, { street: read.street, town: read.town, country: read.country })
      ? read
      : null;

  const save = () => {
    if (!g) return replace({ at: 'gymName', place: { address: tidy, at: pin, name: read?.name || called } });
    if (g.private)
      return run(async () => {
        if (!(await agreed())) return;
        const found = await shareAs(g, home ? 'home' : tidy, pin);
        if (found) setLike(found);
        else back();
      });
    if (g.home) edit(g.id, 'home', '', false);
    edit(g.id, 'address', '', tidy);
    if (pin) edit(g.id, 'at', '', pin);
    back();
  };
  const hide = () => {
    const was = { address: g!.address, at: g!.at };
    edit(g!.id, 'home', '', true);
    back();
    say(t(g!.mayHide ? 'gym.address_off' : 'gym.address_off_waits'), () => {
      edit(g!.id, 'home', '', false);
      if (was.address) edit(g!.id, 'address', '', was.address);
      if (was.at) edit(g!.id, 'at', '', was.at);
    });
  };
  if (g?.home && !g.mayHide)
    return (
      <div class="screen">
        <Bar title={t('gym.where')} sub={gymName(g)} />
        <main class="scroll pad">
          <p>{t(homeWaits(g) ? 'gym.address_off_waits' : 'gym.home_closed')}</p>
          {homeWaits(g) && (
            <button
              type="button"
              class="btn"
              onClick={() => {
                edit(g.id, 'home', '', false);
                back();
              }}
            >
              {t('gym.not_home')}
            </button>
          )}
        </main>
      </div>
    );
  if (like && g)
    return (
      <div class="screen">
        <Bar title={t('gym.is_it')} sub={gymName(g)} />
        <main class="scroll pad">
          <IsIt like={like} g={g} address={home ? 'home' : tidy} at={pin} done={back} />
        </main>
      </div>
    );
  const typing = open || !maps || broken;
  const fields = <AddressFields a={a} set={type} />;
  const buttons = (
    <>
      <button
        type="button"
        class="btn main"
        disabled={busy || !(home || sound || (close && !typing))}
        onClick={() => (home || sound ? save() : setOpen(true))}
      >
        {t(!g ? 'gym.where_next' : g.private ? 'gym.share' : 'save')}
      </button>
      {!g && (
        <button type="button" class="link centre" onClick={() => replace({ at: 'gymName' })}>
          {t('gym.where_mine')}
        </button>
      )}
    </>
  );
  return (
    <div class="screen">
      <Bar title={t('gym.where')} sub={g && gymName(g)} />
      {maps && (
        <Streets
          map={map}
          start={() => ({
            at: g?.at ?? near ?? neighbour(g?.address),
            zoom: g?.at ? 17 : 14,
            country: a.country,
            town: g?.address?.town,
            sports: true,
          })}
          still={still}
          failed={setBroken}
          moved={() => setClose((map.current?.zoom() ?? 0) >= CLOSE)}
        >
          {state =>
            state !== 'failed' && (
              <>
                <PlaceSearch map={map} country={a.country} first={text ?? ''} picked={picked} none={setCalled} />
                {state === 'ready' && (
                  <span class="map-at middle">
                    <Pin />
                  </span>
                )}
              </>
            )
          }
        </Streets>
      )}
      <main class={maps ? 'scroll pad place under' : 'scroll pad place'}>
        {g?.private && <Switch label={t('gym.home_switch')} on={home} set={setHome} />}
        {!maps && !home && <AskMap />}
        {home ? (
          <p>{t('gym.home_what')}</p>
        ) : there ? (
          <section class="question">
            <p data-own>{t('gym.is_there', { gym: there.name })}</p>
            <button
              type="button"
              class="btn"
              onClick={() => {
                const { country = '' } = there.address ?? {};
                see(fromList(there, country));
                go({ at: 'gymSeen' });
              }}
            >
              {t('gym.is_there_open')}
            </button>
          </section>
        ) : typing ? (
          fields
        ) : (
          <>
            {close || sound ? (
              <div class="read">
                <p data-own>
                  <b>{a.street || (sound ? '' : t('gym.where_none'))}</b>
                  {a.town && <small>{a.town}</small>}
                </p>
                <button type="button" class="btn small" onClick={() => setOpen(true)}>
                  {t('gym.where_change')}
                </button>
              </div>
            ) : (
              <>
                <p class="dim">{t('gym.pin_closer')}</p>
                <button type="button" class="link" onClick={() => setOpen(true)}>
                  {t('gym.where_type')}
                </button>
              </>
            )}
            {close && !own && !!read?.others.length && (
              <div class="chips" data-own>
                {[read.street, ...read.others].map(s => (
                  <button type="button" key={s} aria-pressed={s === a.street} onClick={() => take(s)}>
                    {s}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {elsewhere && !there && (
          <div class="read">
            <p>{t('gym.where_elsewhere')}</p>
            <button type="button" class="btn small" onClick={() => show(elsewhere)}>
              {t('gym.where_go')}
            </button>
          </div>
        )}
        {maps && !broken && sound && !pin && !there && <p class="dim">{t(rough ? 'gym.pin_house' : 'gym.pin_missing')}</p>}
        {says && !elsewhere && !there && (
          <div class="read">
            <p data-own>{t('gym.where_there', { address: addressLine(says) })}</p>
            <button type="button" class="btn small" onClick={() => take(says.street)}>
              {t('gym.where_take')}
            </button>
          </div>
        )}
        {g?.private && !home && <p class="dim">{t('gym.share_what')}</p>}
        {g && !home && <WhoSees />}
        {shared && !g.home && (
          <button type="button" class="btn danger" onClick={hide}>
            {t('gym.address_hide')}
          </button>
        )}
      </main>
      <div class="dock">{buttons}</div>
    </div>
  );
}
/** Straight to a town, a street, a house or a gym that the map knows. */
function PlaceSearch({
  map,
  country,
  first,
  picked,
  none,
}: {
  map: { current: TheMap | null };
  country: string;
  first: string;
  picked: (o: Spot) => void;
  none: (text: string) => void;
}) {
  const [text, set] = useState(first);
  const found = usePlaces(text, map, country);
  useEffect(() => {
    // A number or a comma belongs to an address, not to a name.
    if (found.state === 'none' && !/[\d,]/.test(text)) none(text.trim());
  }, [found]);
  const done = () => {
    set('');
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const town = (at: [number, number]) => {
    map.current?.go(at, 14);
    done();
  };
  const spot = (o: Spot) => {
    picked(o);
    done();
  };
  const enter = () => {
    const [o] = found.spots;
    const [t] = found.towns;
    if (o) spot(o);
    else if (t) town(t.at);
  };
  const says = found.state === 'busy' && !found.towns.length ? 'find.looking' : found.state === 'none' ? 'gym.where_unknown' : '';
  return (
    <div class="map-find">
      <label class="search">
        <Icon name="search" />
        <input
          type="search"
          value={text}
          aria-label={t('gym.where_search')}
          placeholder={t('gym.where_search')}
          onInput={e => set(e.currentTarget.value)}
          onKeyDown={e => e.key === 'Enter' && enter()}
        />
      </label>
      {(found.towns.length > 0 || found.spots.length > 0) && <Places found={found} town={o => town(o.at)} spot={spot} />}
      {(says || found.state === 'offline') && (
        <p class="map-none" role="status">
          {t(says || 'gym.map_failed')}
        </p>
      )}
    </div>
  );
}
/** A new gym with an address is for everyone on the server, so without an account it is a private one at once. */
export const addGym = (near?: [number, number], text?: string) =>
  me() ? ({ at: 'gymPlace', ...(near ? { near } : {}), ...(text ? { text } : {}) } as const) : ({ at: 'gymName' } as const);
