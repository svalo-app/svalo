import { useEffect, useRef, useState } from 'preact/hooks';
import { OFFERED } from '../exercises/exercises';
import { otherIn, setOther } from '../exercises/made';
import { Kettlebell } from '../face/Kettlebell';
import { day, facts, num, t, time } from '../i18n/i18n';
import { englishPart, groupName, gymName, partName } from '../i18n/names';
import { bare } from '../map/names';
import { back, go, replace, routes } from '../shared/nav';
import { chosenGym, gymNow, S, say, update } from '../shared/store';
import { Fold, Icon, IconButton, Line, NumField, Radio, Sheet, Switch, Bar as TopBar } from '../shared/ui';
import { me } from '../sync/account';
import { fetchEdits } from '../sync/engine';
import { useBusy } from '../sync/waits';
import { PlateSizes } from '../workout/PlateSizes';
import { newId } from '../workout/plan';
import { WeighHere } from '../workout/WeighLine';
import { cares } from './Care';
import { choose } from './choose';
import { canUndo, edit, editsOf, same, undo } from './edits';
import {
  type Bar,
  barsIn,
  EMPTY_STATED,
  finely,
  type Gym,
  has,
  inside,
  isOpen,
  PARTS,
  type Part,
  type Placed,
  plateMachines,
  possibleCount,
  pulleys,
  RACKS,
  REST,
  STARTS,
  secondRack,
  stated,
  usualBars,
} from './gym';
import { Learn } from './Learn';
import { addGym } from './Place';
import { addressLine, whereIs } from './places';
import { agreed } from './rules';
import { AboutGym, Mark, OthersSay, WhereItIs, WhoSees } from './SharedGym';
import { IsIt, type Like, shareAs } from './share';
import { waitsFor } from './shared';
import { ratioText, spotText, valueText } from './words';

const GROUPS = [...new Set(PARTS.map(p => p.group))];
const possible = (g: Gym) => possibleCount(inside(g));
/** Without a number from the server it came from a code, and nobody was asked about it yet. */
const kind = (g: Gym) => {
  if (g.private) return t('gym.private');
  if (g.closed) return t('gym.is_closed');
  const shared = t(g.rev === undefined ? 'gym.copied' : 'gym.shared');
  return facts(whereIs(g), shared);
};

export function GymScreen() {
  if (chosenGym()) return <Equipment />;
  return (
    <div class="screen">
      <TopBar title={t('gyms.title')} />
      <main class="scroll pad">
        <Gyms onAdd={() => go(addGym())} onFind={() => go({ at: 'gymFind' })} />
      </main>
    </div>
  );
}
const beforeMine = (gym: string, part: string) =>
  (editsOf(gym).find(e => e.key === part && e.field === 'part' && e.by === undefined)?.from ?? null) as 'here' | 'gone' | null;
function Equipment() {
  const g = gymNow();
  const remove = () => {
    choose('');
    update(s => {
      s.gyms = s.gyms.filter(o => o.id !== g.id);
    });
    say(t('undo.deleted', { what: gymName(g) }), () => {
      update(s => {
        if (!s.gyms.some(o => o.id === g.id)) s.gyms = [...s.gyms, g];
      });
      choose(g.id);
    });
  };
  return (
    <div class="screen">
      <TopBar title={gymName(g)} sub={kind(g)}>
        <button type="button" class="btn small" onClick={() => go({ at: 'gyms' })}>
          {t('gym.change')}
        </button>
      </TopBar>
      <main class="scroll pad">
        {!g.private && <OthersSay g={g} />}
        <p>{t(isOpen(g) ? 'gym.open' : 'gym.possible_of', { n: possible(g), all: OFFERED.length })}</p>
        <Learn g={g} workouts={S.mine} />
        <WhereItIs g={g} />
        <WeighHere gym={g.id} />
        {g.private && me() && (
          <button type="button" class="btn wide" onClick={() => go({ at: 'gymPlace', id: g.id })}>
            {t('gym.share')}
          </button>
        )}
        <Kit g={g} />
        <Fold label={t('gym.weights')} sub={unknown(g) > 0 && t('gym.weights_open', { n: unknown(g) })}>
          <Weights g={g} />
          <PlateSizes gym={g} />
        </Fold>
        {!g.private && (me() || editsOf(g.id).length > 0) && <Line label={t('gym.log')} onClick={() => go({ at: 'gymLog' })} />}
        <AboutGym g={g} />
        {g.private && (
          <div class="pair">
            <button type="button" class="btn" onClick={() => go({ at: 'gymName', id: g.id })}>
              {t('rename')}
            </button>
            <button type="button" class="btn danger" onClick={remove}>
              {t('gym.delete')}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
/** Everything a gym can have, folded: a tap on a group or a few letters lead to one item. */
function Kit({ g }: { g: Gym }) {
  // Only what the gym itself has: here() also counts the person's own bands and what is there just today.
  const all = stated(g);
  const open = isOpen(g);
  const [text, set] = useState('');
  const others = otherIn(g.id);
  const answer = (p: Part, v: 'here' | 'gone' | null) =>
    // Taking back an own word that still waits means what was there before it.
    edit(g.id, 'part', p.id, v ?? (waitsFor(g, { field: 'part', key: p.id }) ? beforeMine(g.id, p.id) : null));
  const row = (p: Part) => (
    <li key={p.id}>
      {open ? (
        <Here p={p} now={g.answers[p.id]} say={v => answer(p, v)} />
      ) : (
        <Switch label={partName(p.id)} sub={englishPart(p.id)} on={has(p.id, all)} set={v => answer(p, v ? 'here' : 'gone')} />
      )}
      <Mark g={g} id={p.id} />
      {p.id === 'band' && S.settings.myBands && <small class="mark">{t('gym.own_bands')}</small>}
    </li>
  );
  const own = ({ o, name, on }: (typeof others)[number]) => (
    <li key={o.id}>
      <Switch own label={name} on={on} set={v => setOther(o.id, g.id, v)} />
    </li>
  );
  /** That this is all, or that there is more than anybody has listed. */
  const rest = (all: boolean) => {
    const was = g.answers[REST] ?? null;
    edit(g.id, 'part', REST, all ? 'gone' : 'here');
    say(t(all ? 'gym.rest_none_said' : 'gym.rest_more_said'), () => edit(g.id, 'part', REST, was));
  };
  const count = (parts: Part[]) => parts.filter(p => has(p.id, all)).length;
  const words = bare(text).split(' ').filter(Boolean);
  const like = (name: string) => words.every(w => ` ${bare(name)}`.includes(` ${w}`));
  // The list has its English name too: that is what stands on many machines.
  const found = words.length ? PARTS.filter(p => like(partName(p.id)) || like(p.name)) : [];
  const foundOwn = words.length ? others.filter(o => like(o.name)) : [];
  return (
    <Fold
      label={t('gym.equipment')}
      sub={open ? t('gym.equipment_so_far', { n: count(PARTS) }) : t('gym.equipment_n', { n: count(PARTS), all: PARTS.length })}
      open={!open && !count(PARTS) && !g.closed}
    >
      <label class="search">
        <Icon name="search" />
        <input
          type="search"
          value={text}
          aria-label={t('gym.equipment_find')}
          placeholder={t('gym.equipment_find')}
          onInput={e => set(e.currentTarget.value)}
        />
      </label>
      {words.length > 0 ? (
        found.length + foundOwn.length ? (
          <ul class="rows parts">
            {found.map(row)}
            {foundOwn.map(own)}
          </ul>
        ) : (
          <p>{t('gym.equipment_none')}</p>
        )
      ) : (
        <>
          {GROUPS.map(n => {
            const parts = PARTS.filter(p => p.group === n);
            return (
              <Fold
                key={n}
                inner
                label={groupName(n)}
                value={open ? `${count(parts) || ''}` : `${count(parts)} / ${parts.length}`}
              >
                <ul class="rows parts">{parts.map(row)}</ul>
              </Fold>
            );
          })}
          {others.length > 0 && (
            <Fold inner label={t('own.gym')} value={`${others.filter(o => o.on).length} / ${others.length}`}>
              <ul class="rows parts">{others.map(own)}</ul>
            </Fold>
          )}
        </>
      )}
      <button type="button" class="btn wide" onClick={() => rest(open)}>
        {t(open ? 'gym.rest_none' : 'gym.rest_more')}
      </button>
      {me() && <Line label={t('machine.photo')} sub={t('machine.photo_how')} onClick={() => go({ at: 'ai' })} />}
    </Fold>
  );
}
/** One kind of equipment where not everything is known: there, not there, or no word about it. A second tap takes the word back. */
function Here({ p, now, say }: { p: Part; now: 'here' | 'gone' | undefined; say: (v: 'here' | 'gone' | null) => void }) {
  const small = englishPart(p.id);
  return (
    <fieldset class="split-row here" aria-label={partName(p.id)}>
      <span>
        {partName(p.id)}
        {small && <small lang="en">{small}</small>}
      </span>
      <span class="chips">
        {(['here', 'gone'] as const).map(v => (
          <button type="button" key={v} aria-pressed={now === v} onClick={() => say(now === v ? null : v)}>
            {t(v === 'here' ? 'gym.here' : 'gym.not_here')}
          </button>
        ))}
      </span>
    </fieldset>
  );
}
/** Machines and pulleys nobody has weighed or measured here yet. */
const unknown = (g: Gym) => plateMachines(g).filter(id => !g.empty[id]).length + pulleys(g).filter(id => !g.ratio[id]).length;
/** What the equipment itself weighs: bars, empty machines, and how the pulleys change the stack. */
function Weights({ g }: { g: Gym }) {
  const bars = barsIn(g);
  const plates = plateMachines(g);
  const cables = pulleys(g);
  const setBar = (b: Bar, kg: number) => edit(g.id, 'bar', b.id, { part: b.part, kg });
  return (
    <>
      {bars.length > 0 && (
        <section>
          <h2>{t('gym.bars')}</h2>
          <ul class="rows weights">
            {bars.map(b => (
              <li key={g.id + b.id}>
                <b>{b.part === 'barbell' ? t('gym.barbell') : partName(b.part)}</b>
                <NumField label={t('gym.weight_of', { what: partName(b.part) })} value={b.kg} onChange={v => v && setBar(b, v)} />
                {bars.filter(o => o.part === b.part).length > 1 && (
                  <IconButton
                    icon="close"
                    label={t('gym.remove_bar', { kg: b.kg })}
                    onClick={() => edit(g.id, 'bar', b.id, null)}
                  />
                )}
              </li>
            ))}
          </ul>
          {bars.some(b => b.part === 'barbell') && (
            <button type="button" class="btn" onClick={() => edit(g.id, 'bar', newId(), { part: 'barbell', kg: 15 })}>
              <Icon name="plus" />
              {t('gym.another_bar')}
            </button>
          )}
        </section>
      )}
      {has('dumbbells', stated(g)) && (
        <section>
          <h2>{partName('dumbbells')}</h2>
          <Switch label={partName(RACKS.fine)} on={finely(g)} set={v => edit(g.id, 'part', RACKS.fine, v ? 'here' : 'gone')} />
          <Switch
            label={partName(RACKS.second)}
            on={secondRack(g)}
            set={v => edit(g.id, 'part', RACKS.second, v ? 'here' : 'gone')}
          />
        </section>
      )}
      {plates.length > 0 && (
        <section>
          <h2>{t('gym.empty')}</h2>
          <ul class="rows">
            {plates.map(id => (
              <li key={g.id + id}>
                <button type="button" class="row-main split-row" onClick={() => go({ at: 'empty', part: id })}>
                  <b>{partName(id)}</b>
                  <span>{g.empty[id] ? `${num(g.empty[id])} kg` : '?'}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {cables.length > 0 && (
        <section>
          <h2>{t('gym.pulleys')}</h2>
          <ul class="rows">
            {cables.map(id => (
              <li key={g.id + id}>
                <button type="button" class="row-main split-row" onClick={() => go({ at: 'ratio', part: id })}>
                  <b>{partName(id)}</b>
                  <span>{g.ratio[id] ? ratioText(g.ratio[id]) : '?'}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
/** How the rope reaches the stack. Every pulley that rises with the stack halves the way and the weight in the hand. The wheels: x, y. */
const ROPES: { ratio: 1 | 2 | 4; rope: string; top: number[]; onStack: number[] }[] = [
  { ratio: 1, rope: 'M34 78V18a8 8 0 0 1 16 0h16a8 8 0 0 1 16 0V54', top: [42, 74], onStack: [] },
  { ratio: 2, rope: 'M26 8V60a8 8 0 0 0 16 0V18a8 8 0 0 1 16 0h8a8 8 0 0 1 16 0V54', top: [50, 74], onStack: [34] },
  {
    ratio: 4,
    rope: 'M10 8V60a7 7 0 0 0 14 0V18a7 7 0 0 1 14 0V60a7 7 0 0 0 14 0V18a7 7 0 0 1 14 0h2a7 7 0 0 1 14 0V54',
    top: [31, 59, 75],
    onStack: [17, 45],
  },
];
function Ropes({ rope, top, onStack }: (typeof ROPES)[number]) {
  const middle = onStack.length ? onStack.reduce((a, b) => a + b) / onStack.length : 34;
  const half = onStack.length > 1 ? 24 : 16;
  return (
    <svg class="pulley" viewBox="0 0 96 116" aria-hidden="true">
      <path d="M2 8H94" />
      <path class="hot" d={rope} />
      {top.map(x => (
        <circle key={x} cx={x} cy="18" r="4" />
      ))}
      {onStack.map(x => (
        <g key={x}>
          <circle cx={x} cy="60" r="4" />
          <path d={`M${x} 60V78`} />
        </g>
      ))}
      <rect x={middle - half} y="78" width={2 * half} height="32" rx="3" />
      <path d={`M${middle - half} 89h${2 * half}M${middle - half} 99h${2 * half}M72 54h20`} />
    </svg>
  );
}
/** Helps to find the pulley ratio: pull the handle 100 cm and see how far the weights rise. */
export function RatioSheet({ part }: { part: string }) {
  const g = gymNow();
  const now = g.ratio[part];
  const [cm, setCm] = useState<number | undefined>();
  const save = (r: number | null) => {
    edit(g.id, 'ratio', part, r);
    back();
  };
  const exact = cm && cm <= 110 ? 100 / cm : undefined;
  // Measured by eye, so it snaps to the ratio it must be: 100 / 48 = 2.08 is 2.
  const found = exact && ([1, 1.5, 2, 3, 4].find(r => Math.abs(exact / r - 1) < 0.13) ?? Math.round(exact * 10) / 10);
  return (
    <Sheet title={t('ratio.title', { what: partName(part) })}>
      <h3>{t('ratio.look')}</h3>
      <div class="ropes" role="group" aria-label={t('ratio.look')}>
        {ROPES.map(o => (
          <button type="button" key={o.ratio} aria-pressed={now === o.ratio} onClick={() => save(o.ratio)}>
            <Ropes {...o} />
            <b>{ratioText(o.ratio)}</b>
            <small>{t(`ratio.rope_${o.ratio}`)}</small>
          </button>
        ))}
      </div>
      <h3>{t('ratio.measure')}</h3>
      <svg class="pulley" viewBox="0 0 220 120" aria-hidden="true">
        <path d="M40 108V22M40 22H170M170 22V60" />
        <circle cx="40" cy="16" r="7" />
        <circle cx="170" cy="16" r="7" />
        <rect x="24" y="62" width="32" height="34" rx="3" />
        <path d="M24 73h32M24 84h32M160 62h20" />
        <path class="hot" d="M196 40v44m-6-7l6 7 6-7M8 92V58m-6 7l6-7 6 7" />
        <text x="150" y="106">
          100 cm
        </text>
        <text x="66" y="84">
          ? cm
        </text>
      </svg>
      <p>{t('ratio.how')}</p>
      <div class="split-row">
        <b>{t('ratio.rise')}</b>
        <NumField label={t('ratio.rise')} value={undefined} unit="cm" most={111} onChange={setCm} />
      </div>
      {found && <p>{t('ratio.found', { ratio: ratioText(found), stack: 40, hand: Math.round((40 / found) * 10) / 10 })}</p>}
      <button type="button" class="btn main" disabled={!found} onClick={() => found && save(found)}>
        {t('save')}
      </button>
      {now != null && (
        <button type="button" class="btn wide" onClick={() => save(null)}>
          {t('ratio.unknown')}
        </button>
      )}
    </Sheet>
  );
}
/** Helps to find what a machine weighs without plates. */
export function EmptySheet({ part }: { part: string }) {
  const g = gymNow();
  const now = g.empty[part];
  const [kg, setKg] = useState<number | undefined>(now);
  const save = (v: number | null) => {
    edit(g.id, 'empty', part, v);
    back();
  };
  const [low, high] = EMPTY_STATED[part] ?? [];
  const title = t('gym.empty_of', { what: partName(part) });
  return (
    <Sheet title={title}>
      <ul class="ways">
        <li>{t('empty.label')}</li>
        <li>{t('empty.scale')}</li>
        {low && high && <li>{low === high ? t('empty.one', { kg: low }) : t('empty.range', { low, high })}</li>}
      </ul>
      <div class="split-row">
        <b>{t('empty.weight')}</b>
        <NumField label={title} value={now} onChange={setKg} />
      </div>
      <button type="button" class="btn main" disabled={!kg} onClick={() => kg && save(kg)}>
        {t('save')}
      </button>
      {now != null && (
        <button type="button" class="btn" onClick={() => save(null)}>
          {t('ratio.unknown')}
        </button>
      )}
    </Sheet>
  );
}
function Gyms({ onPicked, onAdd, onFind }: { onPicked?: () => void; onAdd: () => void; onFind: () => void }) {
  return (
    <>
      <Radio
        label={t('gyms.title')}
        value={chosenGym()}
        options={S.gyms.map(g => ({ id: g.id, name: gymName(g), sub: facts(kind(g), t('gym.possible', { n: possible(g) })) }))}
        onPick={id => {
          choose(id);
          onPicked?.();
        }}
      />
      <button type="button" class="btn wide" onClick={onFind}>
        <Icon name="search" />
        {t('gyms.find')}
      </button>
      <button type="button" class="btn wide" onClick={onAdd}>
        <Icon name="plus" />
        {t('gyms.add')}
      </button>
    </>
  );
}
/** From a sheet to the equipment, which can be the screen right below it. */
const toEquipment = () => (routes.at(-2)?.at === 'gym' ? back() : replace({ at: 'gym' }));
/** hello: the name of somebody who has just joined. */
export function GymsSheet({ hello }: { hello?: string | undefined }) {
  return (
    <Sheet title={hello ? t('gyms.hello', { name: hello }) : t('gyms.title')}>
      {!S.gymId && <Kettlebell place="first" />}
      <Gyms onPicked={back} onAdd={() => replace(addGym())} onFind={() => replace({ at: 'gymFind' })} />
    </Sheet>
  );
}
/** Adds a gym, or renames one. place: chosen on the map before, then everyone on this server gets it. */
export function GymNameSheet({ id, place }: { id?: string | undefined; place?: Placed | undefined }) {
  const old = S.gyms.find(g => g.id === id);
  const now = gymNow();
  const [text, set] = useState(old ? gymName(old) : (place?.name ?? ''));
  const [from, setFrom] = useState<(typeof STARTS)[number][0]>('open');
  const [busy, run] = useBusy();
  const [made, setMade] = useState<{ g: Gym; like: Like[] } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const save = () => {
    const name = text.trim();
    // Whoever only picked what is there sees what is still missing.
    if (!name) return field.current?.focus();
    if (old) {
      edit(old.id, 'name', '', name);
      return back();
    }
    if (place) return run(async () => ((await agreed()) ? add(name) : undefined));
    void add(name);
  };
  const add = async (name: string) => {
    const same = from === 'copy';
    const g: Gym = {
      id: newId(),
      name,
      private: true,
      answers: STARTS.find(s => s[0] === from)![1](now),
      bars: same ? now.bars.map(b => ({ ...b })) : usualBars(),
      empty: same ? { ...now.empty } : {},
      ratio: same ? { ...now.ratio } : {},
    };
    const before = chosenGym();
    update(s => {
      s.gyms = [...s.gyms, g];
    });
    choose(g.id);
    if (!place) return toEquipment();
    try {
      const like = await shareAs(g, place.address, place.at);
      if (like) setMade({ g, like });
      else toEquipment();
    } catch (e) {
      // Nothing is left behind of a gym that could not be shared: what was typed is still here for the next try.
      choose(before);
      update(s => {
        s.gyms = s.gyms.filter(o => o.id !== g.id);
      });
      throw e;
    }
  };
  if (made && place)
    return (
      <Sheet title={t('gym.is_it')}>
        <IsIt like={made.like} g={made.g} address={place.address} at={place.at} fresh done={toEquipment} />
      </Sheet>
    );
  return (
    <Sheet title={t(old ? 'gym.rename' : 'gym.new')}>
      {place && <p data-own>{addressLine(place.address)}</p>}
      <input
        ref={field}
        type="text"
        value={text}
        aria-label={t('name')}
        placeholder={t(place ? 'name' : 'gym.name_hint')}
        onInput={e => set(e.currentTarget.value)}
      />
      {!old && (
        <>
          <h3>{t('gym.start_with')}</h3>
          <Radio
            label={t('gym.start_with')}
            value={from}
            options={STARTS.filter(([k]) => k !== 'copy' || chosenGym()).map(([k]) => ({
              id: k,
              name: t(`gym.start_${k}`, { gym: gymName(now) }),
              ...(k === 'open' ? { sub: t('gym.start_open_what') } : {}),
            }))}
            onPick={setFrom}
          />
        </>
      )}
      {place && (
        <>
          <p>{t('gym.share_what')}</p>
          <WhoSees />
        </>
      )}
      <button type="button" class="btn main" disabled={busy} onClick={save}>
        {t(old ? 'save' : 'gym.add')}
      </button>
    </Sheet>
  );
}

/** Who changed what in a shared gym, each change with its own undo. */
export function GymLogScreen() {
  const g = gymNow();
  // Without a connection the changes known on this phone are shown.
  useEffect(() => void fetchEdits(g.id).catch(() => {}), [g.id]);
  return (
    <div class="screen">
      <TopBar title={t('gym.log')} sub={gymName(g)} />
      <main class="scroll pad">
        <ul class="rows">
          {editsOf(g.id).map(e => (
            <li key={e.id}>
              <div class={`row-main ${e.undone ? 'faint' : ''}`}>
                <b>{spotText(e, e.to ?? e.from)}</b>
                <small>
                  {same(e.from, e.to)
                    ? t('log.confirmed')
                    : t('log.change', { from: valueText(e.field, e.from), to: valueText(e.field, e.to) })}
                </small>
                <small>
                  {t(e.undone ? 'log.undone' : 'log.by', {
                    who: e.by === undefined ? t('you') : e.by || t('log.somebody'),
                    when: `${day(e.at)} ${time(e.at)}`,
                  })}
                </small>
                {e.state && !e.undone && <small>{t(e.state === 'waits' ? 'gym.waits' : 'log.dropped')}</small>}
              </div>
              {canUndo(e) && (
                <button type="button" class="btn small" onClick={() => undo(e)}>
                  {t('undo')}
                </button>
              )}
              {cares() && e.by !== undefined && (
                <IconButton
                  icon="more"
                  label={t('care.say')}
                  onClick={() => go({ at: 'gymReport', gym: g.id, name: spotText(e, e.to ?? e.from), edit: e.id })}
                />
              )}
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
