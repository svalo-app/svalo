import { useState } from 'preact/hooks';
import { ExerciseList } from '../exercises/ExerciseList';
import { t } from '../i18n/i18n';
import { plainName } from '../i18n/names';
import { go } from '../shared/nav';
import { S } from '../shared/store';
import { Icon, Seg, TellButton } from '../shared/ui';
import { Clients } from '../sync/coach';
import { clients } from '../sync/coaching';
import { editTemplate, fromTemplate, start } from '../workout/actions';
import { lacking } from '../workout/HomeScreen';

type Part = 'templates' | 'exercises' | 'clients';
/** Kept while the app is open, so coming back shows the same part. */
let last: Part = 'templates';
export function LibraryScreen() {
  const [part, set] = useState<Part>(last);
  const [regions, setRegions] = useState<string[]>([]);
  const pick = (p: Part) => {
    last = p;
    set(p);
  };
  const parts: [Part, string][] = [
    ['templates', t('templates')],
    ['exercises', t('exercises')],
  ];
  if (clients().length) parts.push(['clients', t('coach.clients')]);
  return (
    <div class="screen">
      <header class="bar tabbed">
        <h1>{t('tab.library')}</h1>
        <TellButton />
      </header>
      <main class="scroll pad">
        <Seg label={t('tab.library')} value={part} options={parts} onPick={pick} />
        {part === 'templates' ? (
          <Templates />
        ) : part === 'clients' ? (
          <Clients />
        ) : (
          <ExerciseList regions={regions} setRegions={setRegions} />
        )}
      </main>
    </div>
  );
}
function Templates() {
  return (
    <>
      {S.templates.length > 0 ? (
        <ul class="rows">
          {S.templates.map(o => (
            <li key={o.id}>
              <button type="button" class="row-main" onClick={() => editTemplate(o)}>
                <b>{o.name}</b>
                <small>{o.items.map(i => plainName(i.ex)).join(', ')}</small>
                {lacking(o) > 0 && <small class="warn-text">{t('home.not_here', { n: lacking(o) })}</small>}
              </button>
              {!S.live && (
                <button
                  type="button"
                  class="pick"
                  aria-label={t('home.start_now', { name: o.name })}
                  onClick={() => start(fromTemplate(o))}
                >
                  <Icon name="play" fill />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p class="empty">{t('library.no_templates')}</p>
      )}
      <button type="button" class="btn" onClick={() => editTemplate()}>
        <Icon name="plus" />
        {t('template.new')}
      </button>
      <button type="button" class="btn" onClick={() => go({ at: 'ready' })}>
        {t('ready')}
      </button>
      <button type="button" class="btn" onClick={() => go({ at: 'paste' })}>
        {t('link.paste')}
      </button>
      <button type="button" class="btn" onClick={() => go({ at: 'plans' })}>
        {t('plans')}
      </button>
    </>
  );
}
