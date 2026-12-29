// A keyboard and a mouse on a wide screen: Escape goes back, arrows walk along a list, / searches. On a phone nothing of it happens.
import { back, routes } from './nav';
import { room } from './panes';

const ROW = '.row-main, .line';
const typing = (e: Element | null) => !!e?.matches('input:not([type="checkbox"]), textarea, select');
const inSight = (e: HTMLElement) => e.offsetParent !== null && !e.closest('[inert]');
const dialog = () => [...document.querySelectorAll<HTMLElement>('[role=dialog]')].at(-1);

/** Where the mouse was pressed last, for a menu that opens there. Nothing after a key. */
export let pressed: { x: number; y: number } | null = null;

function key(e: KeyboardEvent) {
  pressed = null;
  if (!room || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  const now = document.activeElement as HTMLElement | null;
  if (e.key === 'Escape' && !dialog()) {
    // The browser empties a search by itself. The next Escape leaves it, and only then a screen closes.
    if (typing(now)) return (now as HTMLInputElement).value && now!.matches('[type="search"]') ? undefined : now!.blur();
    // Only what the app opened: on a tab alone it does nothing.
    if (routes.length > 1) back();
    return;
  }
  if (e.key === '/' && !typing(now) && !dialog()) {
    const field = [...document.querySelectorAll<HTMLElement>('input[type="search"]')].filter(inSight).at(-1);
    if (field) {
      e.preventDefault();
      field.focus();
    }
    return;
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const search = now?.matches('input[type="search"]');
  if (!now || !(search || now.matches(ROW))) return;
  const part = now.closest('.sheet, .layer');
  if (!part) return;
  const rows = [...part.querySelectorAll<HTMLElement>(ROW)].filter(inSight);
  const to = rows[search ? (e.key === 'ArrowDown' ? 0 : -1) : rows.indexOf(now) + (e.key === 'ArrowDown' ? 1 : -1)];
  if (!to) return;
  e.preventDefault();
  to.focus();
}
export function onKeys() {
  addEventListener('keydown', key);
  addEventListener(
    'pointerdown',
    e => {
      pressed = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null;
    },
    true,
  );
}
