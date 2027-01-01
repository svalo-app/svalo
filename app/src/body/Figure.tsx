// The 3D body on a screen: a movement, or a map of what was trained.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import MOTIONS from '../../../body-viewer/data/exercises.json';
import FRAMES from '../../../body-viewer/data/frames.json';
import MUSCLES from '../../../body-viewer/data/muscles.json';
import STAND from '../../../body-viewer/data/stand.json';
import TIMING from '../../../body-viewer/data/timing.json';
import { css, REST } from '../../../body-viewer/src/colors.js';
import { pick } from '../../../body-viewer/src/exercises.js';
import { Framing } from '../../../body-viewer/src/frame.js';
import { label as nameTag } from '../../../body-viewer/src/label.js';
import { meter } from '../../../body-viewer/src/meter.js';
import { HALVES, isHalf } from '../exercises/halves';
import { readyMove } from '../exercises/moves';
import { leastFirst } from '../focus/focus';
import { num, t } from '../i18n/i18n';
import { englishMuscle, helperLine, muscleName, muscleUse } from '../i18n/names';
import { countFigure } from '../shared/frames';
import { go } from '../shared/nav';
import { useActive } from '../shared/nav-context';
import { focusNow, S, styleNow } from '../shared/store';
import { Icon } from '../shared/ui';
import { P } from '../workout/effort.js';
import { APART, type Camera, centerOf } from './camera';
import {
  heatNow,
  levelScale,
  levelShades,
  missingScale,
  pickedScale,
  scaleNow,
  stopsNow,
  strongerScale,
  verdictShade,
} from './colours';
import { body, type Engine, forget, type Hit, letGo, NoConnection, STAGE } from './engine';
import { PAD } from './framing';
import type { Motion } from './motion';

/** A round button on the standing body, such as a joint. */
export interface Spot {
  id: string;
  label: string;
  on: boolean;
  /** Where: names in the skeleton of body-viewer, one button for each. */
  bones: string[];
  /** On the second body, which is seen from behind. */
  behind?: true;
}
interface Props {
  /** Colour 0..1 per muscle and per part of a muscle. */
  effort: Record<string, number>;
  /** An animated movement. Without one the body stands. */
  motion?: Motion | undefined;
  /** The muscle pointed at. Its name is written on the picture, with the caption after it. A tapped part of a muscle has a caption of its own. */
  selected?: string | null;
  caption?: string | ((id: string) => string);
  onTap?: (g: string | null) => void;
  label: string;
  /** Seen from behind. */
  back?: boolean;
  /** Pixels at the top covered by buttons. */
  top?: number;
  /** A legend is drawn at the bottom. */
  legend?: boolean;
  /** Starts at the chest and arms instead of the whole body. */
  near?: boolean;
  /** Two bodies as a still picture, the second one from its other side. One alone hides 9 of the 27 muscles. Fingers open one of them: second is the one seen from behind, close the height in metres to go closer to. */
  open?: (o: { muscle: string | null; second: boolean; close?: number }) => void;
  /** Two bodies as a still picture to tap on: a muscle goes to onTap, a joint to onSpot. */
  spots?: Spot[];
  onSpot?: (id: string) => void;
  /** The two bodies to tap on show hard sets, not what was picked. */
  worked?: boolean;
  /** One body on the full screen: it grows out of the picture it was opened from, and the view stays on it. */
  full?: { close: number | undefined };
  /** A button for how the body looks. */
  styled?: boolean;
  /** The colours mean got stronger, not hard sets. */
  stronger?: boolean;
  /** The colours mean how much a muscle matters. */
  levels?: boolean;
  /** The colours mean how much is missing for the goals. */
  missing?: boolean;
}
/** Where the opened body stood in the picture with two: metres in a pixel, and the pixel its middle was on. */
let from: { k: number; at: [number, number] } | null = null;
/** The movement that was on a screen last: how far in its repetition from 0 to 1, and from where it was seen. */
let last: { e: Engine; moment: number } | null = null;
export const lookedAt = () =>
  last && {
    moment: Math.round(last.moment * 100) / 100,
    view: `turn ${Math.round(((last.e.r.yaw % 360) + 360) % 360)}, tilt ${Math.round(last.e.r.pitch)}, ${last.e.r.span.toFixed(2)} m`,
  };
/** The movements with how long each part of them takes, and what must stay in the picture. Read when the first one is drawn, not at the start. */
const DATA = {
  get exercises() {
    return MOTIONS.exercises;
  },
  timing: TIMING,
  frames: FRAMES,
};
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
/** 1× is the real speed. The button goes round: slower to look closely, then faster for the slow ones. */
const PACES: [number, string][] = [
  [1, '1×'],
  [0.5, '½×'],
  [0.25, '¼×'],
  [2, '2×'],
];
const FAST = 3;
/** Milliseconds in which the view on the full screen moves somewhere else, and in which the body turns round. */
const GLIDE = 340;
const ROUND = 560;
/** A muscle that looks less than this towards the viewer, 1 being straight at them, is hard to see. */
const SEEN = 0.35;
/** Pixels under the buttons at the top where the full screen says what a muscle is for. */
const WORDS = 76;
/** How much closer than the whole body two fingers begin. */
const NEARER = 1.5;
const NOTES = { wait: 'body.loading', failed: 'body.failed', offline: 'error.offline' } as const;
/** Negatives take long to watch, so they start faster, and the picture says so. */
const usualPace = (m: Motion | undefined) => (m?.[1] === 'negatives' ? FAST : 0);
/** The speed picked for a movement stays until the app is closed. */
const picked = new Map<string, number>();
/** Seconds of the way down at real speed. */
const lowering = (e: Engine, ex: unknown, m: Motion) => {
  const { marks } = (TIMING as Record<string, { marks: number[] }>)[m.join(' ')] ?? {};
  return marks ? Math.round((marks[1]! - marks[0]!) * e.p.length(ex)) : 0;
};
/** Degrees in a millisecond. */
const TURN = 0.015;
const rad = (degrees: number) => (degrees * Math.PI) / 180;

export function Figure({
  effort,
  motion,
  selected = null,
  caption,
  onTap,
  label,
  back,
  top = 8,
  legend,
  near,
  open,
  spots,
  onSpot,
  worked,
  full,
  styled,
  stronger,
  levels,
  missing,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const tags = useRef<HTMLDivElement>(null);
  const tag = useRef<ReturnType<typeof nameTag> | null>(null);
  const tapped = useRef<Hit | null>(null);
  /** The last tap went on to the muscle over or under the selected one. */
  const swapped = useRef(false);
  /** The muscle the camera was sent to, and how far from its middle it looks. */
  const focus = useRef<{ hit: Hit; off: number[] } | null>(null);
  const live = useRef<Engine | null>(null);
  const [state, set] = useState<'wait' | 'ready' | 'failed' | 'offline'>('wait');
  /** Goes up when there is a connection again after the body could not be fetched. */
  const [tries, setTries] = useState(0);
  const [play, setPlay] = useState(!calm() && !!motion);
  const two = !!open || !!spots;
  const dots = useRef<HTMLDivElement>(null);
  const [moved, setMoved] = useState(false);
  /** Repetitions shown so far. A movement goes on where it was paused. */
  const reps = useRef(0);
  /** Keeps the camera as near to a movement as it can be, until fingers move it. */
  const framing = useRef<Framing | null>(null);
  /** The repetition with which the first view began. */
  const since = useRef(0);
  const pace = useRef(1);
  const slider = useRef<HTMLInputElement>(null);
  /** A finger on the slider holds the movement at once, before the button follows. */
  const held = useRef(false);
  const now = useRef({ onTap, open, selected });
  now.current = { onTap, open, selected };
  const active = useActive();
  // Room for the colour legend, which can be switched while the body stands here.
  const pad: [number, number] = motion ? PAD : [top, legend && S.settings.legend ? 58 : 8];
  const key = motion?.join() ?? '';
  const [, again] = useState(0);
  const at = picked.get(key) ?? usualPace(motion);
  pace.current = PACES[at]![0];
  /** Made by the person, with the muscles they gave their exercise. */
  const made = useMemo(() => {
    const r = __WORKSHOP__ && motion && readyMove(motion[0]);
    if (!r) return null;
    const { loadOther: _, ...own } = pick({ exercises: [r.ex], timing: { [r.ex.id]: r.track } }, r.ex.id);
    return own;
  }, [key]);
  const ex = made ? { ...made, load: effort } : motion ? pick(DATA, motion[0], motion[1]) : null;

  const middle = (e: Engine, h: Hit) => e.p.locate(h.g, h.side ?? 'r', h.cell);
  /** The whole view: where it looks from, and how much of it there is. */
  const whole = (): Omit<Camera, 'stand'> => {
    const v = ex?.view ?? { ...STAND.view, z: 0 };
    return {
      yaw: v.yaw + (!ex && back ? 180 : 0),
      pitch: 6,
      // The female body is 7% shorter.
      center: near ? [0, S.settings.figure === 'female' ? 1.13 : 1.22, 0] : [0, v.y, v.z ?? 0],
      span: near ? 0.8 : v.span,
    };
  };
  const aim = (e: Engine) => {
    const v = whole();
    Object.assign(e.r, v);
    e.r.wide = two ? 0.92 : full ? 0.37 : near ? 0.3 : 0.72;
    e.two = two;
    if (two) e.r.center = centerOf(e.r, { x: APART, y: v.center[1]!, deep: 0 });
    e.whole = full ? { y: v.center[1]!, span: v.span } : null;
    framing.current = ex && new Framing(e.r, ex, e.kind(), { still: calm() });
    focus.current = null;
    setMoved(false);
  };
  /** Opens one of the two bodies, which goes on from where it stands. */
  const show = (e: Engine, second: boolean, muscle: string | null, close?: number) => {
    from = e.aside(second, () => ({
      k: e.r.view().k,
      at: e.r.project([e.r.stand?.[0] ?? 0, STAND.view.y, e.r.stand?.[1] ?? 0]),
    }));
    now.current.open?.({ muscle, second, ...(close === undefined ? {} : { close }) });
  };
  /** The body grows from where it stood among two to the whole height, or closer if two fingers asked for it. */
  const grow = (e: Engine) => {
    const goal = whole();
    if (full?.close !== undefined) {
      goal.center = [0, full.close, 0];
      goal.span /= NEARER;
      setMoved(true);
    }
    if (from && !calm()) {
      e.r.span *= from.k / e.r.view().k;
      const [x, y] = e.r.project([e.r.stand?.[0] ?? 0, STAND.view.y, e.r.stand?.[1] ?? 0]);
      e.r.pan(from.at[0] - x, from.at[1] - y);
    }
    e.glide(goal, from && !calm() ? GLIDE : 0);
    from = null;
  };
  /** The movement at this many repetitions. The camera stays with the muscle it was sent to. */
  const to = (e: Engine, moment: number) => {
    reps.current = moment;
    e.p.play(ex, moment);
    last = { e, moment: moment % 1 };
    const f = focus.current;
    if (f) e.r.center = middle(e, f.hit).center.map((x, k) => x + f.off[k]!);
    // A view that fingers have moved stays where it is, unless the body leaves it.
    if (framing.current?.free) e.keep();
  };
  /** The first view again, and the map starts to turn again. */
  const reset = () => {
    const e = live.current;
    if (!e) return;
    if (full) {
      setMoved(false);
      const v = whole();
      // Front or back, whichever is nearer: the picked muscle stays in sight, and nothing spins.
      return e.glide({ ...v, yaw: v.yaw + 180 * Math.round((e.r.yaw - v.yaw) / 180) }, calm() ? 0 : GLIDE);
    }
    if (framing.current) {
      since.current = reps.current;
      framing.current.start(true);
      focus.current = null;
      setMoved(false);
    } else aim(e);
    e.draw();
  };
  useEffect(() => {
    if (!active) return;
    let gone = false;
    let stop = () => {};
    body()
      .then(async e => {
        await e.dress(!!made);
        // The box can be gone a moment before the screen says so.
        if (gone || !box.current) return;
        live.current = e;
        box.current.prepend(e.cv);
        e.cv.setAttribute('aria-label', label);
        e.r.pad = pad;
        aim(e);
        e.r.bg = STAGE;
        // Standing still it shows the middle of the way, which says more than the start.
        if (ex) to(e, calm() ? 0.25 : 0);
        else e.p.show(STAND, 0);
        since.current = 0;
        e.on = {
          before: () => !!framing.current?.update(reps.current - since.current),
          drawn() {},
          reset,
          tap(h, x, y, second) {
            if (now.current.open) return show(e, second, h?.g ?? null);
            // Fingers go through the name tag, so that two of them zoom anywhere. A tap on it means nothing.
            const [name, canvas] = [tags.current?.querySelector('.tag'), e.cv].map(o => o?.getBoundingClientRect());
            const [left, up] = [x + canvas!.left, y + canvas!.top];
            if (name && left > name.left && left < name.right && up > name.top && up < name.bottom) return;
            // A second tap on the same muscle goes to the one that lies over or under it, a third one clears.
            const again = !!h && h.g === now.current.selected;
            const o = again && !swapped.current ? h.other?.() : null;
            swapped.current = !!o;
            tapped.current = o ?? h;
            if (h && full) setPlay(false);
            now.current.onTap?.((o ?? h)?.g ?? null);
          },
          closer: (second, y) => now.current.open && show(e, second, null, y),
          twice(h) {
            // Two taps have selected and cleared it by now.
            setTimeout(() => {
              swapped.current = false;
              tapped.current = h;
              if (now.current.selected !== h.g) now.current.onTap?.(h.g);
            });
            const { center, size } = middle(e, h);
            const there = { pitch: 5, span: Math.max(0.25, Math.min(1.2, size * 1.35)), center };
            setMoved(true);
            if (framing.current) framing.current.free = true;
            if (full) {
              setPlay(false);
              return e.glide(there, calm() ? 0 : GLIDE);
            }
            Object.assign(e.r, there);
            focus.current = { hit: h, off: [0, 0, 0] };
            e.draw();
          },
          moved(along, turned) {
            // Turning keeps the whole movement in the picture. Moving and zooming are up to the person.
            if (framing.current && (along || !turned)) framing.current.free = true;
            const f = focus.current;
            if (along) focus.current = null;
            else if (f) {
              const at = middle(e, f.hit).center;
              f.off = e.r.center.map((x, k) => x - at[k]!);
            }
            setMoved(true);
            if (full) setPlay(false);
          },
        };
        if (full) grow(e);
        set('ready');
        const seen = new ResizeObserver(() => e.draw());
        seen.observe(e.cv);
        stop = () => seen.disconnect();
      })
      .catch(err => {
        console.error(err);
        forget();
        if (gone) return;
        const offline = err instanceof NoConnection;
        set(offline ? 'offline' : 'failed');
        if (!offline) return;
        const retry = () => setTries(n => n + 1);
        addEventListener('online', retry);
        stop = () => removeEventListener('online', retry);
      });
    return () => {
      gone = true;
      stop();
      if (live.current) letGo(live.current);
      live.current = null;
      set('wait');
    };
  }, [key, back, two, active, S.settings.figure, tries]);

  const say = (id: string) => (typeof caption === 'function' ? caption(id) : (caption ?? ''));
  const halves = Object.fromEntries(Object.entries(effort).filter(([id]) => isHalf(id)));
  const colours = JSON.stringify([
    pad,
    effort,
    selected,
    stronger,
    missing,
    stronger ? [S.settings.up, S.settings.lower] : scaleNow(),
    styleNow(),
    S.settings.outline,
    S.settings.under,
    S.settings.look,
    S.settings.figure,
  ]);
  useEffect(() => {
    const e = live.current;
    if (state !== 'ready' || !e) return;
    const hit = selected && tapped.current?.g === selected ? tapped.current : null;
    e.r.pad = pad;
    e.r.style = Number(styleNow());
    e.r.ink = S.settings.outline;
    e.r.deep = S.settings.under;
    e.r.look = S.settings.look;
    e.p.paint(ex ? { ...ex.load, ...halves } : effort, {
      ...(missing
        ? missingScale()
        : levels
          ? levelScale()
          : spots && !worked
            ? pickedScale()
            : stronger
              ? strongerScale()
              : scaleNow()),
      selected,
      cell: hit?.cell ?? null,
      side: ex?.side,
      other: ex?.loadOther,
      work: !(missing || levels || (spots && !worked) || stronger),
    });
    tag.current ??= nameTag(tags.current!, () => now.current.onTap?.(null));
    const shown = tag.current;
    if (!selected) shown.place(null);
    const clear = tags.current!.querySelector('button');
    clear?.setAttribute('aria-label', t('body.clear'));
    clear?.removeAttribute('title');
    shown.turned();
    const part = hit?.helper ?? hit?.half ?? selected;
    if (part) shown.set(muscleName(part), helperLine(part) || say(part));
    e.on.drawn = () => {
      for (const dot of dots.current?.querySelectorAll<HTMLElement>('button') ?? []) {
        const at = e.p.world.P[e.p.sk.index.get(dot.dataset.bone!)!]!;
        const [x, y] = e.aside(!!dot.dataset.behind, () => e.r.project(at));
        dot.style.transform = `translate(${x}px, ${y}px)`;
        dot.style.visibility = 'visible';
      }
      // Beside two bodies there is no room for it, the screen says it below.
      if (!selected || two) return shown.place(null);
      // The name stays beside the muscle, on the side that faces the viewer.
      const a = rad(e.r.yaw);
      const facing = (m: { normal: number[] }) => m.normal[0]! * Math.sin(a) + m.normal[2]! * Math.cos(a);
      const m = hit
        ? middle(e, hit)
        : [e.p.locate(selected, 'r'), e.p.locate(selected, 'l')].sort((x, y) => facing(y) - facing(x))[0]!;
      // On the full screen the muscle may have been picked on the side that is out of sight now.
      if (full && facing(m) < 0) return shown.place(null);
      const at = e.r.project(m.center);
      if (!at.every(Number.isFinite)) return shown.place(null); // not laid out yet
      shown.place(at, m.size / e.r.view().k, { top: top + (full ? WORDS : 0), bottom: e.r.pad[1]!, right: 10 });
    };
    e.draw();
    return () => {
      e.on.drawn = () => {};
    };
  }, [state, colours, key, selected && say(selected)]);

  // A muscle picked by its name may be on the far side: the body turns round to show it.
  useEffect(() => {
    const e = live.current;
    if (state !== 'ready' || !e || !selected || two || full || tapped.current?.g === selected) return;
    const from = [e.r.yaw, e.r.pitch].map(rad) as [number, number];
    const facing = ([x, y, z]: number[]) =>
      (x! * Math.sin(from[0]) + z! * Math.cos(from[0])) * Math.cos(from[1]) + y! * Math.sin(from[1]);
    const [x, y, z] = (['r', 'l'] as const).map(s => e.p.locate(selected, s).normal).sort((a, b) => facing(b) - facing(a))[0]!;
    const flat = Math.hypot(x!, z!);
    if (facing([x!, y!, z!]) > SEEN * Math.hypot(flat, y!) || flat < Math.abs(y!)) return;
    const way = ((((Math.atan2(x!, z!) - from[0]) * 180) / Math.PI + 540) % 360) - 180;
    if (calm()) {
      e.r.turn(way);
      return e.draw();
    }
    let id = 0;
    let done = 0;
    const start = performance.now();
    const step = (at: number) => {
      const part = Math.min(1, Math.max(0, at - start) / ROUND);
      const soft = part * part * (3 - 2 * part);
      e.r.turn(way * (soft - done));
      done = soft;
      e.draw();
      if (part < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [state, selected]);

  useEffect(() => {
    const e = live.current;
    if (state !== 'ready' || !e || !play || !(ex || full)) return;
    let before = performance.now();
    let id = 0;
    const tick = (at: number) => {
      if (held.current) return;
      if (!e.rate.play(at)) {
        id = requestAnimationFrame(tick);
        return;
      }
      if (!document.hidden) {
        if (ex) {
          to(e, reps.current + (Math.max(0, at - before) * pace.current) / (1000 * e.p.length(ex)));
          if (slider.current) slider.current.value = String(reps.current % 1);
        } else e.r.turn(Math.min(60, at - before) * TURN);
        e.draw();
      }
      before = at;
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [state, key, play]);

  const measured = S.settings.counter !== 'off';
  useEffect(() => {
    const e = live.current;
    if (state !== 'ready' || !e || !measured) return;
    const m = meter(document.createElement('div'), e.r); // it counts, the strip at the top shows it
    m.on(true);
    const gone = countFigure(m.read);
    return () => {
      gone();
      m.on(false);
    };
  }, [state, measured]);

  return (
    <div class="figure" ref={box}>
      {state !== 'ready' && <p class="figure-note">{t(NOTES[state])}</p>}
      <div class="tags" ref={tags} role="status" />
      {spots && (
        <div
          class="spots"
          ref={dots}
          hidden={state !== 'ready'}
          onClick={e => {
            // On a small phone the hand hangs over the hip: the button whose middle is nearest is meant. A keyboard says which one itself.
            const all = [...e.currentTarget.querySelectorAll<HTMLElement>('button')];
            const far = (b: HTMLElement) => {
              const { x, y, width, height } = b.getBoundingClientRect();
              return Math.hypot(x + width / 2 - e.clientX, y + height / 2 - e.clientY);
            };
            const b = e.detail ? all.sort((p, q) => far(p) - far(q))[0] : (e.target as Element).closest('button');
            if (b?.dataset.id) onSpot?.(b.dataset.id);
          }}
        >
          {spots.flatMap(s =>
            s.bones.map(bone => (
              <button
                type="button"
                key={bone}
                data-bone={bone}
                data-behind={s.behind}
                aria-label={s.label}
                aria-pressed={s.on}
                data-id={s.id}
              >
                <i />
              </button>
            )),
          )}
        </div>
      )}
      {state === 'ready' && motion && at === FAST && live.current && (
        <p class="sped">
          {motion[1] === 'negatives' ? t('body.sped_down', { n: lowering(live.current, ex, motion) }) : t('body.sped')}
        </p>
      )}
      {state === 'ready' && (
        <div class="figure-tools">
          {motion && (
            <input
              ref={slider}
              type="range"
              min="0"
              max="0.999"
              step="0.001"
              defaultValue={String(reps.current % 1)}
              aria-label={t('body.by_hand')}
              onInput={o => {
                held.current = true;
                setPlay(false);
                const e = live.current;
                if (!e) return;
                to(e, Number(o.currentTarget.value));
                e.draw();
              }}
            />
          )}
          {moved && (
            <button type="button" aria-label={t('body.reset')} onClick={reset}>
              <Icon name="reset" />
            </button>
          )}
          {motion && (
            <button
              type="button"
              aria-label={t('body.pace', { pace: PACES[at]![1] })}
              onClick={() => {
                picked.set(key, (at + 1) % PACES.length);
                again(n => n + 1);
              }}
            >
              <b aria-hidden="true">{PACES[at]![1]}</b>
            </button>
          )}
          {full && (
            <button
              type="button"
              aria-label={t('body.other_side')}
              onClick={() => {
                const e = live.current;
                setPlay(false);
                e?.glide({ yaw: e.r.yaw + 180 }, calm() ? 0 : ROUND);
              }}
            >
              <Icon name="swap" />
            </button>
          )}
          {styled && (
            <button type="button" aria-label={t('settings.style')} onClick={() => go({ at: 'styleHere' })}>
              <Icon name="palette" />
            </button>
          )}
          {open && (
            <button type="button" aria-label={t('body.full')} onClick={() => live.current && show(live.current, false, null)}>
              <Icon name="reset" />
            </button>
          )}
          {(motion || full) && (
            <button
              type="button"
              aria-label={t(play ? (motion ? 'pause' : 'body.stop') : motion ? 'play' : 'body.turn')}
              onClick={() => {
                held.current = false;
                setPlay(!play);
              }}
            >
              <Icon name={play ? 'pause' : motion ? 'play' : 'turn'} fill={!play && !!motion} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
/** What the tapped muscle is for, under the figure so that it covers nothing. named: where the name beside the muscle can be out of sight. */
export const MuscleUse = ({ of, named }: { of: string | null; named?: boolean }) =>
  of ? (
    <p class="use">
      {named && <b>{muscleName(of)} </b>}
      {englishMuscle(of) && (
        <small class="in-english" lang="en">
          {englishMuscle(of)}
        </small>
      )}
      {muscleUse(of)}
    </p>
  ) : null;

export const Legend = ({ full = P.weekFull, unit }: { full?: number; unit: string }) =>
  S.settings.legend ? (
    <div class="legend">
      <span>{unit}</span>
      <div class="legend-row">
        <i style={{ background: REST }} />
        <i style={{ background: `linear-gradient(90deg,${stopsNow().join(',')})` }} />
        <span>{t('body.none')}</span>
        <span class="ends">
          <span>{t('body.few')}</span>
          <span>{num(Math.round(full / 4))}</span>
          <span>{full}+</span>
        </span>
      </div>
    </div>
  ) : null;
/** What the colours mean on the side of the goals. */
export function MissingLegend() {
  if (!S.settings.legend) return null;
  const { usual, more } = levelShades();
  return (
    <div class="legend">
      <span>{t('goals.missing')}</span>
      <div class="legend-row">
        <i style={{ background: REST }} />
        <i style={{ background: `linear-gradient(90deg,${usual},${more})` }} />
        <span>{t('goals.nothing')}</span>
        <span class="ends">
          <span>{t('goals.little')}</span>
          <span>{t('goals.everything')}</span>
        </span>
      </div>
    </div>
  );
}
/** What the colours mean on the side of what got stronger. */
export const StrongerLegend = () =>
  S.settings.legend ? (
    <div class="legend verdicts">
      {(['up', 'same', ...(S.settings.lower ? (['down'] as const) : [])] as const).map(v => (
        <span key={v}>
          <i style={{ background: verdictShade(v) }} />
          {t(`strong.${v}`)}
        </span>
      ))}
    </div>
  ) : null;
export function Bars({
  sets,
  colours,
  selected,
  onPick,
  limit,
  least,
  mark,
  order = (a, b) => b[1] - a[1],
}: {
  sets: Record<string, number>;
  colours: Record<string, number>;
  selected?: string | null;
  onPick?: (g: string) => void;
  limit?: number;
  /** The least trained first, the ones without any work included. */
  least?: boolean;
  /** Which of two muscles with their sets stands first, the one with more unless said otherwise. */
  order?: ((a: [string, number], b: [string, number]) => number) | undefined;
  /** The sets a muscle is compared with, 0 for none, and where a number of sets is on the bar, 0..1. */
  mark?: { of: (muscle: string) => number; at: (sets: number) => number } | undefined;
}) {
  const every = Object.keys(MUSCLES.groups).map((g): [string, number] => [g, sets[g] ?? 0]);
  const rows = (
      least
        ? leastFirst(sets, focusNow(), Object.keys(MUSCLES.groups)).map(g => [g, sets[g] ?? 0] as [string, number])
        : every.filter(([, v]) => v >= 0.05).sort(order)
    ).slice(0, limit),
    box = useRef<HTMLDivElement>(null);
  if (selected && !rows.some(([g]) => g === selected)) rows.push([selected, sets[selected] ?? 0]);
  useEffect(() => {
    box.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  /** Parts that got other work than the muscle they belong to. */
  const parts = (g: string) => HALVES.filter(h => h.of === g && Math.abs((sets[h.id] ?? 0) - (sets[g] ?? 0)) >= 0.05);
  /** Every row keeps room for the longest word and number of all, so that the bars stand in one line, with large letters too. */
  const names = [...rows.map(([g]) => g), ...rows.flatMap(([g]) => parts(g).map(h => h.id))].map(muscleName).join(' ');
  const numbers = rows.map(([, v]) => num(v, 1)).join(' ');
  /** A part is compared with the mark of its muscle. */
  const wanted = (g: string) => mark?.of(HALVES.find(h => h.id === g)?.of ?? g) ?? 0;
  const marks = [...new Set(rows.map(([g]) => wanted(g)))].filter(Boolean);
  const track = (g: string, v: number) => (
    <>
      <span data-all={names}>{muscleName(g)}</span>
      <span class="track">
        {!!wanted(g) && <em style={{ left: `${100 * mark!.at(wanted(g))}%` }} />}
        {v >= 0.05 && <i style={{ width: `${100 * (colours[g] ?? 0)}%`, background: css(heatNow(colours[g] ?? 0)) }} />}
      </span>
      <b data-all={numbers}>{num(v, 1)}</b>
    </>
  );
  return (
    <div class={`bars ${selected ? 'one' : ''}`} ref={box}>
      {mark && marks.length > 0 && (
        <div class="scale" aria-hidden="true">
          <span data-all={names} />
          <span class="track">
            {marks.map(n => (
              <small key={n} style={{ left: `${100 * mark.at(n)}%` }}>
                {num(n)}
              </small>
            ))}
          </span>
          <b data-all={numbers} />
        </div>
      )}
      {rows.map(([g, v]) => {
        const row = onPick ? (
          <button type="button" key={g} aria-pressed={selected === g} onClick={() => onPick(g)}>
            {track(g, v)}
          </button>
        ) : (
          <div key={g}>{track(g, v)}</div>
        );
        const of = parts(g).map(h => (
          <div key={h.id} class={`half ${selected === g ? 'own' : ''}`}>
            {track(h.id, sets[h.id] ?? 0)}
          </div>
        ));
        return of.length ? [row, ...of] : row;
      })}
    </div>
  );
}
