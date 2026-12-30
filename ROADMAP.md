# Roadmap

What is done stands in [docs/features.md](docs/features.md). Here is what is not, and what you can take. There are no dates: this is a small project.

**Size:** S is an evening, M a few days, L weeks. These are guesses.

## Open for you

Write an issue that you are on it, so that nobody does it twice. No programming is needed where it says so.

| What | Size | Where to start |
|---|---|---|
| Read the Czech or the Slovak and correct it. No programming | S | The app: `app/src/i18n/cs.json`, `sk.json`. Czech exercises: `app/src/exercises/names/cs.json` and `steps/cs.json` |
| Check movements as a coach or physiotherapist: is the technique right? No programming | S each | An exercise in the app, then "Report a mistake" or an issue |
| Try it on your phone: rest alarm, lock screen, a screen reader. No programming | S | An issue with phone, Android version and what happened |
| Load a real file from Garmin, Strong or Hevy and say what was wrong. If you attach the file, everybody can see the training in it | S | `app/src/exchange/` |
| Try Taking Turns with three real phones. No programming | S | An issue with what got lost |
| **The app in your language.** No programming. Buttons, menus and messages come first, the rest can follow | M | [How to add a language](CONTRIBUTING.md#adding-a-language) |
| Exercise names and steps in your language, Slovak too. No programming. They stay English until somebody does them, and any part is welcome | S to L | [The same way](CONTRIBUTING.md#adding-a-language) |
| Another exercise with its movement | M | [Exercise data](body-viewer/README.md#exercise-data-dataexercisesjson). It needs a published source |
| An easy installer for an own server, such as a container | M | [docs/self-hosting.md](docs/self-hosting.md) |
| Safari and iPhone's browser: what does not work | M | `app/tests/ui/`, `body-viewer/README.md` |

## Ours for now, ask first

These touch saved data, accounts or the way Svalo works, or wait for something. An idea in an issue is welcome, a finished pull request may not fit.

| What | Size | Why it waits |
|---|---|---|
| Reading workouts from Garmin by itself | L | Garmin's permission |
| F-Droid | M | Help is welcome, ask first |
| Google Play | M | An account and its checks |
| iPhone app in the App Store | L | No date. On an iPhone, Svalo is added to the Home Screen, with steps in the app. The source of a native app is in [app/ios](app/ios/README.md), never built or released |
| Watch apps | L | After the phone apps |
| Tempo and pause timers | M | How to do it without making logging slower |

## Ideas, not decided

- Moving an account from the official server to your own, or between two others. From your own to the official one works in our Android app
- A knowledge base about training, with sources

## Not planned

- Plans that change by themselves. You decide
- Streaks, points and reminders that push you
- Ads, trackers, or anything that needs Google
