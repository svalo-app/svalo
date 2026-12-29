// What a report may contain: the app's own words, never a person's. The walk through all screens is in tests/ui/reports.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

const covered = s =>
  L.known
    .stretches(s)
    .map(o => (o.own ? '#' : o.text))
    .join('');

test('the own words of the app can be read, everything else is covered', () => {
  for (const [text, want] of [
    ['Bench press', 'Bench press'],
    ['Pull-up, wide grip', 'Pull-up, wide grip'],
    ['Chest, shoulders and triceps', 'Chest, shoulders and triceps'],
    ['100 kg, 8 reps', '100 kg, 8 reps'],
    ['3 sets, 8 to 12 reps', '3 sets, 8 to 12 reps'],
    ['24 December 2026', '24 December 2026'],
    ['Missing: Pull-up bar', 'Missing: Pull-up bar'],
    ['Zelda', '#'],
    ['Remove Zelda', 'Remove #'],
    ['Zelda removed', '# removed'],
    ['Edit Zelda', 'Edit #'],
    ['Zelda house, 210 exercises possible', '#, 210 exercises possible'],
    // A number beside somebody's words can be a code or an address.
    ['Zelda, 1234', '#, #'],
    ['My pin is 1234, ask Zelda', '#, #'],
    // These always belong to the person, whatever they say.
    ['95 kg with your body', '# with your body'],
    ['Note: Bench press', 'Note: #'],
    ['Coach: 3 sets', 'Coach: #'],
  ])
    assert.equal(covered(text), want, text);
  for (let k = 0; k < 7; k++) {
    const text = L.i18n.date(new Date(2026, 4, 1 + k).getTime(), { weekday: 'short', day: 'numeric', month: 'long' });
    assert.equal(covered(text), text);
  }
});
test('telephone numbers and codes are covered, weights, dates and times are not', () => {
  for (const text of ['+420 777 123 456', '777123456', '(02) 1234-5678']) assert.equal(covered(text), '#', text);
  for (const text of ['24. 12. 2026', '24/12/2026, 14:33', '100 × 8, 100 × 8, 100 × 8', '1:02:33', '12.5 kg'])
    assert.equal(covered(text), text, text);
});
test('a name that is a word of the app or a month is covered too', () => {
  assert.equal(covered('May'), 'May');
  L.known.namesFrom(() => ['May', 'Bench press']);
  try {
    assert.equal(covered('May'), '#');
    assert.equal(covered('Remove may'), 'Remove #');
    assert.equal(covered('Bench press'), '#');
    assert.equal(L.known.keyOf('Bench press'), '');
    assert.equal(covered('Leg press'), 'Leg press');
  } finally {
    L.known.namesFrom(() => []);
  }
});
test('a gym with a name of the app’s own words is covered wherever it stands', () => {
  assert.equal(covered('Chest and back'), 'Chest and back');
  L.known.namesFrom(() => ['Test gym', 'Chest', 'Back (new)', ' ']);
  try {
    assert.equal(covered(L.i18n.t('gym.train_here_now', { gym: 'Test gym' })), 'You train in # now');
    for (const s of ['Test gym. 210 exercises possible', 'At the test gym, 3 sets', 'Back (new): 4', '0:12 Test gym'])
      assert.doesNotMatch(covered(s), /test gym|new/i, s);
    assert.equal(covered('Chest and back').startsWith('#'), true);
    assert.equal(covered('Leg press'), 'Leg press');
  } finally {
    L.known.namesFrom(() => []);
  }
});
test('what a coach or a sender wrote stays covered, also when it is a word of the app', () => {
  for (const key of ['said', 'coach.says'])
    for (const text of ['Chest', '3 sets', 'Leg press'])
      assert.doesNotMatch(covered(L.i18n.t(key, { text })), /chest|3 sets|leg press/i, `${key} ${text}`);
});
test('in Czech as well, and there English words of the app are not known', () => {
  L.i18n.speak('cs');
  try {
    assert.equal(covered(L.names.nameOf('pull-up~grip:wide')), L.names.nameOf('pull-up~grip:wide'));
    assert.equal(covered(L.i18n.t('remove_what', { what: 'Zelda' })).includes('#'), true);
    assert.doesNotMatch(covered(L.i18n.t('undo.removed', { what: 'Zelda' })), /zelda/i);
    assert.equal(covered('středa 5. srpna'), 'středa 5. srpna');
  } finally {
    L.i18n.speak('en');
  }
});
test('no sentence of the app lets a name through', () => {
  for (const lang of ['en', 'cs']) {
    L.i18n.speak(lang);
    for (const [key, forms] of L.i18n.wordsNow())
      for (const text of forms) assert.doesNotMatch(covered(text.replace(/\{\w+\}/g, 'Zelda 77')), /zelda|77/i, `${lang} ${key}`);
  }
  L.i18n.speak('en');
});
test('a step knows a button by its word, never by a name on it', () => {
  assert.equal(L.known.keyOf('Finish'), 'finish.short');
  assert.equal(L.known.keyOf('Bench press'), 'exercise:bench-press');
  assert.match(L.known.keyOf('Zelda removed'), /^undo\.(removed|deleted)$/);
  assert.equal(L.known.keyOf('Zelda'), '');
  assert.equal(L.known.keyOf(''), '');
});
test('a fault says what kind and where, and quotes nothing', () => {
  const faultOf = f => {
    try {
      f();
    } catch (e) {
      return L.trail.plainFault(e);
    }
  };
  assert.equal(
    faultOf(() => JSON.parse('Zelda says 1234')),
    'SyntaxError: Unexpected token …',
  );
  assert.equal(
    faultOf(() => undefined.x),
    'TypeError: Cannot read properties of undefined (reading …)',
  );
  const e = new Error('Failed to load https://gym.example/#join=ABCDEFGH12345 for zelda@example.com with AB12CD34EF');
  e.stack = 'Error\n at x (https://gym.example/app-0123abcd.js:1:2345)\n at y (https://gym.example/#join=SECRET)';
  assert.equal(L.trail.plainFault(e), 'Error: Failed to load … for … with …: app-0123abcd.js:1:2345');
  assert.equal(L.trail.plainFault(new L.api.ApiError('conflict', 'Zelda changed it')), 'Error conflict');
  assert.equal(L.trail.plainFault('Zelda'), 'string');
  assert.ok(L.trail.plainFault(new Error('word '.repeat(200))).length <= 200);
});
test('only screens on the list are drawn, and the list holds none with other people or keys', () => {
  for (const at of [
    'account',
    'devices',
    'friends',
    'hevy',
    'ai',
    'proposal',
    'coach',
    'client',
    'notices',
    'inbox',
    'feedback',
    'aside',
  ])
    assert.equal(L.trail.isOpen({ at }), false, at);
  for (const at of ['gymShare', 'gymLog', 'load', 'loadPick', 'report', 'received', 'send', 'paste', 'something-new'])
    assert.equal(L.trail.isOpen({ at }), false, at);
  assert.equal(L.trail.isOpen({ at: 'workout' }), true);
  assert.equal(L.trail.nameOfRoute({ at: 'exercise', ex: 'pull-up' }), 'exercise pull-up');
  assert.equal(L.trail.nameOfRoute({ at: 'exercise', ex: 'Zelda' }), 'exercise');
  assert.equal(L.trail.nameOfRoute({ at: 'past', id: 'secret-id' }), 'past');
});
test('the facts are a fixed list without names, notes, gyms and body weight', () => {
  // Whoever adds one decides here that a stranger may read it.
  assert.equal(L.seen.FACTS.length, 33);
  assert.ok(L.seen.FACTS.length <= 40, 'the server takes no more');
  for (const k of L.seen.FACTS) {
    assert.match(k, /^[A-Za-z0-9_.]{1,40}$/);
    assert.doesNotMatch(k, /name|note|gym|body|place|mail|token|person|^id$|coach|friend/);
  }
});

test('a word on a button is looked for as plain words, so that an old browser is not busy with a thousand expressions at every tap', () => {
  L.known.keyOf('Bench press'); // makes the list
  const exec = RegExp.prototype.exec;
  let tried = 0;
  RegExp.prototype.exec = function (s) {
    tried++;
    return exec.call(this, s);
  };
  try {
    assert.equal(L.known.keyOf('Swap for Bench press'), 'pick.swap_to');
    assert.equal(L.known.keyOf('Aunt Hedvika, no word of the app'), '');
  } finally {
    RegExp.prototype.exec = exec;
  }
  assert.ok(tried < 60, `${tried} expressions`);
});
