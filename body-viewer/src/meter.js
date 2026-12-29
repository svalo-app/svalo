// Small read-out of how fast the figure is drawn. const m = meter(element, renderer); m.on(true) measures and writes, m.on(false) stops both; where there is nothing to read, the box shows only what idle says.
// It counts what the renderer reports after each picture and writes text four times a second, so it costs next to nothing. Pictures are drawn only when something changes: a still figure says so and keeps the last number.
export function meter(box, r) {
  const N = 240,
    at = new Float64Array(N),
    work = new Float32Array(N);
  let n = 0,
    timer = 0,
    kept = 0,
    last = { gpu: 0, sharpness: 1 };
  const seen = f => {
    at[n % N] = f.at;
    work[n % N] = f.cpu;
    n++;
    last = f;
  };
  /** Numbers of the last second: pictures a second, mean and longest time between two, time the processor and the graphics card worked. fps is null when idle. */
  const read = (now = performance.now()) => {
    let sum = 0,
      worst = 0,
      k = 0,
      cpu = 0;
    const newest = n ? at[(n - 1) % N] : -1e9;
    if (now - newest > 700) return { fps: null };
    for (let i = n - 1; i > 0 && i > n - N; i--) {
      const gap = at[i % N] - at[(i - 1) % N];
      if (newest - at[i % N] > 1000 || gap > 700) break;
      sum += gap;
      cpu += work[i % N];
      if (gap > worst) worst = gap;
      k++;
    } // a longer gap is a rest, not a slow picture
    return k < 3
      ? { fps: null }
      : { fps: (1000 * k) / sum, frame: sum / k, worst, cpu: cpu / k, gpu: last.gpu || null, sharpness: last.sharpness };
  };
  const write = () => {
    const m = read();
    if (m.fps) kept = m.fps;
    const f = x => (x < 9.95 ? x.toFixed(1) : Math.round(x));
    box.textContent = m.fps
      ? `${Math.round(m.fps)} fps · ${f(m.frame)} ms a frame, worst ${f(m.worst)}\nwork ${f(m.cpu)} ms${m.gpu ? `, graphics ${f(m.gpu)} ms` : ''}${m.sharpness < 0.99 ? `, sharpness ${Math.round(100 * m.sharpness)}%` : ''}`
      : kept
        ? `still, was ${Math.round(kept)} fps`
        : 'still';
  };
  return {
    read,
    on(yes) {
      clearInterval(timer);
      r.onframe = yes ? seen : null;
      n = kept = 0;
      if (yes) {
        write();
        timer = setInterval(write, 250);
      } else box.textContent = '';
    },
  };
}
