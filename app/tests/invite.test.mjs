// Which browsers can make a passkey, and what counts as a newer Android app.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

const { insideApp, usualBrowser, newestIn } = L;
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 16; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile';
const REAL = {
  'Safari on an iPhone': `${IOS} Version/26.1 Mobile/15E148 Safari/604.1`,
  'Chrome on an iPhone': `${IOS} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`,
  'Chrome on Android':
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
  'Samsung Internet':
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36',
  'Firefox on Android': 'Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0',
  'Chrome on Windows':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
};
const INSIDE = {
  'an iPhone app that says nothing': `${IOS} Mobile/15E148`,
  'Messenger on an iPhone': `${IOS} Mobile/22H20 [FBAN/MessengerLiteForiOS;FBAV/530.0;FBDV/iPhone15,2]`,
  'Instagram on an iPhone': `${IOS} Mobile/22H20 Instagram 408.0.0 (iPhone15,2; iOS 18_7; cs_CZ)`,
  'an Android app that says nothing': `${ANDROID} Safari/537.36`,
  'Messenger on Android': `${ANDROID} Safari/537.36 [FB_IAB/Orca-Android;FBAV/530.0;]`,
};
test('a chat app with a browser of its own is told apart from real browsers', () => {
  for (const [what, agent] of Object.entries(REAL)) assert.equal(insideApp(agent, false), false, what);
  for (const [what, agent] of Object.entries(INSIDE)) assert.equal(insideApp(agent, false), true, what);
  assert.equal(insideApp(`${IOS} Mobile/15E148`, true), false, 'on the home screen of an iPhone the word is missing too');
  assert.equal(usualBrowser(INSIDE['Messenger on an iPhone']), 'Safari');
  assert.equal(usualBrowser(INSIDE['Messenger on Android']), 'Chrome');
});
test('the Android app is offered only when the server describes it properly', () => {
  const id = 'app.svalo.custom';
  assert.deepEqual(newestIn({ id, versionName: '1.1.50', versionCode: 50, size: 9 })?.versionCode, 50);
  for (const o of [
    null,
    'not found',
    {},
    { id, versionName: 1, versionCode: 1, size: 1 },
    { id, versionName: '1', versionCode: '1', size: 1 },
    // Another app would be installed beside this one.
    { versionName: '1', versionCode: 1, size: 1 },
    { id: 'com.example.other', versionName: '1', versionCode: 1, size: 1 },
  ])
    assert.equal(newestIn(o), null);
});
