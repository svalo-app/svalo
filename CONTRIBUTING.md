# Helping with Svalo

Faults and ideas are welcome as issues; the form asks for what is needed. Questions and talk belong in Discussions. **Leave out anything private:** this is a public place, and a backup file holds all your workouts, and those of people you trained with on your phone.

What you could take on: [ROADMAP.md](ROADMAP.md).

**Pull requests are open to everybody.** Repairs, texts and small things: just send them. For something big an issue first is worth it: you hear early whether it fits, and nobody works for nothing.

Write in English, please. You may work with an AI or without, you don't have to say. Just know what you changed: you answer for it. [AGENTS.md](AGENTS.md) shows an AI the way around.

Be kind, and argue about the thing, not about the person.

## Before a pull request

- The tests of the part you changed pass: see [README.md](README.md#tests). After a change to exercises, equipment or versions also run `node server/tools/catalog.mjs` and `node server/tools/counts.mjs`, then `cargo test --test catalog --test counts`.
- Saved workouts survive. A new field is optional, an old record opens without it, and nothing is rewritten on opening. A change to the server's tables gets a new file in `server/migrations`.
- Texts of the app only in `app/src/i18n/`: `en.json`, `cs.json` and `sk.json`. If you don't speak Czech or Slovak, say so and we add them. Colours only in `app/src/theme.css`.
- A new library is fine with a good reason. The same goes for a new address on the network. Avoid new Android permissions.
- A new movement needs its source in `body-viewer/data/references.json`. A wrong movement is worse than a missing one.
- Only your own work, or work whose licence allows it here. Say where it comes from.

## Adding a language

No programming. **A language starts with the app itself:** buttons, menus and messages. That is the part it needs. Everything else can come later, piece by piece, and whatever is missing is shown in English. `pl` stands for your language here.

| | What | File in `app/src/` |
|---|---|---|
| **First** | The app itself | `i18n/pl.json` |
| Later, any part is welcome | Muscles, looks and colours | `i18n/things/pl.json` |
| Later, any part is welcome | Equipment | `exercises/equipment/pl.json` |
| Later, any part is welcome | Names of exercises | `exercises/names/pl.json` |
| Later, any part is welcome | How they are done | `exercises/steps/pl.json` |

1. In `app/`, `npm run -s missing pl first > first.txt` writes the texts everybody meets first, tabs, buttons and headings, in English and in the shape of the file. With these about 700 a language can begin. `app` in place of `first` writes all that is missing in the app; `things`, `equipment`, `names` and `steps` work the same.
2. Translate the text on the right, leave the ids, and leave out what you don't want to do.
3. Save it as the file above and add the language to `app/src/i18n/languages.ts`: one import and one entry, in the list of the part you did.
4. `npm run missing pl` counts what is done and names each mistake.

Only want to translate exercises? That works without the app too. No computer set up for this? Attach your file to an issue, and we put it in. Write as you would tell a friend at the gym. More about it: [app/README.md](app/README.md#languages).

## What happens to a pull request

1. A maintainer looks at it and lets the tests run. Only the parts you changed are tested.
2. When it is good and the tests are green, it is merged. That can take days: this is a small project.
3. It reaches people with the next version, not at once.

A pull request without an answer to a question for 30 days may be closed. You can always open it again.

## Terms

By ticking the box in the pull request you say:

- It is your own work, or you are allowed to give it here.
- Everybody may use it under the licence of this repository, AGPL-3.0-only.
- The copyright holder named in [NOTICE.md](NOTICE.md) may also use it, change it, pass it on and license it under other terms, for good and without payment, also in parts of Svalo that are not open source. The same goes for patents of yours that your work would need.
- It stays yours: you keep your copyright and may use your work anywhere else.
