// What only a shared gym has: what others say about it, its changes, its address, and the code for its wall.
import { useEffect, useRef, useState } from 'preact/hooks';
import { canGive } from '../data/phone';
import type { Exercise } from '../exercises/exercises';
import { day, facts, t } from '../i18n/i18n';
import { gymName, partName } from '../i18n/names';
import { cut, address as linkOf } from '../library/link';
import { Code } from '../library/ShareSheets';
import { copyText, shareLink } from '../shared/copy';
import { back, go } from '../shared/nav';
import { chosenGym, gymNow, S, say } from '../shared/store';
import { Icon, Line, Sheet } from '../shared/ui';
import { Say } from './Care';
import { canUndo, confirm, edit, type Spot, sameSpot, undo } from './edits';
import type { Address, Gym, News } from './gym';
import { listOpen } from './list';
import { COUNTRIES, countriesLike, countryName, likelyCountry, MOST_PLACE, whereIs } from './places';
import { heldBack } from './rules';
import { doubtAt, doubted, keepMine, looked, newsOf, openKept, takeTheirs, waitsFor } from './shared';
import { wallCode } from './wall';
import { spotText, valueText } from './words';

const changesIn = (g: Gym) => newsOf(g).length + openKept(g).length;
const openChanges = () => go({ at: 'gymNews' });
/** One line on Home: what others changed in the gym this person trains in. */
export function GymNewsLine() {
  const g = gymNow();
  const n = changesIn(g);
  if (!chosenGym() || !n) return null;
  const [one] = newsOf(g);
  const text = n === 1 && one ? `${spotText(one, one.to ?? one.from)}: ${valueText(one.field, one.to)}` : t('gym.changes', { n });
  return <Line label={text} sub={gymName(g)} onClick={openChanges} />;
}
/** That it closed is this person's word alone: not sent yet, not confirmed, or somebody said otherwise. */
const onlyMine = (g: Gym) => {
  const spot: Spot = { field: 'closed' };
  return (
    waitsFor(g, spot) ||
    (g.kept ?? []).some(k => sameSpot(k, spot)) ||
    S.edits.some(e => e.gym === g.id && !e.sent && sameSpot(e, spot))
  );
};
/** At the top of the equipment: closed or not, what arrived, and what somebody doubts. */
export function OthersSay({ g }: { g: Gym }) {
  const n = changesIn(g);
  const open = doubted(g);
  const held = heldBack();
  return (
    <>
      {held > 0 && <Line label={t('care.held', { n: held })} sub={t('care.held_what')} onClick={() => go({ at: 'gymRules' })} />}
      {g.closed && (
        <section class="question">
          <p>{onlyMine(g) ? t('gym.waits') : t('gym.closed_since', { day: day(g.closed) })}</p>
          <button type="button" class="btn" onClick={() => edit(g.id, 'closed', '', false)}>
            {t('gym.still_open')}
          </button>
        </section>
      )}
      {n > 0 && <Line label={t('gym.changes', { n })} onClick={openChanges} />}
      {open.length > 0 && (
        <section class="question">
          <h2>{t('gym.somebody_says')}</h2>
          {open.map(d => (
            <div key={d.field + (d.key ?? '')} class="stack">
              <p>
                <b>{spotText(d, d.to)}</b>
                {`: ${valueText(d.field, d.to)}`}
              </p>
              {d.field === 'at' ? (
                <button type="button" class="btn" onClick={() => go({ at: 'gymMap', id: g.id })}>
                  {t('gym.pin_look')}
                </button>
              ) : (
                <div class="pair">
                  <button type="button" class="btn" onClick={() => edit(g.id, d.field, d.key ?? '', d.to)}>
                    {t('gym.right')}
                  </button>
                  <button type="button" class="btn" onClick={() => confirm(g.id, d)}>
                    {t('gym.wrong')}
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}
    </>
  );
}
/** Under one part: a doubt, or that nobody has confirmed it. */
export function Mark({ g, id }: { g: Gym; id: string }) {
  const spot: Spot = { field: 'part', key: id };
  if (g.private) return null;
  if (waitsFor(g, spot)) return <small class="mark">{t('gym.waits')}</small>;
  if (doubtAt(g, spot)) return <small class="mark">{t('gym.doubted')}</small>;
  return g.fresh?.includes(id) ? <small class="mark">{t('gym.fresh')}</small> : null;
}
/** What arrived, each change with its own way back. */
export function GymNewsSheet() {
  const g = gymNow();
  const [shown] = useState(() => newsOf(g));
  const kept = openKept(g);
  const now = (o: News) => ({ id: '', gym: g.id, at: 0, ...o });
  return (
    <Sheet title={t('gym.changes', { n: shown.length + kept.length })}>
      <ul class="rows">
        {shown.map(o => (
          <li key={o.field + (o.key ?? '')}>
            <div class="row-main">
              <b>{spotText(o, o.to ?? o.from)}</b>
              <small data-own={o.field !== 'part'}>
                {t('log.change', { from: valueText(o.field, o.from), to: valueText(o.field, o.to) })}
              </small>
            </div>
            {canUndo(now(o)) && !(o.field === 'home' && !g.mayHide) && (
              <button type="button" class="btn small" onClick={() => undo(now(o))}>
                {t('undo')}
              </button>
            )}
          </li>
        ))}
      </ul>
      {kept.map(k => (
        <section key={k.field + (k.key ?? '')} class="stack">
          <h3>{spotText(k, k.to ?? k.theirs)}</h3>
          <p>{t('gym.you_set', { mine: valueText(k.field, k.to), theirs: valueText(k.field, k.theirs) })}</p>
          <div class="pair">
            <button type="button" class="btn" onClick={() => keepMine(g.id, k)}>
              {t('gym.keep_mine')}
            </button>
            <button type="button" class="btn" onClick={() => takeTheirs(g.id, k)}>
              {t('gym.take_theirs')}
            </button>
          </div>
        </section>
      ))}
      <button
        type="button"
        class="btn main"
        onClick={() => {
          looked(g.id);
          back();
        }}
      >
        {t('done')}
      </button>
    </Sheet>
  );
}
const where = (g: Gym) => {
  if (homeWaits(g) || waitsFor(g, { field: 'at' })) return t('gym.waits');
  if (g.home) return t('gym.at_home');
  return facts(whereIs(g) || t('gym.no_address'), !!g.address && !g.at && t('gym.no_pin'));
};
/** On top of a gym: where it is, and the way to give it to others. */
export function WhereItIs({ g }: { g: Gym }) {
  return (
    <div class="stack">
      {!g.private && (
        <Line
          icon="pin"
          label={t('gym.address_map')}
          sub={where(g)}
          onClick={() => go({ at: g.address && !g.home ? 'gymMap' : 'gymPlace', id: g.id })}
        />
      )}
      <Line icon="code" label={t('gym.code')} sub={t('gym.code_what')} onClick={() => go({ at: 'gymCode', id: g.id })} />
    </div>
  );
}
/** The end of a shared gym: what is rarely needed. */
export function AboutGym({ g }: { g: Gym }) {
  const closed = () => {
    edit(g.id, 'closed', '', true);
    say(t('gym.said_closed'), () => edit(g.id, 'closed', '', false));
  };
  if (g.private) return null;
  return (
    <>
      <div class="pair">
        <button type="button" class="btn" onClick={() => go({ at: 'gymName', id: g.id })}>
          {t('rename')}
        </button>
        {!g.closed && (
          <button type="button" class="btn danger" onClick={closed}>
            {t('gym.closed_for_good')}
          </button>
        )}
      </div>
      <Say gym={g.id} name={gymName(g)} />
    </>
  );
}
/** Street, town and country. */
export function AddressFields({ a, set }: { a: Address; set: (a: Address) => void }) {
  return (
    <>
      <label class="field">
        <span>{t('gym.street')}</span>
        <input type="text" value={a.street} autocomplete="off" onInput={e => set({ ...a, street: e.currentTarget.value })} />
      </label>
      <label class="field">
        <span>{t('gym.town')}</span>
        <input type="text" value={a.town} autocomplete="off" onInput={e => set({ ...a, town: e.currentTarget.value })} />
      </label>
      <CountryField value={a.country} codes={COUNTRIES} set={country => set({ ...a, country })} />
    </>
  );
}
/** Rows under the field at once. One letter more finds the rest. */
const MOST_COUNTRIES = 6;
/** The country as it is known, and a tap to type another one. Nobody scrolls through 249 of them. */
export function CountryField({ value, codes, set }: { value: string; codes: string[]; set: (code: string) => void }) {
  const [text, type] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const typing = text !== null;
  useEffect(() => {
    if (typing) field.current?.focus();
  }, [typing]);
  const pick = (c: string) => {
    type(null);
    if (c !== value) set(c);
  };
  const known = codes.includes(value);
  const found = typing ? countriesLike(text, codes, [value, ...S.gyms.map(g => g.address?.country ?? ''), likelyCountry()]) : [];
  return (
    <div class="field">
      <span id="country">{t('gym.country')}</span>
      {typing ? (
        <div class="picker">
          <label class="search">
            <Icon name="search" />
            <input
              type="search"
              ref={field}
              value={text}
              aria-label={t('gym.country_find')}
              placeholder={t('gym.country_find')}
              onInput={e => type(e.currentTarget.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && found[0]) pick(found[0]);
                if (e.key !== 'Escape') return;
                e.stopPropagation(); // or the whole sheet closes
                type(null);
              }}
            />
          </label>
          <ul class="rows">
            {found.slice(0, MOST_COUNTRIES).map(c => (
              <li key={c}>
                <button type="button" class="row-main" onClick={() => pick(c)}>
                  <b>{countryName(c)}</b>
                </button>
              </li>
            ))}
          </ul>
          {!found.length && <p>{t('gym.country_none')}</p>}
        </div>
      ) : (
        <button type="button" class="line country" aria-describedby="country" onClick={() => type('')}>
          <span>{known ? countryName(value) : t('choose')}</span>
          <Icon name="search" />
        </button>
      )}
    </div>
  );
}
export const emptyAddress = (): Address => ({
  street: '',
  town: '',
  country: (S.gyms.find(g => g.id === S.gymId && g.address) ?? S.gyms.find(g => g.address))?.address?.country ?? likelyCountry(),
});
export const tidyAddress = (a: Address): Address => ({
  street: cut(a.street, MOST_PLACE.street),
  town: cut(a.town, MOST_PLACE.town),
  country: a.country,
});
/** This person said that it is a home, and it is not agreed yet, or not even sent. */
export const homeWaits = (g: Gym) =>
  !!g.home &&
  !g.mayHide &&
  (waitsFor(g, { field: 'home' }) || S.edits.some(e => e.gym === g.id && e.field === 'home' && !e.sent && !e.undone));
/** Who will see the address, before it is typed. While the list is closed it says that it can open, because it may later. */
export function WhoSees() {
  const [open, set] = useState(false);
  useEffect(() => {
    void listOpen().then(o => set(o === true));
  }, []);
  return <p>{t(open ? 'gym.address_open' : 'gym.address_public')}</p>;
}
/** A link and a code with the equipment inside, for the wall of the gym or for a friend. */
export function GymCodeSheet({ id }: { id: string }) {
  const g = S.gyms.find(o => o.id === id);
  const link = g && linkOf(wallCode(g));
  if (!g || !link) return null;
  return (
    <Sheet title={gymName(g)}>
      <p>{t(g.private ? 'gym.code_private' : g.address ? 'gym.code_shared' : 'gym.code_home')}</p>
      <Code text={link} />
      <div class="pair">
        {canGive() && (
          <button type="button" class="btn" onClick={() => void shareLink(link)}>
            {t('send.share')}
          </button>
        )}
        <button type="button" class="btn" onClick={() => void copyText(link)}>
          {t('invite.copy_link')}
        </button>
      </div>
    </Sheet>
  );
}
/** Asked at most once for each part while the app is open. */
const asked = new Set<string>();
/** After a set on something that somebody says is gone: whoever has just used it knows best. */
export function askStill(e: Exercise) {
  const g = gymNow();
  const d = doubted(g).find(o => o.field === 'part' && o.to !== 'here' && e.needs.some(n => n.includes(o.key ?? '')));
  if (!d?.key || asked.has(`${g.id} ${d.key}`)) return;
  // With another way to do it, nobody knows which one was used.
  if (e.needs.some(n => n.includes(d.key!) && n.length > 1)) return;
  asked.add(`${g.id} ${d.key}`);
  say(t('gym.still', { what: partName(d.key) }), () => confirm(g.id, d), t('gym.still_yes'));
}
