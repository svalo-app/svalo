// What came by link, a template or the sets of a training together, until the person adds it or closes it. It is never saved before that.
import { setGuests } from '../exercises/exercises';
import { isWall, type OnWall, readWall } from '../gym/wall';
import { t } from '../i18n/i18n';
import { redraw, S, say, update } from '../shared/store';
import { hereHost } from '../sync/address';
import { insideApp } from '../sync/passkey';
import { type Handed, isHanded, readHanded } from '../together/hand';
import { isRoom, type RoomCode, readRoom } from '../together/room';
import { nameFor, plan } from '../workout/actions';
import { newId } from '../workout/plan';
import { asChosen } from '../workout/two-weights';
import type { Template } from '../workout/types';
import { linkIn, readDays } from './days';
import { codeOf, type Received, type Refused, readTemplate, sameOwn, sameTemplate } from './link';
import { decoded } from './plain';

/** A plan for several days: a template for each of them that is on. */
export interface Week {
  days: { r: Received; on: boolean }[];
  /** Workouts over the limits, and days without a single set in them. */
  more: number;
  none: string[];
}
let code = '';
let readable: string | null = null;
let now: Received | Week | Handed | RoomCode | OnWall | Refused = 'none';
export const received = () => now;
/** Another one for each that comes. */
export const receivedCode = () => code;
/** The link it came with, to be opened somewhere else, always with this server's address. Null for a text without one. */
export const receivedLink = () => (readable ? `${hereHost()}/t#${readable}` : null);
/** One workout of what came, by its day where there are several. */
export function workoutAt(day?: number): Received | null {
  if (typeof now === 'string') return null;
  if ('days' in now) return now.days[day ?? -1]?.r ?? null;
  return 'written' in now || 'own' in now ? now : null;
}
/** The person changed something in it before taking it. */
export function change(r: Received, day?: number) {
  if (typeof now !== 'string' && 'days' in now) now = { ...now, days: now.days.map((d, k) => (k === day ? { ...d, r } : d)) };
  else now = r;
  redraw();
}
export function keep(day: number, on: boolean) {
  if (typeof now === 'string' || !('days' in now)) return;
  now = { ...now, days: now.days.map((d, k) => (k === day ? { ...d, on } : d)) };
  redraw();
}
/** A text that another app on the phone shared with this one, see MainActivity.java. */
const SHARED = /^svalo:text#(.*)$/s;
let times = 0;
function takeText(text: string): boolean {
  const { days, more, none } = readDays(text);
  const [first] = days;
  if (!first) return false;
  code = `text ${++times}`; // each one is a new screen
  readable = linkIn(text);
  now =
    days.length > 1
      ? { days: days.map(r => ({ r, on: !haveIt(r) })), more, none }
      : { ...first, lost: [...(first.lost ?? []), ...none] };
  return true;
}
/** Reads a text that may hold a template's link. False when there is none in it, and then nothing happens. */
export function take(from: string): boolean {
  const shared = SHARED.exec(from)?.[1];
  if (shared != null) {
    // Whoever shared something here is told when there is no workout in it.
    if (!takeAny(decoded(shared))) now = 'none';
    return true;
  }
  return takeAny(from);
}
function takeAny(text: string): boolean {
  // A link inside the text comes first. One that can be read has a ; in it, which no other code has.
  const c = /\/t\/?#[^\s#]*(?:;|%3B)/i.test(text) ? '' : codeOf(text);
  const got = isRoom(c) ? readRoom(c, text) : isHanded(c) ? readHanded(c) : isWall(c) ? readWall(c) : readTemplate(c);
  if (got === 'none') return takeText(text);
  code = c;
  readable = c;
  now = got;
  if (typeof got !== 'string' && 'own' in got) {
    // One that this person has already, from the same sender for example, does not come twice.
    const have = new Map(
      got.own.flatMap(o =>
        S.own
          .filter(q => !q.old && sameOwn(q, o))
          .slice(0, 1)
          .map(q => [o.id, q.id]),
      ),
    );
    got.items = got.items.map(p => ({ ...p, ex: have.get(p.ex) ?? p.ex }));
    if (got.said) got.said = Object.fromEntries(Object.entries(got.said).map(([ex, words]) => [have.get(ex) ?? ex, words]));
    got.own = got.own.filter(o => !have.has(o.id));
    setGuests('link', got.own);
  }
  return true;
}
/** The page of template links, /t beside the start page. Nothing else is read from its address. */
const PAGE = /\/t$/;
const onTemplatePage = () => PAGE.test(location.pathname);
export const clean = () => {
  if (onTemplatePage())
    window.history.replaceState(window.history.state, '', location.pathname.replace(PAGE, '/') + location.search);
};
/** The template the page was opened with. It leaves the address, or it would stay in the browser's history. */
export function takeAddress(): boolean {
  if (!onTemplatePage()) return false;
  const found = take(location.pathname + location.hash);
  // A chat app's own browser hands the address on to the real one, so there it has to stay whole.
  if (!found || !insideApp()) clean();
  return found;
}
export const haveIt = (r: Received) => S.templates.some(o => sameTemplate(o, r));
/** Into the plan for today, and into no template. */
export function useToday({ name, items, said, own }: Received) {
  const used = own.filter(e => items.some(p => p.ex === e.id));
  if (used.length)
    update(s => {
      s.own = [...s.own, ...used];
    });
  clean();
  plan({ ...(name ? { name } : {}), items: asChosen(items, true), ...(said ? { said } : {}) });
}
/** A template from each, and one Undo for all of them. */
export function addReceived(...all: Received[]) {
  const made = Date.now();
  const added = all.map(({ name, items: theirs, said, own }, k) => {
    const items = asChosen(theirs, false);
    const o: Template = {
      id: newId(),
      name: name || nameFor(items),
      items: structuredClone(items),
      // The days of a week stay in their order.
      made: made + k,
      ...(said ? { said } : {}),
    };
    return { o, used: own.filter(e => items.some(p => p.ex === e.id)) };
  });
  update(s => {
    s.own = [...s.own, ...added.flatMap(a => a.used)];
    s.templates = [...s.templates, ...added.map(a => a.o)];
  });
  clean();
  const text = added.length === 1 ? t('ready.added', { name: added[0]!.o.name }) : t('received.added', { n: added.length });
  say(text, () => {
    update(s => {
      s.templates = s.templates.filter(q => !added.some(a => a.o.id === q.id));
      s.own = s.own.filter(e => !added.some(a => a.used.some(q => q.id === e.id)));
    });
  });
}
