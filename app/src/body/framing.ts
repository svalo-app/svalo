// How high the picture of a movement is, so that the camera can stand near it. Where the camera stands is worked out by ../body-viewer/src/frame.js.
import { useLayoutEffect, useRef } from 'preact/hooks';
import MOTIONS from '../../../body-viewer/data/exercises.json';
import FRAMES from '../../../body-viewer/data/frames.json';
import { pick } from '../../../body-viewer/src/exercises.js';
import { heightFor } from '../../../body-viewer/src/frame.js';
import { S } from '../shared/store';
import type { Motion } from './motion';

/** Pixels of the picture under the name tag's edge at the top, and under the slider. */
export const PAD: [number, number] = [8, 44];
/** Pixels a picture has at least and at most, and the share of the window it may take. */
const LOW = 260;
const HIGH = 420;
const SHARE = 0.55;

const DATA = {
  get exercises() {
    return MOTIONS.exercises;
  },
  frames: FRAMES,
};
/** Undefined for a movement whose outermost points are not known, such as one that somebody made: then the style sheet decides. */
function heightOf([id, variant]: Motion, width: number, window: number): number | undefined {
  if (!DATA.exercises.some(e => e.id === id)) return undefined;
  const high = Math.round(Math.max(LOW, Math.min(HIGH, window * SHARE)));
  return heightFor(pick(DATA, id, variant), S.settings.figure, { W: width, pad: PAD, low: LOW, high }) ?? undefined;
}
/** For the box around a figure: as high as this movement needs, also after the phone was turned. */
export function useHeight(motion: Motion | undefined) {
  const box = useRef<HTMLDivElement>(null);
  const { figure } = S.settings;
  useLayoutEffect(() => {
    const set = () => {
      const e = box.current;
      if (!e?.clientWidth) return;
      const height = motion && heightOf(motion, e.clientWidth, innerHeight);
      e.style.height = height ? `${height}px` : '';
    };
    set();
    addEventListener('resize', set);
    return () => removeEventListener('resize', set);
  }, [motion?.join(), figure]);
  return box;
}
