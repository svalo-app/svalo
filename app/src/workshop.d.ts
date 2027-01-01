/** Set by tools/build.mjs from WORKSHOP_ON in config.ts, or by "node tools/build.mjs workshop" for a trial. Asked by this name everywhere, so that the build can leave out all that stands behind it. */
declare const __WORKSHOP__: boolean;
/** Set by the build: true on the website. In the apps nothing of sync/Paying.tsx is in the build. */
declare const __PAYING__: boolean;
