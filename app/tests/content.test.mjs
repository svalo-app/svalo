// Texts, names, sources and code rules: things nobody notices until they are missing on the screen.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { L, twoGyms } from './app.mjs';
import { styles } from './styles.mjs';

const root = fileURLToPath(new URL('../src/', import.meta.url));
const json = f => JSON.parse(readFileSync(join(root, f), 'utf8'));
const viewer = f => JSON.parse(readFileSync(join(root, '../../body-viewer/data', f), 'utf8'));
const files = readdirSync(root, { recursive: true })
  .map(f => f.replaceAll('\\', '/'))
  .filter(f => /\.tsx?$/.test(f));
const code = Object.fromEntries(files.map(f => [f, readFileSync(join(root, f), 'utf8')]));
const [en, cs, sk] = ['en', 'cs', 'sk'].map(f => json(`i18n/${f}.json`));
const places = s => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort().join();
const forms = e => (typeof e === 'string' ? [e] : Object.values(e));

test('all languages have the same texts with the same blanks', () => {
  for (const all of [cs, sk]) assert.deepEqual(Object.keys(all).sort(), Object.keys(en).sort());
  for (const all of [cs, sk])
    for (const k in en) {
      const want = places(forms(en[k]).join());
      for (const f of forms(all[k]))
        assert.ok(
          places(f)
            .split(',')
            .every(p => want.includes(p)),
          `${k}: ${f}`,
        );
      assert.equal(places(forms(all[k]).join()), want, k);
    }
});
test('texts that count have every plural form of their language', () => {
  const need = { en: ['one', 'other'], cs: ['few', 'many', 'one', 'other'], sk: ['few', 'many', 'one', 'other'] };
  for (const [lang, all] of Object.entries({ en, cs, sk }))
    for (const k in all) if (typeof all[k] !== 'string') assert.deepEqual(Object.keys(all[k]).sort(), need[lang], `${lang} ${k}`);
  L.i18n.speak('cs');
  assert.deepEqual(
    [1, 3, 5, 1.5].map(n => L.i18n.t('count.sets', { n })),
    ['1 série', '3 série', '5 sérií', '1,5 série'],
  );
  L.i18n.speak('sk');
  assert.deepEqual(
    [1, 3, 5, 1.5].map(n => L.i18n.t('count.sets', { n })),
    ['1 séria', '3 série', '5 sérií', '1,5 série'],
  );
  L.i18n.speak('en');
  assert.deepEqual(
    [1, 3].map(n => L.i18n.t('count.sets', { n })),
    ['1 set', '3 sets'],
  );
});
test('no text is empty, has a long dash or a space too much', () => {
  for (const [lang, all] of Object.entries({ en, cs, sk }))
    for (const k in all)
      for (const f of forms(all[k])) assert.ok(f.trim() === f && f && !/—|–| {2}/.test(f), `${lang} ${k}: ${f}`);
});
test('a text of two sentences ends with a full stop as well', () => {
  const all = ['howto', 'steps/cs'].flatMap(f => Object.entries(json(`exercises/${f}.json`)).map(([id, e]) => [id, e.steps]));
  for (const [where, l] of [
    ...Object.entries({ en, cs, sk }).flatMap(([lang, all]) =>
      Object.keys(all).map(k => [`${lang} ${k}`, forms(all[k]).flatMap(f => f.split('\n'))]),
    ),
    ...all,
  ])
    for (const f of l) if (/(?<!\bvs)(?<=\p{L}{2}["“”)]?)\. \S/u.test(f)) assert.match(f, /[.!?:…]["“”)]?$/, where);
  for (const [id, steps] of all) for (const s of steps) assert.match(s, /\.$/, id);
});
test('no colour with a meaning of its own is also a colour of the effort scales', () => {
  const theme = readFileSync(join(root, 'theme.css'), 'utf8');
  const scales = Object.keys(L.colors.SCALES)
    .flatMap(s => [...L.colors.stopsOf(s), ...L.colors.stopsOf(s, true)])
    .join()
    .toLowerCase();
  const own = [...theme.matchAll(/--(danger|up|pick): (#\w{6});/g)];
  assert.equal(new Set(own.map(m => m[1])).size, 3);
  const { up, steady, lower } = L.colors.STRONGER;
  own.push(...[...Object.values(up).map(o => o[1]), steady, lower].map(c => ['', 'stronger', c]));
  for (const [, name, colour] of own) assert.ok(!scales.includes(colour), `--${name} is ${colour}`);
});
test('facts in one line are no sentences: they are put together with facts(), never with full stops', () => {
  assert.equal(L.i18n.facts('Chest', '', undefined, false, 'Today: 3 × 8'), 'Chest\u00a0· Today: 3 × 8');
  for (const f in code) assert.doesNotMatch(code[f], /join\((['"`])\. \1\)|[`}]\. \$\{/, f);
});
test('every text asked for exists, and none is left over', () => {
  const all = Object.values(code).join('\n');
  const asked = [...all.matchAll(/\bt\(\s*'([^']+)'/g)].map(m => m[1]);
  assert.ok(asked.length > 200);
  for (const k of asked) assert.ok(k in en, k);
  const quoted = new Set([...all.matchAll(/['"`]([a-z][\w-]*(?:\.[\w-]+)*)['"`]/g)].map(m => m[1]));
  const built = [...new Set([...all.matchAll(/`([a-z][\w-]*\.[^`\n]*\$\{[^`\n]*)`/g)].map(m => m[1]))].map(
    s =>
      new RegExp(
        `^${s
          .replace(/\$\{[^}]*\}/g, '@')
          .replace(/[.]/g, '\\.')
          .replaceAll('@', '.+')}$`,
      ),
  );
  assert.deepEqual(
    // 'old.' is for src/old.js: the build puts it in.
    Object.keys(en).filter(k => !k.startsWith('old.') && !quoted.has(k) && !built.some(r => r.test(k))),
    [],
  );
});
test('no words for the person are written in the code', () => {
  const found = [];
  for (const [f, s] of Object.entries(code)) {
    if (!f.endsWith('.tsx')) continue;
    for (const m of s.matchAll(/(?:>|^)\s*([A-Z][a-z]+(?: [a-z]+)*[.!?]?)\s*(?:<\/|$)/gm))
      if (/^\s*[A-Z][a-z]+ ?[a-z ]*[.!?]?\s*(<\/|$)/.test(m[1])) found.push(`${f}: ${m[1]}`);
    for (const m of s.matchAll(/(?:aria-label|label|title|placeholder|alt)="([^"]+)"/g)) found.push(`${f}: ${m[1]}`);
  }
  assert.deepEqual(
    found.filter(f => !f.endsWith(': ?')),
    [],
  );
});
test('every muscle says what it is for, in one short line', () => {
  for (const lang of ['en', 'cs', 'sk']) {
    L.i18n.speak(lang);
    for (const id of Object.keys(viewer('muscles.json').groups)) {
      const line = L.names.muscleUse(id);
      assert.ok(line && line.length <= 110, `${lang} ${id}: ${line}`);
    }
  }
  L.i18n.speak('en');
});
test('no exercise ships without saying where its muscle values come from', () => {
  const kinds = new Set(L.ORDER);
  for (const e of L.EXERCISES) {
    const origins = L.originsOf(e.id);
    const shown = Object.entries(e.muscles).filter(([, v]) => v >= 0.3);
    assert.ok(shown.length, e.id);
    for (const [m, v] of shown) {
      const o = origins[m];
      assert.ok(o, `${e.id}: ${m} has no origin`);
      assert.ok(kinds.has(o.kind), `${e.id}: ${m} ${o.kind}`);
      assert.equal(o.value, v, `${e.id}: ${m}`);
      for (const id of o.from ?? []) assert.match(L.sourceOf(id)?.url ?? '', /^https:\/\//, `${e.id}: ${m} ${id}`);
      if (['growth', 'activity'].includes(o.kind)) assert.ok(o.from?.length, `${e.id}: ${m} says measured and names no study`);
      if (o.kind === 'estimate') assert.ok(!o.from?.length, `${e.id}: ${m} is a guess and names a study`);
    }
  }
});
test('every movement the app wants is drawn in the body viewer', () => {
  const drawn = viewer('exercises.json');
  const all = drawn.exercises ?? drawn;
  const of = id => (Array.isArray(all) ? all.find(e => e.id === id) : all[id]);
  for (const key of Object.keys(L.DRAWN)) {
    const [id, variant] = L.drawnAs(key);
    assert.ok(of(id), key);
    if (variant) assert.ok(of(id).variants?.[variant], `${key}: ${variant}`);
  }
  for (const e of L.EXERCISES)
    for (const g of [null, ...L.choices(e).flatMap(c => c.values.map(v => ({ [c.id]: v })))]) {
      const m = L.motionOf(g ? L.exercise(L.versionId(e, g)) : e);
      assert.ok(m && of(m.play[0]), `${e.id} has no movement`);
      if (m.play[1]) assert.ok(of(m.play[0]).variants?.[m.play[1]], `${e.id}: ${m.play}`);
    }
});
test('rest follows the exercise, and a heavy set takes longer', () => {
  assert.equal(L.restFor('back-squat', 8), 120);
  assert.equal(L.restFor('back-squat', 5), 180);
  assert.equal(L.restFor('pallof-press', 5), 60);
  assert.equal(L.restFor('pull-up~grip:wide', 8), L.restFor('pull-up', 8));
  for (const e of L.EXERCISES) assert.ok([60, 90, 120, 180].includes(L.restFor(e.id, 8)), e.id);
});
test('warm-up sets only before the first big exercise for a muscle, never below the bar', () => {
  const item = (ex, kg, bar) => ({ id: ex, ex, sets: [{ kg, n: 8, bar }] });
  const w = (...items) => ({ id: 'w', name: '', start: 0, items });
  const a = item('back-squat', 100, 20);
  assert.deepEqual(L.warmUpSets(w(a), a), [
    { kg: 40, reps: 6 },
    { kg: 80, reps: 6 },
  ]);
  const light = item('back-squat', 25, 20);
  assert.ok(L.warmUpSets(w(light), light).every(s => s.kg >= 20 && s.kg < 25));
  const second = item('leg-press', 100);
  assert.deepEqual(L.warmUpSets(w(a, second), second), []);
  const curl = item('barbell-curl', 30, 20);
  assert.deepEqual(L.warmUpSets(w(curl), curl), []);
});
test('opposite muscles pair well, the same muscle does not', () => {
  const pair = (a, b) => L.pairing(L.exercise(a), L.exercise(b));
  assert.equal(pair('bench-press', 'barbell-row'), pair('barbell-row', 'bench-press'));
  assert.equal(pair('leg-extension', 'seated-leg-curl'), 'opposite');
  assert.equal(pair('barbell-curl', 'hammer-curl'), 'same');
});

// ---- code rules that a program can check
const pulls = f => [...code[f].matchAll(/^import (type )?[^;]*? from '(\.[^']+)'/gm)].map(m => ({ type: !!m[1], from: m[2] }));
const target = (f, to) => new URL(to, `file:///${f}`).pathname.slice(1);
test('logic and data never need a screen', () => {
  for (const f of files.filter(f => f.endsWith('.ts')))
    for (const { from } of pulls(f)) {
      assert.ok(!files.includes(`${target(f, from)}.tsx`), `${f} imports ${from}`);
      if (/^(data\/(records|disk|keeper|book)|i18n\/i18n)/.test(f))
        // The shapes of an own exercise and of a run are data too. Those files import nothing but the names of the muscles, or nothing.
        assert.ok(!from.startsWith('../') || /\/(config|exercises\/own|running\/rule)$/.test(from), `${f} imports ${from}`);
    }
});
test('the shapes of an own exercise and of a run need nothing else of the app', () => {
  assert.equal(pulls('running/rule.ts').length, 0);
  assert.ok(pulls('exercises/own.ts').every(p => p.type || p.from.endsWith('.json')));
});
test('colours are only in the theme file', () => {
  const css = styles().replace(/url\([^)]*\)/g, '');
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b(?![^{}]*\{)|rgba?\(|hsla?\(|oklch\(/i);
  for (const [f, s] of Object.entries(code)) assert.doesNotMatch(s, /['"`]#[0-9a-f]{6}\b/i, f);
});
test('the app talks to its own server only, except for phones in sync, and logs nothing', () => {
  for (const [f, s] of Object.entries(code)) {
    // The engine gets the body files beside the app, and moves.ts asks whether the workshop page is there.
    if (!['sync/api.ts', 'body/engine.ts', 'exercises/moves.ts', 'together/room.ts', 'map/start.ts'].includes(f))
      assert.doesNotMatch(s, /\bfetch\(/, f);
    assert.doesNotMatch(s, /console\.(log|info|debug)/, f);
    assert.doesNotMatch(s, /dangerouslySetInnerHTML|innerHTML\s*=|\beval\(/, f);
  }
  // The server of a friend, after a yes: one place, without anything of the person's sign-in. tests/phones.test.mjs looks at what is sent.
  const room = code['together/room.ts'];
  assert.equal(room.match(/\bfetch\(/g).length, 1);
  for (const o of ["credentials: 'omit'", "redirect: 'error'", "referrerPolicy: 'no-referrer'", "cache: 'no-store'"])
    assert.ok(room.includes(o), o);
  assert.doesNotMatch(room, /\btoken\b/);
  // Pieces of map, for the search: one place too, one host, and nothing about the person.
  const map = code['map/start.ts'];
  assert.equal(map.match(/\bfetch\(/g).length, 1);
  assert.ok(map.includes("if (!url.startsWith(HOST)) throw new Error('elsewhere');\n  const r = await fetch(url, {"));
  for (const o of ["credentials: 'omit'", "redirect: 'error'", "referrerPolicy: 'no-referrer'", "cache: 'no-store'"])
    assert.ok(map.split('fetch(url')[1].slice(0, 130).includes(o), o);
});
test('the search finds an exercise by other names, plurals, joined words and with one wrong letter', () => {
  const ids = [...L.EXERCISES.map(e => e.id), ...L.KNOWN_VERSIONS];
  const found = q => [...L.find(q, ids).keys()];
  const has = (q, ...want) => {
    for (const id of want) assert.ok(found(q).includes(id), `${q} finds ${found(q).slice(0, 5)}, not ${id}`);
  };
  has('front squat', 'dumbbell-front-squat', 'kettlebell-front-squat', 'back-squat~load:front of the shoulders');
  has('skull crusher', 'skullcrusher');
  has('single-leg deadlift', 'dumbbell-romanian-deadlift~sides:one side');
  has('dips', 'dip', 'bench-dip');
  has('pull ups', 'pull-up');
  has('pullups', 'pull-up');
  // A machine that says "Assist dip chin" must not put the dip above it.
  const first = q => [...L.find(q, ids)].sort((a, b) => L.listed(...b) - L.listed(...a))[0][0];
  assert.equal(first('chin'), 'chin-up');
  has('bicep curl', 'dumbbell-curl', 'barbell-curl');
  has('benchpress', 'bench-press');
  has('leg extention', 'leg-extension');
  has('sqaut', 'back-squat');
  // The wrong letter can stand where an ending is taken off, and a word of five letters is long enough.
  for (const w of ['squta', 'squatt', 'squst']) has(w, 'back-squat');
  has('lat puley', 'lat-pulldown');
  has('plnak', 'plank');
  has('deadlfit', 'deadlift');
  assert.deepEqual(found('squx'), []);
  has('chest', 'bench-press');
  has('press', 'bench-press');
  assert.deepEqual(found('zzzz'), []);
  has('rdl', 'romanian-deadlift');
  has('db curl', 'dumbbell-curl');
  has('bb row', 'barbell-row', 'seal-row');
  assert.ok(
    found('bb row').every(id => L.exercise(id).needs.some(n => ['barbell', 'ez-bar'].includes(n[0]))),
    'only rows with a barbell',
  );
  assert.deepEqual(found('t-bar'), ['t-bar-row']);
  assert.deepEqual(found('chin ups'), ['chin-up', 'flexed-arm-hang', 'sternum-chin-up']); // not "machine row, upper back"
  // Words that stand together in the name count more.
  const best = q => {
    const m = L.find(q, ids);
    return ids.filter(id => m.has(id)).sort((a, b) => m.get(b) - m.get(a) || L.fame(a) - L.fame(b) || a.length - b.length)[0];
  };
  assert.deepEqual(['push press', 't-bar', 'bench press', 'bench', 'close grip', 'bb row', 'squatt'].map(best), [
    'push-press',
    't-bar-row',
    'bench-press',
    'bench-press',
    'bench-press~grip:close',
    'barbell-row',
    'back-squat',
  ]);
  L.i18n.speak('cs');
  try {
    has('drep', 'back-squat');
    has('veslování', 'barbell-row', 'seated-cable-row');
    has('tlaky na ramena', 'overhead-press');
    has('kliky', 'push-up');
    has('shyby', 'pull-up');
    has('sedy lehy', 'sit-up');
    assert.deepEqual(found('kladka'), found('kladky'));
  } finally {
    L.i18n.speak('en');
  }
});
test('a search for running or a bike is known as such, an exercise with such a word in its name is not', () => {
  const yes =
    'treadmill,Running,run,bike,exercise bike,cycling,stair climber,cardio,běhání,běžecký pás,rotoped,beh,stacionárny bicykel';
  for (const w of yes.split(',')) assert.ok(L.cardio(w), w);
  for (const w of 'bicycle crunch,row,walking lunge,rope,behind the neck press,clean,ski erg,on,jump rope,skipping,švihadlo,rowing machine,'.split(
    ',',
  ))
    assert.ok(!L.cardio(w), w);
});
test('the new exercises are found by what they are usually called', () => {
  const all = L.EXERCISES.map(e => e.id);
  const first = w => [...L.find(w, all)].sort((a, b) => L.listed(...b) - L.listed(...a))[0]?.[0];
  for (const [typed, ex] of Object.entries({
    clean: 'clean',
    snatch: 'snatch',
    'muscle up': 'bar-muscle-up',
    jerk: 'push-jerk',
    skipping: 'jump-rope',
    švihadlo: 'jump-rope',
    rower: 'rowing-machine',
    'veslařský trenažér': 'rowing-machine',
    burpees: 'burpee',
  }))
    assert.equal(first(typed), ex, typed);
  const rows = [...L.find('rowing', all)].sort((a, b) => L.listed(...b) - L.listed(...a)).slice(0, 8);
  assert.ok(
    rows.some(([ex]) => ex === 'rowing-machine'),
    'among the first eight',
  );
});
test('the search knows what stands on machines, equipment, grips and the words of other languages', () => {
  const ids = [...L.OFFERED.map(e => e.id), ...L.KNOWN_VERSIONS];
  const first = q => {
    const m = L.find(q, ids);
    return ids
      .filter(id => m.has(id))
      .sort((a, b) => L.listed(b, m.get(b)) - L.listed(a, m.get(a)) || L.fame(a) - L.fame(b))
      .slice(0, 3);
  };
  const cases = {
    // On the machines of Technogym, Precor and Life Fitness.
    'abdominal crunch': 'machine-crunch',
    abdominal: 'machine-crunch',
    'low row': 'machine-row',
    'vertical traction': 'lat-pulldown',
    'arm curl': 'machine-preacher-curl',
    'rotary torso': 'machine-torso-rotation',
    'diverging seated row': 'machine-row',
    // Equipment and grips that the name leaves out.
    'barbell squat': 'back-squat',
    'leg press machine': 'leg-press',
    'close grip pulldown': 'lat-pulldown',
    'standing bicep curl': 'dumbbell-curl',
    // Written apart or in other words.
    'pull down': 'lat-pulldown',
    'dead lift': 'deadlift',
    '1 arm row': 'one-arm-dumbbell-row',
    'cable bicep curl': 'cable-curl',
    'bulgarian splt squat': 'split-squat',
    // Czech and Slovak, whatever the app speaks.
    'mŕtvy ťah': 'deadlift',
    zhyby: 'pull-up',
    'výpony ve stoje': 'calf-raise',
    'tlaky s jednoručkami': 'dumbbell-bench-press',
    'hrudník stroj': 'machine-chest-press',
  };
  try {
    for (const speaks of ['en', 'cs', 'sk']) {
      L.i18n.speak(speaks);
      for (const [q, id] of Object.entries(cases))
        assert.ok(first(q).includes(id), `${speaks}: ${q} begins with ${first(q)}, not ${id}`);
    }
  } finally {
    L.i18n.speak('en');
  }
});
test('every exercise in the lists has a small picture and one kind of equipment', () => {
  const pictures = JSON.parse(readFileSync(new URL('../assets/pictures.json', import.meta.url), 'utf8'));
  for (const id of [...L.OFFERED.map(e => e.id), ...L.KNOWN_VERSIONS])
    assert.ok(pictures[id], `${id} has no picture: node tools/pictures.mjs ${id}`);
  for (const data of Object.values(pictures)) assert.equal(Buffer.from(data, 'base64').subarray(8, 12).toString(), 'WEBP');
  const kinds = {
    'back-squat': 'barbell',
    'ez-bar-curl': 'barbell',
    'dumbbell-row': 'dumbbell',
    'split-squat': 'dumbbell',
    'kettlebell-swing': 'kettlebell',
    'lat-pulldown': 'cable',
    'machine-row': 'machine',
    'smith-row': 'machine',
    'pull-up': 'body',
    'back-extension': 'body',
    'band-row': 'band',
  };
  for (const [id, kind] of Object.entries(kinds)) assert.equal(L.toolOf(L.exercise(id)), kind, id);
});
test('dates, numbers and names follow the language, also after a switch', () => {
  const { date, num, byName, list, speak } = L.i18n;
  const at = new Date(2026, 11, 4).getTime();
  const all = () => [
    date(at, { day: 'numeric', month: 'short' }),
    num(2.5),
    list(['a', 'b']).replace(/\s/g, ' '),
    ['Č', 'D', 'C'].sort(byName).join(''),
  ];
  assert.deepEqual(all(), ['4 Dec', '2.5', 'a and b', 'CČD']);
  speak('cs');
  try {
    assert.deepEqual(all(), ['4. 12.', '2,5', 'a a b', 'CČD']);
  } finally {
    speak('en');
  }
  assert.deepEqual(all(), ['4 Dec', '2.5', 'a and b', 'CČD']);
  assert.equal(date(Number.NaN, {}), '');
});
test('every other name and every well-known exercise belongs to one we have', () => {
  const also = json('exercises/also.json');
  for (const id of Object.keys(also))
    assert.ok(
      L.EXERCISES.some(e => e.id === id.split('~')[0]),
      id,
    );
  const known = /KNOWN = `([^`]+)`/.exec(code['exercises/search.ts'])[1].trim().split(/\s+/);
  for (const id of known)
    assert.ok(
      L.EXERCISES.some(e => e.id === id),
      id,
    );
  assert.equal(new Set(known).size, known.length);
});
test('every exercise has muscles, a main one and steps', () => {
  for (const e of L.EXERCISES) {
    // The gentle ones are marked, so that they never count as training for a muscle.
    assert.equal(
      Object.values(e.muscles).some(v => v >= 0.55),
      !e.light,
      `${e.id} has no main muscle`,
    );
    assert.ok(L.howTo(e.id)?.steps.length, `${e.id} has no steps`);
    for (const v of L.choices(e))
      if (v.id === 'depth')
        for (const d of v.values.slice(1))
          assert.doesNotMatch(L.howTo(L.versionId(e, { depth: d })).steps.join(' '), /as far as you can/, d);
  }
});
test('no exercise borrows the movement of another one', () => {
  const moves = new Map(viewer('exercises.json').exercises.map(m => [m.id, m]));
  const by = new Map();
  for (const e of L.EXERCISES) {
    const [id, variant] = L.motionOf(e).play;
    const key = `${id}.${variant ?? moves.get(id).variant ?? ''}`;
    by.set(key, [...(by.get(key) ?? []), e.id]);
  }
  // A dip with a belt is the same movement with more weight.
  assert.deepEqual(
    [...by.values()].filter(v => v.length > 1),
    [['dip', 'weighted-dip']],
  );
});
test('the steps of a squat say the depth and the place of the bar that were picked', () => {
  const steps = id => L.howTo(id).steps;
  const saved = L.i18n.languageNow();
  try {
    for (const [lang, deep, words] of [
      ['en', /as far as you can/, { parallel: /parallel to the floor/, half: /right angle, with/, quarter: /60 degrees/ }],
      ['cs', /co nejhlouběji/, { parallel: /vodorovně/, half: /pravém úhlu/, quarter: /60 stupňů/ }],
    ]) {
      L.i18n.speak(lang);
      const usual = steps('back-squat');
      assert.match(usual.join(' '), deep);
      for (const [d, says] of Object.entries(words)) {
        const own = steps(`back-squat~depth:${d}`);
        assert.equal(own.length, usual.length);
        assert.match(own[2], says);
        assert.doesNotMatch(own.join(' '), deep);
      }
      const front = steps('back-squat~load:front of the shoulders~depth:half');
      assert.doesNotMatch(front[0], /upper traps|trapézy/);
      assert.match(front[2], words.half);
      assert.deepEqual(steps('back-squat'), usual, 'the usual steps are not changed');
    }
  } finally {
    L.i18n.speak(saved);
  }
});
test('what a version changes in the steps belongs to a choice of that exercise', () => {
  for (const [id, h] of Object.entries(json('exercises/howto.json'))) {
    const e = L.exercise(id);
    for (const k of Object.keys(h.versions ?? {})) {
      const [g, v] = k.split(':');
      const group = L.choices(e).find(c => c.id === g);
      assert.ok(group?.values.indexOf(v) > 0, `${id} has no choice ${k}`);
    }
  }
  assert.match(L.howTo('barbell-row~grip:underhand').steps[0], /underhand/);
  assert.deepEqual(L.howTo('pull-up~grip:__proto__').steps, L.howTo('pull-up').steps);
});
test('every drawn movement can be found in the app, except the ones named here', () => {
  const seen = new Set();
  const see = e => {
    const [id, v] = L.motionOf(e).play;
    seen.add(`${id}.${v ?? viewer('exercises.json').exercises.find(m => m.id === id).variant ?? ''}`);
  };
  for (const e of L.EXERCISES) {
    see(e);
    for (const c of L.choices(e)) for (const v of c.values.slice(1)) see(L.exercise(L.versionId(e, { [c.id]: v })));
  }
  const all = viewer('exercises.json').exercises.flatMap(m =>
    m.variants ? Object.keys(m.variants).map(v => `${m.id}.${v}`) : [`${m.id}.`],
  );
  assert.deepEqual(
    all.filter(k => !seen.has(k)),
    // The same exercise as the plain one, a weight can be typed there. The same with an ordinary bar. And one arm after the other.
    ['cable-kickback.both', 'landmine-throw.weighted', 'single-leg-calf-raise.dumbbell', 'split-squat.safety-bar'],
  );
});
test('gentle exercises never count for a muscle and are never offered instead of another', () => {
  const light = L.EXERCISES.filter(e => e.light).map(e => e.id);
  assert.deepEqual(light, ['cat-cow', 'jumping-jack', 'wall-push-up']);
  const w = { id: 'w', name: '', start: 1, items: light.map(ex => ({ id: ex, ex, sets: [{ kg: 0, n: 60, done: 1 }] })) };
  assert.deepEqual(L.scoreHistory([w]).muscles.get('w'), {});
  const gym = Object.fromEntries(L.PARTS.map(p => [p.id, 'here']));
  for (const e of L.EXERCISES) assert.ok(!L.substitutes(e, gym).some(o => o.light), e.id);
});

test('only the official server promises when something leaves its backups', () => {
  for (const [key, forms] of L.i18n.wordsNow()) {
    for (const s of forms) assert.doesNotMatch(s, /up to 90 days|for good\b/i, key);
    if (key !== 'copies.here') for (const s of forms) assert.doesNotMatch(s, /backups?\b.*\b\d+ days/i, key);
  }
  assert.match(L.i18n.t('copies.here', {}, 'en'), /30 days/);
  assert.doesNotMatch(L.i18n.t('copies.other', {}, 'en'), /\d/);
});

test('an exercise that is no longer offered stays readable, and its 0 kg twin asks for no dumbbells', () => {
  const all = Object.fromEntries(L.PARTS.map(p => [p.id, 'here']));
  for (const e of L.EXERCISES) assert.ok(!L.substitutes(e, all).some(o => o.retired), e.id);
  const only = part => Object.fromEntries(L.PARTS.map(p => [p.id, p.id === part ? 'here' : 'gone']));
  assert.deepEqual(
    L.EXERCISES.filter(e => e.retired)
      .map(e => e.id)
      .sort(),
    ['bodyweight-forward-lunge', 'bodyweight-patrick-step-up', 'bodyweight-step-up'],
  );
  for (const was of L.EXERCISES.filter(e => e.retired)) {
    assert.ok(!was.unknown && L.motionOf(was) && L.howTo(was.id) && !L.OFFERED.includes(was), was.id);
    const now = L.exercise(was.id.replace('bodyweight-', ''));
    assert.ok(!now.retired && now.bare && now.load === 'pair', now.id);
    // What was logged keeps its place: the weights and the reps are read under the old name.
    const set = { kg: 5, n: 12, done: 1 };
    const w = { id: 'w', name: '', start: 1, end: 2, items: [{ id: 'i', ex: was.id, sets: [set, { ...set, kg: 0 }] }] };
    assert.ok(L.scoreHistory([w]).muscles.get('w').quads > 0, was.id);
    assert.match(L.words.setsText(w.items[0]), /5/, was.id);
  }
  const patrick = L.exercise('patrick-step-up');
  assert.equal(L.possibleAs(patrick, only('none')).id, 'patrick-step-up~body:on the floor');
  assert.equal(L.weightsFor(patrick, twoGyms()[0])[0], 1);
  assert.equal(L.nextDumbbell(1, false, twoGyms()[0]), 0);
});
test('a gym without dumbbells keeps every exercise whose weight can be left out', () => {
  const without = Object.fromEntries(L.PARTS.map(p => [p.id, /^(dumbbells|kettlebells)/.test(p.id) ? 'gone' : 'here']));
  const free = viewer('exercises.json').exercises.filter(
    m => m.optional?.includes('dumbbells') || m.optional?.includes('dumbbell'),
  );
  assert.ok(free.length >= 10, `only ${free.length}: an exercise that needs no weight got lost`);
  for (const { id } of free) {
    const e = L.exercise(id);
    assert.deepEqual(L.missing(e, without), [], id);
    // The steps say that the weight can stay away.
    if (id !== 'lateral-step-up') assert.match(L.howTo(id).steps.join(' '), /0 kg/, id);
    assert.ok(e.load === 'body' || e.bare, id);
  }
});
test('the lateral step-up begins with own weight, and the other two ask for something to hold', () => {
  const e = L.exercise('lateral-step-up');
  const way = v => L.exercise(L.versionId(e, { load: v }));
  assert.equal(way('own weight').id, 'lateral-step-up');
  assert.deepEqual(L.motionOf(e).play, ['lateral-step-up', 'bodyweight']);
  assert.deepEqual(L.motionOf(way('held in front of the chest')).play, ['lateral-step-up', 'goblet']);
  assert.deepEqual(L.motionOf(way('at the sides')).play, ['lateral-step-up', 'dumbbells']);
  assert.ok(!e.needs.flat().includes('dumbbells') && way('at the sides').needs.flat().includes('dumbbells'));
  assert.equal(way('at the sides').load, 'body', 'a weight that was logged means the same as before');
  assert.notDeepEqual(L.howTo(way('at the sides').id).steps, L.howTo(e.id).steps);
});
test('the shrug on a bench and the triceps extension go two ways, and what was logged before stays the usual one', () => {
  for (const [id, body, needs, usual, own] of [
    ['incline-shrug', 'chest on the bench', [['dumbbells'], ['bench']], 'back', 'chest'],
    ['bodyweight-triceps-extension', 'hands on a bar', [['rack', 'smith']], 'floor', 'bar'],
  ]) {
    const e = L.exercise(id);
    const other = L.exercise(L.versionId(e, { body }));
    assert.equal(L.versionId(e, { body: L.choices(e).find(c => c.id === 'body').values[0] }), id);
    assert.deepEqual(other.needs, needs);
    assert.deepEqual([other.load, other.sides, other.timed], [e.load, e.sides, e.timed]);
    assert.deepEqual(
      [L.motionOf(e).play, L.motionOf(other).play],
      [
        [id, usual],
        [id, own],
      ],
    );
    assert.notDeepEqual(L.howTo(other.id).steps, L.howTo(id).steps);
    assert.equal(L.recordId(e, other.id), other.id, 'each with its own last time and best');
  }
});
test('new versions play their own movement', () => {
  assert.deepEqual(L.motionOf(L.exercise('patrick-step-up~body:on the floor')).play, ['patrick-step-up', 'flat']);
  assert.deepEqual(L.motionOf(L.exercise('kneeling-rope-crunch~body:sitting on the heels')).play, [
    'kneeling-rope-crunch',
    'heels',
  ]);
});
test('a machine is drawn as a machine, and free weights as free weights', () => {
  const data = viewer('exercises.json');
  const all = data.exercises ?? data;
  const free = /^(barbell|dumbbells?|kettlebells?|weight plates|EZ bar|trap bar)$/;
  const machines = new Set(L.PARTS.filter(p => p.group === 'Machines').map(p => p.id));
  for (const e of L.EXERCISES) {
    const [id, variant] = L.motionOf(e).play;
    const x = all[id] ?? all.find(o => o.id === id);
    const kit = x.variants?.[variant ?? x.variant]?.equipment ?? x.equipment;
    const loose = kit.some(k => free.test(k));
    if (e.needs.some(n => n.every(p => machines.has(p)))) assert.ok(!loose, `${e.id} is a machine, drawn with ${kit}`);
    if (e.load === 'pair')
      assert.ok(loose || x.props.some(p => p.kind === 'dumbbells'), `${e.id} uses dumbbells, drawn with ${kit}`);
  }
});
test('hip thrusts and chest-supported rows: with the bar, the dumbbells and the machine, each with its own steps', () => {
  for (const [id, play] of [
    ['hip-thrust', ['hip-thrust', 'machine']],
    ['barbell-hip-thrust', ['hip-thrust', 'barbell']],
    ['chest-supported-row', ['chest-supported-row', 'machine']],
    ['dumbbell-chest-supported-row', ['chest-supported-row', 'dumbbells']],
    ['machine-back-extension', ['machine-back-extension']],
  ]) {
    const e = L.exercise(id);
    assert.deepEqual(L.motionOf(e).play.filter(Boolean), play);
    assert.ok(L.howTo(id).steps.length >= 2 && L.valuesOf(id), id);
  }
  assert.match(L.howTo('barbell-hip-thrust').steps[0], /bench/);
  assert.match(L.howTo('chest-supported-row').steps[0], /T-bar row machine/);
});
test('a gym is always called the same in Czech and in Slovak', () => {
  const other = Object.entries({ ...cs, ...sk }).filter(([k]) =>
    [cs, sk].some(all => forms(all[k]).some(x => /posil[oňn]+ov?n/i.test(x))),
  );
  assert.deepEqual(
    other.map(([k]) => k),
    [],
  );
});
test('no Czech word was left in the Slovak texts, and none asks what somebody is', () => {
  const all = [sk, json('i18n/things/sk.json'), json('exercises/equipment/sk.json')];
  // Letters that Slovak does not have, and the words that slip through most easily.
  const slips =
    /[ěřů]|\b(tenhle|tohle|jsou|jsem|není|být|taky|když|jestli|klepn\w*|zádov\w*|smaz\w*|vrátit|přid\w*|jen|asi si)\b/iu;
  // "si prihlásený": a verb in the past or a state would need to know whether it speaks to a man or a woman.
  const who =
    /\b(bol|cvičil|mal|chcel|vedel|musel|zabudol|prihlásený|odhlásený|pripravený) (si|by si)\b|\bsi (bol|cvičil|mal|chcel|prihlásený|odhlásený|pripravený)\b/iu;
  const found = [];
  (function look(v, at) {
    if (typeof v !== 'string') for (const k in v) look(v[k], `${at} ${k}`);
    else if (slips.test(v) || who.test(v)) found.push(`${at}: ${v}`);
  })(all, 'sk');
  assert.deepEqual(found, []);
});

test('every leg curl goes by the same Czech word', () => {
  const curls = Object.entries(json('exercises/names/cs.json').exercises).filter(([id]) => id.endsWith('leg-curl'));
  assert.ok(curls.length > 4);
  for (const [id, name] of curls) assert.match(name, /^Zákopy /, id);
});
