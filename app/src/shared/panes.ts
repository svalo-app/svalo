// Which screens stand beside each other where there is room: a list on the left, what was opened from it on the right. Without room nothing changes.
import { WIDE_TABS } from '../config';
import type { Route } from './nav';

/** 0: a phone, one screen with the tabs below. 1: the tabs move, still one screen. 2: two screens beside each other. */
export type Room = 0 | 1 | 2;
export const ONE = 600;
export const TWO = 840;
export const roomFor = (width: number): Room => (width >= TWO ? 2 : width >= ONE ? 1 : 0);
/** Stay in sight while something of theirs is open. All of them may be seen in a report (feedback/trail.ts). */
export const LISTS: Route['at'][] = ['history', 'library', 'you', 'settings', 'pick', 'plan', 'workout'];
/** Need the whole width for themselves. */
const ALONE: Route['at'][] = ['workout', 'figure', 'summary'];

/** The place of the list that stands beside the top one of these screens, or -1. Sheets are not among them. */
export function besideTop(screens: Route[]): number {
  const k = screens.length - 1;
  if (ALONE.includes(screens[k]!.at)) return -1;
  for (let i = k - 1; i >= 0; i--) {
    if (!LISTS.includes(screens[i]!.at)) continue;
    // Settings opened from You stay on the right, so that the list on the left never changes.
    return screens[i]!.at === 'settings' && screens[0]!.at === 'you' ? 0 : i;
  }
  return -1;
}

export let room: Room = 0;
/** Follows the window. f: called when there is more or less room than before. */
export function followRoom(f: () => void) {
  const look = () => {
    const now = roomFor(innerWidth);
    if (now === room) return;
    room = now;
    f();
  };
  const app = document.getElementById('app')!;
  app.dataset.tabs = WIDE_TABS;
  addEventListener('resize', look);
  look();
}
