import './shared/older';
import { render } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { BodyScreen } from './body/BodyScreen';
import { prepare } from './body/engine';
import { FullBody } from './body/FullBody';
import { PictureSheet } from './body/PictureSheet';
import { WorkoutPictureScreen } from './body/SharePicture';
import { APP_NAME } from './config';
import { goOn, keepCopy, rescue } from './data/backup';
import { forgetNow, keepStorage, matchBars, onAddress, onBackButton } from './data/phone';
import { broken, standsUp } from './data/web-part';
import { HevyScreen } from './exchange/HevyScreen';
import { refreshHevy } from './exchange/hevy-link';
import { IntervalsInfoScreen, IntervalsScreen, whenBack } from './exchange/IntervalsScreen';
import { comesBack, disconnect, lookQuietly } from './exchange/intervals-link';
import { LoadPickScreen, LoadScreen } from './exchange/LoadScreen';
import { ShareSheet } from './exchange/ShareSheet';
import { ExerciseScreen, OriginSheet } from './exercises/ExerciseScreen';
import { guestNames } from './exercises/exercises';
import { cameFrom, forgetMoves, takeMove } from './exercises/moves';
import { OwnAskSheet, OwnJoinScreen, OwnScreen } from './exercises/OwnScreen';
import { LargeSheet, VariantSheet } from './exercises/VariantSheet';
import { Kettlebell } from './face/Kettlebell';
import { FeedbackScreen, InboxScreen, ReportSheet } from './feedback/FeedbackScreen';
import { sendQuietly } from './feedback/outbox';
import { tellNow } from './feedback/seen';
import { fault, follow as followSteps, screenShown } from './feedback/trail';
import { AheadScreen } from './focus/Ahead';
import { FocusScreen } from './focus/FocusScreen';
import { GymHiddenScreen, GymReportSheet, GymRulesSheet } from './gym/Care';
import { FindGymScreen, GymSeenScreen } from './gym/FindGym';
import { GymMapScreen } from './gym/GymMap';
import { EmptySheet, GymLogScreen, GymNameSheet, GymScreen, GymsSheet, RatioSheet } from './gym/GymScreen';
import { freshen } from './gym/list';
import { GymPlaceScreen } from './gym/Place';
import { askAfterChanges } from './gym/rules';
import { GymCodeSheet, GymNewsSheet } from './gym/SharedGym';
import { HistoryScreen, PastScreen, SummaryScreen } from './history/HistoryScreens';
import { MadeUpScreen } from './history/MadeUpScreen';
import { HurtsScreen, InsteadSheet } from './hurts/HurtsScreen';
import { hurting } from './hurts/today';
import { languageNow, t } from './i18n/i18n';
import { namesFrom } from './i18n/known';
import { gymName } from './i18n/names';
import { LibraryScreen } from './library/LibraryScreen';
import { PickReceived } from './library/PickReceived';
import { ReadyScreen } from './library/ReadyScreen';
import { ReceivedScreen } from './library/ReceivedScreen';
import { take, takeAddress } from './library/received';
import { PasteSheet, SendSheet } from './library/ShareSheets';
import { PlansScreen } from './plans/PlansScreen';
import { LegsSheet, RunningScreen, RunSheet, UsualSheet } from './running/RunningScreen';
import { StyleScreen, StyleSheet } from './settings/BodyStyle';
import { ChangesScreen, newsForNobody } from './settings/ChangesScreen';
import { LicencesScreen } from './settings/LicencesScreen';
import { PhoneAppScreen, wantsSteps } from './settings/PhoneApp';
import {
  CreditsScreen,
  DataScreen,
  LanguageScreen,
  LookScreen,
  SettingsScreen,
  TrainingScreen,
  TrashScreen,
} from './settings/SettingsScreen';
import { BodyWeightScreen, FilesScreen, HelpScreen, YouScreen } from './settings/YouScreen';
import { showAccent } from './shared/accent';
import { Fps } from './shared/Fps';
import { mendGaps } from './shared/gaps';
import { onKeys } from './shared/keys';
import {
  back,
  canBack,
  clicked,
  clickedFirst,
  go,
  guardWith,
  isSheet,
  listen,
  type Route,
  replace,
  routes,
  screens,
  TABS,
  tabFrom,
} from './shared/nav';
import { Active, Beside } from './shared/nav-context';
import { besideTop, followRoom, room } from './shared/panes';
import { book, forgetBeside, history, hush, onChange, open, redraw, S, toast } from './shared/store';
import { Boundary, Broken } from './shared/Trouble';
import { onTell } from './shared/tell';
import { Icon, useNow } from './shared/ui';
import { learnAndroid } from './shared/version';
import { clock, sinceText } from './shared/words';
import { AccountScreen, DevicesScreen, ToBrowserSheet, whenIn } from './sync/AccountScreen';
import { AsideSheet } from './sync/AsideSheet';
import { beKnown, onNewPerson, openAccount, refreshMe, signedIn } from './sync/account';
import { AiScreen, ProposalScreen } from './sync/ai';
import { comesIn, followBrowser } from './sync/browser';
import { TimesScreen } from './sync/ClientPast';
import { ClientScreen, CoachScreen, NoticesScreen } from './sync/coach';
import { people, refreshCoach } from './sync/coaching';
import { onSynced, startSync } from './sync/engine';
import { FriendsScreen, refreshFriends } from './sync/friends';
import { askedForCode, readLink, readPaying } from './sync/links';
import { MoveScreen } from './sync/MoveScreen';
import { codeWaits } from './sync/mail';
import { ConfirmSheet, NotMeSheet, SpareKeyScreen } from './sync/SpareKey';
import { watchForUpdates } from './sync/update';
import { WayBackScreen } from './sync/WayBack';
import { BuddiesScreen, HandSheet } from './together/BuddiesScreen';
import { LoadingSheet } from './together/Plates';
import { startRooms } from './together/room';
import { TurnsSheet } from './together/TurnsSheet';
import { desk, unsaved } from './workout/actions';
import { BandPickSheet, BandSheet, BandsScreen } from './workout/BandSheets';
import { BandTestSheet } from './workout/BandTest';
import { HomeScreen, MusclesScreen, WeekSheet } from './workout/HomeScreen';
import { startLock } from './workout/lock-link';
import { PathScreen, PathStartSheet } from './workout/PathScreen';
import { PickScreen } from './workout/PickScreen';
import { LeaveSheet, PlannedSheet, PlanScreen } from './workout/PlanScreen';
import { WorkoutNameSheet } from './workout/Rename';
import {
  DisplaySheet,
  FinishSheet,
  JoinSheet,
  Keypad,
  MoreSheet,
  NameSheet,
  NoteSheet,
  OrderSheet,
  TargetSheet,
  WhenSheet,
} from './workout/Sheets';
import { startTimers } from './workout/sound';
import { TryScreen } from './workout/TryScreen';
import { WeighSheet } from './workout/WeighLine';
import { WorkoutScreen } from './workout/WorkoutScreen';

function View({ r }: { r: Route }) {
  switch (r.at) {
    case 'home':
      return <HomeScreen />;
    case 'body':
      return <BodyScreen />;
    case 'history':
      return <HistoryScreen />;
    case 'library':
      return <LibraryScreen />;
    case 'gym':
      return <GymScreen />;
    case 'plan':
      return <PlanScreen desk={r.desk} />;
    case 'workout':
      return <WorkoutScreen />;
    case 'you':
      return <YouScreen />;
    case 'settings':
      return <SettingsScreen />;
    case 'language':
      return <LanguageScreen />;
    case 'files':
      return <FilesScreen />;
    case 'help':
      return <HelpScreen />;
    case 'bodyWeight':
      return <BodyWeightScreen />;
    case 'trash':
      return <TrashScreen />;
    case 'training':
      return <TrainingScreen />;
    case 'path':
      return <PathScreen />;
    case 'pathStart':
      return <PathStartSheet ex={r.ex} />;
    case 'running':
      return <RunningScreen />;
    case 'run':
      return <RunSheet id={r.id} />;
    case 'usual':
      return <UsualSheet day={r.day} />;
    case 'legs':
      return <LegsSheet />;
    case 'look':
      return <LookScreen />;
    case 'muscles':
      return <MusclesScreen />;
    case 'week':
      return <WeekSheet />;
    case 'picture':
      return <PictureSheet />;
    case 'workoutPicture':
      return <WorkoutPictureScreen id={r.id} />;
    case 'figure':
      return <FullBody back={r.back} close={r.close} />;
    case 'licences':
      return <LicencesScreen />;
    case 'credits':
      return <CreditsScreen />;
    case 'style':
      return <StyleScreen />;
    case 'styleHere':
      return <StyleSheet />;
    case 'bands':
      return <BandsScreen />;
    case 'display':
      return <DisplaySheet set={r.set} />;
    case 'bandPick':
      return <BandPickSheet />;
    case 'band':
      return <BandSheet id={r.id} pick={r.pick} />;
    case 'bandTest':
      return <BandTestSheet id={r.id} />;
    case 'changes':
      return <ChangesScreen />;
    case 'data':
      return <DataScreen />;
    case 'madeUp':
      return <MadeUpScreen />;
    case 'ready':
      return <ReadyScreen />;
    case 'focus':
      return <FocusScreen />;
    case 'ahead':
      return <AheadScreen desk={r.desk} />;
    case 'plans':
      return <PlansScreen />;
    case 'received':
      return <ReceivedScreen />;
    case 'send':
      return <SendSheet past={r.past} />;
    case 'paste':
      return <PasteSheet />;
    case 'turns':
      return <TurnsSheet draft={r.draft} />;
    case 'loading':
      return <LoadingSheet />;
    case 'buddies':
      return <BuddiesScreen />;
    case 'hand':
      return <HandSheet buddy={r.buddy} id={r.id} />;
    case 'feedback':
      return <FeedbackScreen />;
    case 'inbox':
      return <InboxScreen />;
    case 'report':
      return <ReportSheet ex={r.ex} moment={r.moment} view={r.view} />;
    case 'phoneApp':
      return <PhoneAppScreen />;
    case 'friends':
      return <FriendsScreen />;
    case 'hevy':
      return <HevyScreen />;
    case 'intervals':
      return <IntervalsScreen />;
    case 'intervalsInfo':
      return <IntervalsInfoScreen />;
    case 'load':
      return <LoadScreen />;
    case 'loadPick':
      return <LoadPickScreen name={r.name} />;
    case 'move':
      return <MoveScreen />;
    case 'devices':
      return <DevicesScreen code={r.code} />;
    case 'account':
      return <AccountScreen next={r.next} />;
    case 'spareKey':
      return <SpareKeyScreen hello={r.hello} />;
    case 'wayBack':
      return <WayBackScreen hello={r.hello} />;
    case 'spareConfirm':
      return <ConfirmSheet needs={r.needs} />;
    case 'toBrowser':
      return <ToBrowserSheet />;
    case 'notMe':
      return <NotMeSheet id={r.id} />;
    case 'ai':
      return <AiScreen />;
    case 'proposal':
      return <ProposalScreen id={r.id} />;
    case 'coach':
      return <CoachScreen />;
    case 'client':
      return <ClientScreen id={r.id} />;
    case 'times':
      return <TimesScreen client={r.client} ex={r.ex} />;
    case 'notices':
      return <NoticesScreen />;
    case 'gymLog':
      return <GymLogScreen />;
    case 'summary':
      return <SummaryScreen id={r.id} />;
    case 'share':
      return <ShareSheet id={r.id} />;
    case 'past':
      return <PastScreen id={r.id} />;
    case 'exercise':
      return <ExerciseScreen ex={r.ex} down={r.down} />;
    case 'own':
      return <OwnScreen id={r.id} name={r.name} />;
    case 'ownJoin':
      return <OwnJoinScreen id={r.id} />;
    case 'ownAsk':
      return <OwnAskSheet id={r.id} />;
    case 'pick':
      return <PickScreen for={r.for} swap={r.swap} k={r.k} join={r.join} regions={r.regions} />;
    case 'pickReceived':
      return <PickReceived item={r.item} unclear={r.unclear} day={r.day} />;
    case 'more':
      return <MoreSheet />;
    case 'order':
      return <OrderSheet />;
    case 'finish':
      return <FinishSheet />;
    case 'note':
      return <NoteSheet ex={r.ex} />;
    case 'keypad':
      return <Keypad field={r.field} />;
    case 'join':
      return <JoinSheet />;
    case 'target':
      return <TargetSheet />;
    case 'planned':
      return <PlannedSheet desk={r.desk} k={r.k} />;
    case 'nameWorkout':
      return <WorkoutNameSheet id={r.id} />;
    case 'nameTemplate':
      return <NameSheet id={r.id} />;
    case 'leave':
      return <LeaveSheet />;
    case 'gyms':
      return <GymsSheet hello={r.hello} />;
    case 'gymName':
      return <GymNameSheet id={r.id} place={r.place} />;
    case 'gymFind':
      return <FindGymScreen />;
    case 'gymMap':
      return <GymMapScreen id={r.id} />;
    case 'gymPlace':
      return <GymPlaceScreen id={r.id} near={r.near} text={r.text} />;
    case 'gymSeen':
      return <GymSeenScreen />;
    case 'gymRules':
      return <GymRulesSheet />;
    case 'gymReport':
      return <GymReportSheet gym={r.gym} name={r.name} edit={r.edit} />;
    case 'gymHidden':
      return <GymHiddenScreen />;
    case 'gymCode':
      return <GymCodeSheet id={r.id} />;
    case 'gymNews':
      return <GymNewsSheet />;
    case 'ratio':
      return <RatioSheet part={r.part} />;
    case 'empty':
      return <EmptySheet part={r.part} />;
    case 'aside':
      return <AsideSheet id={r.id} />;
    case 'try':
      return <TryScreen />;
    case 'weigh':
      return <WeighSheet id={r.id} />;
    case 'when':
      return <WhenSheet />;
    case 'origin':
      return <OriginSheet ex={r.ex} muscle={r.muscle} />;
    case 'hurts':
      return <HurtsScreen />;
    case 'instead':
      return <InsteadSheet k={r.k} item={r.item} />;
    case 'variant':
      return <VariantSheet ex={r.ex} desk={r.desk} k={r.k} />;
    case 'large':
      return <LargeSheet ex={r.ex} down={r.down} at={routes.findLast(o => o.at === 'variant') ?? null} />;
  }
}
function Running() {
  const now = useNow(500);
  const l = S.live!;
  const { rest: r, warm } = desk()!;
  const rest = r ? r.until - now : 0;
  const state =
    rest > 0
      ? t('running.rest', { time: clock(rest + 999) })
      : l.was
        ? t('running.correcting')
        : l.later
          ? t('running.filling')
          : warm
            ? t('running.warmup', { time: clock(now - warm.from) })
            : sinceText(l.workout.start, now, true);
  return (
    <button type="button" class="running" onClick={() => go({ at: 'workout' })}>
      <b>{l.workout.name}</b>
      <span>{state}</span>
      <em>{t('running.continue')}</em>
    </button>
  );
}
/** Sits just above the main buttons, whatever their height is on this screen. */
function Toast() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const docks = document.querySelectorAll<HTMLElement>(room ? '.layer:not(.below) .dock' : '.layer:not(.below) .dock, footer');
    const h = Math.max(0, ...Array.from(docks, d => window.innerHeight - d.getBoundingClientRect().top));
    box.current?.style.setProperty('bottom', `${h + 10}px`);
  });
  if (!toast) return null;
  return (
    <div class="toast" role="status" ref={box}>
      {toast.face && <Kettlebell place={toast.face} />}
      <span onClick={hush}>{toast.text}</span>
      {toast.undo && (
        <button
          type="button"
          onClick={() => {
            const f = toast!.undo!;
            hush();
            f();
          }}
        >
          {toast.action ?? t('undo')}
        </button>
      )}
    </div>
  );
}
function App() {
  const [, set] = useState(0);
  // Before the first paint: an answer of the server that comes sooner would otherwise not be drawn.
  useLayoutEffect(() => onChange(() => set(n => n + 1)), []);
  useEffect(() => {
    document.documentElement.dataset.theme = S.settings.theme;
    showAccent();
    document.documentElement.lang = languageNow();
    screenShown();
  });
  useEffect(() => void matchBars(S.settings.theme), [S.settings.theme]);
  const all = screens();
  const k = all.findLastIndex(r => !isSheet(r));
  const base = all[room ? 0 : k]!;
  const sheets = all.slice(k + 1);
  const left = room === 2 && !all.slice(0, k).some(isSheet) ? besideTop(all.slice(0, k + 1)) : -1;
  // Nothing was opened from the list yet: what most people would open first.
  const first = room === 2 && left < 0 ? firstOf(all[k]!) : undefined;
  const places = first ? [...all.slice(0, k + 1), first] : all.slice(0, k + 1);
  const last = places.length - 1;
  /** The library with nothing opened keeps its place all the same. */
  const bare = room === 2 && k === 0 && all[0]!.at === 'library';
  const list = first || bare ? k : left;
  const seen = (i: number) => i === last || i === list;
  /** On a phone there is one screen, and nothing to tell apart. */
  const place = (i: number) =>
    !seen(i)
      ? 'layer below'
      : !room
        ? 'layer'
        : i === list
          ? 'layer listed'
          : list < 0
            ? 'layer solo'
            : list === 0 && i === 1
              ? 'layer opened near'
              : 'layer opened';
  useLayoutEffect(() => {
    document.getElementById('app')!.dataset.room = String(room);
  }, [room]);
  return (
    <>
      {S.settings.counter !== 'off' && <Fps everywhere={S.settings.counter === 'all'} />}
      <div class="under" inert={sheets.length > 0}>
        {places.map((r, i) =>
          isSheet(r) ? null : (
            <Active.Provider
              value={i === last && !sheets.some(o => o.at === 'variant' || o.at === 'large')}
              key={i + JSON.stringify(r)}
            >
              <div
                class={place(i)}
                data-at={room ? r.at : undefined}
                inert={!seen(i)}
                onClickCapture={
                  first && i === last
                    ? () => clickedFirst(first)
                    : i === list && !first
                      ? e => {
                          if (clicked(i)) return;
                          e.stopPropagation();
                          e.preventDefault();
                        }
                      : undefined
                }
              >
                <Boundary>
                  <Beside.Provider value={i === list ? places[last]! : null}>
                    <View r={r} />
                  </Beside.Provider>
                </Boundary>
              </div>
            </Active.Provider>
          ),
        )}
        {bare && (
          <div class="nothing">
            <Kettlebell place="empty" />
          </div>
        )}
        {(k === 0 || room > 0) && (
          <footer>
            {S.live && !all.some(r => r.at === 'workout') && <Running />}
            <nav class="tabs" aria-label={t('tabs')}>
              {TABS.map(n => (
                <button type="button" key={n} aria-current={base.at === n ? 'page' : undefined} onClick={() => tabFrom(n)}>
                  <Icon name={n} />
                  <span>{t(`tab.${n}`)}</span>
                </button>
              ))}
            </nav>
          </footer>
        )}
      </div>
      {sheets.map((r, i) => (
        <Active.Provider value={sheets.slice(i + 1).every(o => o.at === 'styleHere')} key={i + r.at}>
          <Boundary>
            <View r={r} />
          </Boundary>
        </Active.Provider>
      ))}
      <Toast />
    </>
  );
}
/** Opened beside a list from which nothing was opened yet. */
function firstOf(list: Route): Route | undefined {
  if (list.at === 'you') return { at: 'settings' };
  const newest = list.at === 'history' ? history()[0] : undefined;
  return newest && { at: 'past', id: newest.id };
}
/** Leaving the template editor with changes asks first. A plan for today needs no question, it stays. */
guardWith(closing => (closing.at === 'plan' && closing.desk === 'edit' && unsaved() ? { at: 'leave' } : null));

namesFrom(() => [
  ...people(),
  ...S.gyms.map(gymName),
  ...S.own.flatMap(o => [o.name, o.other?.name ?? '']),
  ...guestNames(),
  ...[...S.buddies, ...(S.live?.together?.people ?? [])].map(b => b.name),
]);
onTell(tellNow, e => {
  broken();
  fault(e);
});
followSteps();
async function start() {
  mendGaps();
  document.title = APP_NAME;
  hurting(); // what hurt on another day is removed
  const forgotten = await forgetNow();
  if (forgotten) forgetBeside();
  await open(rescue);
  if (forgotten) book.put('account', 'outbox', null);
  if (__WORKSHOP__ && forgotten) forgetMoves();
  goOn();
  newsForNobody();
  openAccount();
  if (forgotten) disconnect();
  await startLock();
  listen();
  followRoom(redraw);
  onKeys();
  const showReceived = () => (routes.at(-1)!.at === 'received' ? replace({ at: 'received' }) : go({ at: 'received' }));
  const follow = () => {
    if (takeAddress()) return showReceived();
    if (askedForCode()) return go(signedIn() && !signedIn()!.out ? { at: 'devices', code: true } : { at: 'account' });
    if (wantsSteps()) return go({ at: 'phoneApp' });
    if (readPaying()) return go({ at: 'account' });
    const kind = readLink();
    if (kind) go({ at: kind === 'coach' && signedIn() ? 'coach' : 'account' });
    else if (codeWaits() && routes.at(-1)!.at === 'home') go({ at: 'account' });
  };
  follow(); // before the first drawing, so that it shows the right screen
  if (__WORKSHOP__) {
    onNewPerson(forgetMoves);
    /** fresh: the app started again, so the screen it was left on is gone. */
    const showMade = (fresh = false) => {
      const back = cameFrom();
      const made = takeMove() ?? (fresh ? back : null);
      if (made && routes.at(-1)!.at !== 'exercise') go({ at: 'exercise', ex: made });
      return !!made;
    };
    showMade(true);
    // Back from the workshop the browser may show the page as it was left.
    addEventListener('pageshow', e => e.persisted && showMade() && redraw());
  }
  addEventListener('hashchange', follow); // the link was opened while the app was open
  render(<App />, document.getElementById('app')!);
  // Any app and any page can open such an address: a template is read from it, or the end of a sign-in that this app began.
  void onAddress(url => comesIn(url, whenIn) || comesBack(url, whenBack) || (take(url) && showReceived()));
  followBrowser();
  void learnAndroid().then(redraw);
  startTimers();
  prepare();
  onSynced(async () => {
    await refreshMe();
    await beKnown();
    await refreshCoach();
    await refreshFriends();
    await refreshHevy();
    await sendQuietly();
  });
  askAfterChanges();
  startSync();
  void freshen().catch(() => {}); // the next start asks again
  startRooms();
  void lookQuietly();
  void sendQuietly(); // without an account no sync does it
  watchForUpdates();
  keepStorage();
  void onBackButton(() => {
    if (!canBack()) return false;
    back();
    return true;
  });
  // A finger that rests on the screen opens no menu, except on a field, a link or a code.
  document.addEventListener('contextmenu', e => {
    const finger = (e as PointerEvent).pointerType !== 'mouse';
    if (finger && !(e.target as Element).closest?.('input, textarea, a, .code, p.note, p.said')) e.preventDefault();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void keepCopy();
    else {
      newDay();
      void lookQuietly();
      void sendQuietly();
    }
  });
}
let drawnOn = new Date().toDateString();
/** The phone keeps the app open for days. What it calls today was yesterday when it comes back. */
function newDay() {
  const today = new Date().toDateString();
  if (today === drawnOn) return;
  drawnOn = today;
  redraw();
}
start().then(standsUp, (e: unknown) => {
  broken();
  render(<Broken file={false} />, document.getElementById('app')!);
  throw e; // for the browser's own log
});
