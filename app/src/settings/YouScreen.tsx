// The tab You: who somebody is, with whom and with what they train, the features they can switch on, and what is connected. Settings are a page of their own behind the gear.

import { body } from '../body/engine';
import { APPLE, PRIVACY, SHELL, SOURCE, VERSION } from '../config';
import { HevyLine } from '../exchange/HevyScreen';
import { IntervalsLine } from '../exchange/IntervalsScreen';
import { Exchange } from '../exchange/LoadScreen';
import { focusWords } from '../focus/FocusScreen';
import { day, num, t } from '../i18n/i18n';
import { gymName } from '../i18n/names';
import { copyText } from '../shared/copy';
import { fpsLately } from '../shared/frames';
import { go } from '../shared/nav';
import { S, update } from '../shared/store';
import { NotSaved } from '../shared/Trouble';
import { Bar, Icon, IconButton, Line, Seg, Switch, TellButton } from '../shared/ui';
import { systemNow, versionNow } from '../shared/version';
import { me, signedIn } from '../sync/account';
import { inUse } from '../workout/bands';
import { myPath } from '../workout/PathScreen';
import { PATHS } from '../workout/path';
import { bodyKnown } from '../workout/weight';
import { BodyWeight } from './BodyWeight';
import { PhoneAppLine } from './PhoneApp';
import { UpdateCard, UpdateLine } from './UpdateCard';

const onOff = (on: boolean) => t(on ? 'on' : 'off');
export function YouScreen() {
  const s = S.settings;
  const who = me();
  const path = myPath();
  return (
    <div class="screen">
      <header class="bar tabbed">
        <div class="bar-text">
          <h1>{t('tab.you')}</h1>
        </div>
        <TellButton />
        <IconButton icon="gear" label={t('settings')} onClick={() => go({ at: 'settings' })} />
      </header>
      <main class="scroll pad settings">
        <NotSaved />
        <UpdateCard />
        <section class="lines">
          <Line
            icon="you"
            label={who?.name ?? t('account')}
            sub={who ? t('account') : t('account.none')}
            opens="account"
            onClick={() => go({ at: 'account' })}
          />
          <Line
            icon="scale"
            label={t('weigh.title')}
            value={bodyKnown ? `${num(s.bodyKg)} kg` : ''}
            own
            opens="bodyWeight"
            onClick={() => go({ at: 'bodyWeight' })}
          />
        </section>
        {who && (
          <section>
            <h2>{t('you.people')}</h2>
            <div class="lines">
              {signedIn()?.friends && (
                <Line icon="friends" label={t('friends')} opens="friends" onClick={() => go({ at: 'friends' })} />
              )}
              <Line icon="coach" label={t('coach')} opens="coach" onClick={() => go({ at: 'coach' })} />
            </div>
          </section>
        )}
        <section>
          <h2>{t('you.features')}</h2>
          <div class="lines">
            <Line
              icon="target"
              label={t('focus.title')}
              value={focusWords(s.focus)}
              opens="focus"
              onClick={() => go({ at: 'focus' })}
            />
            <Line
              icon="run"
              label={t('running')}
              value={onOff(s.running.on)}
              opens="running"
              onClick={() => go({ at: 'running' })}
            />
            <Line
              icon="pull"
              label={t('path.title')}
              value={onOff(!!path)}
              onClick={() => go(path ? { at: 'path' } : { at: 'pathStart', ex: PATHS[0]! })}
            />
            <Line
              icon="turns"
              label={t('turns')}
              value={String(S.buddies.length || '')}
              opens="buddies"
              onClick={() => go({ at: 'buddies' })}
            />
          </div>
        </section>
        <section>
          <h2>{t('you.equipment')}</h2>
          <div class="lines">
            <Line
              icon="gym"
              label={t('you.gyms')}
              sub={S.gyms.map(gymName).join(', ')}
              opens="gym"
              onClick={() => go({ at: 'gym' })}
            />
            <Line
              icon="band"
              label={t('band.mine')}
              value={String(inUse(s.bands).length || '')}
              opens="bands"
              onClick={() => go({ at: 'bands' })}
            />
          </div>
        </section>
        <section>
          <h2>{t('connected')}</h2>
          <div class="lines">
            {who && <Line icon="plug" label={t('ai')} sub={t('connected.ai')} opens="ai" onClick={() => go({ at: 'ai' })} />}
            <IntervalsLine />
            <HevyLine />
            <Line icon="data" label={t('files')} sub={t('load.apps')} opens="files" onClick={() => go({ at: 'files' })} />
          </div>
        </section>
        <section>
          <h2>{t('you.more')}</h2>
          <div class="lines">
            <Line icon="help" label={t('help')} sub={t('help.what')} opens="help" onClick={() => go({ at: 'help' })} />
            <PageLine icon="shield" label={t('privacy')} href={PRIVACY} />
            <UpdateLine />
          </div>
        </section>
      </main>
    </div>
  );
}
export function BodyWeightScreen() {
  const s = S.settings;
  return (
    <div class="screen">
      <Bar title={t('weigh.title')} />
      <main class="scroll pad settings">
        <section>
          <BodyWeight />
          {s.bodyAt > 0 && <p class="dim">{t('weigh.typed', { day: day(s.bodyAt) })}</p>}
        </section>
        <section>
          <h2>{t('weigh.when')}</h2>
          <Switch
            label={t('weigh.when_old')}
            on={s.weighAsk}
            set={v =>
              update(o => {
                o.settings.weighAsk = v;
              })
            }
          />
        </section>
        <p class="dim">{t('weigh.why')}</p>
      </main>
    </div>
  );
}
/** Workouts out of the files of other apps, and into one. */
export function FilesScreen() {
  return (
    <div class="screen">
      <Bar title={t('files')} />
      <main class="scroll pad settings">
        <Exchange />
      </main>
    </div>
  );
}
/** A line that opens a page outside of Svalo, and nothing without an address. */
function PageLine({ icon, label, href }: { icon?: string; label: string; href: string }) {
  if (!href) return null;
  return (
    <a class="line" href={href} target="_blank" rel="noreferrer">
      {icon && <Icon name={icon} />}
      <span>{label}</span>
      <Icon name="next" />
    </a>
  );
}
export function HelpScreen() {
  const s = S.settings;
  return (
    <div class="screen">
      <Bar title={t('help')} />
      <main class="scroll pad settings">
        <section>
          <div class="lines">
            <Line label={t('try.title')} opens="try" onClick={() => go({ at: 'try' })} />
            <Line label={t('feedback')} opens="feedback" onClick={() => go({ at: 'feedback' })} />
            <Line label={t('changes')} value={VERSION} opens="changes" onClick={() => go({ at: 'changes' })} />
            <Line label={t('credits')} opens="credits" onClick={() => go({ at: 'credits' })} />
            <PageLine label={t('source')} href={SOURCE} />
            <PhoneAppLine />
          </div>
          <p>{t('help.medical')}</p>
          <Switch
            label={t('settings.tell')}
            on={s.tell}
            set={v =>
              update(o => {
                o.settings.tell = v;
              })
            }
          />
        </section>
        <section>
          <h2>{t('settings.fps')}</h2>
          <Seg
            label={t('settings.fps')}
            value={s.counter}
            options={[
              ['off', t('fps.off')],
              ['figure', t('fps.with_figure')],
              ['all', t('fps.all')],
            ]}
            onPick={v =>
              update(o => {
                o.settings.counter = v;
              })
            }
          />
          {SHELL && !APPLE && s.counter !== 'off' && <p class="dim">{t('settings.memory')}</p>}
          <button type="button" class="btn" onClick={() => void report()}>
            {t('settings.graphics')}
          </button>
        </section>
      </main>
    </div>
  );
}
/** What the phone's graphics can do, to be sent when the body looks wrong. */
async function report() {
  const fps = fpsLately();
  await copyText(
    [(await body()).r.report(), fps && `${Math.round(fps)} FPS`, versionNow(), systemNow(), navigator.userAgent]
      .filter(Boolean)
      .join(', '),
  );
}
