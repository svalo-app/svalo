// The workshop page: start from one of our movements, change numbers, watch, check, send or save.

import { controls } from '../../../body-viewer/src/controls.js';
import { limit } from '../../../body-viewer/src/limit.js';
import { readModel } from '../../../body-viewer/src/model.js';
import { Player } from '../../../body-viewer/src/player.js';
import { Renderer } from '../../../body-viewer/src/renderer.js';
import { Skeleton } from '../../../body-viewer/src/solver.js';
import { plan } from '../../../body-viewer/src/timing.js';
import { forAI, THEIRS } from './ai.js';
import { BODY, GEAR, LIMITS, read, rulesOf, start as startFrom } from './file.js';
import { decimal, langNow, T } from './lang.js';
import { bentBar, bentThumbs, posed } from './trial.js';
import { GEAR_NAME, PACE_NAME, say, tip } from './words.js';

const $ = i => document.getElementById(i),
  el = (tag, o = {}, ...kids) => {
    const said = { ...o };
    for (const k of ['textContent', 'label', 'placeholder']) if (typeof said[k] === 'string') said[k] = T(said[k]);
    const e = Object.assign(document.createElement(tag), said);
    e.append(...kids.map(k => (typeof k === 'string' ? T(k) : k)));
    return e;
  },
  own = (tag, text) => {
    const e = document.createElement(tag);
    e.textContent = text;
    return e;
  },
  copyOf = o => structuredClone(o),
  KEEP = 'svalo-workshop-1',
  IN = 'svalo-workshop-in',
  OUT = 'svalo-workshop-out';
/** Inside a sentence. Names of people keep their capital. */
const lower = s => (/^(Smith|Scott)/.test(s) ? s : s[0].toLocaleLowerCase() + s.slice(1));
const upper = s => s[0].toLocaleUpperCase() + s.slice(1);
const SHOW = {
  deg: [1, '°', 5],
  m: [100, 'cm', 1],
  out: [-100, 'cm', 1],
  dir: [1, '', 0.1],
  share: [1, '', 0.1],
  part: [1, '', 0.02],
  s: [1, 's', 0.1],
}; // factor, unit, step of the buttons
const FINE = new Set([
    'curl',
    'neck',
    'shinMax',
    'stand',
    'lean',
    'load',
    'kneesOut',
    'tilt',
    'toes',
    'toesFlat',
    'straight',
    'foot',
    'turn',
    'width',
    'rail',
    'round',
    'wrist',
    'shin',
    'elevation',
    'protraction',
  ]),
  DEEP = new Set(['knees', 'elbow', 'fold', 'thumb', 'flat', 'palm', 'fingers', 'bar', 'along', 'kneel', 'hips', 'back', 'rack']);
// Directions are picked by name; the numbers behind them stay in the file. x is minus for outwards.
const WAYS = [
    ['Out to the side', -1, 0, 0],
    ['Out and down', -1, -1, 0],
    ['Out and back', -1, 0, -1],
    ['Out and up', -1, 1, 0],
    ['Inwards', 1, 0, 0],
    ['Down', 0, -1, 0],
    ['Down and back', 0, -1, -1],
    ['Down and forward', 0, -1, 1],
    ['Backwards', 0, 0, -1],
    ['Forwards', 0, 0, 1],
    ['Up', 0, 1, 0],
    ['Up and forward', 0, 1, 1],
  ],
  DIRS = {
    elbow: 'Elbows point',
    fold: 'Forearms fold',
    thumb: 'Thumb side points',
    flat: 'Fingers point',
    palm: 'Back of the hand points',
    fingers: 'Bar hangs in bent fingers, hand points',
    knees: 'Knees point',
  };
const PIECES = {
  mat: { kind: 'mat', depth: 1.9 },
  box: { kind: 'box', y: 0.45, z: -0.5, depth: 0.5, width: 0.6 },
  step: { kind: 'step', y: 0.1, z: 0.1, depth: 0.4, width: 0.6 },
  bench: { kind: 'bench', y: 0.45, z: -0.6 },
  wall: { kind: 'wall', z: -0.3 },
};
const EXTRA = {
  trunk: ['spine', 'curl', 'neck', 'turn', 'side'],
  legs: ['toeOut', 'heel'],
  arms: ['wrist', 'elevation', 'protraction'],
};
const TABS = [
  ['arms', 'Arms'],
  ['legs', 'Legs'],
  ['trunk', 'Body'],
  ['props', 'Gear'],
  ['pace', 'Pace'],
];

export async function boot(assets) {
  const { D, timing, tempo, muscles, contact, bodies: raw, worker, names = {}, from = null } = assets,
    title = like => {
      const [id, v] = like.split(':'),
        e = D.exercises.find(q => q.id === id),
        o = e.variants?.[v],
        n = ((from?.names ?? langNow()) === 'cs' && Object.hasOwn(names, id) && names[id]) || (from?.names ? e.name : T(e.name));
      return n + (o ? `, ${lower(T(o.name))}` : '');
    },
    calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const ctx = rulesOf(D, tempo);
  const starts = [];
  for (const e of D.exercises)
    for (const [v, o] of e.variants ? Object.entries(e.variants) : [[undefined, null]])
      if (!o?.retired && ctx.known.has(v ? `${e.id}:${v}` : e.id))
        starts.push({
          like: v ? `${e.id}:${v}` : e.id,
          name: title(v ? `${e.id}:${v}` : e.id),
          english: `${e.name} ${o?.name || ''}`,
          position: e.position,
        });
  const original = like => {
    const f = startFrom(D, tempo, ...like.split(':'));
    return f && langNow() !== 'en'
      ? { ...f, name: title(like), phases: ['Start', 'Way there', 'Turning point', 'Way back'].map(q => T(q)) }
      : f;
  };
  const S = {
    file: null,
    past: [],
    next: [],
    tab: 'arms',
    body: 'male',
    u: 0,
    rep: 0,
    play: !calm,
    slow: false,
    still: null,
    old: false,
    ex: null,
    track: null,
    ok: false,
    checked: null,
    wish: '',
  };

  // ---- figure
  // Triangles that none of our movements can show are left out in the app. A new movement may show them, so here all are drawn.
  const models = {},
    model = n =>
      (models[n] ||= (m => {
        for (const p of m.parts) delete p.seen;
        return m;
      })(readModel(raw[`body-${n}`].slice(0), raw[`fibres-${n}`].slice(0))));
  const r = new Renderer($('cv'), model('male')),
    p = new Player(r, model('male'), muscles);
  const rate = limit(r);
  r.gear = 'outline';
  $('wait').remove();
  $('credit').textContent = r.model.attribution;
  let queued = false;
  const draw = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(function next(now) {
        if (!rate.draw(now)) return requestAnimationFrame(next);
        queued = false;
        r.draw();
      });
    }
  };
  const man = new Skeleton(model('male'));
  /** With an EZ bar the thumbs follow from the arms, trial.js. The same numbers come out whichever body is shown. */
  const follow = (file, was) => {
    if (!bentBar(file) || JSON.stringify([file.body, file.props]) === JSON.stringify([was.body, was.props])) return file;
    try {
      return bentThumbs(man, file, D, tempo);
    } catch {
      return file; // no pose: the page says so itself
    }
  };
  const figure = (file, track) => posed(p.sk, file, D, tempo, track); // a fresh track every time: the player keeps poses by it
  const now = () => (S.old ? S.exOld : S.ex),
    show = () => {
      const ex = now();
      if (!ex) return;
      if (S.still !== null) p.show(ex, S.still);
      else p.play(ex, S.rep + Math.min(S.u, 0.99999));
      const m = plan(ex).marks,
        k = S.still !== null ? [0, 1, 2][S.still * 2] : (i => (i < 0 ? 0 : i % 4))(m.findIndex(x => S.u < x));
      $('phase').textContent = (S.old ? original(S.file.like) : S.file).phases[k];
      draw();
    };
  const paint = () => {
    const ex = now();
    if (ex) p.paint(ex.load, { side: ex.side, other: ex.loadOther });
  };
  const aim = () => {
    const v = S.ex.view;
    r.yaw = v.yaw;
    r.pitch = 8;
    r.center = [0, v.y, v.z || 0];
    r.span = v.span;
    r.wide = Math.min(1.05, v.span * 0.44);
  };
  const size = () => {
    r.pad = [10, document.querySelector('.foot').offsetHeight + 8];
  };
  new ResizeObserver(() => {
    size();
    draw();
  }).observe($('cv'));
  controls($('cv'), r, {
    changed: draw,
    tap: () => {},
    reset: () => {
      aim();
      draw();
    },
    following: () => false,
  });

  // ---- the check and the pace, beside the page
  const line = names => {
    let w,
      busy = null,
      waiting = null,
      timer; // one worker: only the newest question counts, and one that takes too long is given up
    const open = () => {
      w = worker();
      w.onmessage = e => {
        if (e.data.ready) return;
        const { done } = busy;
        busy = null;
        clearTimeout(timer);
        done(e.data);
        next();
      };
      w.postMessage({ init: { name: names, buffer: raw[`body-${names}`], D, tempo, contact } });
    };
    const next = () => {
      if (busy || !waiting) return;
      busy = waiting;
      waiting = null;
      w.postMessage(busy.q);
      timer = setTimeout(() => {
        w.terminate();
        const { done } = busy;
        busy = null;
        done({ error: 'It took too long' });
        open();
        next();
      }, 90000);
    };
    open();
    return q =>
      new Promise(done => {
        waiting?.done({ stale: true });
        waiting = { q, done };
        next();
      });
  };
  const paces = line('male'),
    checks = [line('male'), line('female')];
  let turn = 0,
    soon;
  const verdict = (kind, text, about = '', list = []) => {
    $('verdict').className = kind;
    $('verdict').textContent = T(text);
    $('chip').hidden = false;
    $('chip').className = kind;
    $('chip').textContent = T(text);
    $('about').textContent = T(about);
    $('found').replaceChildren(
      ...list.map(f =>
        el(
          'li',
          {},
          el(
            'button',
            {
              type: 'button',
              onclick: () => {
                S.old = false;
                $('old').setAttribute('aria-pressed', false);
                if (S.body !== f.body) swapBody(f.body);
                setPlay(false);
                S.still = null;
                S.rep = 0;
                S.u = f.at;
                $('pos').value = S.u * 1000;
                paint();
                show();
              },
            },
            own('div', f.text),
            ...(tip(f) ? [el('div', { className: 'dim', textContent: tip(f) })] : []),
          ),
        ),
      ),
    );
    $('tellAI').hidden = !list.length;
  };
  async function work() {
    // after a change: pace first, then both bodies are looked at
    const mine = ++turn,
      file = copyOf(S.file);
    S.ok = false;
    verdict('', 'Checking');
    const a = await paces({ pace: file });
    if (mine !== turn || a.stale) return;
    if (a.error) return verdict('bad', 'These numbers do not work together', 'Undo the last change.');
    S.track = a.track;
    S.ex = figure(S.file, S.track);
    show();
    const both = await Promise.all(checks.map(c => c({ check: file, track: a.track })));
    if (mine !== turn || both.some(b => b.stale)) return;
    if (both.some(b => b.error))
      return verdict(
        'bad',
        'The check stopped',
        both.find(b => b.error).error.replace(/^It took too long$/, T('It took too long')),
      );
    const seen = new Map();
    for (const b of both)
      for (const f of b.found) {
        const text = say(f),
          key = f.what || f.form;
        if (!seen.has(key)) seen.set(key, { ...f, text, body: b.body });
      }
    const list = [...seen.values()];
    S.found = list;
    S.ok = !list.length;
    S.ms = Math.max(...both.map(b => b.ms));
    if (list.length)
      verdict(
        'bad',
        langNow() === 'en'
          ? list.length === 1
            ? '1 problem'
            : `${list.length} problems`
          : T('Problems: {n}', { n: list.length }),
        'Tap one to see the moment.',
        list,
      );
    else
      verdict(
        'ok',
        'Check passed',
        'Nothing goes into anything, floats or slides. The check does not know good form, so look at it from the front and the side.',
      );
    window.dispatchEvent(new Event('checked'));
  }

  // ---- changes
  const looking = !!from && !from.id; // somebody else's movement: one's own unfinished work stays as it is
  const keep = () => {
      if (looking) return;
      try {
        localStorage.setItem(KEEP, JSON.stringify(S.file));
      } catch {
        /* fine without */
      }
    },
    buttons = () => {
      $('undo').disabled = !S.past.length;
      $('redo').disabled = !S.next.length;
    };
  const apply = (redraw = true) => {
    // shows S.file; false when the solver cannot
    try {
      S.ex = figure(S.file, S.track);
    } catch {
      clearTimeout(soon);
      turn++;
      S.ok = false;
      verdict(
        'bad',
        'These numbers do not work together',
        'The figure shows the last ones that did. Undo the last change, or change it further.',
      );
      keep();
      buttons();
      if (redraw) fields();
      return false;
    }
    if (redraw) fields();
    keep();
    buttons();
    paint();
    show();
    clearTimeout(soon);
    S.ok = false;
    turn++;
    verdict('', 'Checking');
    soon = setTimeout(work, 700);
    return true;
  };
  let last = '';
  const change = (act, key, redraw) => {
    const before = copyOf(S.file);
    act(S.file);
    if (JSON.stringify(before) === JSON.stringify(S.file)) return;
    S.file = follow(S.file, before);
    if (key !== last || !key) S.past.push(before);
    if (S.past.length > 200) S.past.shift();
    last = key;
    S.next = [];
    apply(redraw);
  };
  const put = (file, fresh) => {
    if (S.file && !fresh) S.past.push(S.file);
    last = '';
    S.file = file;
    S.track = timing[file.like.replace(':', ' ')];
    const o = original(file.like);
    S.exOld = figure(o, S.track);
    S.old = false;
    $('old').setAttribute('aria-pressed', false);
    $('like').value = file.like;
    $('name').value = file.name === o.name ? '' : file.name;
    apply();
    if (S.ex) aim();
    draw();
  };
  const step = (from, to) => {
    if (!from.length) return;
    to.push(S.file);
    S.file = from.pop();
    last = '';
    const o = original(S.file.like);
    S.exOld = figure(o, timing[S.file.like.replace(':', ' ')]);
    $('like').value = S.file.like;
    $('name').value = S.file.name === o.name ? '' : S.file.name;
    apply();
  };

  // ---- number boxes
  const ends = v => (Array.isArray(v) ? (v.length === 3 ? v : [v[0], v.at(-1)]) : [v]);
  const setEnd = (v, i, x) => {
    if (!Array.isArray(v)) return x;
    const n = v.length,
      k = v.length === 3 ? i : i * (n - 1),
      out = v.slice();
    if (n <= 3) {
      out[k] = x;
      if (n === 3 && i !== 1) {
        const [a, m, b] = v,
          share = a === b ? 0.5 : (m - a) / (b - a);
        out[1] = a === b ? m + (x - v[k]) / 2 : out[0] + (out[2] - out[0]) * share;
      }
      return out;
    }
    const [a, b] = [v[0], v.at(-1)],
      [c, d] = i ? [a, x] : [x, b];
    return v.map((q, j) => {
      const s = a === b ? j / (n - 1) : (q - a) / (b - a);
      return a === b ? q + (i ? s : 1 - s) * (x - (i ? b : a)) : c + (d - c) * s;
    });
  }; // the points between keep their share of the way
  const box = (id, value, rule, set, still, label) => {
    const [f, unit, by] = SHOW[rule[2]],
      lo = Math.min(rule[0] * f, rule[1] * f),
      hi = Math.max(rule[0] * f, rule[1] * f),
      dec = by < 1 ? 2 : 1,
      text = v => decimal(+(v * f).toFixed(dec) + 0),
      go = v => {
        v = Math.min(hi, Math.max(lo, v));
        set(Math.round((v / f) * 1e4) / 1e4);
      };
    let at = value;
    const i = el('input', {
      id,
      type: 'text',
      inputMode: rule[0] < 0 ? 'text' : 'decimal',
      value: text(value),
      autocomplete: 'off',
    });
    i.setAttribute('aria-label', T(label) + (unit ? `, ${unit}` : ''));
    const hold = () => {
      if (still !== null && S.still !== still) {
        S.still = still;
        show();
      }
    };
    i.onfocus = () => {
      hold();
      i.select();
    };
    i.onblur = () => {
      S.still = null;
      i.value = text(at);
      show();
    };
    const take = v => {
      at = Math.min(hi, Math.max(lo, v)) / f;
      go(v);
    };
    i.oninput = () => {
      const v = parseFloat(i.value.replace(',', '.').replace('\u2212', '-'));
      if (Number.isFinite(v) && v >= lo && v <= hi) take(v);
    };
    i.onkeydown = e => {
      const d = { ArrowUp: by, ArrowDown: -by }[e.key];
      if (d) {
        e.preventDefault();
        take(at * f + d);
        i.value = text(at);
      }
    };
    const b = (t, d, n) => {
      let hold1, rep;
      const q = el('button', { type: 'button', textContent: t }),
        once = () => {
          take(+(at * f + d).toFixed(3));
          i.value = text(at);
          hold();
          clearTimeout(S.back);
          S.back = setTimeout(() => {
            if (document.activeElement !== i) {
              S.still = null;
              show();
            }
          }, 1500);
        },
        stop = () => {
          clearTimeout(hold1);
          clearInterval(rep);
        };
      let done = false;
      q.onpointerdown = e => {
        if (e.button) return;
        done = false;
        stop();
        hold1 = setTimeout(() => {
          done = true;
          rep = setInterval(() => (q.isConnected ? once() : stop()), 90);
        }, 400);
      };
      for (const k of ['pointerup', 'pointerleave', 'pointercancel']) q.addEventListener(k, stop);
      q.onclick = () => {
        if (!done) once();
        done = false;
      };
      q.setAttribute('aria-label', `${T(n)}: ${T(label)}`);
      q.tabIndex = -1;
      return q;
    };
    return el('div', { className: 'num' }, b('\u2212', -by, 'Less'), i, b('+', by, 'More'));
  };
  const at = path => path.reduce((o, k) => o?.[k], S.file),
    holder = path => path.slice(0, -1).reduce((o, k) => o[k], S.file);
  function numberRow(path, rule0, moves = true) {
    const rule = meaning(path, rule0),
      name = rule[3]; // one number of the file, with a box for each end when it changes
    const key = path.join('.'),
      v = at(path),
      list = ends(v),
      k = path.at(-1),
      [, unit] = SHOW[rule[2]],
      many = Array.isArray(v),
      top = el(
        'div',
        { className: 't' },
        el(
          'div',
          {},
          el('b', { textContent: name }),
          el(
            'div',
            { className: 'dim', textContent: '' },
            own(
              'span',
              [T({ '°': 'degrees' }[unit] || unit), rule[4] && T(rule[4]).replace(/^./, c => c.toLowerCase())]
                .filter(Boolean)
                .join(', '),
            ),
          ),
        ),
      );
    if (moves)
      top.append(
        el(
          'span',
          { className: 'row' },
          ...(many && v.length === 2
            ? [
                el('button', {
                  type: 'button',
                  className: 'btn',
                  textContent: 'Add half way',
                  onclick: () =>
                    change(() => {
                      holder(path)[k] = [v[0], Math.round((v[0] + v[1]) * 5e3) / 1e4, v[1]];
                    }),
                }),
              ]
            : many && v.length === 3
              ? [
                  el('button', {
                    type: 'button',
                    className: 'btn',
                    textContent: 'Remove half way',
                    onclick: () =>
                      change(() => {
                        holder(path)[k] = [v[0], v[2]];
                      }),
                  }),
                ]
              : []),
          el('button', {
            type: 'button',
            className: 'btn',
            textContent: many ? 'Hold still' : 'Let it move',
            onclick: () =>
              change(() => {
                holder(path)[k] = many ? list[0] : [v, v];
              }),
          }),
        ),
      );
    const three = list.length === 3;
    return el(
      'div',
      { className: 'q' },
      top,
      el(
        'div',
        { className: three ? 'cols c3' : 'cols', style: `--n:${many ? list.length : 1}` },
        ...list.map((q, i) => {
          const when = many ? (three ? ['Start', 'Half way', 'Turning point'] : ['Start', 'Turning point'])[i] : '',
            b = box(
              `${key}-${i}`,
              q,
              rule,
              x =>
                change(
                  () => {
                    holder(path)[k] = setEnd(at(path), i, x);
                  },
                  `${key}-${i}`,
                  false,
                ),
              many ? (three ? i / 2 : i) : null,
              `${T(name)}${when && `, ${T(when).toLowerCase()}`}`,
            );
          return many ? el('div', {}, el('div', { className: 'when', textContent: when }), b) : b;
        }),
      ),
    );
  }
  // The same entry can mean something else, depending on the way a movement is written
  const meaning = (path, rule) => {
    const k = path.at(-1),
      own = holder(path),
      up = path.length > 2 ? at(path.slice(0, -2)) : null;
    if (k === 'shin' && own.balance === 'pitch')
      return [-0.2, 0.6, 'part', 'Shins lean with the knees', 'share of the knee bend'];
    if (path.at(-2) === 'grip' && up?.on === 'chest') {
      if (k === 'y') return [rule[0], rule[1], rule[2], 'Hands, up along the body', 'counted from the feet, as if standing'];
      if (k === 'z') return [rule[0], rule[1], rule[2], 'Hands, in front of the body', 'counted from the ankles, as if standing'];
    }
    return rule;
  };
  const closest = v => {
    const cos = ([, ...w]) => w.reduce((n, q, i) => n + q * v[i], 0) / Math.hypot(...w);
    return [...WAYS].sort((a, b) => cos(b) - cos(a))[0][0];
  };
  const direction = (path, o) => {
    const flat = ['x', 'y', 'z'].map(k => o[k] ?? 0),
      still = flat.every(v => typeof v === 'number'),
      l = Math.hypot(...(still ? flat : [1])) || 1,
      near =
        still &&
        WAYS.findIndex(([, ...w]) => {
          const m = Math.hypot(...w);
          return w.every((v, i) => Math.abs(v / m - flat[i] / l) < 0.08);
        }),
      s = el(
        'select',
        { id: path.join('.') },
        ...(near === false || near < 0
          ? [
              el('option', {
                value: '',
                textContent: still
                  ? T('As copied, about {way}', { way: T(closest(flat)).toLowerCase() })
                  : T('As copied, it turns on the way'),
              }),
            ]
          : []),
        ...WAYS.map(([n], i) => el('option', { value: i, textContent: n })),
      );
    s.value = near === false || near < 0 ? '' : near;
    s.onchange = () => {
      if (s.value !== '')
        change(() => {
          const [, x, y, z] = WAYS[s.value];
          holder(path)[path.at(-1)] = Object.fromEntries(
            [
              ['x', x],
              ['y', y],
              ['z', z],
            ].filter(q => q[1]),
          );
        });
    };
    return el('label', { className: 'f' }, DIRS[path.at(-1)], s);
  };
  const rowsOf = (path, rule, out, deep = false, moves = true) => {
    const o = at(path);
    for (const [k, r0] of Object.entries(rule)) {
      if (k === 'other' || !(k in (o || {})) || (k === 'thumb' && bentBar(S.file))) continue;
      if (Array.isArray(r0) && typeof r0[0] === 'number') out.push([numberRow([...path, k], r0, moves), deep || FINE.has(k)]);
      else if (DIRS[k] && typeof o[k] === 'object') out.push([direction([...path, k], o[k]), true]);
      else if (r0 && typeof r0 === 'object' && !Array.isArray(r0) && typeof o[k] === 'object')
        rowsOf([...path, k], r0, out, deep || DEEP.has(k), moves);
    }
    return out;
  };
  const group = (title, path, rule, extra) => {
    const rows = rowsOf(path, rule, []),
      o = at(path),
      more = (extra || []).filter(k => !(k in o)),
      parts = title ? [el('h3', { textContent: title })] : [];
    parts.push(...rows.filter(q => !q[1]).map(q => q[0]));
    const fine = rows.filter(q => q[1]).map(q => q[0]);
    if (fine.length) {
      const d = el(
        'details',
        { open: !!S.open?.[path.join('.')] },
        el('summary', {}, own('span', T('Fine details ({n})', { n: fine.length }))),
        el('div', { className: 'fine' }, ...fine),
      );
      d.ontoggle = () => {
        (S.open ||= {})[path.join('.')] = d.open;
      };
      parts.push(d);
    }
    if (more.length) {
      const s = el(
        'select',
        {},
        el('option', { value: '', textContent: 'Add another number' }),
        ...more.map(k => el('option', { value: k, textContent: rule[k][3] })),
      );
      s.setAttribute('aria-label', T('Add another number'));
      s.onchange = () => {
        if (s.value) {
          const k = s.value;
          if (FINE.has(k)) (S.open ||= {})[path.join('.')] = true;
          change(() => {
            at(path)[k] = [0, 0];
          });
        }
      };
      parts.push(s);
    }
    return parts;
  };
  function fields() {
    const f = S.file,
      t = S.tab;
    for (const b of $('tabs').children) b.setAttribute('aria-pressed', b.dataset.k === t);
    let out = [];
    if (t === 'pace') {
      const own = tempo.exercises[f.like.split(':')[0]],
        base = (own.kind === f.pace.kind && own.seconds) || tempo.kinds[f.pace.kind]?.seconds || own.seconds,
        kinds = [...new Set([...ctx.kinds, own.kind])],
        s = el('select', { id: 'kind' }, ...kinds.map(k => el('option', { value: k, textContent: PACE_NAME[k] || k })));
      s.value = f.pace.kind;
      s.onchange = () =>
        change(o => {
          o.pace = { kind: s.value };
        });
      out = [
        el('label', { className: 'f' }, 'Moves at the pace of', s),
        el('p', {
          className: 'dim',
          textContent: 'The pace decides where the movement is quick and where it slows down. The seconds are yours to change.',
        }),
        ...['Way there', 'Hold', 'Way back', 'Rest before the next'].map((n, i) =>
          el(
            'div',
            { className: 'q' },
            el('div', { className: 't' }, el('b', { textContent: n }), el('span', { className: 'dim', textContent: 'seconds' })),
            box(
              `pace-${i}`,
              (f.pace.seconds || base)[i],
              [
                [0.2, 6],
                [0, 5],
                [0.2, 6],
                [0, 5],
              ][i].concat('s'),
              x =>
                change(
                  o => {
                    o.pace.seconds = (o.pace.seconds || base).slice();
                    o.pace.seconds[i] = x;
                  },
                  `pace-${i}`,
                  false,
                ),
              null,
              n,
            ),
          ),
        ),
        el('h3', { textContent: 'Words shown with the figure' }),
        ...['Start', 'Way there', 'Turning point', 'Way back'].map((n, i) => {
          const q = el('input', { type: 'text', id: `phase-${i}`, value: f.phases[i], maxLength: 40, autocomplete: 'off' });
          q.oninput = () => {
            if (q.value.trim())
              change(
                o => {
                  o.phases[i] = q.value.trim();
                },
                `phase-${i}`,
                false,
              );
          };
          return el('label', { className: 'f' }, n, q);
        }),
      ];
    } else if (t === 'props') {
      const held = f.props.findIndex(q => ['barbell', 'dumbbells'].includes(q.kind));
      if (held >= 0 && !f.side) {
        const s = el(
          'select',
          { id: 'held' },
          ...[
            ['barbell', 'Barbell'],
            ['dumbbells', 'Dumbbells'],
            ['', 'Nothing'],
          ].map(([v, n]) => el('option', { value: v, textContent: n })),
        );
        s.value = f.props[held].kind;
        s.onchange = () =>
          change(o => {
            if (s.value)
              o.props[held] =
                s.value === 'barbell'
                  ? { kind: 'barbell', half: 1.08, plate: 0.225 }
                  : { kind: 'dumbbells', half: 0.15, plate: 0.065 };
            else o.props.splice(held, 1);
          });
        out.push(el('label', { className: 'f' }, 'In the hands', s));
      }
      const add = el(
        'select',
        { id: 'addGear' },
        el('option', { value: '', textContent: 'Add equipment' }),
        ...Object.keys(PIECES)
          .filter(k => !f.props.some(q => q.kind === k))
          .map(k => el('option', { value: k, textContent: upper(T(GEAR_NAME[k])) })),
      );
      add.setAttribute('aria-label', T('Add equipment'));
      add.onchange = () => {
        if (add.value)
          change(o => {
            o.props.push(copyOf(PIECES[add.value]));
          });
      };
      f.props.forEach((q, i) => {
        const rows = rowsOf(['props', i], GEAR[q.kind], [], false, false).map(x => x[0]),
          away = el('button', {
            type: 'button',
            className: 'btn',
            textContent: 'Remove',
            onclick: () =>
              change(o => {
                o.props.splice(i, 1);
              }),
          });
        out.push(
          el('div', { className: 't row spread' }, el('h3', { textContent: upper(T(GEAR_NAME[q.kind] || q.kind)) }), away),
          ...rows,
        );
      });
      if (f.body.cable) out.push(...group('Cable', ['body', 'cable'], BODY.cable));
      if (f.props.length < 8) out.push(add);
      out.push(el('p', { className: 'dim', textContent: 'Machines and cables come only with the exercise you start from.' }));
    } else {
      const o = f.body[t],
        tell =
          t === 'arms' && o.mode === 'reach' && !o.fit
            ? 'The elbows bend by themselves, so that the hands reach their place.'
            : t === 'trunk' && f.body.legs.balance === 'pitch'
              ? 'The body leans by itself, so that the weight stays over the feet.'
              : '';
      out = group(o.other ? (t === 'arms' ? 'Right arm' : 'Right leg') : '', ['body', t], BODY[t], EXTRA[t]);
      if (o.other) out.push(...group(t === 'arms' ? 'Left arm' : 'Left leg', ['body', t, 'other'], BODY[t].other));
      if (t === 'trunk' && f.body.roll) out.push(...group('Lying on one side', ['body', 'roll'], BODY.roll));
      if (tell) out.unshift(el('p', { className: 'dim', textContent: tell }));
    }
    $('fields').replaceChildren(...out);
  }

  // ---- buttons
  const places = [...new Set(starts.map(s => s.position))];
  $('like').replaceChildren(
    ...places.map(q => {
      const g = el('optgroup', { label: upper(T(q)) });
      g.append(
        ...starts
          .filter(s => s.position === q)
          .sort((a, b) => a.name.localeCompare(b.name, langNow()))
          .map(s => Object.assign(own('option', s.name), { value: s.like })),
      );
      return g;
    }),
  );
  const plain = t =>
    t
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  $('find').oninput = () => {
    const words = plain($('find').value).split(' ').filter(Boolean),
      hits = words.length
        ? starts
            .filter(q => {
              const n = plain(`${q.name} ${q.english}`);
              return words.every(w => n.includes(w));
            })
            .sort((a, b) => a.name.length - b.name.length)
        : [];
    $('hits').replaceChildren(
      ...hits.slice(0, 6).map(q =>
        el('button', {
          type: 'button',
          className: 'btn',
          textContent: q.name,
          onclick: () => {
            put(original(q.like));
            $('find').value = '';
            $('hits').replaceChildren();
          },
        }),
      ),
      ...(words.length && !hits.length
        ? [
            el('p', {
              className: 'dim',
              textContent: 'None of ours has these words. Try the muscle or the equipment in the list below.',
            }),
          ]
        : hits.length > 6
          ? [Object.assign(own('p', T('and {n} more', { n: hits.length - 6 })), { className: 'dim' })]
          : []),
    );
  };
  $('find').onkeydown = e => {
    if (e.key === 'Enter') $('hits').querySelector('button')?.click();
  };
  $('chip').onclick = () => $('check').scrollIntoView({ block: 'center' });
  addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !/INPUT|TEXTAREA/.test(e.target.tagName) && !document.querySelector('dialog[open]')) {
      if (e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        step(S.past, S.next);
      } else if (e.key === 'y' || e.key === 'Z') {
        e.preventDefault();
        step(S.next, S.past);
      }
    }
  });
  $('like').onchange = () => put(original($('like').value));
  $('name').oninput = () => {
    S.file.name = $('name').value.replace(/\s+/g, ' ').trim() || original(S.file.like).name;
    keep();
  };
  $('tabs').replaceChildren(
    ...TABS.map(([k, n]) => {
      const b = el('button', {
        type: 'button',
        className: 'btn',
        textContent: n,
        onclick: () => {
          S.tab = k;
          fields();
        },
      });
      b.dataset.k = k;
      return b;
    }),
  );
  $('undo').onclick = () => step(S.past, S.next);
  $('redo').onclick = () => step(S.next, S.past);
  $('reset').onclick = () => {
    const f = original(S.file.like);
    f.name = S.file.name;
    put(f);
  };
  const setPlay = on => {
    S.play = on;
    $('play').textContent = T(on ? 'Pause' : 'Play');
  };
  $('play').onclick = () => {
    S.still = null;
    setPlay(!S.play);
  };
  $('slow').onclick = () => {
    S.slow = !S.slow;
    $('slow').setAttribute('aria-pressed', S.slow);
  };
  $('pos').oninput = () => {
    setPlay(false);
    S.still = null;
    S.rep = 0;
    S.u = $('pos').value / 1000;
    show();
  };
  const swapBody = n => {
    S.body = n;
    $('body').textContent = T(n === 'male' ? 'Woman' : 'Man');
    p.setBody(model(n));
    for (const q of ['ex', 'exOld']) if (S[q]) S[q] = { ...S[q] };
    paint();
    show();
  };
  $('body').onclick = () => swapBody(S.body === 'male' ? 'female' : 'male');
  $('old').onclick = () => {
    S.old = !S.old;
    $('old').setAttribute('aria-pressed', S.old);
    paint();
    show();
  };
  document.querySelectorAll('[data-yaw]').forEach(b => {
    b.onclick = () => {
      r.turn(+b.dataset.yaw - r.yaw);
      r.pitch = 5;
      draw();
    };
  });
  document.querySelectorAll('[data-close]').forEach(b => {
    b.onclick = () => b.closest('dialog').close();
  });
  let gone;
  const toast = t => {
      $('toast').textContent = T(t);
      $('toast').hidden = false;
      clearTimeout(gone);
      gone = setTimeout(() => {
        $('toast').hidden = true;
      }, 2500);
    },
    copy = async (t, said) => {
      try {
        await navigator.clipboard.writeText(t);
        toast(said);
      } catch {
        const a = el('textarea', { value: t });
        (document.querySelector('dialog[open]') || document.body).append(a);
        a.select();
        const ok = document.execCommand('copy');
        a.remove();
        toast(ok ? said : 'Copying was refused here');
      }
    };
  const list = q => q.map(x => `- ${x.where} ${x.what}`).join('\n');
  let troubles = [];
  const takeIn = text => {
    // An AI writes words around its answer. More than this is no answer.
    const cut = text.length > 20_000 ? '' : text.slice(Math.max(0, text.indexOf('{')), text.lastIndexOf('}') + 1 || undefined),
      a =
        cut || !text.trim()
          ? read(cut, ctx)
          : { file: null, problems: [{ where: 'file', what: `is larger than ${LIMITS.bytes / 1000} KB` }] };
    troubles = a.problems;
    if (a.file && !troubles.length)
      try {
        figure(a.file, null);
      } catch {
        troubles = [{ where: 'file', what: 'has numbers that do not work together: the solver finds no pose' }];
      }
    if (troubles.length) return false;
    put(follow(a.file, original(a.file.like)));
    return true;
  };
  const tellProblems = () => {
    $('problems').replaceChildren(
      ...troubles.slice(0, 8).map(q => own('li', `${q.where} ${q.what}`)),
      ...(troubles.length > 8 ? [own('li', T('and {n} more', { n: troubles.length - 8 }))] : []),
    );
    for (const i of ['problemsHead', 'copyProblems']) $(i).hidden = !troubles.length;
  };
  $('openAI').onclick = () => {
    troubles = [];
    tellProblems();
    $('ai').showModal();
  };
  $('copyAI').onclick = () => copy(forAI(S.file, $('wish').value, ctx.kinds), 'Copied. Paste it into your AI.');
  $('useAI').onclick = () => {
    if (takeIn($('answer').value)) {
      $('answer').value = '';
      $('ai').close();
      toast('The figure shows the answer of your AI');
    }
    tellProblems();
  };
  $('copyProblems').onclick = () =>
    copy(
      `Svalo could not read your answer. Please correct these points and answer with the whole file again. ${THEIRS}\n${list(troubles)}`,
      'Copied',
    );
  $('tellAI').onclick = () =>
    copy(
      `Svalo checked the movement and found this. Please correct it and answer with the whole file again.\n${S.found.map(f => `- ${f.text}, at ${Math.round(f.at * 100)}% of the time of one repetition`).join('\n')}\n\n${THEIRS}\nThe file:\n${JSON.stringify(S.file)}`,
      'Copied. Paste it into your AI.',
    );
  $('openFile').onclick = () => $('file').click();
  const open = async f => {
    if (!f) return;
    if (f.size > 8000) {
      troubles = [{ where: 'file', what: 'is larger than 8 KB' }];
    } else if (takeIn(await f.text())) return toast('Opened');
    tellProblems();
    $('ai').showModal();
  };
  $('file').onchange = () => {
    open($('file').files[0]);
    $('file').value = '';
  };
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => {
    e.preventDefault();
    open(e.dataTransfer.files[0]);
  });

  // ---- send or save
  const finished = () => {
    const f = copyOf(S.file);
    for (const k of ['note', 'by']) {
      const t = $(k).value.replace(/\s+/g, ' ').trim();
      if (t) f[k] = t;
      else delete f[k];
    }
    f.name = f.name.trim();
    return f;
  };
  const told = v =>
      Array.isArray(v)
        ? v.join(', ')
        : v === undefined
          ? T('none')
          : typeof v === 'object'
            ? Object.entries(v)
                .map(([k, q]) => `${k} ${told(q)}`)
                .join('; ')
            : String(v),
    changes = (f, o) => {
      const out = [];
      (function walk(a, b, rule, lead) {
        for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
          const x = a?.[k],
            y = b?.[k],
            q = rule?.[k];
          if (JSON.stringify(x) === JSON.stringify(y) || (k === 'thumb' && bentBar(f))) continue;
          if (Array.isArray(q) && typeof q[0] === 'number') {
            const [m, unit] = SHOW[q[2]],
              n = v =>
                v === undefined
                  ? T('none')
                  : [v]
                      .flat()
                      .map(z => decimal(+(z * m).toFixed(1)))
                      .join(langNow() === 'cs' ? '; ' : ', ');
            out.push(`${lead}${T(q[3])}: ${n(y)} \u2192 ${n(x)}${unit === '°' ? '°' : unit && ` ${unit}`}`);
          } else if (DIRS[k]) out.push(`${lead}${T(DIRS[k])}: ${told(y)} \u2192 ${told(x)}`);
          else if (q && typeof q === 'object' && !Array.isArray(q)) walk(x, y, q, k === 'other' ? `${T('Left')}, ${lead}` : lead);
          else out.push(`${lead}${k}: ${told(y)} \u2192 ${told(x)}`);
        }
      })(f.body, o.body, BODY, '');
      if (JSON.stringify(f.props) !== JSON.stringify(o.props))
        out.push(`${T('Equipment')}: ${f.props.map(q => T(GEAR_NAME[q.kind])).join(', ') || T('none')}`);
      if (JSON.stringify(f.pace) !== JSON.stringify(o.pace))
        out.push(`${T('Pace')}: ${T(PACE_NAME[f.pace.kind])}${f.pace.seconds ? `, ${f.pace.seconds.join(' / ')} s` : ''}`);
      return out;
    };
  const state = () => {
    const f = finished(),
      a = read(JSON.stringify(f), ctx),
      o = original(f.like),
      same = JSON.stringify([f.body, f.props, f.pace]) === JSON.stringify([o.body, o.props, o.pace]),
      why = !a.file
        ? `${a.problems[0].where} ${a.problems[0].what}`
        : same
          ? 'It still moves exactly like our exercise.'
          : !S.ok
            ? 'The check has to pass first. Until then you can save the file and go on with it later.'
            : !$('mine').checked
              ? 'You can use it now. To send it as well, confirm that it is your own work.'
              : '';
    const diff = changes(f, o);
    $('diffs').replaceChildren(...diff.map(t => own('li', t)));
    $('diffHead').textContent = diff.length ? T('Changed from: {name}', { name: title(f.like) }) : '';
    $('all').textContent = JSON.stringify(f, null, 1);
    $('sendState').textContent = T(why || 'Ready. You can use it at once. Others get it only after one of us has looked at it.');
    $('doSend').disabled = !!why || !from?.id;
    $('useIt').disabled = !a.file || same || !S.ok;
    for (const k of ['doSend', 'useIt']) $(k).hidden = !from?.id;
    return f;
  };
  $('openSend').onclick = () => {
    $('note').value = S.file.note || '';
    state();
    $('send').showModal();
  };
  for (const k of ['note', 'by', 'mine'])
    $(k).oninput = () => {
      if (k === 'note') {
        S.file.note = $('note').value.replace(/\s+/g, ' ').trim() || undefined;
        keep();
      }
      state();
    };
  addEventListener('checked', state);
  $('copyFile').onclick = () => copy(JSON.stringify(state(), null, 1), 'Copied');
  const home = () => (history.length > 1 ? history.back() : location.replace('./')),
    give = send => {
      const f = state();
      try {
        localStorage.setItem(OUT, JSON.stringify({ id: from.id, file: f, send }));
        localStorage.removeItem(KEEP);
        localStorage.removeItem(IN);
      } catch {
        return toast('There is no room on this device. Copy the file instead.');
      }
      home();
    };
  $('doSend').onclick = () => give(true);
  $('useIt').onclick = () => give(false);
  $('leave').onclick = home;
  $('leave').hidden = !from;
  $('save').hidden = !!from?.shell;
  if (from)
    $('finish').textContent = T(
      from.id
        ? 'Use it for your exercise at once. If you like, send it to us as well, so that others can get it.'
        : 'A movement that somebody sent. Look at it from the front and the side, on both bodies.',
    );
  $('save').onclick = async () => {
    const f = state(),
      name = `${
        f.name
          .normalize('NFD')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'movement'
      }.svalo.json`,
      data = JSON.stringify(f, null, 1);
    const a = el('a', { href: URL.createObjectURL(new Blob([data], { type: 'application/json' })), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // What the app handed over: the movement so far, or the similar exercise. Work that was left half done for the same exercise goes on.
  const sound = text => {
    const f = read(text, ctx).file;
    try {
      return f && figure(f, null) ? f : null;
    } catch {
      return null;
    }
  };
  let kept = null;
  try {
    if (!looking) {
      if ((localStorage.getItem(`${KEEP}-for`) || '') === (from?.id || '')) kept = sound(localStorage.getItem(KEEP) || '');
      localStorage.setItem(`${KEEP}-for`, from?.id || '');
    }
  } catch {
    /* fine without */
  }
  const given = from?.move ? sound(JSON.stringify(from.move)) : null;
  if (from?.move && !given && !kept) toast('This movement could not be read.');
  const like = from?.like && ctx.known.has(from.like) && original(from.like) ? from.like : 'lateral-raise:dumbbells',
    first = kept || given || { ...original(like), ...(from?.name ? { name: from.name } : {}) };
  put(first, true);
  if (first.by) $('by').value = first.by;
  if (from?.figure === 'female') swapBody('female');
  setPlay(S.play);
  size();
  let before = 0;
  const tick = t => {
    if (!rate.play(t)) return requestAnimationFrame(tick);
    const dt = Math.min(60, t - before);
    before = t;
    if (S.play && S.still === null && !document.hidden && now()) {
      const q = plan(now()),
        long = q.t.length / q.hz;
      S.u += (dt / 1000 / long) * (S.slow ? 0.25 : 1);
      if (S.u >= 1) {
        S.u %= 1;
        S.rep++;
      }
      $('pos').value = S.u * 1000;
      show();
    }
    requestAnimationFrame(tick);
  };
  if (!window.STILL) requestAnimationFrame(tick);
  window.workshop = { S, r, p, put, takeIn, change, show, original, ctx };
}
