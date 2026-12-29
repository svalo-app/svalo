// Who trains along: people from last time or a new name, before the start or in the middle. The same list says who has left.
import { useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { back, close, go, replace } from '../shared/nav';
import { S, update } from '../shared/store';
import { IconButton, More, Sheet, Sortable, Switch } from '../shared/ui';
import { type Along, invite, startWith } from '../workout/actions';
import { move, newId } from '../workout/plan';
import { NAME_MOST } from './buddies';
import { nameAt } from './Lanes';
import { PhoneEach } from './PhoneEach';
import { canSeal } from './seal';
import { leave, MOST, OWNER, personOf, placeOf, present } from './turns';

function NewName({ add, taken }: { add: (name: string) => void; taken: string[] }) {
  const [name, set] = useState('');
  const clean = name.replace(/\s+/g, ' ').trim();
  const twice = taken.some(o => o.toLocaleLowerCase() === clean.toLocaleLowerCase());
  return (
    <form
      class="new-name"
      onSubmit={e => {
        e.preventDefault();
        if (!clean || twice) return;
        add(clean);
        set('');
      }}
    >
      <input
        type="text"
        value={name}
        maxLength={NAME_MOST}
        aria-label={t('turns.name')}
        placeholder={t('turns.name')}
        onInput={e => set(e.currentTarget.value)}
      />
      <button type="submit" class="btn" disabled={!clean || twice}>
        {t('turns.add')}
      </button>
    </form>
  );
}
export function TurnsSheet({ draft }: { draft?: boolean | undefined }) {
  if (draft) return <Choose draft />;
  if (!S.live) return null; // ended meanwhile, on another device or in another window
  return S.live.together ? <Running /> : <Choose draft={false} />;
}

function Choose({ draft }: { draft: boolean }) {
  const [fresh, setFresh] = useState<Along[]>([]);
  const [on, setOn] = useState<string[]>([]);
  const known = [...S.buddies.map(({ id, name }) => ({ id, name })), ...fresh];
  const full = on.length >= MOST - 1;
  const start = () => {
    const people = on.flatMap(id => known.filter(o => o.id === id));
    const d = S.draft;
    if (!draft) {
      invite(people);
      return back();
    }
    close();
    if (d) startWith(d, people);
  };
  return (
    <Sheet title={t('turns')}>
      <p>{t('turns.what')}</p>
      {known.map(o => (
        <Switch
          key={o.id}
          own
          label={o.name}
          on={on.includes(o.id)}
          set={v => setOn(v ? (full ? on : [...on, o.id]) : on.filter(id => id !== o.id))}
        />
      ))}
      {full ? (
        <p class="dim">{t('turns.full')}</p>
      ) : (
        <NewName
          taken={known.map(o => o.name)}
          add={name => {
            const id = newId();
            setFresh([...fresh, { id, name }]);
            setOn([...on, id]);
          }}
        />
      )}
      <button type="button" class="btn main" disabled={!on.length} onClick={start}>
        {t('turns.start', { n: on.length + 1 })}
      </button>
      {canSeal() && (
        <button
          type="button"
          class="btn wide"
          onClick={() => {
            const d = S.draft;
            const people = on.flatMap(id => known.filter(o => o.id === id));
            if (!draft) return invite(people);
            if (d) startWith(d, people);
            replace({ at: 'turns' });
          }}
        >
          {t('sync.title')}
        </button>
      )}
      <More label={t('turns.where')}>
        <p>{t('turns.private')}</p>
      </More>
      {S.buddies.length > 0 && (
        <button type="button" class="link" onClick={() => go({ at: 'buddies' })}>
          {t('buddies')}
        </button>
      )}
    </Sheet>
  );
}
function Running() {
  const l = S.live!;
  const { order } = l.together!;
  const here = present(l);
  const others = S.buddies.filter(b => !order.includes(b.id));
  const full = here.length >= MOST;
  return (
    <Sheet title={t('turns')}>
      <Sortable
        list={order}
        id={id => id}
        name={id => nameAt(placeOf(l, id))}
        onMove={(a, b) => update(() => move(order, a, b))}
        row={id => (
          <>
            <span class="row-main">
              <b data-own>{nameAt(placeOf(l, id))}</b>
              {!here.includes(id) ? (
                <small>{t('turns.left')}</small>
              ) : (
                l.together!.link && personOf(placeOf(l, id))?.phone && <small>{t('sync.own_phone')}</small>
              )}
            </span>
            {here.includes(id) ? (
              here.length > 1 && (
                <button type="button" class="btn small" onClick={() => update(() => leave(l, id))}>
                  {t('turns.leaves')}
                </button>
              )
            ) : (
              <button
                type="button"
                class="btn small"
                disabled={full}
                onClick={() =>
                  id === OWNER ? invite([{ id: OWNER, name: '' }]) : invite([{ id, name: nameAt(placeOf(l, id)) }])
                }
              >
                {t('turns.back')}
              </button>
            )}
          </>
        )}
      />
      {full ? (
        <p class="dim">{t('turns.full')}</p>
      ) : (
        <>
          {others.map(b => (
            <div class="line" key={b.id}>
              <span data-own>{b.name}</span>
              <IconButton icon="plus" label={t('turns.add_one', { name: b.name })} onClick={() => invite([b])} />
            </div>
          ))}
          <NewName
            taken={[...S.buddies.map(b => b.name), ...order.map(id => nameAt(placeOf(l, id)))]}
            add={name => invite([{ id: newId(), name }])}
          />
        </>
      )}
      <More label={t('how_it_works')}>
        <p>{t('turns.leaves_what')}</p>
      </More>
      <PhoneEach />
    </Sheet>
  );
}
