// What friends share: a template by link until somebody takes it, and the people who train along on one phone.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { done, item, L, olderPhone } from './app.mjs';

const { link, received, buddies, bar } = L;
let replaced = [];
globalThis.location = { origin: 'https://gym.example', pathname: '/', search: '', hash: '' };
globalThis.window.history = { state: null, replaceState: (_, __, to) => replaced.push(to), pushState() {}, go() {} };
globalThis.matchMedia = () => ({ matches: false });
Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 Chrome/140 Safari/537.36', configurable: true });
await L.store.open();
olderPhone(L);
const { S, update } = L.store;
const OWN = { id: 'own-abcdef123', name: 'Meadows row', load: 'plates', needs: [['t-bar']], muscles: { lats: 0.9 } };
beforeEach(() => {
  L.store.hush();
  replaced = [];
  Object.assign(location, { pathname: '/', hash: '' });
  update(s => {
    Object.assign(s, { own: [], templates: [], buddies: [], live: null, gymId: 'home' });
  });
});
/** A link as a friend with this exercise sends it. */
const sent = (o = OWN, words = '') => {
  update(s => {
    s.own = [o];
  });
  const url = link.templateLink(
    {
      name: 'Pull day',
      items: [
        { ex: 'pull-up', sets: 3 },
        { ex: o.id, sets: 4 },
      ],
      ...(words ? { said: { [o.id]: words } } : {}),
    },
    { words: !!words },
  );
  update(s => {
    s.own = [];
  });
  return url;
};

test('a template from a link waits, is added once, and can be taken back', () => {
  assert.equal(received.take('See you at five!'), false);
  assert.equal(received.received(), 'none');
  const url = sent();
  assert.equal(received.take(`Try this: ${url} :)`), true);
  const r = received.received();
  assert.equal(received.receivedCode(), link.codeOf(url));
  assert.deepEqual([S.templates, S.own], [[], []], 'nothing is saved before the yes');
  assert.equal(received.haveIt(r), false);
  assert.equal(L.names.nameOf(r.items[1].ex), 'Meadows row', 'but it can be looked at');
  received.addReceived(r);
  assert.equal(S.templates[0].name, 'Pull day');
  assert.equal(S.own.length, 1);
  assert.equal(S.templates[0].items[1].ex, S.own[0].id);
  assert.equal(received.haveIt(r), true);
  const mine = { ...OWN, id: 'own-mine00001', name: 'Mine' };
  update(s => {
    s.own = [...s.own, mine];
  });
  L.store.toast.undo();
  assert.deepEqual([S.templates, S.own], [[], [mine]], 'only what came with it goes');
});
test('an exercise somebody has already does not come twice, unless it was removed', () => {
  const url = sent(OWN, 'Elbow in');
  const mine = { ...OWN, id: 'own-mine00001' };
  update(s => {
    s.own = [{ ...mine, id: 'own-mine00002', old: true }, mine];
  });
  received.take(url);
  const r = received.received();
  assert.deepEqual([r.own, r.items.map(p => p.ex)], [[], ['pull-up', mine.id]]);
  assert.deepEqual(r.said, { [mine.id]: 'Elbow in' });
  received.addReceived(r);
  assert.equal(S.own.length, 2);
  assert.deepEqual(S.templates[0].said, { [mine.id]: 'Elbow in' });
  update(s => {
    s.own = [{ ...mine, old: true }];
  });
  received.take(url);
  assert.equal(received.received().own.length, 1);
});
test('exercises of the sender that the template no longer uses stay out', () => {
  received.take(sent());
  const r = received.received();
  received.addReceived({ ...r, items: r.items.slice(0, 1) });
  assert.deepEqual([S.own.length, S.templates[0].items.length], [0, 1]);
});
test('the address is read only on the page of templates, and cleared after', () => {
  const hash = new URL(sent()).hash;
  Object.assign(location, { pathname: '/', hash });
  assert.equal(received.takeAddress(), false);
  Object.assign(location, { pathname: '/app/t', hash: '#nothing' });
  assert.equal(received.takeAddress(), false);
  assert.deepEqual(replaced, ['/app/']);
  Object.assign(location, { pathname: '/t', hash, search: '?x' });
  assert.equal(received.takeAddress(), true);
  assert.deepEqual(replaced, ['/app/', '/?x']);
  // In the browser of a chat app it has to stay, for the real one.
  const agent = navigator.userAgent;
  Object.defineProperty(navigator, 'userAgent', {
    value: 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537',
    configurable: true,
  });
  assert.equal(received.takeAddress(), true);
  assert.equal(replaced.length, 2);
  Object.defineProperty(navigator, 'userAgent', { value: agent, configurable: true });
  location.search = '';
});
test('a link of damaged letters says so instead of nothing', () => {
  const url = sent();
  assert.equal(received.take(url.slice(0, -1)), true);
  assert.equal(received.received(), 'broken');
  assert.equal(received.take(url.replace('#1', '#7')), true);
  assert.equal(received.received(), 'newer');
});

const day = (id, start, ex, more = {}) => ({ id, name: 'W', start, end: start + 5, items: [item(ex, done(50, 8))], ...more });
test('the past of a friend: the latest first, machines only in this gym, at most fifty', () => {
  update(s => {
    s.buddies = buddies.keepPast(s.buddies, 'p', 'Petr', day('a', 1, 'leg-press', { gym: 'home' }));
    s.buddies = buddies.keepPast(s.buddies, 'j', 'Jana', day('x', 2, 'back-squat'));
    s.buddies = buddies.keepPast(s.buddies, 'p', 'Petr K.', day('b', 3, 'leg-press', { gym: 'hall' }));
    s.buddies = buddies.keepPast(s.buddies, 'p', 'Petr K.', day('c', 4, 'back-squat', { gym: 'hall' }));
    s.buddies = buddies.keepPast(s.buddies, 'p', 'Petr K.', day('d', 5, 'back-squat~depth:parallel', { gym: 'home' }));
  });
  assert.deepEqual(
    S.buddies.map(b => [b.name, b.at]),
    [
      ['Petr K.', 10],
      ['Jana', 7],
    ],
    'who trained last stands first',
  );
  const times = (ex, n = 9) => buddies.timesOf('p', ex, n).map(o => o.at);
  assert.deepEqual(times('leg-press'), [1]);
  assert.deepEqual(times('back-squat'), [4], 'free weights are the same everywhere');
  assert.deepEqual(times('bench-press'), []);
  assert.deepEqual(buddies.timesOf('nobody', 'back-squat', 1), []);
  let list = S.buddies;
  for (let k = 0; k < 60; k++) list = buddies.keepPast(list, 'p', 'Petr', day(`n${k}`, 100 + k, 'dip'));
  assert.equal(list[0].past.length, 50);
  assert.equal(list[0].past[0].id, 'n59');
  assert.equal(buddies.keepPast(list, 'p', 'Petr', day('n59', 159, 'dip'))[0].past.length, 50, 'the same training twice is one');
  update(s => {
    s.buddies = list;
  });
  assert.equal(buddies.timesOf('p', 'dip', 2).length, 2);
});
test('a forgotten friend can come back to the old place', () => {
  update(s => {
    s.buddies = [
      { id: 'a', name: 'A', at: 3, past: [] },
      { id: 'b', name: 'B', at: 2, past: [] },
      { id: 'c', name: 'C', at: 1, past: [] },
    ];
  });
  buddies.forget(S.buddies[1]);
  assert.deepEqual(
    S.buddies.map(b => b.id),
    ['a', 'c'],
  );
  const { undo } = L.store.toast;
  undo();
  undo();
  assert.deepEqual(
    S.buddies.map(b => b.id),
    ['a', 'b', 'c'],
  );
});

const begin = (ex, ...kg) => {
  L.actions.start({ name: 'A', regions: [], items: [{ ex, sets: 1 }] });
  update(s => {
    Object.assign(s.settings, { rest: 'never', ask: 'never', fewest: false, plates: { on: true, kinds: {} } });
  });
  L.actions.invite([{ id: 'p', name: 'P' }]);
  update(s => {
    const all = [s.live.workout, s.live.together.people[0].workout];
    all.forEach((w, k) => {
      w.items[0].sets = [{ kg: kg[k], n: 5 }];
    });
  });
  return S.live.workout.items[0].id;
};
test('plates between two people: what goes off and on, and nothing where no bar is', () => {
  const at = begin('back-squat', 60, 100);
  const first = bar.turnOfBar(S.live, at);
  assert.deepEqual([first.side, first.load, first.on, first.off], [20, [20], [20], []]);
  L.actions.tick();
  assert.deepEqual(S.live.together.bar, { at, bar: 20, load: [20] });
  const second = bar.turnOfBar(S.live, at);
  assert.deepEqual([second.side, second.now], [40, [20]]);
  const after = [...second.now.slice(0, second.now.length - second.off.length), ...second.on];
  assert.equal(
    after.reduce((a, b) => a + b, 0),
    40,
    'the plates come to the weight',
  );
  assert.deepEqual(after, second.load);
  // Another place, another bar: it is empty there.
  update(s => {
    s.live.together.bar.at = 'elsewhere';
  });
  assert.deepEqual(bar.turnOfBar(S.live, at).now, []);
  update(s => {
    s.live = null;
  });
});
test('a weight the plates cannot make says the nearest ones, and less than the bar says nothing', () => {
  const at = begin('back-squat', 61, 100);
  const t = bar.turnOfBar(S.live, at);
  assert.equal(t.load, null);
  assert.deepEqual(t.near, [60, 62.5]);
  L.actions.tick();
  assert.equal(S.live.together.bar, undefined, 'nobody knows what is on the bar');
  update(s => {
    s.live.together.people[0].workout.items[0].sets[0].kg = 15;
  });
  assert.equal(bar.turnOfBar(S.live, at), null);
  update(s => {
    s.live = null;
  });
  const press = begin('hack-squat', 80, 40);
  assert.equal(bar.turnOfBar(S.live, press).side, 40, 'a machine has no bar');
  const loads = bar.otherLoads(40);
  assert.ok(loads.length > 1 && loads.length <= 4);
  assert.ok(loads.every(l => l.reduce((a, b) => a + b, 0) === 40));
  assert.ok(
    loads.every((l, k) => !k || l.length >= loads[k - 1].length),
    'the fewest plates first',
  );
  update(s => {
    s.live = null;
  });
});
test('a link opens the phone’s own window for sharing, and is copied where there is none or it was refused', async () => {
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const said = { shared: [], copied: [] };
  const go = async share => {
    said.shared.length = said.copied.length = 0;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { share, clipboard: { writeText: async s => said.copied.push(s) } },
    });
    await L.copy.shareLink('https://x.example/#a');
    return [said.shared.length, said.copied.length];
  };
  try {
    assert.deepEqual(await go(async o => said.shared.push(o)), [1, 0]);
    assert.deepEqual(await go(undefined), [0, 1]);
    assert.deepEqual(await go(async () => Promise.reject(new TypeError('no'))), [0, 1]);
  } finally {
    Object.defineProperty(globalThis, 'navigator', nav);
  }
});
