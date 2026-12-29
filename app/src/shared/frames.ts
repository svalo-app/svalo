// How fast the figure on the screen is drawn. The strip that shows it is Fps.tsx.
type Reading = { fps: number | null; worst?: number };
/** Figures on the screen. What they draw counts more than how often the page could be drawn. */
const figures = new Set<() => Reading>();
let changed = () => {};
export const onFigures = (f: () => void) => {
  changed = f;
};
export const countFigure = (read: () => Reading) => {
  figures.add(read);
  changed();
  return () => {
    figures.delete(read);
    changed();
  };
};
export const figuresShown = () => figures.size > 0;
let latest: number | null = null;
/** What the figure on the screen draws right now. */
export const drawnNow = () => {
  const now = [...figures].map(read => read()).find(r => r.fps != null);
  if (now) latest = now.fps;
  return now;
};
/** The same for a figure that rests: what it drew when it moved last. */
export const fpsLately = () => drawnNow()?.fps ?? latest;
