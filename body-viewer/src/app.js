// The page around the figure. Replace this file for another front end; everything else stays.
import { readModel } from './model.js';
import { HIDDEN } from './hidden.js';
import { Renderer, STYLES, INKS } from './renderer.js';
import { controls } from './controls.js';
import { label } from './label.js';
import { limit } from './limit.js';
import { meter } from './meter.js';
import { Player } from './player.js';
import { pick } from './exercises.js';
import { Framing, PITCH } from './frame.js';
import { scoreLog, period, PERIODS } from './log.js';
import { SCALES, WAYS, LEVELS, REST, heat, css, stopsOf, hintOf, isTurned } from './colors.js';
const $ = i => document.getElementById(i),
  calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const load =
  window.GYM_ASSETS ||
  (async f => {
    const r = await fetch(f);
    if (!r.ok) throw new Error(f);
    return f.endsWith('.json') ? r.json() : r.arrayBuffer();
  }); // the single-file build brings its own loader
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const O = {
  scale: 'heat',
  way: 'red',
  steps: false,
  legend: true,
  chart: true,
  body: 'male',
  look: 'muscle',
  gear: true,
  style: '5',
  ink: 'double',
  under: 'window',
  four: false,
  counter: true,
};
try {
  Object.assign(O, JSON.parse(localStorage.getItem('svalo-viewer') || '{}'));
} catch {
  /* storage may be blocked */
}
if (O.scale === 'ember') O.way = 'bright';
if (!SCALES[O.scale]) O.scale = 'heat'; // Ember became the bright way of Heat
if (!['muscle', 'xray', 'wire'].includes(O.look)) O.look = 'muscle'; // a look saved by an older version
const keep = () => {
  try {
    localStorage.setItem('svalo-viewer', JSON.stringify(O));
  } catch {
    /* fine without */
  }
};
const S = {
  mode: 'rep',
  ex: 'back-squat',
  variant: 'full',
  period: 'week',
  pos: calm ? 50 : 0,
  play: !calm,
  sel: null,
  cell: null,
  tapped: '',
  side: null,
  focus: null,
  spin: false,
};
const seg = (id, items, on, act) => {
  const box = $(id),
    set = k => [...box.children].forEach(b => b.setAttribute('aria-pressed', b.dataset.k === String(k)));
  box.replaceChildren(
    ...items.map(([k, t]) => {
      const b = el('button', { type: 'button', textContent: t });
      b.dataset.k = k;
      b.onclick = () => {
        set(k);
        act(k);
      };
      return b;
    }),
  );
  set(on);
  return set;
};
const PLAY =
    '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.5v15l12.5-7.5z" fill="currentColor"/></svg>',
  PAUSE =
    '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 3h4.2v14H4zM11.8 3H16v14h-4.2z" fill="currentColor"/></svg>';

async function start() {
  const [D, timing, frames, muscles, uses, stand, log, first, fibres] = await Promise.all([
    load('data/exercises.json'),
    load('data/timing.json'),
    load('data/frames.json'),
    load('data/muscles.json'),
    load('data/muscle-uses.json').catch(() => ({ groups: {} })),
    load('data/stand.json'),
    load('data/sample-log.json'),
    load(`assets/body-${O.body}.bin`),
    load(`assets/fibres-${O.body}.bin`),
  ]);
  D.timing = timing;
  D.frames = frames;
  const bodies = { [O.body]: readModel(first, fibres) },
    r = new Renderer($('cv'), bodies[O.body]),
    p = new Player(r, bodies[O.body], muscles),
    NAME = g => muscles.groups[g].name;
  $('wait').remove();
  const scored = scoreLog(log, D),
    num = v => String(Math.round(v * 10) / 10);
  const rate = limit(r);
  let queued = false,
    framing = null,
    ex,
    effort,
    count,
    unit,
    full; // effort: colour 0 to 1 per muscle, count: hard sets behind it
  const tag = label($('tagBox'), () => choose(null)),
    tie = () => {
      // the name tag follows the muscle
      if (!S.sel || r.tiles) {
        tag.place(null);
        return;
      }
      const a = (r.yaw * Math.PI) / 180,
        of = s => p.locate(S.sel, s, S.cell),
        to = m => m.normal[0] * Math.sin(a) + m.normal[2] * Math.cos(a),
        m = S.side || S.cell != null ? of(S.side || 'r') : [of('r'), of('l')].sort((x, y) => to(y) - to(x))[0];
      tag.place(r.project(m.center), m.size / r.view().k, { top: 64, bottom: r.pad[1] + 4, right: $('cams').offsetWidth + 24 });
    };
  const draw = () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(function next(now) {
          if (!rate.draw(now)) return requestAnimationFrame(next);
          queued = false;
          const on = framing?.update(S.shown);
          r.draw();
          tie();
          if (on) draw();
        });
      }
    },
    loose = () => {
      if (framing) framing.free = true;
    };

  const paint = () => {
    const turned = isTurned(O.way, true); /* this page is always dark */
    p.paint(effort, {
      scale: O.scale,
      turned,
      steps: O.steps,
      selected: S.sel,
      cell: S.cell,
      side: S.mode === 'rep' ? ex.side : undefined,
      other: ex.loadOther,
    });
    const idle = () => S.mode === 'rep' && ex.side === 'r' && S.side === 'l',
      at = () => (S.sel ? (idle() ? ex.loadOther || {} : effort)[S.sel] || 0 : 0); // effort of the side that was tapped
    const rows = Object.entries(effort).sort((a, b) => b[1] - a[1]),
      show = g => (S.mode === 'rep' ? Math.round(effort[g] * 100) + '%' : num(count[g]));
    $('chart').hidden = !O.chart;
    $('chartTitle').textContent = S.mode === 'rep' ? 'Effort by muscle, estimated' : `Work by muscle, ${unit}`;
    $('bars').replaceChildren(
      ...rows.map(([g, v]) => {
        const i = el('i');
        i.style.cssText = `width:${100 * v}%;background:${css(heat(O.scale, v, O.steps, turned))}`;
        const b = el(
          'button',
          { type: 'button', onclick: () => choose(S.sel === g ? null : g) },
          el('span', { textContent: NAME(g) }),
          el('span', {}, i),
          el('b', { textContent: show(g) }),
        );
        b.setAttribute('aria-pressed', S.sel === g);
        return b;
      }),
    );
    // legend: the same colours as on the figure, the resting grey apart from them
    $('legend').hidden = !O.legend;
    const bar = el('div', { className: 'bar' }),
      blocks = O.steps ? 5 : 1;
    for (let k = 0; k < blocks; k++) {
      const i = el('i');
      i.style.background = O.steps
        ? css(heat(O.scale, k / 5 + 0.1, true, turned))
        : `linear-gradient(90deg,${stopsOf(O.scale, turned).join(',')})`;
      if (O.steps) i.title = LEVELS[k];
      bar.append(i);
    }
    if (S.sel && at()) {
      const m = el('div', { className: 'mark' });
      m.style.left = `${100 * at()}%`;
      bar.append(m);
    }
    const rest = el('i');
    rest.style.background = REST;
    const mid = S.mode === 'rep' ? ['Little', 'Half', 'Most'] : ['0', num(full / 4), `${full}+`];
    $('legend').replaceChildren(
      el(
        'div',
        { className: 't' },
        el('span', { textContent: S.mode === 'rep' ? 'Muscle effort' : unit[0].toUpperCase() + unit.slice(1) }),
      ),
      el('div', { className: 'row' }, rest, bar),
      el(
        'div',
        { className: 'row' },
        el('span', { textContent: 'Rest', style: 'margin-top:3px' }),
        el('div', { className: 'ends' }, ...mid.map(t => el('span', { textContent: t }))),
      ),
    );
    const v = at(),
      said = v
        ? S.mode === 'rep'
          ? Math.round(v * 100) + '% of full effort'
          : `${show(S.sel)} ${unit}`
        : idle()
          ? 'not trained on this side'
          : 'not trained here',
      cap = t => t[0].toUpperCase() + t.slice(1),
      use = uses.groups[S.sel]?.en || '';
    const small = S.cell == null ? null : p.map.helper(S.cell);
    if (S.sel)
      tag.set(
        S.tapped || NAME(S.sel),
        small ? small.line : S.tapped && S.tapped !== NAME(S.sel) ? `${NAME(S.sel)}, ${said}` : cap(said),
        small ? '' : use,
      );
    $('tapName').textContent = S.sel && O.four ? S.tapped || NAME(S.sel) : '';
    $('tapText').textContent = S.sel
      ? O.four || innerWidth <= 600
        ? use
        : 'Tap it again to clear'
      : 'Tap a muscle, drag to turn';
    $('near').hidden = !S.sel;
    size();
    draw();
  };
  const choose = (g, tapped = '', side = null, cell = null) => {
    S.sel = g;
    S.cell = g ? cell : null;
    tag.turned();
    S.tapped = tapped;
    S.side = side;
    if (!g) S.focus = null;
    paint();
  };
  const spin = on => {
    S.spin = on;
    const b = $('spin');
    b.setAttribute('aria-pressed', on);
    b.textContent = on ? 'Stop' : 'Turn';
    b.title = on ? 'Stop turning' : 'Turn slowly';
  };
  const hold = () => {
    if (S.focus) {
      const m = p.locate(...S.focus).center;
      S.off = r.center.map((x, a) => x - m[a]);
    }
  }; // the view goes on following the muscle, from where it was turned to
  const reset = () => {
    S.focus = null;
    S.shown = 0;
    if (framing) framing.start(true);
    else aim(ex.view);
    spin(S.mode === 'map' && !calm);
    draw();
  }; // back to the first view, and in the body map also back to turning
  // Moves the camera to the selected muscle and keeps it in view during the rep. A tapped muscle keeps the viewing direction.
  const focus = keepSide => {
    loose();
    const a = (r.yaw * Math.PI) / 180,
      facing = s => {
        const n = p.locate(S.sel, s, S.cell).normal;
        return n[0] * Math.sin(a) + n[2] * Math.cos(a);
      },
      side = S.side || (S.mode === 'rep' && ex.side) || (facing('l') > facing('r') ? 'l' : 'r'),
      m = p.locate(S.sel, side, S.cell);
    if (!keepSide && Math.hypot(m.normal[0], m.normal[2]) > 0.15) r.yaw = (Math.atan2(m.normal[0], m.normal[2]) * 180) / Math.PI;
    r.pitch = 5;
    r.span = Math.max(0.25, Math.min(1.2, m.size * 1.35));
    r.center = m.center;
    S.focus = [S.sel, side, S.cell];
    S.off = [0, 0, 0];
    spin(false);
    draw();
  };
  const DEG = v => `${Math.round(v)}°`,
    NUM = {
      knee: i => [DEG(i.kneeBend), 'knee bend'],
      hip: i => [DEG(i.hipBend), 'hip bend'],
      trunk: i => [DEG(Math.abs(i.pitch)), i.pitch < 0 ? 'lean back' : 'trunk lean'],
      elbow: i => [DEG(i.elbowBend), 'elbow bend'],
      shoulder: i => [DEG(i.shoulderLift), 'arm lifted'],
      spine: i => [DEG(i.spine), 'spine curl'],
      heel: i => [`${Math.round(i.heelUp * 100)} cm`, 'heel height'],
      blade: i => [`${Math.round(i.shrug * 100)} cm`, 'shoulders lifted'],
      line: i => [DEG(i.line), 'bend at the hips'],
      thigh: i => [DEG(i.thigh), 'legs lifted'],
      ankle: i => [DEG(i.plantar), 'foot pointed'],
      turn: i => [DEG(Math.abs(i.turn)), 'ribs turned'],
      kneeHeight: i => [`${Math.max(0, Math.round(i.kneeUp * 100))} cm`, 'knees off the floor'],
      wrist: i => [DEG(Math.abs(i.wristBend)), 'wrist bend'],
      neck: i => [DEG(Math.abs(i.neck)), i.neck < 0 ? 'head back' : 'head forward'],
    };
  const setPos = pos => {
    if (S.play) S.shown = (S.shown || 0) + ((pos - S.pos + 100) % 100) / 100;
    S.pos = pos;
    const { info, phase: ph } =
        S.mode === 'rep' ? p.play(ex, (S.rep || 0) + Math.min(pos / 100, 0.99999)) : { ...p.show(ex, 0), phase: 0 },
      at = S.focus && p.locate(...S.focus).center;
    if (at) r.center = at.map((x, a) => x + S.off[a]);
    if (S.mode === 'rep') {
      if ($('phase').textContent !== ex.phases[ph]) $('phase').textContent = ex.phases[ph];
      $('rep').value = pos;
      ex.show.forEach((k, i) => {
        const [a, b] = NUM[k](info),
          n = nums[i];
        if (n.a !== a) n.big.textContent = n.a = a;
        if (n.b !== b) n.small.textContent = n.b = b;
      });
      [...$('cues').children].forEach((l, i) => l.classList.toggle('on', i === ph));
    }
    draw();
  };
  const size = () => {
    r.pad = [16, document.querySelector('.foot').offsetHeight + 6];
    $('tiles').style.bottom = r.pad[1] + 'px';
  };
  const aim = v => {
    r.yaw = v.yaw;
    r.pitch = PITCH;
    r.center = [0, v.y, v.z || 0];
    r.span = v.span;
  };
  let nums = [];
  const enter = keepView => {
    const rep = S.mode === 'rep';
    for (const [i, on] of [
      ['exBox', rep],
      ['perBox', !rep],
      ['nums', rep],
      ['cueBox', rep],
      ['scrub', rep],
    ])
      $(i).hidden = !on;
    if (rep) {
      ex = pick(D, S.ex, S.variant);
      effort = ex.load;
      unit = '';
      const E = D.exercises.find(e => e.id === S.ex),
        kinds = [
          ...(E.variants
            ? Object.entries(E.variants)
                .filter(([, v]) => !v.retired)
                .map(([k, v]) => [k, v.name])
            : [['', 'Whole repetition']]),
          ...(E.negatives ? [['negatives', 'Negatives']] : []),
        ];
      $('varBox').hidden = kinds.length < 2;
      $('title').textContent = ex.name;
      $('varTitle').textContent = E.variantTitle || 'Version';
      $('sub').textContent = [ex.position[0].toUpperCase() + ex.position.slice(1), ex.equipment[0], ex.attachment]
        .filter(Boolean)
        .join(', ');
      if (kinds.length > 1)
        seg('var', kinds, S.variant || '', k => {
          S.variant = k;
          enter(true);
        });
      nums = ex.show.map(() => ({ big: el('b'), small: el('span', { className: 'dim' }) }));
      $('nums').replaceChildren(...nums.map(n => el('div', {}, n.big, n.small)));
      $('cues').replaceChildren(...ex.cues.map(c => el('li', { textContent: c })));
      $('note').textContent = `Muscle values are estimates of main and helping muscles, not measurements. ${ex.note || ''}`;
      r.wide = Math.min(1.05, ex.view.span * 0.44);
    } else {
      const P = PERIODS[S.period],
        o = Object.entries(period(scored, P.weeks));
      ex = stand;
      effort = Object.fromEntries(o.map(([m, v]) => [m, v.colour]));
      count = Object.fromEntries(o.map(([m, v]) => [m, v.sets]));
      full = P.full;
      unit = P.unit;
      $('varBox').hidden = true;
      $('title').textContent = 'Body map';
      $('sub').textContent = P.text || `${scored.at(-1).name}, latest workout`;
      $('note').textContent =
        'Sample training log. A set counts from 0 to 1 by how close to failure it was, and half of that for helping muscles. The first sets change the color most.';
      r.wide = 0.72;
    }
    if (S.sel && !effort[S.sel]) {
      S.sel = null;
      S.cell = null;
    }
    if (!S.sel) S.focus = null;
    if (!keepView) {
      S.focus = null;
      aim(ex.view);
    }
    S.shown = 0;
    if (rep) {
      const at = framing?.free && keepView;
      framing = at ? framing : new Framing(r, ex, O.body, { still: calm });
    } else framing = null;
    $('credit').textContent = r.model.attribution;
    paint();
    setPos(rep ? S.pos : 0);
  };
  const setPlay = on => {
    S.play = on;
    $('play').innerHTML = on ? PAUSE : PLAY;
    $('play').setAttribute('aria-label', on ? 'Pause' : 'Play');
  };

  seg(
    'mode',
    [
      ['rep', 'Exercise'],
      ['map', 'Body map'],
    ],
    S.mode,
    k => {
      S.mode = k;
      enter();
      spin(k === 'map' && !calm);
    },
  );
  const places = [...new Set(D.exercises.map(e => e.position))];
  $('ex').replaceChildren(
    ...places.map(pos => {
      const g = el('optgroup', { label: pos[0].toUpperCase() + pos.slice(1) });
      g.append(
        ...D.exercises
          .filter(e => e.position === pos)
          .sort((a, b) => a.name.localeCompare(b.name))
          .map(e => el('option', { value: e.id, textContent: e.name })),
      );
      return g;
    }),
  );
  $('ex').value = S.ex;
  $('ex').onchange = () => {
    S.ex = $('ex').value;
    S.variant = D.exercises.find(e => e.id === S.ex).variant;
    S.pos = S.play ? 0 : S.pos;
    enter();
  };
  seg(
    'per',
    Object.entries(PERIODS).map(([k, v]) => [k, v.name]),
    S.period,
    k => {
      S.period = k;
      enter(true);
    },
  );
  seg(
    'look',
    [
      ['muscle', 'Muscles'],
      ['xray', 'Skeleton'],
      ['wire', 'Wireframe'],
    ],
    O.look,
    k => {
      O.look = r.look = k;
      keep();
      styles();
      draw();
    },
  );
  r.look = O.look;
  const four = STYLES.map(([k]) => k),
    styles = () => {
      // muscle styles, one at a time or four side by side
      const wire = O.look === 'wire';
      $('styleBox').hidden = wire;
      $('underBox').hidden = O.look !== 'muscle';
      $('inkBox').hidden = !(O.four || String(O.style) === '6');
      r.tiles = O.four && !wire ? four.map(Number) : null;
      document.querySelector('.stage').classList.toggle('four', !!r.tiles);
      $('tiles').hidden = !r.tiles;
      $('fourBtn').setAttribute('aria-pressed', !!r.tiles);
    };
  if (!STYLES.some(([k]) => k === String(O.style))) O.style = '5';
  $('tiles').replaceChildren(...four.map(k => el('span', { textContent: STYLES.find(s => s[0] === k)[1] })));
  seg('style', STYLES, O.style, k => {
    O.style = k;
    O.four = false;
    r.style = +k;
    keep();
    styles();
    draw();
  });
  seg('ink', INKS, O.ink, k => {
    O.ink = r.ink = k;
    keep();
    draw();
  });
  r.ink = O.ink;
  seg('under', HIDDEN, O.under, k => {
    O.under = r.deep = k;
    keep();
    paint();
    draw();
  });
  r.deep = O.under;
  const fps = meter($('fpsText'), r),
    showFps = on => {
      O.counter = on;
      $('fps').setAttribute('aria-pressed', on);
      $('fps').setAttribute('aria-label', on ? 'Hide pictures per second' : 'Show pictures per second');
      fps.on(on);
    };
  showFps(O.counter);
  $('fps').onclick = () => {
    showFps(!O.counter);
    keep();
    draw();
  }; // always in sight; a tap folds it up
  $('fourBtn').onclick = () => {
    O.four = !O.four;
    keep();
    styles();
    draw();
  };
  styles();
  $('cams').replaceChildren(
    ...[
      ['Front', 0],
      ['Side', 90],
      ['Back', 180],
    ].map(([t, y]) =>
      el('button', {
        type: 'button',
        textContent: t,
        onclick: () => {
          r.turn(y - r.yaw);
          r.pitch = PITCH;
          spin(false);
          hold();
          draw();
        },
      }),
    ),
    el(
      'div',
      { className: 'pair' },
      ...[
        ['+', 'Zoom in', 0.75],
        ['\u2212', 'Zoom out', 1 / 0.75],
      ].map(([t, n, f]) => {
        const b = el('button', {
          type: 'button',
          textContent: t,
          onclick: () => {
            loose();
            r.zoom(f);
            draw();
          },
        });
        b.setAttribute('aria-label', n);
        return b;
      }),
    ),
    el('button', { type: 'button', textContent: 'Reset', onclick: reset }),
    el('button', {
      type: 'button',
      id: 'spin',
      onclick: () => {
        spin(!S.spin);
        draw();
      },
    }),
  );
  spin(false);
  $('near').onclick = () => focus(!!S.tapped);
  const palette = () => {
    const t = isTurned(O.way, true);
    $('scales').replaceChildren(
      ...Object.entries(SCALES).map(([k, s]) => {
        const i = el('i');
        i.style.background = `linear-gradient(90deg,${stopsOf(k, t).join(',')})`;
        const b = el(
          'button',
          { type: 'button' },
          i,
          el('span', { textContent: s.name }),
          el('span', { className: 'dim', textContent: hintOf(k, t) }),
        );
        b.dataset.k = k;
        b.setAttribute('aria-pressed', k === O.scale);
        b.onclick = () => {
          O.scale = k;
          keep();
          ways();
          [...$('scales').children].forEach(x => x.setAttribute('aria-pressed', x === b));
          paint();
        };
        return b;
      }),
    );
  };
  palette();
  const ways = () => {
    $('wayBox').hidden = !SCALES[O.scale].turned;
  };
  ways();
  seg('way', WAYS.slice(0, 2), O.way === 'theme' ? 'bright' : O.way, k => {
    O.way = k;
    keep();
    palette();
    paint();
  });
  seg(
    'steps',
    [
      ['0', 'Smooth'],
      ['1', 'Five steps'],
    ],
    O.steps ? '1' : '0',
    k => {
      O.steps = k === '1';
      keep();
      paint();
    },
  );
  for (const [i, k] of [
    ['oLegend', 'legend'],
    ['oChart', 'chart'],
  ]) {
    $(i).checked = O[k];
    $(i).onchange = e => {
      O[k] = e.target.checked;
      keep();
      paint();
    };
  }
  const drawn = () => {
    r.gear = O.gear ? 'outline' : 'solid';
    r.style = +O.style;
  };
  drawn();
  for (const [i, k] of [['oGear', 'gear']]) {
    $(i).checked = O[k];
    $(i).onchange = e => {
      O[k] = e.target.checked;
      keep();
      drawn();
      draw();
    };
  }
  seg(
    'body',
    [
      ['male', 'Male'],
      ['female', 'Female'],
    ],
    O.body,
    async k => {
      O.body = k;
      keep();
      const m = (bodies[k] ||= readModel(...(await Promise.all([load(`assets/body-${k}.bin`), load(`assets/fibres-${k}.bin`)]))));
      if (O.body !== k) return;
      p.setBody(m);
      S.cell = null;
      S.tapped = '';
      enter(true);
    },
  );
  const report = () => {
    const f = fps.read().fps;
    return `${r.report()} | ${f ? Math.round(f) + ' fps' : $('fpsText').textContent.split('\n')[0]} | ${navigator.userAgent}`;
  };
  $('openOpt').onclick = () => {
    $('gfx').textContent = report();
    $('opt').showModal();
  };
  $('copyGfx').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('gfx').textContent);
    } catch {
      getSelection().selectAllChildren($('gfx'));
      document.execCommand('copy');
    }
    $('copyGfx').textContent = 'Copied';
    setTimeout(() => ($('copyGfx').textContent = 'Copy report'), 1500);
  };
  $('closeOpt').onclick = () => $('opt').close();
  $('opt').onclick = e => {
    if (e.target === $('opt')) $('opt').close();
  };
  $('rep').oninput = e => {
    setPlay(false);
    S.rep = 0;
    setPos(+e.target.value);
  };
  $('play').onclick = () => setPlay(!S.play);

  controls($('cv'), r, {
    changed: (moved, turned) => {
      if (moved || !turned) loose();
      if (moved || turned) spin(false);
      if (moved) S.focus = null;
      hold();
      draw();
    },
    reset,
    following: () => !!S.focus,
    tap: (x, y, twice) => {
      const c = r.pick(x, y),
        g = c < 0 ? null : p.map.groupOf(c),
        s = r.model.structures.find(s => s.cell === c),
        side = s?.id.match(/_([rl])$/)?.[1];
      if (twice) {
        if (g) {
          choose(g, s ? s.name : '', side, c);
          focus(true);
        }
      } else if (S.cell != null && c >= 0 && p.map.together(S.cell).has(c)) {
        const o = S.swapped ? -1 : p.otherAt(x, y, c), // a second tap goes to the muscle over or under it, a third one clears
          t = r.model.structures.find(s => s.cell === o);
        choose(o < 0 ? null : p.map.groupOf(o), t?.name || '', t?.id.match(/_([rl])$/)?.[1], o < 0 ? null : o);
        S.swapped = o >= 0;
      } else {
        choose(g, g && s ? s.name : '', side, g ? c : null);
        S.swapped = false;
      }
    },
  });
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && S.sel && !$('opt').open) choose(null);
  });
  new ResizeObserver(() => {
    size();
    draw();
  }).observe(cv);
  setPlay(S.play);
  enter();
  let last = 0;
  const tick = now => {
    if (!rate.play(now)) return requestAnimationFrame(tick);
    const dt = Math.min(60, now - last);
    last = now;
    if (S.mode === 'rep' && S.play && !document.hidden) {
      const to = S.pos + dt / 10 / p.length(ex);
      if (to >= 100) S.rep = (S.rep || 0) + 1;
      setPos(to % 100);
    }
    if (S.spin && !document.hidden) {
      r.turn(dt * 0.015);
      draw();
    }
    requestAnimationFrame(tick);
  };
  if (!window.STILL) requestAnimationFrame(tick);
  r.onfiner = draw;
  window.viewer = {
    get framing() {
      return framing;
    },
    r,
    p,
    fps,
    spin,
    reset,
    S,
    O,
    enter,
    setPos,
    setPlay,
    choose,
    paint,
    draw,
  };
}
start().catch(e => {
  console.error(e);
  const w = $('wait') || document.querySelector('.stage').appendChild(el('div', { className: 'wait' }));
  w.textContent =
    location.protocol === 'file:' && !window.GYM_ASSETS
      ? 'Open body-viewer.html instead, or serve this folder over http.'
      : 'This browser could not start the 3D view.';
});
