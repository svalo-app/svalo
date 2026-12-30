// The page title and every screen read the name from here.
export const APP_NAME = 'Svalo Custom';
/** Set by the build: true inside the Android app, false in the browser. */
declare const __SHELL__: boolean;
/** Set by the build: true inside the iPhone app, which is a shell too. */
declare const __APPLE__: boolean;
/** Set by the build from android-host.txt: the official server. */
declare const __HOME__: string;
/** Set by the build from android-link.txt: the address that brings a sign-in back from the browser. */
declare const __LINK__: string;
/** Set by the build from android-news.txt: where an app that somebody built looks for a newer file of itself. */
declare const __NEWS__: string;
/** Set by the build from feedback-host.txt: the server of those who make the app. */
declare const __MAKERS__: string;
/** Set by the build, only for an app that somebody built: "custom a1b2c3d4e5 changed", see tools/stamp.mjs. */
declare const __STAMP__: string;
/** Set by the build from intervals-id.txt: the number intervals.icu gave this app. '' = not registered, and nothing about it is shown. */
declare const __INTERVALS__: string;
/** Set by the build from package.json: one number for the website and the Android app. */
declare const __VERSION__: string;
declare const __BUILD__: number;
/** The page where people make a movement for their own exercise. On for everybody. This word is the whole switch: with false, nothing of it is in the build. */
export const WORKSHOP_ON = true;
export const SHELL = typeof __SHELL__ !== 'undefined' && __SHELL__;
/** The iPhone app. It has no lock screen logging, no backup by Google and gets every new version from the App Store, see ios/README.md. */
export const APPLE = SHELL && typeof __APPLE__ !== 'undefined' && __APPLE__;
/** Where the Android app begins. Which server it talks to now is serverNow() in sync/address.ts. */
export const HOME = typeof __HOME__ === 'undefined' ? '' : __HOME__;
/** Where the browser hands a sign-in back to the Android app, see sync/browser.ts. '' = never, then a code from the website is typed. */
export const LINK = typeof __LINK__ === 'undefined' ? '' : __LINK__;
/** The Android app's id. The official one is app.svalo. An app you give to others needs one of its own, for good: here, in capacitor.config.json and in android/app/build.gradle. */
export const APP_ID: string = 'app.svalo.custom';
/** Only the official app asks the official server for newer versions of itself. An app somebody built has to have an id of its own. */
export const OFFICIAL = APP_ID === 'app.svalo';
/** '' = the server the person signed in to. The official app asks the official server, whatever stands here. */
export const NEWS = OFFICIAL || typeof __NEWS__ === 'undefined' ? '' : __NEWS__;
/** Who gets feedback from an app that somebody built, and from people on somebody else's server, unless they choose otherwise (feedback/makers.ts). It is asked for nothing else, and only when somebody sends something. '' = only the owner of the server. */
export const MAKERS = typeof __MAKERS__ === 'undefined' ? '' : __MAKERS__;
/** '' in the official app. */
export const STAMP = typeof __STAMP__ === 'undefined' ? '' : __STAMP__;
/** Read by whoever makes the official app. An app somebody built has no such address until its maker writes one here. */
export const CONTACT = OFFICIAL ? 'ahoj@svalo.app' : '';
/** What happens with people's data at the official server and in its app. Somebody else's server has an operator of its own, who writes their own. */
export const PRIVACY = OFFICIAL && LINK && (SHELL || globalThis.location?.origin === HOME) ? new URL('/privacy', LINK).href : '';
/** Where the source of this very app is. Whoever offers a changed Svalo to others owes them theirs, so it is their address that belongs here. '' = no link. */
export const SOURCE: string = 'https://github.com/svalo-app/svalo';
export const INTERVALS = SHELL && typeof __INTERVALS__ !== 'undefined' ? __INTERVALS__ : '';
export const VERSION = typeof __VERSION__ === 'undefined' ? 'test' : __VERSION__;
/** Counted up with every build, for finding faults. */
export const BUILD = typeof __BUILD__ === 'undefined' ? 0 : __BUILD__;
/** Where the tabs stand on a wide screen: at the side, on top, or below as on a phone. */
export const WIDE_TABS: 'side' | 'top' | 'below' = 'side';
export const BAR_KG = 20; // a set without its own bar weight was logged with this one
export const BODY_KG = 80; // until the person sets their own
/** Muscle style for everybody who has not picked one, a key of STYLES in body-viewer. Fibers and tendons. */
export const STYLE = '5';
/** Seconds. 0 = what suits the exercise. */
export const REST_CHOICES = [0, 60, 90, 120, 180];
