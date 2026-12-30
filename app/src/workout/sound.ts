import { SHELL } from '../config';
import { alarmIn, ringPhone, screenOn } from '../data/phone';
import { t } from '../i18n/i18n';
import { S, savedFirst, update } from '../shared/store';
import { deskOf, personOf } from '../together/turns';
import { clockBack } from './actions';
import type { Place } from './types';

let audio: AudioContext | null = null;
/** A browser allows sound only after a tap, so the first tick prepares it, or any tap after a restart. The installed app may always make one. */
export function ready() {
  try {
    audio ??= new AudioContext();
    void audio.resume().catch(() => {});
  } catch {
    /* no sound then */
  }
}
function ring() {
  if (!S.settings.sound || ringPhone()) return;
  try {
    navigator.vibrate?.([200, 100, 200]);
  } catch {
    /* not on this phone */
  }
  // After a restart in the middle of a rest there was no tick yet.
  ready();
  const from = Date.now();
  // Without a tap a browser waits here until there is one. A sound that late would only confuse.
  audio
    ?.resume()
    .then(() => Date.now() - from < LATE && beep(audio!))
    .catch(() => {});
}
function beep(audio: AudioContext) {
  for (const [k, f] of [660, 880].entries()) {
    const o = audio.createOscillator(),
      g = audio.createGain(),
      t = audio.currentTime + k * 0.18;
    o.frequency.value = f;
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + 0.32);
  }
}
/** A phone left lying with a workout open may go dark after this long without a touch. */
const FORGOTTEN = 20 * 6e4;
/** Coming back to the app this long after the end, a sound would only confuse. */
const LATE = 3000;
let touched = Date.now();
/** When the app came onto the screen last. What ended before that, the phone itself has rung for. */
let shown = Date.now();
let on = false;
let alarm: number | null = null;
/** When it was looked at the timers last, by the clock and by one that nobody can set. */
let seen = { now: Date.now(), steady: performance.now() };

/** Whose clock this phone follows: with a phone each everybody hears their own. */
const clocked = (): Place | null => S.live && (S.live.together?.link ? S.live : deskOf(S.live));
/** When the rest or the hold that runs now ends, if it has not rung yet. */
export function due(): { at: number; rung: () => void } | null {
  const l = clocked();
  if (l?.rest && !l.rest.rung) return { at: l.rest.until, rung: () => void (l.rest!.rung = true) };
  if (!l?.hold || l.hold.rung) return null;
  const q = l.workout.items.find(i => i.id === l.item)?.sets[l.set];
  return q ? { at: l.hold.from + q.n * 1000, rung: () => void (l.hold!.rung = true) } : null;
}
/** Rings when a rest or a hold is over. In the installed app the phone itself does it while the app is not on the screen. */
export function startTimers() {
  setInterval(check, 200);
  addEventListener('pointerdown', () => {
    touched = Date.now();
  });
  // The end of a touch is what a browser takes for a tap.
  addEventListener('pointerup', () => {
    if (S.settings.sound && audio?.state !== 'running' && due()) ready();
  });
  document.addEventListener('visibilitychange', () => {
    on = false; // the phone let go of the screen when the app was left
    touched = Date.now();
    if (!document.hidden) shown = touched;
    check();
  });
}
/** The set that started the rest is saved before the phone hears of it. What counts is the rest that runs once it is. */
async function tellPhone() {
  if (!SHELL) return;
  await savedFirst();
  // The rest is of whoever comes next. Their name is for the lock screen only where everything may be shown there.
  const l = clocked();
  const who = l && S.settings.lock === 'full' && personOf(l)?.name;
  void alarmIn(alarm && alarm - Date.now(), who ? t('turns.rest', { name: who }) : t('settings.rest'), t('lock.over'));
}
/** How far the clock was put back since the last look. Forward cannot be told from a phone that was asleep. */
export function putBack(now: number, steady: number): number {
  const back = steady - seen.steady - (now - seen.now);
  seen = { now, steady };
  return Math.max(0, back);
}
function check() {
  const now = Date.now();
  clockBack(putBack(now, performance.now()), now);
  const d = due();
  // The app was started again during a rest: ready before the end, because the first sound takes a moment.
  if (SHELL && d && !audio && !document.hidden && S.settings.sound) ready();
  const at = d && S.settings.sound ? d.at : null;
  if (at !== alarm) {
    alarm = at;
    void tellPhone();
  }
  // In the installed app the phone rings while the app is not on the screen. The page keeps quiet and leaves the alarm alone.
  if (d && now >= d.at && !(SHELL && document.hidden)) {
    if (document.hidden || (now - d.at < LATE && !(SHELL && d.at < shown))) ring();
    update(d.rung);
  }
  const wanted = !document.hidden && !!S.live && !S.live.later && now - touched < FORGOTTEN;
  if (wanted !== on) {
    on = wanted;
    void screenOn(on);
  }
}
