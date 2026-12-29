import { useEffect, useRef } from 'preact/hooks';
import { memory } from '../data/phone';
import { t } from '../i18n/i18n';
import { drawnNow, figuresShown, onFigures } from './frames';
import { go, top } from './nav';

const HALF = 500;
/** Asking takes the phone some milliseconds, and memory changes slowly. */
const MEMORY = 5000;
/**
 * The one counter of the app, in a strip of its own so that it covers nothing. Written straight into the page, so that counting costs no redraw of the app.
 * Beside a figure it counts what the figure draws. Everywhere it also counts the page, which keeps the phone busy, so that is not the usual choice.
 */
export function Fps({ everywhere }: { everywhere: boolean }) {
  const box = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const e = box.current!;
    let held = '';
    const put = (text: string) => {
      e.textContent = text + held;
    };
    const ask = () =>
      void memory().then(
        m => {
          held = m ? ` · ${t('fps.memory', m)}` : '';
        },
        () => {},
      );
    const asking = setInterval(() => !document.hidden && !e.hidden && ask(), MEMORY);
    ask();
    const show = () => {
      const drawn = drawnNow();
      e.hidden = !everywhere && !figuresShown();
      if (drawn) put(t('fps.figure', { fps: Math.round(drawn.fps!), ms: Math.round(drawn.worst ?? 0) }));
      else if (!everywhere) put(t('fps.still'));
      return !!drawn;
    };
    onFigures(() => void show());
    show();
    if (!everywhere) {
      const id = setInterval(show, HALF);
      return () => {
        clearInterval(id);
        clearInterval(asking);
      };
    }
    let id = 0;
    let from = performance.now();
    let last = from;
    let n = 0;
    let worst = 0;
    const tick = (now: number) => {
      n++;
      worst = Math.max(worst, now - last);
      last = now;
      if (now - from >= HALF) {
        if (!show()) put(t('fps', { fps: Math.round((n * 1000) / (now - from)), ms: Math.round(worst) }));
        from = now;
        n = 0;
        worst = 0;
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(id);
      clearInterval(asking);
    };
  }, [everywhere]);
  return (
    <button
      type="button"
      class="fps"
      ref={box}
      aria-hidden="true"
      tabIndex={-1}
      onClick={() => top().at !== 'help' && go({ at: 'help' })}
    />
  );
}
