// What a person names when they report something: one number for the website and the Android app, from package.json.
import { APPLE, BUILD, STAMP, VERSION } from '../config';
import { phoneSystem } from '../data/phone';

declare const __SHELL__: boolean;
let system = '';
let store = false;
/** In doubt no link: until the phone has answered, an app counts as one from a store. */
let words = __SHELL__;
/** The phone's own Android version, '' in a browser and on an iPhone. */
export const androidNow = () => (APPLE ? '' : system);
/** "Android 16" or "iOS 27.1", '' in a browser. */
export const systemNow = () => system && `${APPLE ? 'iOS' : 'Android'} ${system}`;
let asked: Promise<void> | undefined;
/** Asked once: the phone answers later than the first drawing. */
export const learnAndroid = () =>
  (asked ??= phoneSystem().then(
    a => {
      system = a.version;
      store = a.store;
      words = a.words;
    },
    () => {},
  ));
/** Whether Google Play or the App Store updates this app. After learnAndroid(). */
export const fromStore = () => store;
/** A build for Google Play or the App Store: it may say in words where something can be paid, but not lead there. After learnAndroid(). */
export const onlyWords = () => words;
/** The script's own name tells two builds with the same number apart. */
const script = () =>
  typeof document === 'undefined' ? '' : Array.from(document.scripts, s => /app-(\w+)\.js/.exec(s.src)?.[1]).find(Boolean);
export const versionNow = () => `${VERSION} (${[BUILD, script(), STAMP].filter(Boolean).join(', ')})`;
