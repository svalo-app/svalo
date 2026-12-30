// Reporting a mistake in an exercise, and telling the owner of the server anything else. The owner reads it here too.
import { useEffect, useState } from 'preact/hooks';
import { CONTACT, HOME, MAKERS } from '../config';
import { giveFile } from '../data/phone';
import { lookAt } from '../exercises/moves';
import { isOwn } from '../exercises/own';
import { HomeClaims, homeClaims, readHomeClaims } from '../gym/Homes';
import { GymReports, gymReports, readGymReports } from '../gym/Reports';
import { day, facts, languageNow, num, t, time } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { copyText } from '../shared/copy';
import { back, go } from '../shared/nav';
import { redraw, say, sayWithFace } from '../shared/store';
import { Bar, Icon, IconButton, Line, More, Seg, Sheet, Switch } from '../shared/ui';
import { me, onNewPerson } from '../sync/account';
import { hereHost } from '../sync/address';
import { ApiError, call } from '../sync/api';
import { useBusy, useFresh } from '../sync/waits';
import { goesWithout, makersHost, mayChoose, type Report, receivers, reports, signedNow, takeBack } from './makers';
import {
  ABOUT,
  type About,
  askSent,
  asMail,
  asText,
  drop,
  howItWent,
  inWords,
  type Message,
  type Sent,
  sendAll,
  sendWithout,
  stillHere,
  waiting,
  whereNow,
  write,
} from './outbox';
import { draw } from './picture';
import { WhoReads } from './ShowsName';
import { forgetShot, type Seen, type Shot, shotNow, takeShot } from './seen';
import { realExercise } from './trail';

/** What the server has of this person, newest first. */
let sent: Sent[] = [];
onNewPerson(() => {
  sent = [];
  all = null;
});
async function refresh() {
  if (!me()) return;
  try {
    sent = await askSent();
    redraw();
  } catch (e) {
    // An older server does not know it, and without a connection what waits here is still shown.
    if (!(e instanceof ApiError)) throw e;
  }
}
const aboutName = (a: About | null | undefined) => (a ? t(a === 'text' ? 'feedback.words' : `feedback.${a}`) : '');
/** An own exercise is known only to its maker, and its name is the first line of the message. */
const nameIn = (m: Message) => (m.exercise && !isOwn(m.exercise) ? nameOf(m.exercise) : (m.movement?.name ?? ''));
const words = (m: Message) => asText(m, nameIn(m), aboutName(m.about));

type Part = keyof Seen;
const PARTS: Part[] = ['picture', 'steps', 'errors', 'facts'];
const ago = (list: [number, string][]) => list.map(([s, what]) => `${num(s)} s: ${what}`);
const lines = (seen: Seen, part: Part): string[] =>
  part === 'facts'
    ? Object.entries(seen.facts ?? {}).map(([k, v]) => `${k}: ${v}`)
    : part === 'steps' || part === 'errors'
      ? ago(seen[part] ?? [])
      : [];
const Picture = ({ of }: { of: string }) => <img class="seen" src={`data:image/jpeg;base64,${of}`} alt={t('feedback.picture')} />;
const Lines = ({ of }: { of: string[] }) => (
  <ul class="plain seen">
    {of.map((s, k) => (
      <li key={k}>{s}</li>
    ))}
  </ul>
);
/** What goes along, open to read, each part with a switch. It shows the very message that is sent. */
function Along({
  all,
  sent: now,
  on,
  set,
}: {
  all: Seen;
  sent: Seen;
  on: (part: Part) => boolean;
  set: (part: Part, on: boolean) => void;
}) {
  return (
    <div class="along">
      <h3>{t('feedback.goes_along')}</h3>
      {PARTS.filter(p => (p === 'picture' ? all.picture : lines(all, p).length > 0)).map(p => (
        <div key={p}>
          <Switch label={t(`feedback.${p}`)} on={on(p)} set={on => set(p, on)} />
          {p === 'picture'
            ? typeof now.picture === 'string' && (
                <>
                  <Picture of={now.picture} />
                  <p class="dim">{t('feedback.covered')}</p>
                </>
              )
            : lines(now, p).length > 0 && (
                <details>
                  <summary>{t('feedback.read')}</summary>
                  <Lines of={lines(now, p)} />
                </details>
              )}
        </div>
      ))}
    </div>
  );
}
function Form({
  start,
  choices,
  shot,
  onDone,
}: {
  start: Omit<Message, 'text'>;
  choices: readonly About[];
  shot?: Shot | null;
  onDone?: () => void;
}) {
  const [about, setAbout] = useState<About | undefined>(start.about);
  const [text, setText] = useState('');
  const [picture, setPicture] = useState<string | null>(null);
  const [picked, setPicked] = useState<Partial<Record<Part, boolean>>>({});
  const [busy, run] = useBusy();
  useEffect(() => {
    if (shot?.page) void draw(shot.page).then(setPicture);
  }, []);
  const to = receivers();
  const makers = to.includes('makers');
  const toOwner = to.includes('owner');
  // To people they don't know, a picture goes only if they add it.
  const on = (p: Part) => picked[p] ?? !(p === 'picture' && makers);
  const all: Seen = shot ? { ...(picture ? { picture } : {}), steps: shot.steps, errors: shot.errors, facts: shot.facts } : {};
  const seen = Object.fromEntries(
    PARTS.filter(p => on(p) && (p === 'picture' ? all.picture : lines(all, p).length)).map(p => [p, all[p]]),
  ) as Seen;
  const message: Message = {
    ...start,
    ...(about ? { about } : {}),
    // A report without words still says what it is about.
    text: text.trim() || (shot && start.kind === 'app' && about ? aboutName(about) : ''),
    ...(Object.keys(seen).length ? { seen } : {}),
  };
  const send = () =>
    run(async () => {
      const id = write(message);
      setText('');
      try {
        const whole = await sendAll();
        await refresh();
        const went = howItWent(id);
        if (went !== 'thanks') say(t(`feedback.${went}`));
        else if (whole) sayWithFace(t('feedback.thanks'), 'report');
        else say(t('feedback.thanks_no_picture'));
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        say(t(e.code === 'blocked' ? 'error.blocked' : `feedback.${howItWent(id, e.code)}`));
      }
      onDone?.();
    });
  return (
    <>
      <div class="chips">
        {choices.map(a => (
          <button type="button" key={a} aria-pressed={about === a} onClick={() => setAbout(about === a ? undefined : a)}>
            {aboutName(a)}
          </button>
        ))}
      </div>
      <textarea
        rows={shot ? 3 : 4}
        maxLength={2000}
        value={text}
        aria-label={t('feedback.text')}
        placeholder={t('feedback.text')}
        onInput={e => setText(e.currentTarget.value)}
      />
      <WhoReads />
      <button type="button" class="btn main" disabled={busy || !(message.text || (start.exercise && about))} onClick={send}>
        {t('feedback.send')}
      </button>
      {!signedNow() && !mayChoose() && CONTACT && (
        <>
          <a class="btn" href={asMail(words(message), [...lines(seen, 'errors'), ...lines(seen, 'steps')])}>
            {t('feedback.mail')}
          </a>
          <p class="dim">{t('feedback.mail_sees', { to: CONTACT })}</p>
        </>
      )}
      {!shot && <p class="dim">{t('feedback.along', { what: inWords(message) })}</p>}
      {shot && <Along all={all} sent={seen} on={on} set={(p, on) => setPicked({ ...picked, [p]: on })} />}
      {shot && (
        <More label={t('feedback.more_along')}>
          <p>{inWords(message)}</p>
          {message.seen && toOwner && (
            <p>
              {t('feedback.how_long')} {t(hereHost() === HOME ? 'copies.here' : 'copies.other')}
            </p>
          )}
          {makers && (
            <p>
              {t('feedback.how_long_makers', { to: makersHost() })} {t(MAKERS === HOME ? 'copies.here' : 'copies.other')}
            </p>
          )}
        </More>
      )}
    </>
  );
}
/** From any screen, or from an exercise with a mistake in it. view: how the figure was looked at. */
export function ReportSheet({
  ex,
  moment,
  view,
}: {
  ex?: string | undefined;
  moment?: number | undefined;
  view?: string | undefined;
}) {
  // Taken once: what the person saw when they tapped, not what goes on behind the sheet.
  const [shot] = useState(() => shotNow() ?? takeShot());
  useEffect(() => forgetShot, []);
  const start: Omit<Message, 'text'> = ex
    ? {
        kind: 'exercise',
        exercise: ex,
        ...(moment == null ? {} : { moment }),
        app: { ...shot.app, screen: `style ${shot.facts.style}${view ? `, ${view}` : ''}`.slice(0, 60) },
      }
    : { kind: 'app', about: 'broken', app: shot.app };
  return (
    <Sheet quiet title={ex ? t('feedback.mistake_in', { what: nameOf(ex) }) : t('tell')}>
      <Form start={start} shot={shot} choices={ex ? ABOUT.exercise : ABOUT.app} onDone={back} />
    </Sheet>
  );
}
export function FeedbackScreen() {
  useFresh(refresh);
  useFresh(readHomeClaims);
  useFresh(readGymReports);
  const [start] = useState(() => ({ kind: 'app' as const, about: 'idea' as const, app: whereNow(languageNow(), '', null) }));
  const [busy, run] = useBusy();
  const mine = waiting();
  const theirs = reports();
  /** What waits for a sign-in goes without one. */
  const sendNow = async () => {
    const ids = mine.map(w => w.id);
    for (const id of ids) sendWithout(id);
    const code = await sendAll().then(
      () => undefined,
      e => {
        if (!(e instanceof ApiError)) throw e;
        return e.code;
      },
    );
    redraw();
    say(t(`feedback.${howItWent(ids.find(stillHere) ?? ids[0]!, code)}`));
  };
  const row = (r: Report) => (
    <li key={r.id}>
      <Said m={r.message} at={r.at} to={makersHost()} />
      <button type="button" class="btn small" onClick={() => void copyText(words(r.message))}>
        {t('invite.copy')}
      </button>
      <IconButton
        icon="close"
        label={t('feedback.withdraw')}
        onClick={() => {
          void takeBack(r.id);
          redraw();
        }}
      />
    </li>
  );
  return (
    <div class="screen">
      <Bar title={t('feedback')} />
      <main class="scroll pad settings">
        {me()?.owner && (
          <section class="lines">
            <Line
              label={t('feedback.inbox')}
              sub={facts(
                gymReports() > 0 && t('care.reports_n', { n: gymReports() }),
                homeClaims() > 0 && t('gym.homes_n', { n: homeClaims() }),
              )}
              onClick={() => go({ at: 'inbox' })}
            />
          </section>
        )}
        <section>
          <Form start={start} choices={ABOUT.app} />
        </section>
        {mine.length + theirs.filter(r => !r.sent).length > 0 && (
          <section>
            <h2>{t('feedback.waiting')}</h2>
            <ul class="rows">
              {theirs.filter(r => !r.sent).map(row)}
              {mine.map(w => (
                <li key={w.id}>
                  <Said m={w.message} at={w.at} />
                  <button type="button" class="btn small" onClick={() => void copyText(words(w.message))}>
                    {t('invite.copy')}
                  </button>
                  <IconButton
                    icon="close"
                    label={t('feedback.withdraw')}
                    onClick={() => {
                      drop(w.id);
                      redraw();
                    }}
                  />
                </li>
              ))}
            </ul>
            {mine.length > 0 && goesWithout() && (
              <>
                <p class="dim">{t('feedback.waits_sign_in')}</p>
                <button type="button" class="btn" disabled={busy} onClick={() => run(sendNow)}>
                  {t('feedback.send_without')}
                </button>
              </>
            )}
          </section>
        )}
        {sent.length + theirs.filter(r => r.sent).length > 0 && (
          <section>
            <h2>{t('feedback.sent')}</h2>
            <ul class="rows">
              {theirs.filter(r => r.sent).map(row)}
              {sent.map(m => (
                <li key={m.id}>
                  <Said m={m} at={m.at} done={m.done} />
                  <IconButton
                    icon="close"
                    label={t('feedback.withdraw')}
                    onClick={() => !busy && run(() => call('DELETE', `/feedback/${m.id}`).then(refresh))}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
function Said({ m, at, done, who, to }: { m: Message; at: number; done?: boolean; who?: string | null; to?: string }) {
  const title = [nameIn(m), aboutName(m.about)].filter(Boolean).join(': ');
  return (
    <div class="row-main">
      {title && <b>{title}</b>}
      {m.text && <p class="said">{m.text}</p>}
      <small>
        {[
          to || (m.nameless || who === null ? t('feedback.nameless') : who),
          `${day(at)} ${time(at)}`,
          done ? t('feedback.done') : '',
        ]
          .filter(Boolean)
          .join(', ')}
        {done && <Icon name="check" />}
      </small>
    </div>
  );
}

interface Received extends Omit<Sent, 'id'> {
  n: number;
  /** Null: they did not want to say. */
  who: string | null;
  /** From somebody without an account here. */
  outside?: true;
}
interface Page {
  feedback: Received[];
  waiting: number;
  more: boolean;
}
let all: Page | null = null;
const page = (open: boolean, before?: number) =>
  call<Page>('GET', `/feedback/all?${open ? 'open=true&' : ''}${before ? `before=${before}` : ''}`);
const pictureOf = async (n: number) => (await call<{ picture: string }>('GET', `/feedback/all/${n}/picture`)).picture;
/** The picture is fetched only when it is wanted, so that the list opens fast. */
function WhatTheySaw({ n, seen, stranger }: { n: number; seen: Seen; stranger: boolean }) {
  const [picture, setPicture] = useState('');
  const [busy, run] = useBusy();
  return (
    <div class="along">
      {seen.picture === true && !picture && (
        <>
          {stranger && <p class="dim">{t('feedback.picture_stranger')}</p>}
          <button type="button" class="btn small" disabled={busy} onClick={() => run(async () => setPicture(await pictureOf(n)))}>
            {t('feedback.picture')}
          </button>
        </>
      )}
      {picture && <Picture of={picture} />}
      {seen.picture === false && <p class="dim">{t('feedback.no_room')}</p>}
      {(['steps', 'errors', 'facts'] as const)
        .filter(p => lines(seen, p).length > 0)
        .map(p => (
          <details key={p}>
            <summary>{t(`feedback.${p}`)}</summary>
            <Lines of={lines(seen, p)} />
          </details>
        ))}
    </div>
  );
}
/** Only for the owner of the server. */
export function InboxScreen() {
  const [open, setOpen] = useState(true);
  const [sure, setSure] = useState<number | null>(null);
  const [busy, run] = useBusy();
  const read = async (only = open) => {
    all = await page(only);
    redraw();
  };
  useFresh(read);
  useFresh(readHomeClaims);
  useFresh(readGymReports);
  const change = (f: () => Promise<unknown>) => run(() => f().then(() => read()));
  const more = () =>
    run(async () => {
      const next = await page(open, all!.feedback.at(-1)!.n);
      all = { ...next, feedback: [...all!.feedback, ...next.feedback] };
    });
  /** Everything as a file, for whoever works on it. */
  const save = () =>
    run(async () => {
      const list: Received[] = [];
      for (let p = await page(false); ; p = await page(false, list.at(-1)!.n)) {
        for (const m of p.feedback)
          list.push(m.seen?.picture === true ? { ...m, seen: { ...m.seen, picture: await pictureOf(m.n) } } : m);
        if (!p.more || !p.feedback.length) break;
      }
      await giveFile(`svalo-feedback-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(list, null, 1));
    });
  return (
    <div class="screen">
      <Bar title={t('feedback.inbox')} />
      <main class="scroll pad settings">
        <GymReports />
        <HomeClaims />
        <Seg
          label={t('feedback.inbox')}
          value={open ? 'open' : 'all'}
          options={[
            ['open', all?.waiting ? `${t('feedback.new')} (${num(all.waiting)})` : t('feedback.new')],
            ['all', t('feedback.all')],
          ]}
          onPick={v => {
            setOpen(v === 'open');
            run(() => read(v === 'open'));
          }}
        />
        {all && !all.feedback.length && <p class="empty">{t('feedback.none')}</p>}
        {all?.feedback.map(m => {
          const ex = realExercise(m.exercise ?? m.seen?.facts?.exercise);
          return (
            <div class="card" key={m.n}>
              <Said m={m} at={m.at} done={m.done} who={m.outside ? t('feedback.outside') : m.who} />
              <small class="dim">{inWords(m)}</small>
              {m.seen && <WhatTheySaw n={m.n} seen={m.seen} stranger={!!m.outside} />}
              <div class="split-row">
                <button
                  type="button"
                  class="btn small"
                  disabled={busy}
                  onClick={() => change(() => call('PATCH', `/feedback/all/${m.n}`, { done: !m.done }))}
                >
                  {t(m.done ? 'feedback.not_done' : 'feedback.mark')}
                </button>
                {__WORKSHOP__ && m.movement && (
                  <button type="button" class="btn small" onClick={() => lookAt(m.movement!)}>
                    {t('own.move_look')}
                  </button>
                )}
                {ex && (
                  <button type="button" class="btn small" onClick={() => go({ at: 'exercise', ex })}>
                    {t('feedback.look')}
                  </button>
                )}
                <button
                  type="button"
                  class="btn small danger"
                  disabled={busy}
                  onClick={() => (sure === m.n ? change(() => call('DELETE', `/feedback/all/${m.n}`)) : setSure(m.n))}
                >
                  {t(sure === m.n ? 'feedback.delete_yes' : 'feedback.delete')}
                </button>
              </div>
            </div>
          );
        })}
        {all?.more && (
          <button type="button" class="btn" disabled={busy} onClick={more}>
            {t('feedback.more')}
          </button>
        )}
        <button type="button" class="btn" disabled={busy || !all?.feedback.length} onClick={save}>
          {t('feedback.save')}
        </button>
      </main>
    </div>
  );
}
