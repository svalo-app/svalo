// Mouse, touch and keys for the camera. Knows the renderer's camera, nothing about muscles or exercises.
//   touch: one finger sideways turns, up and down moves along the body. Two fingers: pinch zooms, sideways moves, up and down tilts
//   mouse: drag as with one finger, right drag moves freely, Shift or middle drag turns and tilts, wheel zooms at the pointer, double click calls tap(x, y, true)
//   keys:  arrows move, Shift and arrows turn and tilt, + and - zoom, 0 resets
// The canvas keeps all touches to itself (touch-action: none in the page), so leave room beside or below it to scroll the page.
// changed(moved, turned) is called after every change of the camera; neither is set for a plain zoom
export function controls(cv, r, { changed, tap, reset, following }) {
  const pts = new Map(),
    at = e => {
      const b = cv.getBoundingClientRect();
      return [e.clientX - b.left, e.clientY - b.top];
    };
  let moved = 0,
    mode = 'slide',
    last = null,
    way = [0, 0];
  const turn = (dx, dy) => {
    r.turn(-dx * 0.5);
    r.tilt(dy * 0.3);
  };
  // a finger never moves quite straight: only the direction it mostly goes counts, and it may change on the way
  const slide = (dx, dy) => {
    way = [way[0] * 0.8 + Math.abs(dx), way[1] * 0.8 + Math.abs(dy)];
    const across = way[0] > way[1] * 0.6 && dx,
      up = way[1] > way[0] * 0.6 && dy;
    if (across) r.turn(-dx * 0.5);
    if (up) r.lift(dy);
    changed(!!up, !!across);
  };
  const pair = () => {
    const [a, b] = [...pts.values()];
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) };
  };
  cv.addEventListener('pointerdown', e => {
    pts.set(e.pointerId, at(e));
    cv.setPointerCapture(e.pointerId);
    cv.focus({ preventScroll: true });
    moved = pts.size > 1 || e.button ? 99 : 0;
    way = [0, 0];
    mode = e.button === 2 ? 'move' : e.button === 1 || e.shiftKey ? 'orbit' : 'slide';
    last = pts.size === 2 ? pair() : null;
    if (e.button === 1) e.preventDefault();
  });
  cv.addEventListener('pointermove', e => {
    const a = pts.get(e.pointerId);
    if (!a) return;
    const p = at(e),
      dx = p[0] - a[0],
      dy = p[1] - a[1];
    pts.set(e.pointerId, p);
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved < 6) return;
    if (pts.size === 2) {
      const n = pair();
      if (last) {
        const y = n.y - last.y,
          pinch = Math.abs(n.d - last.d);
        r.pan(n.x - last.x, 0);
        if (Math.abs(y) > pinch * 0.7) r.tilt(y * 0.3);
        if (n.d > 10 && last.d > 10) r.zoom(last.d / n.d, n.x, n.y);
      }
      last = n;
      changed(true, true);
    } else if (pts.size === 1) {
      if (mode === 'move') {
        r.pan(dx, dy);
        changed(true, false);
      } else if (mode === 'orbit') {
        turn(dx, dy);
        changed(false, true);
      } else slide(dx, dy);
    }
  });
  cv.addEventListener('pointerup', e => {
    if (pts.delete(e.pointerId) && moved < 6) tap(...at(e), false);
    last = null;
    if (!pts.size) r.rest?.();
  });
  cv.addEventListener('pointercancel', e => {
    pts.delete(e.pointerId);
    last = null;
    if (!pts.size) r.rest?.();
  });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('dblclick', e => tap(...at(e), true));
  for (const t of ['touchstart', 'touchmove'])
    cv.addEventListener(
      t,
      e => {
        if (e.touches.length > 1 && e.cancelable) e.preventDefault();
      },
      { passive: false },
    ); // two fingers belong to the figure, not to the page
  cv.addEventListener(
    'wheel',
    e => {
      if (!e.ctrlKey && innerWidth <= 860) return;
      e.preventDefault();
      r.zoom(Math.exp(e.deltaY * (e.deltaMode ? 0.03 : 0.001)), ...(following() ? [] : at(e)));
      changed(false);
    },
    { passive: false },
  );
  cv.addEventListener('keydown', e => {
    const k = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k) {
      if (e.shiftKey) turn(k[0] * 20, k[1] * -20);
      else r.pan(k[0] * 40, k[1] * 40);
      changed(!e.shiftKey, true);
    } else if (e.key === '+' || e.key === '=') {
      r.zoom(0.85);
      changed(false);
    } else if (e.key === '-') {
      r.zoom(1 / 0.85);
      changed(false);
    } else if (e.key === '0') reset();
    else return;
    e.preventDefault();
  });
}
