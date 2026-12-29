// What a person names when they report something: one number for the website and the Android app, from package.json.
import { BUILD, STAMP, VERSION } from '../config';
import { androidPhone } from '../data/phone';

let android = '';
let store = false;
/** The phone's own Android version, '' in a browser. */
export const androidNow = () => android;
let asked: Promise<void> | undefined;
/** Asked once: the phone answers later than the first drawing. */
export const learnAndroid = () =>
  (asked ??= androidPhone().then(
    a => {
      android = a.version;
      store = a.store;
    },
    () => {},
  ));
/** Whether Google Play updates this app. After learnAndroid(). */
export const fromStore = () => store;
/** The script's own name tells two builds with the same number apart. */
const script = () =>
  typeof document === 'undefined' ? '' : Array.from(document.scripts, s => /app-(\w+)\.js/.exec(s.src)?.[1]).find(Boolean);
export const versionNow = () => `${VERSION} (${[BUILD, script(), STAMP].filter(Boolean).join(', ')})`;
