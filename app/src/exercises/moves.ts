// The movement a person made for their own exercise: over to the workshop page and back, and the check before it is shown.
// Whoever calls this asks __WORKSHOP__ first: while it is off, nothing of this file is in the build.
import { motionOf } from '../body/motion';
import { SHELL } from '../config';
import { sendQuietly, stillHere, write } from '../feedback/outbox';
import { exercisesNow, languageNow, t } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { redraw, S, say } from '../shared/store';
import { exercise } from './exercises';
import { change } from './made';
import type { Movement, OwnExercise } from './own';

/** Packed by tools/build.mjs. */
declare const __WORKSHOP_FILES__: { page: string; data: string; worker: string; bodies: Record<string, string> } | null;
const FILES = typeof __WORKSHOP_FILES__ === 'undefined' ? null : __WORKSHOP_FILES__;
/** What the page is about, what it gives back, its unfinished work with whose it is, and what passed the check here. */
const IN = 'svalo-workshop-in';
const OUT = 'svalo-workshop-out';
const WORK = 'svalo-workshop-1';
const WHOSE = 'svalo-workshop-1-for';
const PASSED = 'svalo-workshop-passed';
/** The exercise the page was opened from, only until the app is closed. */
const FROM = 'svalo-workshop-from';
/** The server refuses more. */
const LARGEST = 8000;
/** Checked movements kept ready. Each takes a few KB. */
const KEPT = 20;
/** Milliseconds for the check of both bodies. An old phone needs about 20 seconds. */
const LONGEST = 180_000;

function kept(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function keep(key: string, v: unknown): boolean {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(v));
    return true;
  } catch {
    return false; // no room, or a browser that keeps nothing
  }
}
export const forgetMoves = () => {
  for (const k of [IN, OUT, WORK, WHOSE, PASSED]) keep(k, null);
  judged.clear();
};

const isMovement = (m: unknown): m is Movement =>
  !!m &&
  typeof m === 'object' &&
  (m as Movement).svalo === 'movement' &&
  typeof (m as Movement).name === 'string' &&
  typeof (m as Movement).like === 'string' &&
  new TextEncoder().encode(JSON.stringify(m)).length <= LARGEST;

/** Opens the page for an own exercise. Its Back button, or the phone's, leads here again. */
export function makeMove(o: OwnExercise) {
  const like = o.like && motionOf(exercise(o.like))?.play.join(':');
  open({ id: o.id, name: o.name, like, move: o.move }, o.id);
}
/** The exercise somebody comes back to from the page, once. */
export function cameFrom(): string | null {
  try {
    const id = sessionStorage.getItem(FROM);
    sessionStorage.removeItem(FROM);
    return id && S.own.some(o => o.id === id) ? id : null;
  } catch {
    return null;
  }
}
/** A movement somebody sent, to look at. */
export const lookAt = (move: Movement) => open({ move });
function open(what: object, from = '') {
  if (!FILES) return;
  const all = { ...what, lang: languageNow(), names: exercisesNow(), figure: S.settings.figure, shell: SHELL };
  if (!keep(IN, all)) return say(t('own.move_no_room'));
  // Asked first: without a connection, or after an update, the browser would show an error page of its own in place of the app.
  const { page } = FILES;
  void fetch(page).then(
    r => {
      if (!r.ok) return say(t('own.move_no_page'));
      try {
        sessionStorage.setItem(FROM, from);
      } catch {} // then Back leads to Home
      location.assign(page);
    },
    () => say(t('own.move_no_page')),
  );
}
/** What the page gave back, once. The id of the exercise it belongs to. */
export function takeMove(): string | null {
  const got = kept(OUT) as { id?: unknown; file?: unknown; send?: unknown } | null;
  if (!got) return null;
  keep(OUT, null);
  const o = S.own.find(q => q.id === got.id);
  const move = got.file;
  if (!o || !isMovement(move)) return null;
  const asked =
    got.send === true ? write({ kind: 'exercise', about: 'missing', exercise: o.id, text: '', movement: move }) : o.asked;
  change(o.id, q => ({ ...q, move, ...(asked ? { asked } : {}) }));
  if (got.send === true) void sendQuietly().then(() => say(t(stillHere(asked!) ? 'feedback.kept' : 'feedback.thanks')));
  return o.id;
}
export const dropMove = (o: OwnExercise) => {
  change(o.id, q => {
    const { move: _, ...rest } = q;
    return rest;
  });
  say(t('undo.removed', { what: t('own.move', { what: nameOf(o.id) }) }), () =>
    change(o.id, q => ({ ...q, ...(o.move ? { move: o.move } : {}) })),
  );
};

/** The movement as the figure plays it. */
export interface Ready {
  ex: { id: string };
  track: object;
}
type Verdict = Ready | 'checking' | 'refused' | 'later';
const judged = new Map<string, Verdict>();
/** By the check as well: a newer app looks again. */
const nameFor = (m: Movement) => `${FILES?.worker} ${JSON.stringify(m)}`;
/** Whether it may be shown. The first question starts the check, and the screen is drawn again when it is done. */
export function verdictOn(m: Movement): Verdict {
  const key = nameFor(m);
  const known = judged.get(key);
  if (known) return known;
  const passed = (kept(PASSED) as { key: string; ready: Ready }[] | null)?.find(p => p.key === key)?.ready;
  judged.set(key, passed ?? 'checking');
  if (!passed)
    void check(m)
      .catch((): Verdict => 'later')
      .then(v => {
        judged.set(key, v);
        if (typeof v === 'object') {
          const before = (kept(PASSED) as { key: string }[] | null) ?? [];
          keep(PASSED, [{ key, ready: v }, ...before.filter(p => p.key !== key)].slice(0, KEPT));
        }
        redraw();
      });
  return judged.get(key)!;
}
/** Asks again after there was no connection or no time. */
export const checkAgain = (m: Movement) => {
  judged.delete(nameFor(m));
  redraw();
};
/** Beside the page, so that nothing stalls. */
function check(move: Movement): Promise<Verdict> {
  return new Promise((done, failed) => {
    const w = new Worker(FILES!.worker);
    const end = (f: () => void) => {
      clearTimeout(late);
      w.terminate();
      f();
    };
    const late = setTimeout(() => end(() => failed(new Error('the check took too long'))), LONGEST);
    w.onerror = () => end(() => failed(new Error('the check could not start')));
    w.onmessage = (e: MessageEvent<{ ex?: Ready['ex']; track?: object; bad?: string; error?: string }>) =>
      end(() => {
        const { ex, track, error } = e.data;
        if (error) failed(new Error(error));
        else done(ex && track ? { ex, track } : 'refused');
      });
    w.postMessage({ judge: { move, data: FILES!.data, bodies: FILES!.bodies } });
  });
}
/** The checked movement of an own exercise, for the figure. */
export function readyMove(id: string): Ready | null {
  const move = S.own.find(o => o.id === id)?.move;
  const v = isMovement(move) ? verdictOn(move) : null;
  return v && typeof v === 'object' ? v : null;
}
