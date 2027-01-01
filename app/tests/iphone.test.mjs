// The iPhone app: its parts fit the pages, and the pages do on it what an iPhone can. The Swift part is tried by ios/xcode/App/WalkTests, on a Mac.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { build } from 'esbuild';
import { versionFor } from '../ios/build.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const json = f => JSON.parse(read(f));

test('Android and iPhone use the same versions of the plugins', () => {
  const [ours, theirs] = [json('package.json'), json('ios/package.json')];
  const all = { ...ours.dependencies, ...ours.devDependencies };
  for (const [name, version] of Object.entries({ ...theirs.dependencies, ...theirs.devDependencies }))
    if (name !== '@capacitor/ios') assert.equal(version, all[name], name);
  assert.equal(theirs.dependencies['@capacitor/ios'], all['@capacitor/core']);
});

test('Swift packages: one from GitHub, at a commit that is written down, and nothing newer is taken', () => {
  const at = 'ios/xcode/App/App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved';
  const { pins } = json(at);
  assert.deepEqual(
    pins.map(p => [p.identity, p.state.version, /^[0-9a-f]{40}$/.test(p.state.revision)]),
    [['ion-ios-filesystem', '2.0.1', true]],
  );
  assert.match(read('../.github/workflows/iphone.yml'), /xcodebuild test [^#]*-onlyUsePackageVersionsFromResolvedFile/);
});

test('a version that Apple takes', () => {
  assert.equal(versionFor('0.3.1-2', 77), 'MARKETING_VERSION = 0.3.1\nCURRENT_PROJECT_VERSION = 77\n');
  assert.match(versionFor('0.3.1', 77, '4'), /CURRENT_PROJECT_VERSION = 77\.4\n/);
  for (const bad of [
    ['0.3', 77],
    ['0.3.1', undefined],
    ['0.3.1', 77, '0'],
    ['0.3.1', 77, '1; rm'],
  ])
    assert.throws(() => versionFor(...bad));
});

test('every part of the phone that the pages ask for is in the Swift code', () => {
  for (const [name, methods] of Object.entries({
    RestAlarm: ['set', 'clear', 'awake', 'ring'],
    Phone: ['iphone', 'copySecret'],
    SignIn: ['open'],
  })) {
    const swift = read(`ios/xcode/App/App/Svalo/${name}Plugin.swift`);
    assert.ok(swift.includes(`let jsName = "${name}"`));
    for (const m of methods) {
      assert.ok(swift.includes(`CAPPluginMethod(name: "${m}"`), m);
      assert.match(swift, new RegExp(`@objc func ${m}\\(_ call: CAPPluginCall\\)`));
    }
  }
});

const calls = [];
let answer = async () => ({});
globalThis.window = globalThis;
globalThis.document = { addEventListener() {} };
let opened = _ => {};
globalThis.Capacitor = {
  PluginHeaders: ['RestAlarm', 'Phone', 'SignIn', 'App', 'Filesystem'].map(name => ({
    name,
    methods: [
      ...[
        'set',
        'clear',
        'awake',
        'ring',
        'iphone',
        'open',
        'writeFile',
        'readFile',
        'deleteFile',
        'rename',
        'mkdir',
        'readdir',
      ].map(m => ({ name: m, rtype: 'promise' })),
      { name: 'addListener', rtype: 'callback' },
    ],
  })),
  nativePromise: async (p, m, o) => {
    calls.push([p, m, o]);
    return answer(p, m, o);
  },
  nativeCallback: (_p, _m, _o, f) => {
    opened = f;
    return Promise.resolve('1');
  },
};
const out = await build({
  entryPoints: [new URL('../src/data/phone.ts', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')],
  bundle: true,
  write: false,
  format: 'esm',
  define: { __SHELL__: 'true', __APPLE__: 'true' },
});
const phone = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString('base64')}`);
const soon = () => new Promise(f => setTimeout(f, 5));

test('signing in: back with the address, closed, or Safari itself', async () => {
  const [came, gone] = [[], []];
  await phone.onAddress(url => came.push(url));
  const go = async a => {
    answer = a;
    await phone.openToSignIn('https://my.example/#app=x', 'https://back.example/app', () => gone.push(1));
    await soon();
  };
  await go(async () => ({ url: 'https://back.example/app#code=1' }));
  assert.deepEqual([came, gone], [['https://back.example/app#code=1'], []]);
  assert.deepEqual(calls.at(-1), ['SignIn', 'open', { url: 'https://my.example/#app=x', back: 'https://back.example/app' }]);
  await go(async () => ({ outside: true }));
  assert.equal(gone.length, 0, 'the way back may still come as a link');
  opened({ url: 'https://back.example/app#code=2' });
  assert.equal(came.length, 2);
  await go(async () => ({}));
  await go(async () => {
    throw new Error('no browser');
  });
  assert.equal(gone.length, 2);
});

test('the phone rings, and says that the rest is over', async () => {
  answer = async () => ({ version: '27.1' });
  calls.length = 0;
  await phone.alarmIn(1000.4, 'Rest timer', 'Rest is over');
  assert.deepEqual(calls, [['RestAlarm', 'set', { ms: 1000, name: 'Rest timer', over: 'Rest is over' }]]);
  assert.equal(phone.ringPhone(), true);
  await soon();
  assert.deepEqual(calls.at(-1).slice(0, 2), ['RestAlarm', 'ring']);
  assert.deepEqual(await phone.phoneSystem(), { version: '27.1', store: true, words: true });
});

test('an older window that closes late does not end the newer sign-in', async () => {
  const gone = [];
  const waiting = [];
  answer = () => new Promise(f => waiting.push(f));
  const go = n => phone.openToSignIn('https://my.example/#app=x', 'https://back.example/app', () => gone.push(n));
  await go(1);
  await go(2);
  waiting[0]({});
  await soon();
  assert.deepEqual(gone, []);
  waiting[1]({});
  await soon();
  assert.deepEqual(gone, [2]);
});

test("the iPhone's backup finds the training only after a yes, and an empty file after a no", async () => {
  const files = new Map();
  const at = (directory, path) => `${directory}/${path}`;
  answer = async (p, m, o) => {
    if (p !== 'Filesystem') return {};
    const name = at(o.directory, o.path ?? o.from);
    if (m === 'writeFile') files.set(name, o.data);
    else if (m === 'mkdir') return {};
    else if (!files.has(name)) throw new Error('not there');
    else if (m === 'readFile') return { data: files.get(name) };
    else if (m === 'deleteFile') files.delete(name);
    else if (m === 'rename') {
      files.set(at(o.toDirectory, o.to), files.get(name));
      files.delete(name);
    }
    return {};
  };
  // Swift marks Library/NoCloud, and Documents is what the backup takes.
  assert.match(read('ios/xcode/App/App/Svalo/Backup.swift'), /for name in \["NoCloud", "WebKit", "Cookies", "HTTPStorages"\]/);
  const taken = () => [...files].filter(([name]) => !name.startsWith('LIBRARY_NO_CLOUD/'));
  await phone.writeCopy('second copy');
  assert.equal(await phone.readCopy(), 'second copy');
  await phone.writeCloud(() => '');
  assert.deepEqual(taken(), [], 'not asked is a no');
  calls.length = 0;
  await phone.writeCloud(() => 'training');
  assert.deepEqual(taken(), [['DATA/backup/svalo.json', 'training']]);
  const written = calls.filter(([, m]) => m === 'writeFile').map(([, , o]) => o.directory);
  assert.deepEqual(written, ['LIBRARY_NO_CLOUD'], 'the unfinished file is out of reach too');
  assert.equal(await phone.readCloud(), 'training');
  await phone.writeCloud(() => '');
  assert.doesNotMatch(taken()[0][1], /training/);
  await phone.forgetFiles();
  assert.deepEqual(
    [...files.keys()].filter(n => n.includes('svalo-copy')),
    [],
  );
});
