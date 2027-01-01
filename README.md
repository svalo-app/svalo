# Svalo

**A gym log for curious people.** It knows what your gym has, makes logging quick and shows which muscles did the work. You decide the rest.

It runs in a browser and as an Android app, in English, Czech and Slovak. This is the first public version, so things still change.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/pictures/home-dark.png"><img src="docs/pictures/home-light.png" width="24%" alt="Home: the last seven days, the gym and the next template"></picture> <picture><source media="(prefers-color-scheme: dark)" srcset="docs/pictures/workout-dark.png"><img src="docs/pictures/workout-light.png" width="24%" alt="A workout: weight and reps filled in, a next weight with its reason"></picture> <picture><source media="(prefers-color-scheme: dark)" srcset="docs/pictures/body-dark.png"><img src="docs/pictures/body-light.png" width="24%" alt="The body coloured by the hard sets of a month"></picture> <picture><source media="(prefers-color-scheme: dark)" srcset="docs/pictures/exercise-dark.png"><img src="docs/pictures/exercise-light.png" width="24%" alt="The back squat as a moving 3D body"></picture>

## What it stands for

- **You are in charge.** The app and an AI only suggest: nothing changes until you tap. A coach you let in can change your templates; you are told and can undo it.
- **It works without us.** No connection, account or Google services needed. What you log stays on your device.
- **It shows its sources,** and says when a number is our own estimate.
- **No guilt.** No lost streaks, no red days, no pushing.
- **A wrong movement is worse than a missing one.** That goes for features too.

## What it does

- Lists only what your gym's equipment allows, with a substitute for the rest.
- Shows 500+ exercises as a moving 3D body, each with steps and the sources of its muscle values.
- Fills in the weight and reps from last time, so a normal set is one tap.
- Colours the body by the hard sets of a week, a month or a year.
- Lets friends train together, a coach work on your templates, and your own AI make proposals.

Everything it can do: [docs/features.md](docs/features.md). What comes next, and where you can help: [ROADMAP.md](ROADMAP.md).

## The official server and your own

You can use Svalo without any server. With one you get a copy of your data, sync between devices, shared gyms, friends, a coach and AI access.

| | Official server | Your own |
|---|---|---|
| Address | https://my.svalo.app | Yours |
| Who can join | By invitation only, until the paid server is ready | Whoever you invite |
| Who looks after the data | We do, see the [privacy page](https://svalo.app/privacy) | You do |
| Cost | Free while it is by invitation. Later it will cost something | Free, and it stays free |

**The Android app you build from here uses the official server and does what ours does,** without changing anything. To use your own server, change the one line in [`app/android-host.txt`](app/android-host.txt) before you build, or type its address in the app when you sign in. A website needs no setting: it talks to the server it came from.

Only this is different, because it belongs to us or to our signing key:

| | Our app | The one you build |
|---|---|---|
| Name, id and icon | Svalo, `app.svalo`, the kettlebell | Svalo Custom, `app.svalo.custom`, the kettlebell with the eye patch. Both fit on one phone |
| Signing in | One button, through the browser | A code from the website |
| Newer versions | The app offers them | You build them, or offer them from [your own server](docs/self-hosting.md#6-the-android-app) |
| intervals.icu | Connects | Hidden, until you register your app there and put its number into `app/intervals-id.txt` |
| Feedback | To us. Without an account by mail | Also to us at first, even without an account. You can choose the owner of your server instead, or both. It says which commit your app was built from, and whether something was changed |
| Privacy page | A link under You | No link, because ours speaks only of our app and server |

Without an account your build asks the official server for nothing by itself. The one exception is the list of shared gyms, once you look for a gym there. How to run your own: [docs/self-hosting.md](docs/self-hosting.md).

## Get the app

- **Android 8 or newer,** with an up-to-date Android System WebView or Chrome: [svalo-latest.apk](https://svalo.app/downloads/svalo-latest.apk) from our website, or the same file with its fingerprint under [Releases](https://github.com/svalo-app/svalo/releases). Signed with our key
- **Browser:** https://my.svalo.app

## Try the code

Needs Node 22 or newer.

```
cd app
npm ci
npm run build
npm run dev
```

Then open http://localhost:8080. For the Android app see [app/README.md](app/README.md#the-android-app).

## What is where

| Folder | What | More |
|---|---|---|
| `app/` | The app in Preact and TypeScript, and the Android project around it (`app/android`) | [app/README.md](app/README.md) |
| `body-viewer/` | The 3D body and every movement. The app is built with it | [body-viewer/README.md](body-viewer/README.md) |
| `server/` | The server in Rust, one program and one SQLite file | [server/README.md](server/README.md) |
| `docs/` | [Features](docs/features.md), [your own server](docs/self-hosting.md), [how app and server talk](docs/api.md) | |

## Tests

```
cd app && npm run check && npm test
cd body-viewer && npm test
cd server && cargo test && cargo clippy --all-targets
```

## Helping

Start with [ROADMAP.md](ROADMAP.md) and [CONTRIBUTING.md](CONTRIBUTING.md). Found a security hole? [SECURITY.md](SECURITY.md).

**How it is made:** While the brainstorming and the idea of the app are human work, Claude, an AI, wrote most of the code. A person decides what Svalo does and what goes out, and every version has to pass more than a thousand tests. Your AI is welcome too: point it at [AGENTS.md](AGENTS.md), and make sure you know what it changed.

## Not medical advice

Svalo is a log. Muscle values and suggestions come from studies on groups of people and partly from our own estimates; the app says which. If something hurts, ask a doctor.

## Licence

The code is under the [GNU Affero General Public License, version 3](LICENSE): use it, change it, share it. Whoever runs a changed version for others over a network has to offer them its source.

The name Svalo and its icon are not part of that. A version that you share may have Svalo in its name if something beside it tells the two apart, such as "Svalo Custom". It needs an app id of its own, and an icon that is not ours: the kettlebell with the eye patch in this repository is free to use.

The 3D body, exercise texts, fonts and libraries are the work of others under their own licences. They are named in [NOTICE.md](NOTICE.md).
