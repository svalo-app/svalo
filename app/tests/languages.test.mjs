// Languages: the app and its exercises each have their own, and one that is not finished falls back to English.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { faults, has, KINDS, missing } from '../tools/languages.mjs';
import { L } from './app.mjs';

const { speak, t, languageNow, exercisesNow, byName } = L.i18n;
const { nameOf, englishMuscle, englishName, muscleName, partName, versionName } = L.names;
const { APP_LANGUAGES, EXERCISE_LANGUAGES } = L.languages;
afterEach(() => speak('en'));

const registered = Object.keys({ ...APP_LANGUAGES, ...EXERCISE_LANGUAGES }).filter(l => l !== 'en');
for (const lang of registered)
  test(`${lang}: whatever is there is right, npm run missing ${lang} says what is not there yet`, () => {
    for (const kind of Object.keys(KINDS)) {
      const own = has(kind, lang);
      if (own) assert.deepEqual(faults(kind, lang, own), [], kind);
    }
  });
test('the English steps keep the same rules', () => {
  assert.deepEqual(faults('steps', 'en', KINDS.steps.english()), []);
});
test('a language of the app starts with its tabs, buttons and headings, the rest may come later', () => {
  for (const lang of Object.keys(APP_LANGUAGES))
    if (lang !== 'en') assert.deepEqual(missing('first', has('first', lang)).left, {}, lang);
  const { done, all } = missing('first', { 'tab.home': 'Domov' });
  assert.equal(done, 1);
  const app = missing('app', {}).all;
  assert.ok(all > 500 && all < app / 2, `${all} of ${app}: less than half is needed to begin`);
  const first = Object.keys(missing('first', {}).left);
  for (const k of ['tab.home', 'home.start_empty', 'settings.language', 'finish.save']) assert.ok(first.includes(k), k);
  for (const k of ['settings.language_missing', 'error.passkey', 'credits']) assert.ok(!first.includes(k), k);
});
test('equipment follows the exercises, and has a language of its own before they do', () => {
  const now = () => [partName('bench'), L.names.groupName('Grip'), muscleName('quads')];
  const en = now();
  speak('sk');
  const sk = now();
  assert.ok(sk.every((s, k) => s !== en[k]));
  speak('sk', 'en');
  assert.deepEqual(now(), [en[0], en[1], sk[2]], 'whoever picks English exercises reads English equipment');
  speak('en', 'cs');
  assert.notEqual(partName('bench'), en[0]);
  assert.equal(muscleName('quads'), en[2]);
});
test('the app itself is complete in Czech and in Slovak', () => {
  for (const lang of ['cs', 'sk'])
    for (const kind of ['app', 'things']) assert.deepEqual(missing(kind, has(kind, lang)).left, {}, lang);
});
test('mistakes of a translation are found, and a part of one is no mistake', () => {
  const squat = { steps: ['Jeden krok.', 'Druhý krok.'] };
  assert.deepEqual(faults('steps', 'sk', { 'back-squat': squat }), []);
  assert.deepEqual(faults('names', 'sk', { exercises: { plank: 'Doska' } }), []);
  assert.deepEqual(faults('app', 'sk', { account: 'Účet' }), []);
  for (const [kind, own, says] of [
    ['steps', { 'back-squatt': squat }, /belongs to nothing/],
    ['steps', { 'back-squat': { steps: ['Bez bodky'] } }, /full stop/],
    ['steps', { 'back-squat': { steps: [] } }, /no steps/],
    ['steps', { 'back-squat': { ...squat, versions: { 'depth:half': [['Tretí', 'Štvrtý']] } } }, /not there exactly once/],
    ['steps', { 'back-squat': { ...squat, versions: { 'depth:none': [] } } }, /no version depth:none/],
    ['names', { exercises: { plank: ' ' } }, /is empty/],
    ['names', { exercises: { plank: 'Doska — rovná' } }, /long dash/],
    ['app', { 'count.sets': { one: '{n} séria', other: '{n} sérií' } }, /needs the forms/],
    ['app', { 'account.moves': 'Z {from}' }, /needs the blanks/],
  ])
    assert.match(faults(kind, 'sk', own).join('\n'), says, JSON.stringify(own));
});
test('exercises speak the language of the app until somebody picks another one', () => {
  const squat = () => [
    nameOf('back-squat'),
    L.howTo('back-squat').steps[0],
    muscleName('quads'),
    partName('bench'),
    t('account'),
  ];
  const en = squat();
  speak('cs');
  assert.equal(exercisesNow(), 'cs');
  const cs = squat();
  assert.ok(cs.every((s, k) => s !== en[k]));
  speak('cs', 'en');
  assert.deepEqual(squat(), [en[0], en[1], cs[2], en[3], cs[4]], 'exercises and equipment in English, everything else in Czech');
  assert.equal(englishName('back-squat'), '', 'never the same name twice');
  assert.match(versionName('pull-up~grip:wide'), /^Wide/);
  speak('en', 'cs');
  assert.deepEqual(squat(), [cs[0], cs[1], en[2], cs[3], en[4]]);
  assert.equal(englishName('back-squat'), en[0]);
  speak('en', 'xx');
  assert.deepEqual([languageNow(), exercisesNow()], ['en', 'en'], 'one that only a newer app knows');
});
test('in Slovak the exercises stay English, everything around them is Slovak', () => {
  const now = () => [nameOf('back-squat'), L.howTo('back-squat').steps[0], muscleName('quads'), partName('bench')];
  const en = now();
  speak('sk');
  assert.equal(exercisesNow(), 'en');
  assert.deepEqual(now(), [...en.slice(0, 2), 'Kvadricepsy', 'Polohovacia lavica']);
  speak('sk', 'cs');
  assert.equal(
    nameOf('back-squat'),
    L.languages.exerciseLanguage('cs').names.exercises['back-squat'],
    'or Czech, for whoever picks it',
  );
});
test('the steps of negatives follow the language of the exercises too', () => {
  const down = () => L.howDown('pull-up').steps[0];
  const en = down();
  speak('cs');
  const cs = down();
  assert.notEqual(cs, en);
  speak('cs', 'en');
  assert.equal(down(), en);
});
test('a phone in a language the app has starts in it, any other in English', () => {
  const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    for (const [phone, want] of [
      ['cs-CZ', 'cs'],
      ['cs', 'cs'],
      ['sk-SK', 'sk'],
      ['en-US', 'en'],
      ['x-test', 'en'],
      ['csb', 'en'],
      ['', 'en'],
    ]) {
      Object.defineProperty(globalThis, 'navigator', { value: { language: phone }, configurable: true });
      assert.equal(speak('auto'), want, phone);
    }
  } finally {
    Object.defineProperty(globalThis, 'navigator', was);
  }
});
test('one that is not finished: a text, a name, steps or a version without a translation are English', () => {
  // A made-up language with four entries. Its code must be one that nobody will ever add.
  const made = 'x-test';
  const base = 'back-squat';
  const other = Object.keys(L.languages.exerciseLanguage('cs').steps[base].versions)[0];
  APP_LANGUAGES[made] = {
    name: 'Made up',
    locale: 'en-GB',
    texts: { account: 'Účet' },
    things: { muscles: { quads: 'Stehná' } },
  };
  try {
    const english = [nameOf(base), nameOf('plank'), t('settings'), muscleName('chest')];
    speak(made);
    assert.equal(exercisesNow(), 'en', 'a language that only the app has');
    assert.deepEqual([t('account'), muscleName('quads')], ['Účet', 'Stehná']);
    assert.deepEqual([nameOf(base), nameOf('plank'), t('settings'), muscleName('chest')], english);
    assert.equal(t('count.sets', { n: 3 }), '3 sets', 'an English text counts the English way');

    EXERCISE_LANGUAGES[made] = {
      name: 'Made up',
      locale: 'en-GB',
      names: { exercises: { [base]: 'Drep' }, choices: {} },
      steps: { [base]: { steps: ['Drepni si.'] } },
    };
    speak(made);
    assert.deepEqual([nameOf(base), nameOf('plank')], ['Drep', english[1]]);
    assert.deepEqual(L.howTo(base).steps, ['Drepni si.']);
    const version = L.howTo(`${base}~${other}`).steps;
    speak('en');
    assert.deepEqual(version, L.howTo(`${base}~${other}`).steps, 'the usual steps would be wrong for it');
  } finally {
    delete APP_LANGUAGES[made];
    delete EXERCISE_LANGUAGES[made];
  }
});
test('the search finds a name in the language of the exercises, of the app, and in English', () => {
  const ids = L.EXERCISES.map(e => e.id);
  const found = q => L.find(q, ids).has('back-squat');
  for (const [app, names] of [
    ['cs', 'app'],
    ['cs', 'en'],
    ['en', 'cs'],
  ]) {
    speak(app, names);
    const czech = L.languages.exerciseLanguage('cs').names.exercises['back-squat'];
    assert.ok(found(czech) && found('back squat'), `${app} ${names}`);
  }
});
test('the search knows every exercise and every muscle in English, whatever the app speaks', () => {
  const ids = [...L.EXERCISES.map(e => e.id), ...L.KNOWN_VERSIONS];
  const muscles = ['abs', 'lats', 'upper back', 'side delts', 'hip flexors', 'lower back', 'quads'];
  const english = muscles.map(q => [...L.find(q, ids).keys()]);
  for (const [app, names] of [
    ['cs', 'app'],
    ['sk', 'app'],
    ['sk', 'cs'],
    ['cs', 'en'],
  ]) {
    speak(app, names);
    for (const e of L.EXERCISES) assert.ok(L.find(e.name, ids).has(e.id), `${app} ${names}: ${e.name}`);
    for (const [k, q] of muscles.entries()) {
      const now = L.find(q, ids);
      assert.ok(english[k].length > 3 && english[k].every(id => now.has(id)), `${app} ${names}: ${q}`);
    }
    // In the language of the app too, also after another one was used before.
    assert.ok(L.find(muscleName('abs'), ids).size > 20, `${app} ${names}: ${muscleName('abs')}`);
  }
});
test('the English name stands beside a translated one, with its version, and never twice', () => {
  speak('cs');
  assert.equal(englishName('pull-up~grip:wide'), 'Pull-up, wide grip');
  assert.equal(englishMuscle('abs'), 'Abs');
  for (const e of L.EXERCISES) assert.notEqual(englishName(e.id), nameOf(e.id), e.id);
  speak('sk');
  assert.equal(englishName('pull-up~grip:wide'), '', 'Slovak shows the exercises in English already');
  assert.equal(englishMuscle('abs'), 'Abs');
  speak('en');
  assert.deepEqual([englishName('pull-up~grip:wide'), englishMuscle('abs')], ['', '']);
});
test('names are sorted the way their own language does it', () => {
  const sorted = () => ['Hip thrust', 'Chest press', 'Curl'].sort(byName);
  speak('cs', 'en');
  assert.deepEqual(sorted(), ['Chest press', 'Curl', 'Hip thrust']);
  speak('cs');
  assert.deepEqual(sorted(), ['Curl', 'Hip thrust', 'Chest press'], 'ch comes after h');
});
test('a report knows the names of exercises in either language as the words of the app', () => {
  for (const names of ['en', 'cs']) {
    speak('cs', names);
    const all = L.known.stretches(nameOf('back-squat'));
    assert.ok(
      all.every(s => !s.own),
      JSON.stringify(all),
    );
  }
});
test('the language of the exercises stays on this phone, and is kept when everything else is deleted', async () => {
  await L.store.open();
  assert.equal(L.fresh().settings.exerciseLanguage, 'app');
  L.store.update(s => {
    s.settings.exerciseLanguage = 'cs';
  });
  assert.equal(exercisesNow(), 'cs');
  L.store.resetAll();
  assert.equal(L.store.S.settings.exerciseLanguage, 'cs');
  L.store.update(s => {
    s.settings.exerciseLanguage = 'app';
  });
});
