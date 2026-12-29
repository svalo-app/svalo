// What a person does with exercises they made: change them, join them to one of ours, say where their equipment stands.
import { sure } from '../exchange/match';
import { t } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { book, S, say, update } from '../shared/store';
import { EXERCISES, type Exercise, exercise } from './exercises';
import type { OwnExercise } from './own';

export const change = (id: string, f: (o: OwnExercise) => OwnExercise) =>
  update(s => {
    s.own = s.own.map(o => (o.id === id ? f(o) : o));
  });
/** The person's own one behind an id, unless it belongs to somebody else. */
export const mineOf = (id: string) => S.own.find(o => o.id === id);
/** Whether sets of it are kept anywhere: also in deleted workouts, which can come back, and in those of friends who trained along. */
export const inWorkouts = (id: string) =>
  [
    ...S.mine,
    ...S.trash.map(o => o.workout),
    ...S.asides.flatMap(a => (a.kind === 'workout' ? [a.other] : [])),
    ...S.buddies.flatMap(b => b.past),
    ...(S.live
      ? [S.live.workout, ...(S.live.was ? [S.live.was] : []), ...(S.live.together?.people ?? []).map(p => p.workout)]
      : []),
  ].some(w => w.items.some(i => i.ex === id));
const inTemplates = (id: string) =>
  [
    ...S.templates,
    ...S.asides.flatMap(a => (a.kind === 'template' ? [a.other] : [])),
    ...[S.draft, S.edit].flatMap(d => d ?? []),
  ].some(o => o.items.some(p => p.ex === id));
/** Workouts and templates that have it go on showing its name, so there it is only no longer offered. Says whether it was kept that way. */
export function removeOwn(id: string): boolean {
  // Another phone may have used it since, so once it has left this one it is only marked.
  const used = inWorkouts(id) || inTemplates(id) || book.rev('own', id) > 0;
  update(s => {
    s.own = used ? s.own.map(o => (o.id === id ? { ...o, old: true } : o)) : s.own.filter(o => o.id !== id);
  });
  return used;
}
/** Whether the weights and reps of both mean the same, so that their histories can be one. */
export const alike = (o: OwnExercise, e: Exercise) => {
  const own = exercise(o.id);
  return own.load === e.load && !!own.timed === !!e.timed && !!own.sides === !!e.sides && !!own.lifts === !!e.lifts;
};
/** The exercise of ours that came for it later: the same name, and sets that mean the same. */
export function arrived(o: OwnExercise): Exercise | null {
  if (o.now || o.old) return null;
  const id = sure(o.name);
  const e = id && EXERCISES.find(q => q.id === id && !q.retired);
  return e && alike(o, e) ? e : null;
}
export function join(o: OwnExercise, e: Exercise) {
  change(o.id, q => ({ ...q, now: e.id }));
  say(t('own.joined', { name: o.name, what: nameOf(e.id) }), () => part(o));
}
/** The two histories apart again. Nothing was written into a workout, so nothing is lost. */
export const part = (o: OwnExercise) =>
  change(o.id, q => {
    const { now: _, ...rest } = q;
    return rest;
  });
/** The person's own equipment, outside our list, and whether it stands in this gym. */
export const otherIn = (gym: string) =>
  S.own.flatMap(o => (o.other && !o.old && !o.now ? [{ o, name: o.other.name, on: o.other.gyms.includes(gym) }] : []));
export const setOther = (id: string, gym: string, on: boolean) =>
  change(id, o => {
    if (!o.other) return o;
    const gyms = o.other.gyms.filter(k => k !== gym);
    return { ...o, other: { ...o.other, gyms: on ? [...gyms, gym] : gyms } };
  });
