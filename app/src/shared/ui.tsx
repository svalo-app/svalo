// The small parts every screen is made of.
import type { ComponentChildren, TargetedPointerEvent } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { num, t } from '../i18n/i18n';
import { pressed } from './keys';
import { back, type Route } from './nav';
import { useOpened } from './nav-context';
import { room } from './panes';
import { S } from './store';
import { canTell, tell } from './tell';

const PATHS: Record<string, string> = {
  shield: 'M12 3l7.5 3v5.5c0 4.6-3 8-7.5 9.5-4.5-1.5-7.5-4.9-7.5-9.5V6z',
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  star: 'M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8z',
  steps: 'M4 20h5v-5h5v-5h5V5',
  large: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  swap: 'M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4',
  grip: 'M4 9h16M4 15h16',
  gear: 'M9.5 5.4L9.8 2.9L14.2 2.9L14.5 5.4L14.9 5.5L16.9 4.0L20.0 7.1L18.5 9.1L18.6 9.5L21.1 9.8L21.1 14.2L18.6 14.5L18.5 14.9L20.0 16.9L16.9 20.0L14.9 18.5L14.5 18.6L14.2 21.1L9.8 21.1L9.5 18.6L9.1 18.5L7.1 20.0L4.0 16.9L5.5 14.9L5.4 14.5L2.9 14.2L2.9 9.8L5.4 9.5L5.5 9.1L4.0 7.1L7.1 4.0L9.1 5.5zM12 9a3 3 0 100 6 3 3 0 000-6z',
  home: 'M4 11l8-7 8 7v9h-5.5v-6h-5v6H4z',
  you: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4.5 20.5c.8-3.8 3.8-5.5 7.5-5.5s6.7 1.7 7.5 5.5',
  body: 'M12 3a2.2 2.2 0 100 4.4A2.2 2.2 0 0012 3zM5 10l4.5-.8h5L19 10M9.5 9.2v5.3L8.5 21M14.5 9.2v5.3l1 6.5M9.5 14.5h5',
  history: 'M4 6h16v14H4zM4 10.5h16M8 3.5v4M16 3.5v4',
  gym: 'M8 10.5L6.9 6.2A2.2 2.2 0 019 3.5h6a2.2 2.2 0 012.1 2.7L16 10.5M12 8.8a6.2 6.2 0 016.2 6.2c0 2.2-1 4.2-2.6 5.5H8.4A7 7 0 015.8 15 6.2 6.2 0 0112 8.8z',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 6v12M15.5 6v12',
  next: 'M9 5l7 7-7 7',
  library: 'M5 4h4v16H5zM9 4h4v16H9zM14.5 5l3.8-1 3.7 14.6-3.8 1z',
  reset: 'M4 9V4h5M4 4l5 5M20 9V4h-5M20 4l-5 5M4 15v5h5M4 20l5-5M20 15v5h-5M20 20l-5-5',
  turn: 'M20 12c0 2.2-3.6 4-8 4s-8-1.8-8-4 3.6-4 8-4c2 0 3.8.4 5.2 1M17.5 5.5v4h-4',
  undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 010 12h-3',
  later: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  bell: 'M6 17V11a6 6 0 0112 0v6l1.5 2h-15zM10 21h4',
  gift: 'M5 12h14v8H5zM3.5 8h17v4h-17zM12 8v12M12 8c-1.5-4.5-7-4-5 0M12 8c1.5-4.5 7-4 5 0',
  say: 'M4 5h16v11h-9l-4 4v-4H4z',
  scale: 'M4 4h16v16H4zM8 11a4.5 4.5 0 018 0zM12 11l1.5-2',
  friends:
    'M9 5a3.2 3.2 0 100 6.4A3.2 3.2 0 009 5zM3 19.5c.5-3.2 2.9-4.8 6-4.8s5.5 1.6 6 4.8M15.5 5.3a3.2 3.2 0 010 6M17.5 15.2c2 .6 3.2 2 3.5 4.3',
  coach: 'M4 4h16v11H4zM8 20l4-5 4 5M8 11l3-3 2 2 3-3',
  target: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8z',
  run: 'M14.5 3.5a1.8 1.8 0 100 3.6 1.8 1.8 0 000-3.6zM6 11l4-2.5 3.5 1-2.5 5 3.5 2.5-.5 4.5M11 14.5L9.5 18 5 18.5M13.5 9.5l2 3h3.5',
  pull: 'M3 4h18M8 4v5l2 2v5l-1 5M16 4v5l-2 2v5l1 5M12 6.5a1.7 1.7 0 100 3.4 1.7 1.7 0 000-3.4',
  turns: 'M4 12a8 8 0 0113.5-5.8L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 01-13.5 5.8L4 15.5M4 20v-4.5h4.5',
  band: 'M7 6h10a6 6 0 010 12H7A6 6 0 017 6zM7 10h10a2 2 0 010 4H7a2 2 0 010-4z',
  plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 01-12 0zM12 17v4',
  copy: 'M9 4.5h6v3H9zM9 6H6v14.5h12V6h-3',
  info: 'M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM12 11v5.5M12 7.6h.01',
  help: 'M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1.2-1.5 2.3M12 16.8h.01',
  timer: 'M12 6a7.5 7.5 0 100 15 7.5 7.5 0 000-15zM12 13.5V9.5M9.5 3h5',
  palette:
    'M12 3.5a8.5 8.5 0 100 17c1.5 0 2-1 1.5-2.2-.6-1.5.4-2.8 2-2.8h2c1.8 0 3-1.3 3-3.3C20.5 7 16.7 3.5 12 3.5zM8 9h.01M12 7.5h.01M16 9h.01M7 13h.01',
  language: 'M4 5h9M8.5 3v2M11 5c-.5 4-3 7-6.5 8.5M6 8c1 2.5 3 4.5 5.5 5.5M12.5 20.5l4-10 4 10M14 17h5',
  data: 'M12 3v12M7 10l5 5 5-5M4 17v3.5h16V17',
  /** The next four as iPhones draw them, for the steps to the Home Screen. */
  down: 'M5 9l7 7 7-7',
  share: 'M12 14.5V3M8.5 6.5L12 3l3.5 3.5M8 10H5.5v10.5h13V10H16',
  menu: 'M4 7h16M4 12h16M4 17h10',
  boxed: 'M7 4h10a3 3 0 013 3v10a3 3 0 01-3 3H7a3 3 0 01-3-3V7a3 3 0 013-3zM12 8.5v7M8.5 12h7',
  pin: 'M12 21c-4.5-6-7-8.7-7-12a7 7 0 0114 0c0 3.3-2.5 6-7 12zM12 6.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z',
  map: 'M9 4L3.5 6.5v13.5L9 17.5l6 2.5 5.5-2.5V4L15 6.5zM9 4v13.5M15 6.5V20',
  code: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM20 14v2.5M17.5 20H20M14 20h.01',
  pen: 'M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19zM14 6.5l3.5 3.5',
  search: 'M11 5a6 6 0 100 12 6 6 0 000-12zM15.5 15.5L20 20',
};
export const Icon = ({ name, fill }: { name: string; fill?: boolean | undefined }) => (
  <svg
    class="icon"
    viewBox="0 0 24 24"
    aria-hidden="true"
    fill={fill ? 'currentColor' : 'none'}
    stroke="currentColor"
    stroke-width={name === 'more' ? 3 : 2}
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path d={PATHS[name]!} />
  </svg>
);
export const IconButton = ({
  icon,
  label,
  onClick,
  fill,
  pressed,
}: {
  icon: string;
  label: string;
  onClick: () => void;
  fill?: boolean;
  pressed?: boolean;
}) => (
  <button type="button" class="icon-btn" aria-label={label} aria-pressed={pressed} onClick={onClick}>
    <Icon name={icon} fill={fill} />
  </button>
);
/** The top of a screen, with the way back. */
export const Bar = ({
  title,
  sub,
  children,
  close,
}: {
  title: ComponentChildren;
  sub?: ComponentChildren;
  children?: ComponentChildren;
  close?: boolean;
}) => (
  <header class="bar">
    <IconButton icon={close ? 'close' : 'back'} label={t('back')} onClick={back} />
    <div class="bar-text">
      <h1>{title}</h1>
      {sub && <p>{sub}</p>}
    </div>
    <TellButton />
    {children}
  </header>
);
/** What not everybody needs to read, behind one short link at the end of a screen or a sheet. */
export const More = ({ label, children }: { label: string; children: ComponentChildren }) => (
  <details class="more-text" onToggle={e => e.currentTarget.open && e.currentTarget.scrollIntoView({ block: 'nearest' })}>
    <summary>{label}</summary>
    {children}
  </details>
);
/** A part of a screen that opens with a tap: its name, and in short what is inside. inner: one inside another. */
export const Fold = ({
  label,
  sub,
  value,
  open,
  inner,
  children,
}: {
  label: string;
  sub?: ComponentChildren;
  value?: string;
  /** Open from the start. */
  open?: boolean;
  inner?: boolean;
  children: ComponentChildren;
}) => {
  const [first] = useState(open);
  return (
    <details class={inner ? 'fold inner' : 'fold'} open={first}>
      <summary>
        <span>
          {label}
          {sub && <small>{sub}</small>}
        </span>
        {value && <b>{value}</b>}
        <Icon name="next" />
      </summary>
      <div class="stack">{children}</div>
    </details>
  );
};
export function Seg<T extends string | number>({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onPick: (v: T) => void;
}) {
  return (
    <div class="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button type="button" key={v} aria-pressed={v === value} onClick={() => onPick(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}
/** own: the label is somebody's name, covered in a report. */
export const Switch = ({
  label,
  sub,
  on,
  set,
  own,
}: {
  label: string;
  sub?: string;
  on: boolean;
  set: (v: boolean) => void;
  own?: boolean;
}) => (
  <label class="switch">
    <span data-own={own}>
      {label}
      {sub && <small>{sub}</small>}
    </span>
    <input type="checkbox" role="switch" aria-checked={on} checked={on} onChange={e => set(e.currentTarget.checked)} />
    <i />
  </label>
);

/** quiet: without the button for a report, on the report itself. wide: its parts scroll by themselves, and the last one stays in sight. more: a link in the head. */
export function Sheet({
  title,
  children,
  quiet,
  wide,
  low,
  menu,
  more,
}: {
  title: string;
  /** With a mouse it opens where that was pressed. */
  menu?: boolean;
  children: ComponentChildren;
  quiet?: boolean;
  wide?: boolean;
  /** Covers less than half, and what is above it stays bright. */
  low?: boolean;
  more?: ComponentChildren;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [at] = useState(() => (menu && room ? pressed : null));
  useLayoutEffect(() => {
    const e = box.current;
    const around = e?.parentElement?.getBoundingClientRect();
    if (!at || !e || !around) return;
    e.style.left = `${Math.max(8, Math.min(at.x - around.left, around.width - e.offsetWidth - 8))}px`;
    e.style.top = `${Math.max(8, Math.min(at.y - around.top, around.height - e.offsetHeight - 8))}px`;
  }, [at]);
  useEffect(() => {
    const old = document.activeElement as HTMLElement | null;
    // Somebody quick is in a field already, and what they type next must not go nowhere.
    if (!box.current?.contains(old)) box.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      // Of two sheets on each other only the upper one closes.
      if (e.key === 'Escape' && [...document.querySelectorAll('[role=dialog]')].at(-1) === box.current) back();
    };
    addEventListener('keydown', key);
    return () => {
      removeEventListener('keydown', key);
      old?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <div
      class={low ? 'scrim clear' : 'scrim'}
      onClick={e => {
        if (e.target === e.currentTarget) back();
      }}
    >
      <div
        class={wide ? 'sheet fixed' : low ? 'sheet low' : at ? 'sheet menu-at' : 'sheet'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={box}
      >
        <div class="sheet-head">
          <h2>{title}</h2>
          {more}
          {!quiet && <TellButton />}
          <IconButton icon="close" label={t('close')} onClick={back} />
        </div>
        {children}
      </div>
    </div>
  );
}
/** A number typed in place. Empty means not known. */
export function NumField({
  label,
  value,
  onChange,
  unit = 'kg',
  most = 500,
  strict,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  unit?: string;
  most?: number;
  /** Zero is a number too, and anything that does not fit counts as nothing. */
  strict?: boolean;
}) {
  const [text, set] = useState(value == null ? '' : num(value));
  const typed = (v: string) => {
    set(v);
    const n = Number(v.replace(',', '.'));
    if (!v.trim()) onChange(undefined);
    else if ((strict ? n >= 0 : n > 0) && n < most) onChange(n);
    else if (strict) onChange(undefined);
  };
  return (
    <label class="kg-field">
      <input
        type="text"
        inputMode="decimal"
        value={text}
        placeholder="?"
        aria-label={label}
        onInput={e => typed(e.currentTarget.value)}
      />
      <span>{unit}</span>
    </label>
  );
}
/** One number with a button on each side. */
export function Stepper({
  text,
  less,
  more,
  onLess,
  onMore,
  noLess,
  wide,
  own,
}: {
  text: string;
  less: string;
  more: string;
  onLess: () => void;
  onMore: () => void;
  noLess?: boolean;
  wide?: boolean;
  /** Only the person's business: covered in a report. */
  own?: boolean;
}) {
  return (
    <div class={wide ? 'stepper wide' : 'stepper'}>
      <button type="button" aria-label={less} disabled={noLess} onClick={onLess}>
        <Icon name="minus" />
      </button>
      <span data-own={own}>{text}</span>
      <button type="button" aria-label={more} onClick={onMore}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
/** A row that opens something. */
export const Line = ({
  icon,
  label,
  value,
  own,
  sub,
  opens,
  onClick,
}: {
  /** The screen it opens, to mark the row while that stands beside it. */
  opens?: Route['at'];
  /** What the row is about, in the list of the settings. */
  icon?: string;
  label: string;
  value?: string | undefined;
  /** The value is only the person's business: covered in a report. */
  own?: boolean;
  /** In small letters below the label. */
  sub?: string | undefined;
  onClick: () => void;
}) => (
  <button type="button" class="line" aria-current={useOpened()(opens ?? 'home')} onClick={onClick}>
    {icon && <Icon name={icon} />}
    <span class={sub && 'two'}>
      {label}
      {sub && <small>{sub}</small>}
    </span>
    {value && <b data-own={own}>{value}</b>}
    <Icon name="next" />
  </button>
);
/** Choices under each other, one of them picked. */
export function Radio<T extends string>({
  label,
  value,
  options,
  onPick,
  ours,
}: {
  label: string;
  value: T;
  /** The names are the app's own, so a report may show them. */
  ours?: boolean;
  options: { id: T; name: string; sub?: string; colours?: string }[];
  onPick: (v: T) => void;
}) {
  return (
    <div class="radio" data-app={ours} role="radiogroup" aria-label={label}>
      {options.map(o => (
        <button type="button" role="radio" key={o.id} aria-checked={o.id === value} onClick={() => onPick(o.id)}>
          {o.colours && <i style={{ background: o.colours }} />}
          <b>{o.name}</b>
          {o.sub && <small>{o.sub}</small>}
        </button>
      ))}
    </div>
  );
}
/** Redraws itself while mounted, for clocks. */
export function useNow(ms = 250) {
  const [now, set] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => set(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
/** Rows that can be dragged by the grip, or moved with the arrow keys while the grip has focus. */
export function Sortable<T>({
  list,
  id,
  name,
  onMove,
  row,
}: {
  list: T[];
  id: (t: T) => string;
  name: (t: T) => string;
  onMove: (from: number, to: number) => void;
  row: (t: T, k: number) => ComponentChildren;
}) {
  const [drag, set] = useState<{ from: number; to: number; dy: number } | null>(null),
    start = useRef<{ y: number; rows: { top: number; h: number }[] }>({ y: 0, rows: [] });
  const down = (e: TargetedPointerEvent<HTMLButtonElement>, k: number) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const rows = [...e.currentTarget.closest('ol')!.children] as HTMLElement[];
    start.current = { y: e.clientY, rows: rows.map(o => ({ top: o.offsetTop, h: o.offsetHeight })) };
    set({ from: k, to: k, dy: 0 });
  };
  const over = (e: TargetedPointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    const dy = e.clientY - start.current.y;
    const { rows } = start.current;
    const held = rows[drag.from]!;
    // Rows differ in height: it takes the place of every row whose middle its edge has passed.
    const middle = (k: number) => rows[k]!.top + rows[k]!.h / 2;
    let to = drag.from;
    while (to < rows.length - 1 && held.top + held.h + dy > middle(to + 1)) to++;
    while (to > 0 && held.top + dy < middle(to - 1)) to--;
    set({ ...drag, dy, to });
  };
  const up = () => {
    if (drag && drag.to !== drag.from) onMove(drag.from, drag.to);
    set(null);
  };
  const h = drag ? start.current.rows[drag.from]!.h : 0;
  const shift = (k: number) =>
    !drag ? 0 : k === drag.from ? drag.dy : drag.from < k && k <= drag.to ? -h : drag.to <= k && k < drag.from ? h : 0;
  return (
    <ol class={`rows sortable ${drag ? 'dragging' : ''}`}>
      {list.map((item, k) => (
        <li
          key={id(item)}
          class={drag?.from === k ? 'held' : ''}
          style={drag ? { transform: `translateY(${shift(k)}px)` } : undefined}
        >
          <button
            type="button"
            class="grip"
            aria-label={t('move', { what: name(item) })}
            onPointerDown={e => down(e, k)}
            onPointerMove={over}
            onPointerUp={up}
            onPointerCancel={() => set(null)}
            onKeyDown={e => {
              const to = k + (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0);
              if (to !== k && to >= 0 && to < list.length) {
                e.preventDefault();
                onMove(k, to);
              }
            }}
          >
            <Icon name="grip" />
          </button>
          {row(item, k)}
        </li>
      ))}
    </ol>
  );
}
/** On every screen: opens a report. */
export const TellButton = () =>
  S.settings.tell && canTell() ? (
    <button type="button" class="icon-btn tell" aria-label={t('tell')} onClick={tell}>
      <Icon name="say" />
    </button>
  ) : null;
