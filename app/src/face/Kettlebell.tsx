// The gold kettlebell with glasses, only for the eye. Never beside an error or a body, and never while a workout runs.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { S, update } from '../shared/store';
import { draw, type Glasses, type Look, type Shape } from './draw';
import { follower, type Typed } from './follow';
import { at, blinking, lengthOf, PLACES, type Place } from './places';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const PAIRS = ['own', 'big', 'eight'] as const;
/** The pair somebody chose on the credits. A newer app may know more of them. */
const worn = (): Glasses => PAIRS.find(p => p === S.settings.glasses) ?? 'own';

/** What of its field of 108 x 108 is in the picture. The paper plane needs more room. */
const BOX = '26 23 56 61';
const WIDE = '26 14 88 70';

interface FaceProps {
  look: Look;
  glasses: Glasses;
  plane?: ReturnType<typeof at>['plane'];
  /** 0 to 1, while it appears. */
  seen?: number;
}
function Face({ look, glasses, plane, seen = 1 }: FaceProps) {
  const id = useId();
  const { shapes, outlines, transform } = draw(look, glasses);
  const shape = (s: Shape, k: number) => (
    <path
      key={k}
      d={s.d}
      fill={s.fill ?? 'none'}
      stroke={s.stroke}
      stroke-width={s.width}
      stroke-linecap="round"
      stroke-linejoin="round"
      opacity={s.opacity}
      clip-path={s.inside && `url(#${id}${s.inside})`}
    />
  );
  return (
    <svg class="kettlebell" viewBox={plane ? WIDE : BOX} aria-hidden="true" opacity={seen}>
      {Object.entries(outlines).map(([name, d]) => (
        <clipPath key={name} id={id + name}>
          <path d={d} />
        </clipPath>
      ))}
      <g transform={transform}>{shapes.map(shape)}</g>
      {plane && (
        <g transform={`translate(${plane[0]} ${plane[1]})rotate(${plane[2]})scale(${plane[3]})`}>
          <path
            d="M-11 -7L13 0L-11 7L-7 0Z"
            fill="var(--bell-paper)"
            stroke="var(--bell-line)"
            stroke-width="2.4"
            stroke-linejoin="round"
          />
          <path d="M-7 0H12" stroke="var(--bell-crease)" stroke-width="1.5" stroke-linecap="round" />
        </g>
      )}
    </svg>
  );
}

/** Milliseconds since `what` changed, up to `length`. Whoever wants less motion gets the end at once. */
function useClock(length: number, what: unknown) {
  const [now, set] = useState({ what, ms: 0 });
  const plays = length > 0 && !calm();
  useEffect(() => {
    if (!plays) return;
    let start = 0;
    let id = requestAnimationFrame(function step(time) {
      start ||= time;
      const ms = Math.min(length, time - start);
      set({ what, ms });
      if (ms < length) id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [plays, length, what]);
  if (!plays) return length;
  return now.what === what ? now.ms : 0;
}

/** Moves once when it appears, then stands still. Nothing waits for it. */
export function Kettlebell({ place }: { place: Place }) {
  const ms = useClock(lengthOf(place), place);
  if (S.live) return null;
  const { glasses = worn() } = PLACES[place] as { glasses?: Glasses };
  return <Face {...at(place, ms)} glasses={glasses} />;
}

/** Half of the blink in which its glasses change. */
const HALF = 130;
/** On the credits. A tap, and it wears another pair wherever it is seen. */
export function ChangesGlasses() {
  const now = worn();
  const [before, setBefore] = useState(now);
  const { look } = at('sources', useClock(lengthOf('sources'), 'sources'));
  const ms = useClock(HALF * 2, now);
  if (S.live) return null;
  const changes = before !== now && ms < HALF * 2;
  const next = () => {
    setBefore(now);
    update(s => {
      s.settings.glasses = PAIRS[(PAIRS.indexOf(now as (typeof PAIRS)[number]) + 1) % PAIRS.length]!;
    });
  };
  return (
    <button type="button" class="glasses" aria-label={t('credits.glasses')} onClick={next}>
      <Face look={changes ? blinking(look, (ms - HALF) / 1.5) : look} glasses={changes && ms < HALF ? before : now} />
    </button>
  );
}

/** Under a search without a result: it waits until somebody stops typing, reads the word in the field, and doubts. */
export function Follower({ field, text }: { field: { current: HTMLInputElement | null }; text: string }) {
  const [bell] = useState(follower);
  const [shown, show] = useState<ReturnType<typeof bell.next>>(null);
  const spot = useRef<HTMLDivElement>(null);
  const still = calm();
  useLayoutEffect(() => {
    if (still || !field.current || !spot.current) return;
    bell.type(letters(field.current, spot.current), performance.now());
    let before = 0;
    let id = requestAnimationFrame(function step(time) {
      const next = bell.next(time, before ? time - before : 16);
      show(next);
      before = time;
      if (!next?.rest) id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [bell, field, still, text]);
  if (S.live) return null;
  return (
    <div class="follower" ref={spot}>
      {still ? <Kettlebell place="search" /> : shown && <Face look={shown.look} seen={shown.seen} glasses={worn()} />}
    </div>
  );
}
let pen: CanvasRenderingContext2D | null = null;
/** Where the letters in the field are, seen from the middle of the spot below it: 1 is its right end. */
function letters(input: HTMLInputElement, spot: HTMLElement): Typed {
  pen ??= document.createElement('canvas').getContext('2d');
  const css = getComputedStyle(input);
  const { left, width } = spot.getBoundingClientRect();
  const start = input.getBoundingClientRect().left + Number.parseFloat(css.paddingLeft) - left;
  if (pen) pen.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
  const x = (part: string) => ((start + (pen?.measureText(part).width ?? 0)) / width) * 2 - 1;
  return {
    text: input.value,
    from: x(''),
    to: x(input.value),
  };
}
