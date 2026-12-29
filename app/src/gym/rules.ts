// The rules of this server for shared gyms. They are the server's own, many have none, and then nobody is asked anything.
// What somebody changes before they said yes stays on the phone: `sendGyms` waits for `mayTell`.
import { languageNow } from '../i18n/i18n';
import { go } from '../shared/nav';
import { redraw, S } from '../shared/store';
import { me, note, onNewPerson, refreshMe, signedIn } from '../sync/account';
import { ApiError, call } from '../sync/api';
import { mayTell, sync } from '../sync/engine';
import { onSaid } from './edits';

export interface Rules {
  version: string;
  /** By language, two letters. */
  texts: Record<string, string>;
}
let rules: Rules | null = null;
/** "Not now" counts until the app starts again. The line in the gym leads back here. */
let asked = false;
/** Whoever waits for the answer. */
let waiting: ((yes: boolean) => void) | null = null;
onNewPerson(() => {
  rules = null;
  asked = false;
});

export async function readRules(): Promise<Rules> {
  const a = await call<Rules>('GET', '/rules');
  if (typeof a.version !== 'string' || !Object.values(a.texts ?? {}).some(s => typeof s === 'string' && s))
    throw new ApiError('server');
  rules = a;
  return a;
}
export const rulesNow = () => rules;
/** In the person's language, or in one that this server has. */
export function rulesText({ texts }: Rules): { lang: string; text: string } {
  const lang = [languageNow(), 'en', ...Object.keys(texts)].find(l => texts[l])!;
  return { lang, text: texts[lang]! };
}
/** The text in blocks. A line before a list is its heading. */
export function blocks(text: string): { head?: string; lines: string[]; list: boolean }[] {
  return text
    .split(/\n\s*\n/)
    .map(b =>
      b
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean),
    )
    .filter(b => b.length)
    .flatMap(b => {
      const first = b.findIndex(l => l.startsWith('- '));
      if (first < 0) return [{ lines: b, list: false }];
      const list = { lines: b.slice(first).map(l => l.replace(/^- /, '')), list: true };
      if (first === 1) return [{ head: b[0]!, ...list }];
      return [...(first ? [{ lines: b.slice(0, first), list: false }] : []), list];
    });
}
/** Changes to shared gyms that wait here for a yes. */
export const heldBack = () => (signedIn() && !mayTell() ? S.edits.filter(e => !e.sent && !e.undone).length : 0);

export async function acceptRules(version: string) {
  try {
    await call('PUT', '/rules/accepted', { version });
  } catch (e) {
    // They were changed while somebody was reading.
    if (e instanceof ApiError && e.code === 'conflict') {
      await readRules();
      redraw();
    }
    throw e;
  }
  const now = me()!;
  note({ me: { ...now, gymCare: { ...now.gymCare, rules: { version, accepted: true } } } });
  void sync();
}
export function answer(yes: boolean) {
  const f = waiting;
  waiting = null;
  f?.(yes);
}
/** Before a gym is shared, which needs the server anyway. False: not now. */
export async function agreed(): Promise<boolean> {
  if (me()?.gymCare?.rules?.accepted) return true;
  // Without an answer the sharing itself says what is wrong.
  await refreshMe().catch(() => {});
  if (mayTell()) return true;
  await readRules();
  answer(false);
  return new Promise(done => {
    waiting = done;
    go({ at: 'gymRules' });
  });
}
/** Nobody is interrupted while typing. */
const quiet = () =>
  new Promise<void>(done => {
    const field = document.activeElement;
    if (field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement && field.type !== 'checkbox'))
      field.addEventListener('blur', () => setTimeout(done), { once: true });
    else setTimeout(done);
  });
async function ask() {
  if (asked || !signedIn() || mayTell()) return;
  asked = true;
  try {
    if (!rules) await readRules();
    await quiet();
    if (!mayTell()) go({ at: 'gymRules' });
  } catch {
    asked = false; // without a connection it is asked at another change
  }
}
export const askAfterChanges = () => onSaid(() => void ask());
