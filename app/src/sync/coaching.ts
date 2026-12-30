// Coaches and clients without drawing: who coaches whom, what a coach may see, and a client's templates. Drawn by coach.tsx.
import { text } from '../data/records';
import type { Draft } from '../data/state';
import { record, setGuests } from '../exercises/exercises';
import { type OwnExercise, soundOwn } from '../exercises/own';
import { baseId } from '../exercises/versions';
import { type Answers, kitOf } from '../gym/gym';
import { stopWaiting } from '../hurts/today';
import { askedAbout, tellHurts, wasAsked } from '../hurts/told';
import { t } from '../i18n/i18n';
import { here, S, say, update } from '../shared/store';
import type { Desk } from '../workout/actions';
import type { Item, Template, Workout } from '../workout/types';
import { confirmed, mayInvite, me, note, onNewPerson, signedIn } from './account';
import { ApiError, call, part } from './api';
import type { Client, ServerRec } from './types';

interface Theirs {
  templates: ServerRec[];
  gym: unknown;
  own?: OwnExercise[];
}

interface Coach {
  id: string;
  name: string;
  history: boolean;
  /** Some servers do not send it. */
  weight?: boolean;
  /** What hurt that day. Some servers do not send it. */
  hurts?: boolean;
  since: number;
}
let coaches: Coach[] = [];
let newcomers = false;
onNewPerson(() => {
  coaches = [];
  newcomers = false;
  theirs.clear();
  pasts.clear();
  setGuests('client', []);
});
/** Who coaches this person, as the server said last. */
export const myCoaches = () => coaches;
/** Whether one link can bring a coach who has no account yet. Servers before 0.3.1 need an invite beside it. */
export const newCoachByLink = () => newcomers && mayInvite();
export const clients = () => signedIn()?.clients ?? [];
/** Everybody the phone knows by name. */
export const people = () =>
  [me(), ...(signedIn()?.friends?.friends ?? []), ...clients(), ...coaches].flatMap(p => (p ? [p.name] : []));
/** Only a plain yes of the server counts, and never without the past workouts. */
const seesHurts = (c: Coach) => c.history && c.hurts === true;
export async function refreshCoach() {
  if (!signedIn()) return;
  const a = await call<{ coaches: Coach[]; clients: Client[]; newcomers?: boolean }>('GET', '/coach');
  coaches = a.coaches;
  newcomers = !!a.newcomers;
  const hurtTo = coaches.filter(seesHurts).map(c => c.name);
  note({ clients: a.clients, hurtTo });
  settleHurts();
}
/** The coach to ask about next: they see the workouts, not what hurt, and nobody answered yet. */
export const toAsk = () => coaches.find(c => c.history && c.hurts === false && !wasAsked(c.id));
/** What waits goes to the coach who may see it. After a no, or without a coach, it waits for nobody: a later yes must not bring it up. */
export function settleHurts() {
  if (coaches.some(seesHurts)) tellHurts();
  else if (!toAsk()) stopWaiting();
}
/** Opens or closes to a coach what hurt that day. Whatever the answer is, the app does not ask about this coach again. */
export async function showHurts(id: string, hurts: boolean) {
  await confirmed(() => call('PATCH', `/coach/coaches/${part(id)}`, { hurts }));
  askedAbout(id);
  await refreshCoach();
}
/** Templates of a client as last received, by client. */
const theirs = new Map<string, Theirs>();
export const templatesOf = (client: string) => theirs.get(client)?.templates ?? [];
export async function loadClient(id: string) {
  theirs.set(id, await call<Theirs>('GET', `/coach/clients/${part(id)}/templates`));
  meet(id);
}
/** The exercises this client made are known by name from here on, and offered in a plan for them. */
const meet = (id: string) => {
  // What was not said comes as null.
  const said = (theirs.get(id)?.own ?? []).map(
    o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== false)) as unknown as OwnExercise,
  );
  const sound = said.filter(o => soundOwn({ ...o }));
  setGuests('client', sound);
};
/** Past workouts of a client as last received, the latest first. Kept in memory only. more: older ones are still on the server. */
interface Past {
  workouts: Workout[];
  more: boolean;
}
const pasts = new Map<string, Past>();
/** Nothing once the client switched it off, whatever came before. */
export const pastOf = (client: string) => (clients().find(c => c.id === client)?.history ? pasts.get(client) : undefined);
/** The latest ones, or with `older` those before the ones that are here. */
export async function loadPast(id: string, older = false) {
  const had = older ? (pastOf(id)?.workouts ?? []) : [];
  const before = had.at(-1)?.start;
  try {
    const a = await call<Past>('GET', `/coach/clients/${part(id)}/workouts${before ? `?before=${before}` : ''}`);
    pasts.set(id, { workouts: [...had, ...a.workouts.map(ticked)], more: a.more });
  } catch (e) {
    // Switched off a moment ago: what is here goes, and the screens say why.
    if (!(e instanceof ApiError) || e.code !== 'forbidden') throw e;
    pasts.delete(id);
    await refreshCoach();
  }
}
/** A finished workout holds ticked sets only, so the server sends them without the tick. */
const ticked = (w: Workout): Workout => ({
  ...w,
  items: w.items.map(i => ({ ...i, sets: i.sets.map(q => ({ ...q, done: 1 })) })),
});
/** Every time a client did this exercise in any version, the latest first. */
export const timesOf = (client: string, ex: string) =>
  (pastOf(client)?.workouts ?? []).flatMap(w => {
    const items = w.items.filter(i => baseId(i.ex) === baseId(ex));
    return items.length ? [{ w, items }] : [];
  });
/** The last time in this very version, or else in the one done last. */
export function lastOf(client: string, ex: string): { at: number; item: Item } | null {
  const all = timesOf(client, ex).flatMap(({ w, items }) => items.map(item => ({ at: w.start, item })));
  return all.find(o => record(o.item.ex) === record(ex)) ?? all[0] ?? null;
}
/** What the plan on this desk is done with: the client's gym for a client, otherwise the chosen one. */
export function kitFor(desk?: Desk): Answers {
  const goal = desk && S[desk]?.goal;
  return goal?.kind === 'client' ? kitOf(theirs.get(goal.person)?.gym) : here();
}
/** Saves a template for a client. True when the server has it. */
export async function saveForClient(d: Draft): Promise<boolean> {
  const g = d.goal;
  if (g?.kind !== 'client') return false;
  const body: Template = { id: g.id, name: d.name.trim() || t('plan.unnamed'), items: d.items };
  const all = `/coach/clients/${part(g.person)}/templates`;
  const saved = (record: ServerRec) => {
    const old = theirs.get(g.person);
    if (old) theirs.set(g.person, { ...old, templates: [...old.templates.filter(r => r.id !== g.id), record] });
    update(s => {
      s.edit = null;
    });
    say(t('plan.saved'));
    return true;
  };
  try {
    return saved((await call<{ record: ServerRec }>('PUT', `${all}/${part(g.id)}`, { base: g.base, body })).record);
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    if (e.code === 'conflict') {
      // The answer to the last try may have been lost on the way: then the server has this very template.
      const there = (await call<{ templates: ServerRec[] }>('GET', all).catch(() => null))?.templates.find(r => r.id === g.id);
      const same = (o: Template) => text({ name: o.name, items: o.items });
      if (there?.body && same(there.body as Template) === same(body)) return saved(there);
    }
    say(e.code === 'conflict' ? t('coach.changed') : t(e.code === 'cancelled' ? 'error.server' : `error.${e.code}`));
    return false;
  }
}
