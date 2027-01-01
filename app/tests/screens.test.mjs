// What the person reads and where Back leads: weights in words, the stack of screens, the message at the bottom, lists.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { done, item, L, olderPhone } from './app.mjs';

const { nav, words, store, trail, seen, outbox, frames } = L;
await store.open();
olderPhone(L);
const { S, update } = store;
const mode = weight =>
  update(s => {
    s.settings.weight = weight;
  });
beforeEach(() => {
  update(s => {
    Object.assign(s, { live: null, mine: [], own: [], favourites: [], notes: {}, gymId: '' });
    s.settings.language = 'en';
    s.settings.weight = 'read';
  });
});

test('the weight and the rest of its sum, in the two ways to type it', () => {
  const says = (ex, kg, bar) =>
    ['read', 'side'].map(m => {
      mode(m);
      return [words.weightText(ex, kg, bar), words.also(ex, kg, bar)].join(' | ');
    });
  assert.deepEqual(says('back-squat', 100), [
    '100 kg with the bar | 20 bar + 2 × 40',
    '40 kg per side | each side, 20 bar, 100 in all',
  ]);
  assert.deepEqual(says('back-squat', 55, 15), [
    '55 kg with the 15 kg bar | 15 bar + 2 × 20',
    '20 kg per side on the 15 kg bar | each side, 15 bar, 55 in all',
  ]);
  assert.equal(says('back-squat', 20)[0], '20 kg with the bar | 20 bar only');
  assert.deepEqual(says('dumbbell-bench-press', 22.5), ['22.5 kg each | ', '22.5 kg each | ']);
  assert.deepEqual(says('hack-squat', 80), ['80 kg of plates | 2 × 40', '40 kg per side | 80 in all']);
  assert.deepEqual(says('hack-squat', 80, 30), [
    '80 kg of plates | 30 machine, 110 in all',
    '40 kg per side | 30 machine, 110 in all',
  ]);
  assert.equal(says('leg-extension', 40)[0], '40 kg on the stack | ');
  update(s => {
    s.settings.bodyKg = 80;
    s.settings.bodyAt = 1;
  });
  assert.equal(says('pull-up', 10)[0], '10 kg extra | 90 with your body');
  assert.equal(says('pull-up', 0)[0], 'body weight | 80 with your body');
  assert.equal(says('pull-up~help:machine', 30)[0], '30 kg help | 50 with your body');
  assert.equal(says('pull-up~help:band', 5)[0], '5 kg, not counted | ');
  assert.equal(says('back-squat', null)[0].split(' |')[0], 'no weight');
  assert.equal(words.weightText(L.EXERCISES.find(e => e.load === 'band').id, 1), 'red band');
});
test('the pulley of this gym says what the hand feels', () => {
  const ex = L.EXERCISES.find(e => e.load === 'stack' && e.needs[0]?.[0] === 'cable').id;
  assert.equal(words.also(ex, 40), '');
  update(s => {
    s.gymId = 'home';
    s.gyms = s.gyms.map(g => (g.id === 'home' ? { ...g, ratio: { cable: 2 } } : g));
  });
  assert.equal(words.also(ex, 45), '22.5 on the handle');
  assert.equal(words.also(ex, 0), '');
});
test('the whole sum', () => {
  assert.equal(words.sum(100, 'barbell'), '20 bar + 2 × 40 = 100');
  assert.equal(words.sum(15, 'barbell', 15), '15 bar only');
  assert.equal(words.sum(80, 'plates'), '2 × 40 = 80');
  assert.equal(words.sum(80, 'plates', 30), '30 machine + 2 × 40 = 110');
  assert.equal(words.sum(12, 'pair'), '', 'nobody counts two dumbbells together');
  assert.equal(words.sum(0, 'pair'), '');
  assert.equal(words.sum(12, 'single'), '');
});
test('the sets of an exercise, one group for each weight, band and way', () => {
  const text = (ex, ...sets) => words.setsText(item(ex, ...sets));
  assert.equal(
    text('back-squat', done(80, 8), done(80, 7), done(70, 9), { kg: 60, n: 3 }),
    '80 kg with the bar: 8, 7; 70 kg with the bar: 9',
  );
  assert.equal(text('push-up', done(0, 8), done(0, 7)), '8, 7');
  assert.equal(text('push-up', done(0, 8), done(5, 7)), 'body weight: 8; 5 kg extra: 7');
  assert.equal(text('plank', done(0, 40)), '40 s');
  assert.equal(text('pull-up', done(0, 5), { ...done(0, 3), down: true }), '5; negatives: 3');
  const band = { id: 'r', name: 'Red', kg: 20 };
  assert.equal(
    text('pull-up~help:band', { ...done(0, 5), band }, { ...done(0, 4), band: { id: 'b', name: 'Blue' } }),
    'Red, about 20 kg help: 5; Blue: 4',
  );
  const one = L.EXERCISES.find(e => e.sides && e.load === 'single').id;
  assert.match(text(one, done(20, 8)), /^20 kg: 8 each side$/);
});
test('targets, short weights and reps left', () => {
  assert.equal(words.targetText('back-squat', { kg: [80, 82.5], n: [5, 8] }), '80 to 82.5 kg with the bar, 5 to 8 reps');
  assert.equal(words.targetText('plank', { n: [30, 30] }), '30 s');
  assert.equal(words.targetText('pull-up', { n: [3, 5] }, true), '3 to 5 slow lowerings');
  mode('side');
  assert.equal(words.targetText('back-squat', { kg: [80, 80] }), '30 kg per side');
  assert.equal(words.weightShort('back-squat', 80), '30');
  assert.equal(words.weightShort('back-squat', null), '?');
  assert.equal(words.weightShort('pull-up', 0), 'Body');
  assert.equal(words.weightShort('pull-up', 5), '5');
  assert.deepEqual([3, 5, 9].map(words.leftText), ['3 left', '4+ left', '4+ left']);
  assert.equal(words.leftLong(5), '4 or more reps left');
  assert.deepEqual([0, 59_999, 61_000, 3_600_000, -5].map(words.clock), ['0:00', '0:59', '1:01', '1:00:00', '0:00']);
  assert.deepEqual([words.bandName(-1), words.bandName(99)], [words.bandName(0), words.bandName(L.BANDS.length - 1)]);
  const colours = [0, 1, 2, 3, 4].map(words.effortColour);
  assert.equal(new Set(colours).size, 5);
  assert.equal(words.effortColour(9), colours[4]);
});

// ---- the stack of screens and the browser's own history
/** A browser history that answers go() with an event, as a real one does. */
function browser() {
  const stack = [null];
  let now = 0;
  let heard = () => {};
  Object.assign(globalThis.window, {
    addEventListener: (what, f) => {
      if (what === 'popstate') heard = f;
    },
    history: {
      get state() {
        return stack[now];
      },
      pushState(s) {
        stack.splice(++now, stack.length, s);
      },
      replaceState(s) {
        stack[now] = s;
      },
      go(n) {
        now += n;
        heard({ state: stack[now] });
      },
    },
  });
  return { back: (n = 1) => window.history.go(-n), at: () => now };
}
const screens = () => nav.routes.map(r => r.at).join(' ');
test('Back closes one screen at a time, leads to Home, and only then leaves the app', () => {
  const b = browser();
  nav.listen();
  nav.tab('home');
  assert.deepEqual([screens(), nav.canBack(), b.at()], ['home', false, 0]);
  nav.tab('library');
  assert.deepEqual([nav.canBack(), b.at()], [true, 1]);
  nav.go({ at: 'exercise', ex: 'dip' });
  nav.go({ at: 'note', ex: 'dip' });
  assert.deepEqual([screens(), b.at()], ['library exercise note', 3]);
  b.back();
  assert.equal(screens(), 'library exercise');
  nav.back();
  assert.deepEqual([screens(), b.at()], ['library', 1], 'the button and the phone take the same steps');
  b.back();
  assert.deepEqual([screens(), nav.canBack(), b.at()], ['home', false, 0]);
  nav.back();
  assert.equal(screens(), 'home');
  // Several steps at once, as from the list of a browser.
  nav.tab('you');
  assert.deepEqual(nav.top(), { at: 'you' });
  nav.go({ at: 'data' });
  nav.go({ at: 'load' });
  b.back(2);
  assert.equal(screens(), 'you');
  nav.back();
  assert.equal(screens(), 'home');
});
test('tabs do not pile up, and a sheet gives way to what it opened', () => {
  const b = browser();
  nav.listen();
  nav.tab('home');
  nav.tab('body');
  nav.go({ at: 'figure', back: false });
  nav.tab('history');
  nav.tab('library');
  assert.deepEqual([screens(), b.at()], ['library', 1]);
  nav.go({ at: 'pick', for: 'workout' });
  nav.go({ at: 'more' });
  assert.equal(nav.isSheet(nav.top()), true);
  nav.closeInto({ at: 'exercise', ex: 'dip' });
  assert.deepEqual([screens(), b.at()], ['library exercise', 2]);
  nav.replace({ at: 'workout' });
  assert.deepEqual([screens(), b.at(), nav.isSheet(nav.top())], ['library workout', 2, false]);
  nav.close(9);
  assert.deepEqual([screens(), b.at()], ['library', 1], 'never past the tab');
  nav.close();
  assert.deepEqual([screens(), b.at()], ['library', 1]);
  nav.tab('home');
  assert.equal(b.at(), 0);
});
test('unsaved changes are asked about, by the button and by the phone', () => {
  const b = browser();
  nav.listen();
  nav.tab('home');
  nav.guardWith(r => (r.at === 'plan' ? { at: 'leave' } : null));
  nav.go({ at: 'plan', desk: 'edit' });
  nav.back();
  assert.equal(screens(), 'home plan leave');
  nav.close();
  b.back();
  assert.deepEqual([screens(), b.at()], ['home plan leave', 2]);
  nav.close(2);
  assert.deepEqual([screens(), b.at()], ['home', 0]);
  nav.guardWith(() => null);
});
test('a viewer that forbids the history still has screens', () => {
  browser();
  window.history.pushState = window.history.replaceState = () => {
    throw new Error('SecurityError');
  };
  nav.listen();
  nav.tab('home');
  nav.go({ at: 'data' });
  assert.equal(screens(), 'home data');
  browser();
  nav.listen();
  nav.tab('home');
});

test('the message at the bottom goes by itself, later when there is a way back', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const shown = (undo, ms) => {
    store.say('Hello', undo);
    t.mock.timers.tick(ms);
    return !!store.toast;
  };
  assert.deepEqual(
    [shown(undefined, 4999), shown(undefined, 5000), shown(() => {}, 7999), shown(() => {}, 8000)],
    [true, false, true, false],
  );
  store.say('One');
  t.mock.timers.tick(4000);
  store.say('Two', undefined, 'Open');
  t.mock.timers.tick(2000);
  assert.deepEqual(store.toast, { text: 'Two', action: 'Open' }, 'the older clock does not close the newer message');
});
test('favourites and notes belong to the exercise, whatever its version', () => {
  store.favourite('pull-up~grip:wide');
  assert.ok(store.isFavourite('pull-up') && store.isFavourite('pull-up~help:band'));
  store.favourite('dip');
  store.favourite('pull-up');
  assert.deepEqual(S.favourites, ['dip']);
  update(s => {
    s.notes = { dip: 'Lean', 'own-abcdef123': 'Mine' };
  });
  assert.equal(store.noteOf('dip~help:machine'), 'Lean');
  assert.equal(store.noteOf('t-bar-row'), undefined);
});
test('the version used last is offered where the gym has it', () => {
  const w = (id, start, ...exs) => ({
    id,
    name: '',
    start,
    end: start + 1,
    gym: 'hall',
    items: exs.map(ex => item(ex, done(0, 5))),
  });
  update(s => {
    s.mine = [w('a', 100, 'pull-up~grip:wide'), w('b', 200, 'pull-up~help:machine', 'pull-up'), w('c', 150, 'pull-up~grip:wide')];
  });
  assert.deepEqual(store.versionsUsed('pull-up'), ['pull-up~help:machine', 'pull-up', 'pull-up~grip:wide']);
  assert.deepEqual(store.versionsUsed('dip'), []);
  assert.equal(store.latest('pull-up'), 'pull-up~help:machine');
  assert.equal(store.latest('dip'), 'dip');
  update(s => {
    s.gymId = 'home';
  });
  assert.equal(store.latest('pull-up'), 'pull-up', 'there is no such machine at home');
  assert.deepEqual(
    store.lastTimes('pull-up~grip:wide', 5, 150).map(o => o.at),
    [100],
    'only before that moment',
  );
});
test('one exercise twice in a workout is one time, the first', () => {
  update(s => {
    s.mine = [
      {
        id: 'a',
        name: '',
        start: 1,
        end: 2,
        items: [item('dip', { kg: 0, n: 9 }), item('dip', done(0, 5)), item('dip', done(0, 3))],
      },
    ];
  });
  assert.deepEqual(
    store.lastTimes('dip', 9).map(o => o.item.sets[0].n),
    [5],
  );
});

// ---- what a report takes along
Object.assign(globalThis, {
  innerWidth: 400,
  innerHeight: 800,
  devicePixelRatio: 2.625,
  matchMedia: () => ({ matches: true }),
  getComputedStyle: () => ({ fontSize: '17.6px' }),
});
test('a report says what stood on the screen in the workout, and nothing about who', () => {
  globalThis.document ??= { documentElement: {}, scripts: [] };
  nav.tab('home');
  L.actions.start({ name: 'Secret name', regions: [], items: [{ ex: 'back-squat', sets: 2 }] });
  update(s => {
    Object.assign(s.live.workout.items[0].sets[0], { kg: 80, n: 6, bar: 20, drop: true });
    s.settings.rest = 'auto';
    s.settings.ask = 'every';
  });
  L.actions.tick();
  nav.go({ at: 'more' });
  const { facts, app, page } = seen.takeShot();
  const {
    exercise,
    set,
    sets,
    set_kind,
    set_kg,
    set_n,
    set_bar,
    load,
    asking,
    under,
    workout_kind,
    items,
    text_size,
    installed,
    signed_in,
    workouts,
  } = facts;
  assert.deepEqual(
    {
      exercise,
      set,
      sets,
      set_kind,
      set_kg,
      set_n,
      set_bar,
      load,
      asking,
      under,
      workout_kind,
      items,
      text_size,
      installed,
      signed_in,
      workouts,
    },
    {
      exercise: 'back-squat',
      set: 1,
      sets: 2,
      set_kind: 'done drop',
      set_kg: 80,
      set_n: 6,
      set_bar: 20,
      load: 'barbell',
      asking: true,
      under: 'workout',
      workout_kind: 'live',
      items: 1,
      text_size: 18,
      installed: true,
      signed_in: false,
      workouts: 0,
    },
  );
  assert.equal(page, null, 'a report without a picture is still a report');
  assert.deepEqual([app.width, app.height, app.pixelRatio, app.screen, app.platform], [400, 800, 2.63, 'more', 'web']);
  assert.doesNotMatch(JSON.stringify(seen.shotNow()), /Secret/);
  assert.ok(Object.keys(facts).every(k => seen.FACTS.includes(k)));
  seen.forgetShot();
  assert.equal(seen.shotNow(), null);
  nav.tab('home');
  const { facts: outside } = seen.takeShot();
  assert.ok(!('set' in outside) && !('asking' in outside) && !('exercise' in outside));
});
test('the last steps and faults: seconds ago, each once, the oldest fall out', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1.8e12 });
  trail.forgetTrail();
  nav.go({ at: 'exercise', ex: 'dip' });
  trail.screenShown();
  trail.screenShown();
  t.mock.timers.setTime(1.8e12 + 3000);
  nav.go({ at: 'report' });
  trail.screenShown();
  const e = new Error('Broken');
  e.stack = '';
  trail.fault(e);
  trail.fault(e);
  assert.deepEqual(trail.trail(), { steps: [[3, 'exercise dip']], errors: [[0, 'Error: Broken']] });
  for (let k = 0; k < 40; k++) {
    nav.replace({ at: k % 2 ? 'data' : 'look' });
    trail.screenShown();
    trail.fault(new TypeError(`${'ab'[k % 2]}`));
  }
  assert.deepEqual([trail.trail().steps.length, trail.trail().errors.length], [30, 5]);
  assert.equal(trail.trail(0).steps[0][0], 0, 'a clock put back gives no negative time');
  trail.forgetTrail();
  assert.deepEqual(trail.trail(), { steps: [], errors: [] });
  nav.tab('home');
});
test('a message in words is exactly what is sent, without the id of an exercise of your own', () => {
  const app = { version: '1 (2)', platform: 'web', width: 400, height: 800, pixelRatio: 2, fps: 60 };
  const m = { kind: 'exercise', exercise: 'dip', moment: 0.255, text: 'Odd', app };
  assert.equal(outbox.inWords(m), 'dip, 26 %, 1 (2), web, 400 × 800 × 2, 60 FPS');
  assert.equal(outbox.inWords({ ...m, exercise: 'own-abcdef123', moment: undefined, app: undefined }), '');
  assert.equal(
    outbox
      .asText({ ...m, app: undefined }, 'Dip', 'Movement')
      .split('\n')
      .slice(0, 3)
      .join('/'),
    'Dip: Movement/Odd/dip, 26 %',
  );
  assert.equal(
    outbox.systemOf('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36', '16'),
    'Android 16, Chrome 143',
  );
  assert.equal(
    outbox.systemOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7) AppleWebKit/605 Version/18.7 Mobile Safari/604'),
    'iPhone, Safari 18.7',
  );
  assert.equal(outbox.systemOf('something else'), '');
});
test('how fast the figure is drawn is remembered when it rests', () => {
  assert.equal(frames.fpsLately(), null);
  let fps = 58;
  const gone = frames.countFigure(() => ({ fps }));
  assert.deepEqual([frames.figuresShown(), frames.fpsLately()], [true, 58]);
  fps = null;
  assert.equal(frames.fpsLately(), 58);
  gone();
  assert.equal(frames.figuresShown(), false);
});
