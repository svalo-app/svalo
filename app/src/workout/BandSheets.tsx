// The person's own bands: the list, picking one for a set, and one band with its colour. The test for its help is in BandTest.tsx.
import { useState } from 'preact/hooks';
import { day, t } from '../i18n/i18n';
import { back, go, replace } from '../shared/nav';
import { S, say, update } from '../shared/store';
import { Bar, Icon, IconButton, NumField, Sheet, Sortable, Switch } from '../shared/ui';
import { signedIn } from '../sync/account';
import { personOf } from '../together/turns';
import { current, desk } from './actions';
import { arranged, DOTS, hexOf, inUse, isHex, keepBand, NAME_MOST, onSet, refresh, slidersOf } from './bands';
import { move, newId, setBand } from './plan';
import type { OwnBand } from './types';

export const bandById = (id: string | undefined) => S.settings.bands.find(b => b.id === id);
export const keep = (band: OwnBand) =>
  update(s => {
    s.settings.bands = keepBand(s.settings.bands, band);
    for (const i of s.live?.workout.items ?? []) refresh(i, s.settings.bands);
  });
/** "about 20 kg help, printed on the band" */
function helpText(b: OwnBand): string {
  if (b.kg == null) return '';
  const from = b.from ?? 'typed';
  const how = t(`band.from_${from}`);
  return `${t('band.about', { kg: b.kg })}, ${b.at && (from === 'dumbbell' || from === 'scale') ? `${how}, ${day(b.at)}` : how}`;
}
export const Dot = ({ of }: { of: string | undefined }) =>
  isHex(of) ? <i class="dot" style={{ '--of': of }} /> : <i class={`dot ${of && DOTS.includes(of as 'red') ? of : 'none'}`} />;
/** The dot of a band on a set. A band that was removed since has none. */
export const DotOf = ({ id }: { id: string }) => <Dot of={bandById(id)?.dot} />;

export function BandsScreen() {
  const list = inUse(S.settings.bands);
  const remove = (b: OwnBand) => {
    keep({ ...b, old: true });
    say(t('undo.removed', { what: b.name }), () => {
      const { old: _, ...rest } = b;
      keep(rest);
    });
  };
  const order = (from: number, to: number) =>
    update(s => {
      const next = inUse(s.settings.bands);
      move(next, from, to);
      s.settings.bands = [...arranged(next), ...s.settings.bands.filter(b => b.old)];
    });
  return (
    <div class="screen">
      <Bar title={t('band.mine')} />
      <main class="scroll pad settings">
        {list.length > 1 && <p class="dim">{t('band.order')}</p>}
        <Sortable
          list={list}
          id={b => b.id}
          name={b => b.name}
          onMove={order}
          row={b => (
            <>
              <button type="button" class="row-main" onClick={() => go({ at: 'band', id: b.id })}>
                <b>
                  <Dot of={b.dot} /> {b.name}
                </b>
                {b.kg != null && <small>{helpText(b)}</small>}
              </button>
              <IconButton icon="close" label={t('remove_what', { what: b.name })} onClick={() => remove(b)} />
            </>
          )}
        />
        <button type="button" class="btn wide" onClick={() => go({ at: 'band' })}>
          {t('band.add')}
        </button>
        <Switch
          label={t('band.along')}
          on={!!S.settings.myBands}
          set={v =>
            update(s => {
              // Never deleted: a setting that is missing changes nothing on the other phone, which would then switch it on again.
              s.settings.myBands = v;
            })
          }
        />
        <p class="dim">{t('band.along_why')}</p>
      </main>
    </div>
  );
}
/** Which band helps in the set on screen, and in the ones after it. */
export function BandPickSheet() {
  const l = desk();
  const i = l && current(l);
  const s = i?.sets[l!.set];
  if (!l || !i || !s) return null;
  const pick = (b: OwnBand | null) => {
    update(() => setBand(i, l.set, b ? onSet(b) : undefined));
    back();
  };
  // Bands somebody brought along are only on their own sets.
  const mine = inUse(S.settings.bands);
  const brought = i.sets.flatMap(q => (q.band && !mine.some(b => b.id === q.band!.id) ? [q.band] : []));
  const all: OwnBand[] = [...mine, ...brought.filter((b, k) => brought.findIndex(o => o.id === b.id) === k)];
  return (
    <Sheet title={t('band.which')}>
      <div class="menu">
        <button type="button" aria-current={!s.band} onClick={() => pick(null)}>
          {t('variant.any_band')}
          <small>{t('band.any_why')}</small>
        </button>
        {all.map(b => (
          <button type="button" key={b.id} aria-current={s.band?.id === b.id} onClick={() => pick(b)}>
            <Dot of={b.dot} /> {b.name}
            {b.kg != null && <small>{helpText(b)}</small>}
          </button>
        ))}
        <button type="button" onClick={() => replace({ at: 'band', pick: true })}>
          {t('band.add')}
        </button>
      </div>
    </Sheet>
  );
}
/** Pink, which is not among the eight. */
const FIRST = { hue: 330, light: 65 };
/** Any colour by two sliders. Ours, because the one of the system looks different on every phone. */
function Mixer({ of, set }: { of: string; set: (hex: string) => void }) {
  // The place of the sliders cannot be read back from black or white.
  const [at, setAt] = useState(() => slidersOf(of));
  const slide = (part: Partial<typeof at>) => {
    const next = { ...at, ...part };
    setAt(next);
    set(hexOf(next));
  };
  return (
    <div class="mixer" style={{ '--of': hexOf({ hue: at.hue, light: 50 }) }}>
      <input
        type="range"
        class="hue"
        min="0"
        max="359"
        value={at.hue}
        aria-label={t('band.hue')}
        onInput={e => slide({ hue: Number(e.currentTarget.value) })}
      />
      <input
        type="range"
        class="light"
        min="5"
        max="100"
        value={at.light}
        aria-label={t('band.light')}
        onInput={e => slide({ light: Number(e.currentTarget.value) })}
      />
    </div>
  );
}
export function BandSheet({ id, pick }: { id?: string | undefined; pick?: boolean | undefined }) {
  const was = bandById(id);
  const [name, setName] = useState(was?.name ?? '');
  const [dot, setDot] = useState(was?.dot);
  // Stays on its button when one of the others is tried.
  const [mixed, setMixed] = useState(isHex(was?.dot) ? was?.dot : undefined);
  const mix = (hex: string) => {
    setDot(hex);
    setMixed(hex);
  };
  const [kg, setKg] = useState(was?.kg);
  const [printed, setPrinted] = useState(was?.from === 'printed');
  const tested = was?.from === 'dumbbell' || was?.from === 'scale';
  const now = pick ? desk() : null;
  const theirs = !!now && !!personOf(now);
  const save = (): string => {
    const { kg: _, from: __, low, high, at, dot: ___, ...rest } = was ?? { id: newId(), name: '' };
    const same = tested && kg === was!.kg && !printed;
    const next: OwnBand = {
      ...rest,
      name: name.trim(),
      ...(dot ? { dot } : {}),
      ...(kg == null ? {} : { kg, from: same ? was!.from! : printed ? 'printed' : 'typed' }),
      ...(same ? { low: low!, high: high!, at: at! } : {}),
    };
    const l = pick ? desk() : null;
    // The band of somebody else does not land among the owner's.
    if (!l || !personOf(l)) keep(next);
    if (l) update(() => setBand(current(l)!, l.set, onSet(next)));
    return next.id;
  };
  return (
    <Sheet title={was ? was.name : t('band.add')}>
      <input
        type="text"
        value={name}
        maxLength={NAME_MOST}
        aria-label={t('name')}
        placeholder={t('band.name_hint')}
        onInput={e => setName(e.currentTarget.value)}
      />
      {signedIn() && <p class="dim">{t('band.seen')}</p>}
      <div class="dots" role="group" aria-label={t('band.dot')}>
        {DOTS.map(c => (
          <button
            type="button"
            key={c}
            aria-pressed={dot === c}
            aria-label={t(`band.${c}`)}
            onClick={() => setDot(dot === c ? undefined : c)}
          >
            <Dot of={c} />
          </button>
        ))}
        <button
          type="button"
          class="own"
          aria-pressed={isHex(dot)}
          onClick={() => (isHex(dot) ? setDot(undefined) : mix(mixed ?? hexOf(FIRST)))}
        >
          {mixed ? <Dot of={mixed} /> : <Icon name="palette" />}
          {t('band.own')}
        </button>
      </div>
      {isHex(dot) && <Mixer of={dot} set={mix} />}
      <div class="field">
        <span>{t('band.help')}</span>
        <NumField label={t('band.help')} value={kg} most={200} onChange={setKg} />
      </div>
      {tested && kg === was!.kg && <p class="dim">{helpText(was!)}</p>}
      {kg != null && <Switch label={t('band.printed')} on={printed} set={setPrinted} />}
      {!theirs && (
        <button type="button" class="btn wide" disabled={!name.trim()} onClick={() => replace({ at: 'bandTest', id: save() })}>
          {t(tested ? 'band.test_again' : 'band.test')}
        </button>
      )}
      <button
        type="button"
        class="btn main"
        disabled={!name.trim()}
        onClick={() => {
          save();
          back();
        }}
      >
        {t('save')}
      </button>
    </Sheet>
  );
}
