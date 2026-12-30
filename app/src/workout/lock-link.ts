// Keeps the phone's notification and the workout the same. Taps are fetched, saved, and only then forgotten by the phone.
import { APPLE, SHELL } from '../config';
import { lockClear, lockShow, lockTaken, lockTaps, onLockTap } from '../data/phone';
import { onUpdate, S, savedFirst, saves, settle, update } from '../shared/store';
import { hear, lockPlan, type Tap } from './lock';

/** Several changes in a row become one notification; Android drops them when they come too fast. */
const CALM = 250;
/** The plan the phone has, '' for none. null: not known, so tell it in any case. */
let told: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let line: Promise<unknown> = Promise.resolve();
/** One after the other, so that an older plan never overtakes a newer one. */
const inLine = (f: () => Promise<void>) => {
  line = line.then(f).catch(() => {}); // no such phone, or it is busy; the next change tries again
  return line;
};

async function takeIn() {
  const taps = JSON.parse((await lockTaps()) || '[]') as Tap[];
  const last = taps.at(-1);
  if (!last) return;
  update(s => {
    for (const e of taps) hear(s, e);
  });
  told = null;
  await settle();
  // Not on the disk: the phone keeps them, and `heard` in the workout keeps them from counting twice.
  if (saves === 'yes') await lockTaken(last.s);
}
async function tell() {
  await savedFirst();
  const plan = lockPlan(S);
  const text = plan ? JSON.stringify(plan) : '';
  if (text === told) return;
  if (!plan) {
    await lockClear();
    told = '';
    return;
  }
  // A tap came in between: first that one, then a new plan.
  if (!(await lockShow(text))) {
    await takeIn();
    const next = lockPlan(S);
    if (next) await lockShow((told = JSON.stringify(next)));
    return;
  }
  told = text;
}
const soon = (ms = CALM) => {
  clearTimeout(timer);
  timer = setTimeout(() => void inLine(tell), ms);
};
/** Before the first drawing: what was logged while the app was closed. */
export async function startLock() {
  if (!SHELL || APPLE) return;
  // The app must open even if the phone gives no answer; the taps then come a moment later.
  await Promise.race([inLine(takeIn), new Promise(ok => setTimeout(ok, 1000))]);
  onUpdate(() => soon());
  await onLockTap(() => void inLine(takeIn).then(() => soon(0))).catch(() => {});
  document.addEventListener('visibilitychange', () => {
    // On the way out at once: the page may sleep before the pause is over.
    void inLine(takeIn).then(() => (document.hidden ? inLine(tell) : soon(0)));
  });
  // Also when nothing is running: the last notification may still be there.
  if (!lockPlan(S)) void inLine(lockClear);
  else soon(0);
}
