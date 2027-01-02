# Svalo, the app

A web app that installs from the browser, and the same files inside an Android app. Works without a connection and without an account. The name is only in `src/config.ts` and the Android project.

What changed in each version: [CHANGELOG.md](CHANGELOG.md).

## Commands
Needs Node 22 or newer (24 for the Android app) and the folder `../body-viewer` beside this one.

| Command | Does |
|---|---|
| `npm ci` | Once, and after `package-lock.json` changed |
| `npm run dev` | Shows `dist/` on http://localhost:8080. `API=http://localhost:8787 npm run dev` also uses a server |
| `npm run check` | Types and code style |
| `npm test` | Rules, saving, sync, texts, sources, code rules. Two to three minutes, most of it several phones talking to each other. One file: `node --test tests/plates.test.mjs`. Which tests use a function: `grep -l restFor tests/*.test.mjs` |
| `npm run test:ui` | Uses the built app like a person, in a phone-sized Chromium, and saves a picture of every screen. All of it takes about 8 minutes, `npm run test:ui offline` runs only matching ones, `npm run test:ui list` shows their names. Build first. Needs Playwright: `PLAYWRIGHT=<its folder>` if it isn't installed here |
| `npm run test:sizes` | Opens every screen and sheet once on eleven sizes of phone, from a closed foldable to half a screen, with the camera, Android's own buttons, large letters and other languages, and looks for what is cut off, covered or out of reach. About 2 minutes. `npm run test:sizes split` runs matching ones, `SHOTS=<folder>` keeps the pictures. A new screen has to be added to its list, otherwise it stops and says so |
| `npm run test:phones <svalo-server>` | Taking Turns with three phones against the real server program: a lost connection, a restart, somebody leaving. About 15 s |
| `npm run build` | Types, then `dist/`: the web version, to be published as a folder |
| `SVALO_INTERVALS=4242 node tools/build.mjs shell`, then `node tests/ui/intervals.mjs` | Tries the connection to intervals.icu against a made-up one. Such a build lies in `dist-trial/` and is never published |
| `npm run build:shell` | The pages of the Android app, `dist-shell/`. The app itself: see below |

## What is where
| Folder in `src/` | Holds |
|---|---|
| `workout/` | Logging, plan editor, picker, start screen. Rules without drawing: `plan`, `weight`, `score`, `suggest`, `complement` (what is missing), `defaults` (rest, warm-up, pairing from research) |
| `gym/` | Equipment, bars, pulley ratios. Every change goes through `edits.ts`, so it can be taken back |
| `exercises/` | List, versions, description, where muscle values come from (`origins.ts`). What each movement was compared with: `compared.ts`, its list is made by `node tools/compared.mjs` after every new body-viewer, a test says when it is old. How it is done: `howto.json` in English, other languages in `names/` and `steps/`, see "Languages". Exercises people make: `own.ts` what they are, `made.ts` what is done with them, `OwnScreen.tsx` the form. `exercise(id)` knows them all, ours, theirs and those of a client or a sender; lists to pick from use `offered()`. The small picture beside a name lies in `assets/pictures.json`, drawn by `node tools/pictures.mjs [ids]` after a movement is new or changed; `kinds.ts` says which equipment button it stands under |
| `body/`, `history/`, `library/`, `settings/` | One feature each |
| `plans/` | Plans by goal. `goals.ts` holds what each goal needs, `build.ts` the rule that adds goals up, `fit.ts` swaps what a gym lacks |
| `focus/` | What matters to somebody. `focus.ts` the rule without drawing: levels from goals and taps, marks, the order. It never touches colours, scores, records or the verdict "stronger" |
| `together/` | Taking Turns: several people on one phone, or with a phone each. `registers.ts` what phones in sync share and how it joins, `seal.ts` the lock, `room.ts` the way to the server, `PhoneEach.tsx` and `JoinScreen.tsx` the screens. `turns.ts` whose turn it is, `bar.ts` the bar and its plates, `plates-rule.js` which plates to use, `buddies.ts` who trained along, `hand.ts` their sets as a link |
| `face/` | The kettlebell with glasses. `draw.ts` turns a look (a few numbers) into shapes, `places.ts` holds the look and the short movement of each place, `follow.ts` the one under a search, `Kettlebell.tsx` puts them on a screen. A new place: a line in `places.ts`, `<Kettlebell place=… />` in the screen, and the screen's name in `tests/face.test.mjs` |
| `running/` | Runs beside the lifting, a note about the legs and no training. `rule.ts` hours and days without drawing, `legs.ts` the leg part of a plan, `runs.ts` what the buttons change |
| `hurts/` | "This hurts today". `parts.ts` the rule without drawing, `today.ts` the answer kept on this phone, `told.ts` what a finished workout says of it for a coach, `CoachLine.tsx` the question and the line there, `joints.json` what each movement does with seven joints, made outside the app |
| `feedback/` | Reports and messages, to the owner of the server (`outbox.ts`) or to those who make the app (`makers.ts`). A report never shows a person's words: `i18n/known.ts` recognises the app's own texts and covers all others, `trail.ts` keeps the list of screens that may be drawn (`OPEN`) and steps as keys, `seen.ts` the fixed list of details (`FACTS`), `picture.ts` writes the page anew from a list of allowed parts. A field for a person's words needs nothing. `data-own` covers something the app wrote itself, such as body weight; `data-app` shows a text that `known.ts` cannot recognise |
| `sync/` | Account, sync, coach (`coaching.ts` the rules, `coach.tsx` the screens, `ClientPast.tsx` a client's last times and one exercise over time), AI, app updates (`update.ts`, the notice is `settings/UpdateCard.tsx`). Follows `docs/api.md` |
| `exchange/` | Workouts from Garmin (`.fit`, `.zip`), Strong and Hevy (`.csv`), and saving a table. Sets to intervals.icu: `intervals.ts` converts and compares, `intervals-link.ts` holds the key and asks, `IntervalsScreen.tsx` shows it. `known.json` says which of their exercises is which of ours |
| `data/` | Records and how they are kept on the phone |
| `i18n/` | All texts: `en.json`, `cs.json`, `sk.json`, names of muscles and equipment in `things/`. `languages.ts` lists the languages, see "Languages". The Czech is **not yet read as a whole by a Czech speaker**; Slovak likewise, not yet read by a Slovak speaker |
| `shared/` | State, navigation, common controls |
| `styles.css` | Only the order of the styles. The rules stand beside the screens they draw, `workout/workout.css` and so on; what several folders use is in `shared/parts.css`, bare elements in `shared/base.css` |
| `theme.css` | The only file with colours. The accent somebody chooses: `shared/accent.ts` works out text, edge and tab mark for it, `settings/AccentChoice.tsx` is the setting |

## Adding a setting
1. **Does it follow the person or stay on this device?** What they decided about their training follows them (`OwnSettings` in `src/data/state.ts`). What depends on the screen or the phone stays (`DeviceSettings`, and its name in `DEVICE` below it). Anything missing in `DEVICE` goes to the server.
2. `fresh()` in the same file gives what a new person starts with. An old record lacks the setting, so a missing one has to mean the same. If only certain values make sense, name them in `KNOWN_LOOKS`: the first one stands in for anything else.
3. To switch a setting that follows the person off, save `false`. A deleted one changes nothing on the other phone, which then switches it on again.
4. The switch goes on a page in `src/settings/SettingsScreen.tsx`. On a page with a picture at the top (`Preview.tsx`) the picture has to change with it.
5. Its words in `en.json`, `cs.json` and `sk.json`.
6. Does it change how something is counted, or what a coach or an AI is told? Then the server has to know it too, see `server/src/training/`.
7. Tests: what an old record and a strange value give (`tests/data.test.mjs`), the rule it changes, and a walk in `tests/ui/settings.mjs`.

## The Android app
`android/` and `capacitor.config.json` belong to git: icon, start screen, plugins and the app id `app.svalo.custom`. The official app is `app.svalo`. Before you give your build to anybody, choose an id of your own and keep it: it can never change once people have the app. It stands in `src/config.ts`, `capacitor.config.json` and `android/app/build.gradle`, and `tests/address.test.mjs` compares them. The pages and the plugin list are copied in by every build and stay out of git.
- To build it you need Node 24, Java 21 and the [Android SDK](https://developer.android.com/studio), with `ANDROID_HOME` set to its folder. Here: `npm ci`, `npm run build:shell`, `npx cap sync android`. Then in `android/`: `./gradlew assembleDebug` (`gradlew.bat` on Windows). The first time fetches a lot. The file to install is `android/app/build/outputs/apk/debug/app-debug.apk`.
- That file is signed with a key that only your computer has, and Android takes a newer version only with the same key. For an app you give to others make [a key of your own](https://developer.android.com/studio/publish/app-signing) and keep it safe, then `./gradlew assembleRelease` and sign the file with it. Raise `version` and `build` in `package.json` each time.
- `RestAlarm.java` rings when a rest ends while the phone is locked or another app is open, and keeps the screen on during a workout. It needs no question to the person. `adb logcat -s RestAlarm` shows whether it rang, `adb shell dumpsys audio | grep AudioHardening` whether Android muted it.
- `Timer.java` wakes the alarm in two ways at once, the first one counts: a timer that keeps the phone awake for the rest, and an exact alarm. The alarm alone is not enough: a phone that lies still falls into deep sleep within a few minutes from Android 15 on and holds it back, and Android 12 and 13 refuse it without a permission. Whatever fails around it is caught in `Safe.java`, never the workout.
- `WorkoutService.java` is the one service and the one notification during a workout. During a rest it always runs, because Android 17 mutes an app that is not on the screen and has no service; Android 8 to 12 show its silent countdown, newer ones only if notifications are allowed for Svalo. With "Log from the lock screen" switched on it runs for the whole workout and logs sets. `Round.java` keeps the taps until the page has saved them, `LockLog.java` connects both, `Bell.java` is the one alarm. `gradlew :app:testDebugUnitTest` tests it with the code of every Android from 8 to 17, `PICTURES=<folder>` also saves what it looks like. The page's side: `npm run build:shell`, then `node tests/ui/lock.mjs`, and `node tests/ui/ring.mjs` for a rest that goes on after a restart.
- `Phone.java` tells the page the real Android version for reports. Browsers call every Android 10, so the website names no version of the system, only the browser's.
- What differs from the web version is behind `SHELL` in the code: Back button, a copy of the data as a file, the share sheet, sign-in through the browser instead of a passkey of its own.
- **Which server:** `android-host.txt` holds one line, `https://my.svalo.app`, the official server. Write your own there, and pages and manifest follow. Whoever has the app can also type another one: "My server has another address" beside the sign-in code. For trying things out take a server on your own computer, `http://10.0.2.2:8787` from the virtual phone, never the official one.
- `SOURCE` in `src/config.ts` is the address of the source of exactly this app, shown under Help and about. The licence asks for it from everybody who offers a changed Svalo to others. Empty would mean no link, and a test refuses that.
- `android-link.txt` holds the address that brings a sign-in back from the browser, `https://svalo.app/app`. It needs a host of its own: a browser keeps links within one site to itself. That host needs the same `assetlinks.json` as the server, online before the app that names it, because Android 11 and older verify all hosts of an app together. An empty file switches it off, and the app asks for a code from the website. **Here it is empty,** because `svalo.app` lets only the official app take its links. With a second host of your own, write its address there and into `SVALO_APP_LINK` on your server.
- `svalo-app.json` and `svalo-app.apk` beside a server's website are the newest version. The file names its app id (`"id":"app.svalo.custom"`), and any other is ignored. What Google Play has installed looks for neither. The official server is asked first and the person's own second, so nobody can hide a repair behind a higher number. A file from another server is named as such, and its offer goes away with the server.
- "Look for new versions" in Settings (Android app only) switches all of this off, here and in Java: no question for the file or for newer pages, at a start, on return or every hour. "Look now" asks once, and what is larger than 3 MB still waits for a tap of its own. What is here already starts as always. "Update needed to sync" stays, because the server says it with a sync. `Web.java` keeps the switch as well (`quiet`), because it looks without the page. So a repair of a broken page doesn't come by itself then, the switch says so. A browser looks for its own newer files whatever anybody sets, so the website has no switch.
- `feedback-host.txt` holds the server of those who make the app. People with an app that somebody built, or on somebody else's server, choose who gets their feedback, and these makers are the default (`src/feedback/makers.ts`). In the official app it is the way of everybody who is not signed in. Only a tap on Send asks that server for anything, and a report that could not go is tried again. It gets no name, and a picture only if the person adds it. A browser names the website that a report comes from (`Origin`), and the server does not keep it. Empty: only the owner of the server. The server has to take such reports (`SVALO_OPEN_REPORTS`). A page or server on `http:` is a trial, and nothing of it goes there. Walk: `npm run test:makers <svalo-server>`.
- An app with another id says in its version what it was built from: `custom a1b2c3d4e5`, with `changed` if something in `app/` or `body-viewer/` differs, `zip` from a ZIP of GitHub, or `custom no commit` (`tools/stamp.mjs`). GitHub writes the commit into `commit.txt` when it packs a ZIP. It is a hint, anybody can write anything there.
- `android-news.txt` is for an app that somebody else builds: the address where a newer file of it lies, such as `https://example.com/app`, without a / at its end. There the app asks for `svalo-app.json` (`id`, `versionName`, `versionCode`, `size`) and offers `svalo-app.apk`. The answer has to come from that very address, one that leads elsewhere is not followed (GitHub's "latest" release does that). Empty: the server the person is signed in to. The official app ignores the file.
- An app with another id than the official one asks the official server for nothing by itself, and calls itself "own build" in the list of devices. It is named "Svalo Custom" (`APP_NAME` in `src/config.ts`, `app_name` in `res/values/strings.xml`, `appName` in `capacitor.config.json`) and has the kettlebell with the eye patch as its icon (`res/drawable`, `assets/icons`), so that nobody takes it for the official one. Please give it a name and an icon of its own when you share it.

### Google Play
The same app with the same pages, only packed as a bundle: `gradlew :app:bundleRelease -Pplay`, `app-release.aab`. `-Pplay` changes one line of the manifest, `app.svalo.play`: `true` in the bundle, `false` in the file for the website. Read it with `bundletool dump manifest --bundle=…` and `aapt2 dump xmltree --file AndroidManifest.xml …`. A bundle without `-Pplay`, or a file for the website with it, isn't built. `Phone.java` tells the pages (`onlyWords()` in `shared/version.ts`): Google's rules allow no link from there to paying elsewhere, and an app without the line takes itself for the one from Google Play. That build, and any other that Play installed, never offers a file (`sources()` in `sync/update.ts`). Nothing in the app leads to paying or giving money, `tests/address.test.mjs` looks for it. Feedback without an account goes by the person's own mail app to `CONTACT` in `src/config.ts`. In Play's console the app has to be signed with the same key as the file on the website, otherwise neither can follow the other and `assetlinks.json` needs a second fingerprint.

### F-Droid, for later
Nothing is built for it. A copy that F-Droid installed has to behave like one from Google Play: nobody is offered a file. `Phone.java` and `fromStore()` know only `com.android.vending`. Before it goes there, read F-Droid's rules about programs that replace parts of themselves, because of the web part.

### The app that updates its web part
The official app replaces its pages by itself, also when it came from Google Play. Everything else (Java, plugins, permissions) needs a new file or the store.

| Number | Means |
|---|---|
| 1.2.18 | An Android app that was built. The website has the same number |
| 1.2.18-1, 1.2.18-2 | Newer pages for exactly that app. The one with a dash is NEWER. -10 comes after -9, and there is never a -0 |
| 1.2.19 | The Android part changed: a new file, new pages begin anew |

- `Web.java` is what the page may say (look, start, I am up, a workout is open, back): never an address, a path or a file. It looks by itself 10 s after a start, so that a repair arrives although a page is broken, unless "Look for new versions" is off. `WebFetch.java` brings only what changed, more than 3 MB only without a paid connection or after a tap. `WebList.java` reads the signed list and refuses everything it doesn't know. `WebParts.java` decides what starts.
- New pages start at the next opening or with the tap on "Update", never during a workout. A workout counts as open until the page says that it is over, or for six hours after the page last said that it is open (it repeats that while the app is used), and for as long as the workout stands on the lock screen. Without that limit a page that breaks during a workout could never be repaired (`BUSY_MS`). The workout itself stays in every case. They have to say "I am up" (`standsUp` in `src/data/web-part.ts`, two seconds after the first screen without a fault). Two starts or 20 seconds without it: the pages before come back, one more try after six hours, then never again.
- The page offers "Update" only for pages that are neither the ones running (Java counts them as waiting until they are up) nor ones that did not start here (`pagesFailed`, on this phone only). Java tries those once more by itself.
- Android tells the page the kind of connection only with a permission that this app does not have, so nobody's connection counts as free. Java doesn't tell the page that it left something large on the server either. The page therefore reads the list itself, only to say the size and to offer "Get it now" (`large` in `src/data/web-part.ts`); whether the list is to be believed is still decided in Java, after the tap.
- `tools/packed.mjs` packs everything: gzip writes the system it ran on into byte 9, and one other byte gives a file another name, so phones would fetch all 3D files again.
- The page can write files of the app, so its folder is not trusted: at every start Java checks the signature and the hashes of all html, js and css, the large files afterwards.
- "Back to the installed version" is in What is new. After it nothing newer starts until there is a higher number.
- An app somebody else builds, and one without a key in `web-key.txt`, has none of this.

The tools that pack and sign such pages belong to publishing the official app and are not in this repository.

## On an iPhone
Svalo for iPhone is a web app on the Home Screen (`settings/PhoneApp.tsx`, `npm run test:ui iPhone`). `my.svalo.app/#iphone` opens the steps at once, for the button on svalo.app.
- Safari and the Home Screen keep separate data, by Apple's design (WebKit bug 181849), and Safari may delete what a page saved after a week without a visit. So the first screen offers the steps before anything is logged, and people with workouts in Safari get a file to take along.
- The source of an app for the App Store is in [ios/](ios/README.md). It is on hold, was never built and has no release planned.
- No page can add itself on an iPhone. The step to the share button follows Safari's version (`shareIn`): Safari 27 has it in the menu left of the address, 26 behind three dots. Since 26 the list is short at first: "View More", an arrow down, opens the rest (seen on a real iPhone on 30 December 2026). Chrome and Firefox have Share in the address bar. When Apple moves it again, change it there. Button names are those of Apple's guide in each language.
- A download inside the Home Screen app opens a page without a way back (WebKit bugs 236943, 290847), so files go to the share sheet there.
- A page that is not on the screen cannot ring or set an alarm. Only a push from a server could, with a question to the person first: not built.
- iPads call themselves Macs and get no steps yet.

## Which server
A website talks only to the server it came from. The Android app begins with the official one and can be used with any other. The rules:
- `sync/address.ts` is the only place that knows the address. It lies with the sign-in (`account/me`, `at`), and in `account/server` while nobody is signed in. It is typed beside the pairing code: https only, no path, no name in it. The whole address is shown before anything is sent there, and it changes only after the code was right.
- `Speaker` in `sync/api.ts` is address and sign-in in one thing, so a sign-in can't go to another server, also not a sign-out that waits (`account/owed`, one for each). A sign-in without an address is never sent.
- No request follows a redirect: `redirect: 'error'` in the page, `disableRedirects` in the phone's own requests.
- Another server is only possible after signing out. The question "keep or clear" compares server and account, because the same id elsewhere is somebody else.
- What belongs to the last server never reaches the new one: changes to shared gyms, messages to its owner (also one written while nobody was signed in), coaches somebody was asked about, the wish to stay nameless. What was never sent is counted first, and Cancel leads back. Workouts, templates and settings go along if the person says so.
- **Moving from one's own server to the official one** (`sync/MoveScreen.tsx`, `move` and `endMove` in `sync/account.ts`): the same change as signing out, keeping everything and signing in there, as one screen in the Android app. The phone carries the data, the servers never talk. The old sign-in waits in `account/moved` until every record was taken by the new server and the person said what becomes of the old copy. The app never deletes that copy: this phone locks it (`sync/moved.ts`, from server 0.3.5; before it offers that, it compares the number of records at both and names what never got here), signs out there, or opens the old website. A locked copy only lets its devices read. They say so on Home and in the account, keep what is new, and any of them opens it again with one tap. Deleting it after 30 days is confirmed there, with a passkey, the spare key or the password. The new address is only ever shown as text, because whoever held an unlocked phone may have written it.
- A shared gym chosen there becomes a private one with the same id, because workouts name it.
- The app's own copies hold the address (`server`), a file somebody saves does not. Shared gyms from a file are asked for anew.
- A newer Android file is looked for at the official server first, then at the own one (`sources()` in `sync/update.ts`). The requests carry the name "Svalo" and nothing about the phone.
- **Signing in** (`sync/browser.ts` in the app, `sync/LetIn.tsx` on the website, "The Android app through the browser" in the server's `docs/api.md`): the app keeps a secret in `account/round`, opens `/#app=<its hash>` in the browser, and takes a code only by the verified link in `android-link.txt`, only while its own round is open, and only to the server the round began with. A foreign code ends nothing. Confirming works the same way with `&as=<person>`, and whatever was asked for goes on by itself (`confirmed` in `sync/account.ts`). Before a confirmation the sheet `ToBrowserSheet` says where the browser leads, for everything that goes through `confirmed`. If Android closed the app meanwhile, it opens the screen the question came from, and the tap is made once more. It is offered where `GET /api/ways` says `app: true`, which needs `SVALO_APP_LINK` on the server. Everywhere else a code is typed, and "Get the code" opens `/#code` there. `npm run test:browser` tries it with a real server, `tests/browser.test.mjs` with hostile links.
- `npm run test:servers` tries it with two real servers, `tests/hostile-server.test.mjs` a server that lies and an app killed at every step of a move.
- `npm run test:older <svalo-server> <dist of an older app>`: two devices of one person, one with the older pages. What only the newer app knows has to come through a save in the older one. Add every new optional field there.
- An address people use has to keep working: a signed-in app never moves by itself when `android-host.txt` changes.

## Languages
Two works, apart from each other. The app itself comes first. The names of exercises and equipment are the second one and can wait. Whatever is missing is shown in English, so a part of a translation is welcome.

| Order | What | File, `sk` for Slovak | Entries |
|---|---|---|---|
| 1, must have | `first`: tabs, buttons, headings and labels | `src/i18n/sk.json` | about 700 |
| 2 | `app`: the rest of the app, explanations and messages | The same file | about 1,850 with the first ones |
| 3 | `things`: muscles, looks, colours | `src/i18n/things/sk.json` | about 75 |
| Apart | `equipment`: equipment, its groups and those of variants | `src/exercises/equipment/sk.json` | about 80 |
| Apart | `names`: exercises and the choices of their versions | `src/exercises/names/sk.json` | about 600 |
| Apart | `steps`: how they are done | `src/exercises/steps/sk.json` | about 500 |

To add one:
1. `npm run -s missing sk first > first.txt` writes what is still missing, in English and in the shape of the file. The other words of the table work the same. Translate the right-hand side, leave the ids and blanks such as `{n}`. A text with a number has every form the language counts with.
2. Put it into the file, and add the language to `src/i18n/languages.ts`: the app to `APP_LANGUAGES` once `first` is complete, equipment to `EQUIPMENT`, exercises to `EXERCISE_LANGUAGES`. One without the others is fine.
3. `npm run missing sk` counts what is done and names every mistake. `npm test` finds the same ones.

- Settings, Language has one choice for the app and one for exercises and equipment. The second starts with "Same as the app" (`exerciseLanguage`, on this device only).
- What counts as `first` is decided by `isFirst` in `tools/languages.mjs`: short texts of the parts everybody meets. A new text sorts itself.
- Some exercises have `versions`, such as `"depth:half": [["as far as you can", "to a right angle"]]`: in that version the first words are replaced by the second. The first ones must stand exactly once in your own steps. `[]` says that nothing has to change. Without an entry, that version is shown in English as a whole, because the usual steps would be wrong for it.
- Other names that people search for go into `src/exercises/also.json`, in any language, also the labels on machines ("Abdominal crunch"). Words that say the same everywhere (single = one, zhyb = shyb, kladka = cable) are `SAME` in `search.ts`. Equipment, grips and muscles are searched without an entry.
- The English name stands under a translated one, once if both are the same (`InEnglish`, `englishName`, `englishMuscle`). It is the one name that holds when a translation is wrong. The search knows English names and muscles in every language. Sentences and short lists of names, "Bench press, Squat", stay in one language.
- Muscles follow the app, because they also stand where no exercise is. The steps of negatives are texts of the app (`negatives.steps_…`), shown in the language of the exercises.
- Czech and Slovak have to be complete in the app itself. The changelog and the news in `changes.json` are in English only. New exercises and equipment may come in English alone, translating them is for the community.

## How data is kept safe
- Everything is a small record (one workout, one template, one note) with a version number, in IndexedDB.
- Each change is first written to a journal in localStorage, which is instant, then to the database. An app killed right after a tap has lost nothing.
- Every open tab has a journal of its own. A tab takes over the journal of one that is gone, never of one still open.
- When the phone is full or the database fails, the app says so, keeps the change in the journal and tries again by itself, up to once a minute. An update never reloads it meanwhile.
- A damaged record is left out and stays on the disk. A screen that cannot be drawn says so; the other tabs go on.
- A running workout is never replaced by another one, and a correction survives a deletion on another phone.
- Workouts know exercises, versions, equipment and muscles by their ids, so none of them ever goes away or gets another meaning. `tests/kept-ids.json` holds all that were ever out: `node tools/ids.mjs` adds new ones, and `npm test` stops a change that would touch old workouts.
- Records made by a newer app are left untouched, and a field this app doesn't know goes back as it came, in every kind (rule 7 of docs/api.md). The earliest apps lost such a field of a note or a favourite. So **neither of the two gets a new field before July 2027**. Whoever needs one earlier makes a new kind of record.
- Deleted workouts stay 30 days. Settings > Data and backup saves and loads a file. The Android app also keeps a copy once a day.
- Google's backup (Android 9 and newer) is a choice, asked once and changeable in Data and backup. Only one file, `backup/svalo.json`, is ever offered to it, and only after a yes; with a no the file is emptied. The sign-in is never in it, only the owner's id and name, so that somebody else who signs in on the restored phone is asked first. The answer belongs to the phone and is asked again when somebody else signs in. The file is written and emptied one after the other, by the answer that holds at that moment, and a no that was cut off is finished at the next start. On an iPhone the same question is about the backup it makes of itself, to iCloud or a computer, with the same file and the same rules. The rules are in `android/app/src/main/res/xml/`, the code in `src/data/phone.ts` and `backup.ts`.
- Sync sends only what changed. If the same record was changed on two phones, the one that syncs later wins; an edit wins over a deletion. For workouts and templates the other version is set aside on that phone, and the start screen asks which one stays. After the server was put back to an older copy its numbers no longer tell which version is newer, so there every difference is asked about.
- Settings and custom exercises are put together field by field (`agreed` in data/book.ts): each record remembers what this phone and the server last had in common, so only what was changed here goes over the other side. Bands are joined.
- Signing out and keeping the data keeps the place in the sync too. The same person goes on where they stopped; for anybody else, and before "Delete everything", it is forgotten, so a deletion here is never sent for another account.
- After an update that knows a new kind of record, everything is asked for once more (`KINDS` in sync/engine.ts). A server that went back to a copy gets the newer versions again.
- The spare key (`sync/spare.ts`, screens in `SpareKey.tsx`): made on the phone, and only a value bound to one server leaves it. The way from paper to value may never change, `tests/spare.test.mjs` holds it. A server may name only itself or its parent as `domain`, or a foreign one could collect what opens the official one. The key is shown once, from memory: it is in no record, copy, backup or report. After a lost answer the next try sends the same key.
- An address (`sync/mail.ts`, `marks.ts`, `ways.ts`, screens in `ByMail.tsx`, shown where `GET /api/ways` says `mail` or `password`): a code by e-mail or a password signs in, joins and confirms. A code has two halves, `flow` stays here and the other comes by mail; `OpenCode` keeps it with the link the page was opened with, in `sessionStorage` on the website and in `account/code` in the app. A code counts for less than a passkey: the owner's steps ask for more (`why: 'passkey'`), and some steps wait seven days (`steps()`: `me.later`, and `me.password.before`). While one waits, the last other device goes only with a passkey, the spare key or the password (`why: 'own'`). `npm run test:mail` tries it with a real server and a pretend mail service.
- One link for a coach (`#coach=`): whoever may invite can say "They have no account here yet" (from server 0.3.1, `newcomers` in `GET /api/coach`). `POST /api/invites/look` then answers `joins`, and the link makes the account and the coach in one step (`Join` in `sync/Invite.tsx`). The owner of an own server sees newer versions of it on the account page (`ServerNews` in `sync/AccountScreen.tsx`), where the server says `news`. Walk: `npm run test:coach <svalo-server>`.
- Whoever comes in with a spare key or a link is asked about on the other devices, on Home and in the account. "This was me" is kept on that device alone (`known` in the sign-in).
- An account that whoever runs the server has paused (code `paused`) stays signed in. The app says so once, then asks at the start, at a tap on "Sync now" and once an hour. Everything waits on the phone meanwhile.
- A start from the phone's own copy, or Google's, gives way to the account: what was deleted there stays deleted (`copied`).
- The website names the person it shows in each request (`x-svalo-person`), because the browser's sign-in can become somebody else's.
- Never sent: what hurts today, made-up workouts, the workout in progress, theme and look.

## Workouts from other apps
You > Connected apps > Workouts in files. Files are read on the phone and go nowhere else.
- Only a sure name is matched. Anything else is asked, with up to three guesses, or left out.
- Loading the same file twice adds nothing. A workout already logged here at that time is not doubled.
- Not taken over: warm-up sets, cardio, notes.
- Garmin: on the website open the activity, gear wheel, "Export Original". It holds what the watch counted and guessed; corrections made later in Garmin Connect are not in it. Weight is there only if it was typed on the watch. Checked with a file made by Garmin's own tool, not with one from a real watch.
- The layouts of Strong and Hevy come from descriptions by people who read them, not from real exports of ours.

## Sets to intervals.icu
Only in the Android app, and only once `intervals-id.txt` holds the number intervals.icu gave this app. While it is empty nothing about it is shown. 
- It comes with an account on the official server. `mayConnect()` decides: on another server, or signed out, the screen says so and offers no Connect. Until there is a subscription everybody there has it. The sets still go straight from the phone, the server never sees the key.
- Nothing is sent by itself: looking for the activity of the watch only reads, a tap sends.
- The key, the sign-in that waits and keys still to be ended are records of the kind `account`: never synced, never in a file, a copy or Google's backup.
- Every address that can be asked is in `ASKED`. None of them deletes an activity.

| Choice | Why |
|---|---|
| Home asks about the last workout only, for a week, and only when there is an activity to tap or a day has passed | Older ones wait in the history without a word |
| An activity that differs in time or length is offered with a question, never taken as the right one | The watch is often started later than the app |
| Negatives go as an exercise of their own | They would count as full reps |
| Band, box and unknown weights go without a weight | Nobody knows the number |
| "Take back" empties the sets and leaves the activity, also one that Svalo made | It may have become one with that of the watch |

## What a finished workout shows
The flat body in the History, the 3D body on the workout's own page, four numbers, and each exercise beside the time before. `src/history/against.ts` compares and adds up, `strength.ts` decides what can be compared at all.

| Choice | Why |
|---|---|
| The flat body has the colours of the 3D one, front and back | In one colour 3 sets and 6 look alike |
| `src/body/flat.json` was made from our 3D body: its muscles drawn from the front and the back, outlines smoothed | Same muscles, sharp at 78 px, 33 kB, nothing to draw in 3D for each row. A few small or deep muscles are not on it, the words beside it name what was trained most |
| Better or not is decided by the best set, as a single rep it points to, without the reps left | The person sees sets and weights, so the same sets must be "same". How it felt counts in Stronger on the Body tab |
| Same best set: the reps of all sets decide, only between equally many sets with equal weights | "+1 rep". One set more is more work, not more strength, so nothing is said |
| Pull-ups are compared with one body weight, that of the later day | A kilo less on the scale would look weaker |
| "Better", not "stronger" | One time against one time is wrong too often for a verdict |
| What went lower is told only to those who switched it on (`lower`) | As on the Body tab |
| Kilograms moved: weight times reps, two dumbbells and both sides twice; without the body, help, bands and holds | The body's weight is private, and nobody knows the number of a band |
| How hard each set was moved from here to the exercise's page | A tap on the exercise shows it, and the page stays short |

## Goals and what is missing

The Body tab has a third side, Goals, once somebody picked goals or muscles (`src/focus/`). Whoever picked nothing never sees it, and is never told that something is missing.

- **Colours.** Cyan is the colour of the goals and says what is missing: brighter is more. Heat colours stay work that was done. What is only planned has heat colours in stripes.
- **Bars.** A full bar is a goal that is reached: 10 hard sets a week for More, 4 for Normal (`MARK` in focus.ts).
- **Last 7 days or the average of 4 weeks.** Divided by the weeks since the first workout, four at most. Weeks without training count, unlike in the colours of a month.
- **One or two workouts a week** (`settings.easyGoals`, picked under the goals): no goal asks for more than 4 sets, the average of 4 weeks comes first, and rows say Not yet, Partly or Enough. Numbers stand only on the muscle somebody tapped. One whole-body workout a week reaches 8 of the 14 muscles of Build muscle like that, and none with the full goals (tests/week.test.mjs).
- **Plenty:** past 11 sets in one workout or 20 in a week (`PLENTY` in workout/defaults.ts). Every set still counts for the goal; the app only says that more adds little.
- **A plan for today** (`focus/week.ts`): the last 7 days as done, plus the plan. Its sets count like sets with 2 reps in reserve, the same as sets that nobody rated.
- **A template:** a usual week, every template times how often it is done. That is `Template.times` if the person said it. Otherwise: workouts from it in the last 4 weeks, divided by the weeks since its first one (1 to 4), rounded, at least 1. Made in these 4 weeks and not done yet: 1. Not done for longer: 0.
- `Template.times` goes to the account with the template. A link to a friend does not carry it. Older apps keep it and don't show it.

## Sharing a workout
`src/exchange/strava.ts` writes a finished workout as text that Strava reads, `ShareSheet.tsx` offers it, the picture and a template for a friend. The picture is `src/body/SharePicture.tsx`: `studio.ts` draws the body out of sight, `closeup.ts` decides where the camera stands. There is no connection to Strava. One button Share stands on top of every finished workout, because people did not find it at the end of the page. Good to know:
- There is one text, the one Strava reads. The older "Copy as text" in the language of the app, with notes and reps left, is gone: two buttons for text would need explaining. The table under Your data has everything.
- What each way is good for stands under its name. What to tap in Strava stands there after each copy.
- The equipment goes in front of a name that lacks it ("Barbell Bench press"), and so do Weighted, Machine Assisted, Band Assisted, Negative and the grip. No commas and no degree signs: Strava separates exercises with commas. The help of a machine is written without its kilos, or it would count as lifted. Two dumbbells are written with the weight of one.
- Drop sets are lines of their own without a mark. Reps left are not in the text.
- It starts with both sides, because that needs no guess about what somebody wants to show. What was chosen stays for the next workout, on this phone (`picture` in the settings).
- Close up: of one side, muscles with at least half the colour of the hardest one there have to fit, or 0.7 or 0.85 of it when half would need the whole body. Not offered where that is still too much, or where nothing on that side worked at least 0.3 as hard as the hardest muscle of all.
- Speed: only the picture asked for is drawn, and it is on the screen before its file is made. Close up the finer surface may not be ready yet: then the picture is replaced by a sharper one when it is, and the first can be shared meanwhile.
- The picture names the workout, the day, its length, the sets and three parts of the body. No weights.
- The picture from the Body tab has the logo now, too.
- Made-up workouts have no Share.

## A workout in words, from an AI or a friend
`src/library/plain.ts` reads one line, `rows.ts` turns tables into lines and `days.ts` parts a plan into its days: in a link `;;` begins the next one, in a text only a line that can mean nothing but a day ("Monday", "Day 2", "Push"; "Chest" is a part of a workout). `ReceivedScreen` lists the days with a tick each. Together they read a readable link (`/t#Push;Bench_press_3x8_60kg`), pasted text and what another Android app shares (`MainActivity.asAddress` turns that into `svalo:text#…`). It is looked at first and never saved by itself. An unclear name is a question with the closest ones, the whole list and "Leave it out"; it is never guessed. "Use it today" goes into the plan on Home and into no template. `3x1:30` is 90 seconds; a distance (`3x40 m`) has no place in a set and is said to be not read. Hints belong to the exercise, so one that stands twice keeps both.

`Planned.exact` says that the workout begins with the weight of the plan and not with that of the last time. The person chooses where the two differ (`src/workout/two-weights.ts`). It stands only in a plan for today, never in a template or a finished workout.

`node tools/for-ai.mjs <folder>` makes `check.mjs` (the same reader as one file for Node, without a server) and `exercises.txt` for svalo.app. `tools/for-ai.txt` is the page for AIs, tested against the reader. Make and publish all three with each version that changes exercises or the reader, never before that version is online.

## Known limits
- Tested in desktop Chromium at 340 x 640 and 384 x 780 only, not on a real phone.
- Runs from Chromium 80 (February 2020) on, tried with 80, 83 and 87; Safari from 16.4, not tried. `src/shared/older.ts` fills in what they lack; the distances in rows come as margins and buttons that are a grid as rows or columns of boxes from `tools/gaps.mjs`, loaded only there (`src/shared/gaps.ts`). Anything older gets a message from `src/old.js` that says what to update, tried with 74. An old one comes from Chromium's public snapshots: `BROWSER=<its chrome> npm run test:ui`.
- With 450 workouts and a processor slowed 4 times, the exercise picker opens in about 220 ms. `node tests/ui/run.mjs "three years"` prints how much goes to scripts, styles and layout.
- Muscle values are partly our estimates; the app says which.
- Google's backup was never tried on a phone or with a Google account, only its files and rules are tested.
- Weight, step and band values that are guesses are marked above.
