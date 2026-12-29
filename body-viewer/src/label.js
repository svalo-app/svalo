// Name tag beside the selected muscle, tied to it with a line, with a button that clears the selection.
// box: an element that covers the canvas. onClear is called by the button. place([x, y] | null, size) moves or hides it.
export function label(box, onClear) {
  const NS = 'http://www.w3.org/2000/svg',
    svg = document.createElementNS(NS, 'svg'),
    line = document.createElementNS(NS, 'line'),
    dot = document.createElementNS(NS, 'circle'),
    tag = document.createElement('div'),
    name = document.createElement('b'),
    text = document.createElement('span'),
    note = document.createElement('small'),
    x = document.createElement('button');
  svg.setAttribute('class', 'tagline');
  dot.setAttribute('r', 4);
  svg.append(line, dot);
  tag.className = 'tag';
  x.type = 'button';
  x.textContent = '\u00d7';
  x.setAttribute('aria-label', 'Clear selection');
  x.title = 'Clear selection';
  x.onclick = onClear;
  const words = document.createElement('div');
  words.append(name, text, note);
  tag.append(words, x);
  box.append(svg, tag);
  let side = -1,
    w = 0,
    h = 0,
    W = 0;
  note.hidden = true;
  return {
    /** more: one short line on what the muscle is for, optional. */
    set(title, detail, more = '') {
      name.textContent = title;
      text.textContent = detail;
      note.textContent = more;
      note.hidden = !more;
      w = 0;
    },
    /** at: the muscle on the canvas; size: how big it is there; top, bottom, right: room to leave free for controls. */
    place(at, size = 0, { top = 60, bottom = 60, right = 16 } = {}) {
      svg.style.display = tag.style.display = at ? '' : 'none';
      if (!at) {
        side = -1;
        return;
      }
      const H = box.clientHeight;
      if (!w || W !== box.clientWidth) {
        W = box.clientWidth;
        w = tag.offsetWidth;
        h = tag.offsetHeight;
      }
      const far = Math.min(size / 2, W / 4) + 26,
        [x, y] = at,
        lim = (v, a, b) => Math.max(a, Math.min(Math.max(a, b), v)),
        wide = v => lim(v, 10, W - w - right),
        high = v => lim(v, top, H - bottom - h);
      const spots = [
          [x - far - w, high(y - h / 2 - 34)],
          [x + far, high(y - h / 2 - 34)],
          [wide(x - w / 2), y - far - h],
          [wide(x - w / 2), y + far],
        ],
        fits = ([a, b]) => a >= 10 && a + w <= W - right && b >= top && b + h <= H - bottom; // left, right, above, below
      if (side < 0) side = [...(x < W / 2 ? [0, 1] : [1, 0]), 2, 3].find(i => fits(spots[i])) ?? 2; // then it stays on that side, so it does not jump during a rep
      const left = wide(spots[side][0]),
        up = high(spots[side][1]),
        end = [lim(x, left, left + w), lim(y, up, up + h)];
      tag.style.transform = `translate(${Math.round(left)}px,${Math.round(up)}px)`;
      for (const [k, v] of [
        ['x1', x],
        ['y1', y],
        ['x2', end[0]],
        ['y2', end[1]],
      ])
        line.setAttribute(k, v);
      dot.setAttribute('cx', x);
      dot.setAttribute('cy', y);
    },
    turned() {
      side = -1;
    },
  };
}
