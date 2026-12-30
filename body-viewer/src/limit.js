// How many pictures a second. A screen asks for one at every refresh, up to 240 times a second, and each costs the same work: 5 ms at 165 Hz keep a graphics card busy 83% of the time, although nobody sees more than about 60 to 120.
// So refreshes are left out, always the same number between two pictures, or the movement would stutter: never more than `most` pictures a second, and one step fewer while the card works more than `load` of the time, but not under `least`.
//   const l = limit(renderer);  in a loop that plays:   if (l.play(time)) { move; ask for a picture }     where the picture is drawn:   if (l.draw(time)) renderer.draw(); else ask again at the next refresh
// time: what requestAnimationFrame hands over. A screen of 60 or 90 Hz is never slowed down.
const GAPS = 9, // the refresh is the middle of this many gaps; the shortest one found counts, because a busy card stretches them
  REST = 10; // before the first movement so many refreshes pass without a picture, to see how fast the screen really is
export function limit(r, { most = 120, least = 50, load = 0.5 } = {}) {
  let refresh = 0,
    seen = -1e9,
    drawn = -1e9,
    step = 0,
    pause = 0,
    low = 0,
    lately = 0,
    wait = REST,
    every = 1,
    since = -1e9,
    last = 0;
  const gaps = [],
    work = [],
    middle = l => [...l].sort((a, b) => a - b)[l.length >> 1];
  const look = now => {
    const gap = now - seen;
    if (gap <= 0) return;
    seen = now;
    step = Math.min(gap, 50);
    if (gap > 50) gaps.length = 0;
    else if (gaps.push(gap) === GAPS) {
      const m = middle(gaps);
      gaps.length = 0;
      if (!refresh || m < refresh) refresh = Math.max(2, m);
      // the window can move to a slower screen: believed when for three seconds nothing was faster and the card has time to spare
      if (!low || m < low) low = m;
      if (now - lately > 3000) {
        if (low > refresh * 1.2 && work.length && middle(work) < pause * 0.7) refresh = low;
        low = 0;
        lately = now;
      }
    }
    if (r.gpu && r.gpu !== last) {
      last = r.gpu;
      if (work.push(last) > GAPS) work.shift();
    }
    if (!refresh) return;
    const fewest = Math.max(1, Math.ceil(1000 / refresh / (most * 1.08))), // clocks of browsers are rounded: 120 Hz may look like 125
      mostLeft = Math.max(fewest, Math.floor(1000 / refresh / least));
    every = Math.min(mostLeft, Math.max(fewest, every));
    if (work.length < GAPS || now - since < 1000) return;
    const busy = middle(work) / refresh;
    if (busy / every > load && every < mostLeft) every++;
    else if (every > fewest && busy / (every - 1) < load * 0.8) every--;
    else return;
    since = now;
  };
  const due = (now, ahead) => now + ahead - drawn > (every - 0.5) * refresh;
  return {
    /** Is it worth moving the figure on now? The picture follows at the next refresh. */
    play(now) {
      look(now);
      if (wait > 0) {
        wait--;
        return false;
      }
      return due(now, step); // the picture comes one refresh later
    },
    /** May a picture be drawn now? If so it counts as drawn. */
    draw(now) {
      look(now);
      if (!due(now, 0)) return false;
      pause = now - drawn;
      drawn = now;
      return true;
    },
    /** Refreshes a second of the screen, and every how many of them a picture is drawn. */
    get now() {
      return { screen: refresh ? 1000 / refresh : 0, every };
    },
  };
}
