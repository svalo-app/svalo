# Svalo server

Accounts, sync, shared gyms, coach access, feedback, friends' training days, Hevy, rooms for training together, and the connection for outside AIs. One program, one SQLite database file. How it talks to the app: [../docs/api.md](../docs/api.md). Setting up your own: [../docs/self-hosting.md](../docs/self-hosting.md). Licence: AGPL-3.0-only.

## Try it on this computer

Build the app first (`npm ci && npm run build` in `app/`), then:

```
cd server
SVALO_ORIGIN=http://localhost:8095 SVALO_WEB=../app/dist cargo run
```

This one keeps running. In a second terminal, also in `server/`:

```
SVALO_ORIGIN=http://localhost:8095 cargo run -- invite --owner
```

Open the printed link in a browser. Passkeys work on `http://localhost` without a certificate. In PowerShell set the values first with `$env:SVALO_ORIGIN = "http://localhost:8095"`. The first build needs a C compiler, because SQLite is built in.

## Commands

| Command | What it does |
|---|---|
| `svalo-server` or `serve` | Runs the server |
| `invite [--owner]` | Prints a link for one new person, valid 7 days. The first one has to be made with `--owner`: who else may invite is a setting of the owner in the app, at first nobody |
| `people` | Names and ids |
| `report` | One line of JSON for a program that watches over the server: people with the day of their last use, devices, passkeys, storage, whether they have a spare key, a mail address (yes or no, never which), a password and Google, whether they are paused, and unused invites with a number. Nothing they trained, not even how much. Only reads |
| `uninvite <n>` | Ends an unused invite by its number in `report`. The number opens nothing, so it may stand in a log |
| `signout <id> [--passkeys]` | For a stolen phone: ends every device, AI connection and unused link or code of a person, and their rooms within a minute. Coaches and friends already let in stay. Invites and coach's links that the person made and nobody used end too. With `--passkeys` those, the spare key, the password with its address, and Google too; then only a link from `recover` lets the person back in. Prints how many ended |
| `pause <id>`, `resume <id>` | Sync, coach, AI, friends and shared gyms stop for this person (`paused`), nothing is deleted. They can still sign in, see to devices and passkeys, take their data along and delete the account. Their own coaches and friends notice nothing. Invites and coach's links that they made and nobody used end for good. Not for the owner |
| `recover <id> [--now]` | A link for someone who lost every way in, as one line of JSON: `link`, `starts`, `expires`. Their data stays. If anybody was signed in during the last 30 days it starts after three days, every device is told, the person's mail address too, and any device can stop it. It works for one day from its start. A new link ends the one before. `--now` leaves out the wait: only after seeing or calling the person |
| `delete <id> [--stop]` | Deletes an account with everything in it, as the person can in the app, for somebody who asked by mail. A mail proves nothing and a deleted account can't be put right, so it always happens after seven days: every device and the person's mail address are told, and any device can stop it. If one did, speak to the person before you start it again. Asked twice, the first time stays. `--stop` takes it back. A running server deletes within an hour after the time, also after `signout`. Backups keep the account until they are replaced. Not for the owner |
| `drop-reports <n>` | After a flood: deletes all feedback from people without an account here (`SVALO_OPEN_REPORTS`) that came in the last n hours, read or not, also what was meant well, and prints how many. Messages of people with an account stay. The 100 of a day begin anew, so shut the entry first if it goes on |
| `news <wish> <told>` | What the timer runs, as a user of its own. Asks GitHub once a day for newer releases and writes versions and days into `<told>`, but only while the server's file `<wish>` is there. Needs no settings, and never opens the database |
| `mail-test <address>` | Sends the mail that somebody gets who signs in, with an invented code that opens nothing, and prints what the service answered and how many seconds it took. No account is looked at. If it is refused, the words of the service are shown here, never in the log |
| `backup <file>` | A complete, checked copy, also while the server runs |
| `restore <file>` | Puts a copy where the database is missing. Never overwrites one. Whoever deleted their account in the last 35 days is deleted again, if `svalo.gone` lies beside the database: copy that file along with every backup |
| `restored` | Once after a copy was put back in another way, so that phones send again what the copy does not have. Like `restore`, it ends every sign-in, invite, AI connection, coach access, friends' view and Hevy connection, because some of them may have been withdrawn since the copy was made. Whoever had asked to be deleted when the copy was made stays, because that is forgotten now: it prints their ids, so ask them or run `delete <id>`. Passkeys stay, so people sign in again. Spare keys stay too, but one that was replaced since then works again: the app offers a new one. The same goes for passwords, so whoever changed theirs since then should do it again. A passkey deleted since then is back too: delete it again. An account deleted in the last 35 days is deleted again by itself, if `svalo.gone` lies beside the database |
| `restored --just-now` | The same for a copy that is minutes old, as when a deploy steps back by itself. Everyone stays signed in |
| `moved` | Once after the domain of the passkeys changed on purpose (`SVALO_ORIGIN` or `SVALO_PASSKEY_DOMAIN`). The passkeys and spare keys made before are useless then: make a link with `recover` for each person |

Run them as the same system user as the server, with the same settings.

## Settings

| Variable | Without it | |
|---|---|---|
| `SVALO_ORIGIN` | required | `https://gym.example.com`. Passkeys belong to this host: changing it later makes every passkey useless |
| `SVALO_PASSKEY_DOMAIN` | the host of `SVALO_ORIGIN` | A domain above it, such as `example.com` for `https://app.example.com`. Passkeys then belong to that domain, so the app can later move to another address below it. Set it before the first account: changing it makes every passkey useless, and the server does not start then until `svalo-server moved` says that it was meant. Nobody else may have a website below that domain, because it could ask for these passkeys. This server still takes them only from `SVALO_ORIGIN` |
| `SVALO_DB` | `svalo.db` | Database file |
| `SVALO_LISTEN` | `127.0.0.1:8095` | |
| `SVALO_WEB` | nothing | Folder with the app, for trying it out on this computer. The pages come with the same protection as in the Caddy example in `docs/self-hosting.md` |
| `SVALO_AI_HOSTS` | the sign-in addresses of Claude and ChatGPT | AI services known here, such as `claude.ai/api/mcp/auth_callback`. One that ends in `/` covers everything below it. Others may connect too, with a warning on the consent page |
| `SVALO_HOSTED` | off | `1` on a server with subscribers: only its owner invites, and that cannot be switched |
| `SVALO_SHELLS` | `https://localhost capacitor://localhost` | Origins of the phone app |
| `SVALO_CATALOG` | built in | Another `catalog.json` |
| `SVALO_HEVY` | off | `on` lets people connect Hevy. Never tried with a real Hevy account. Its terms allow personal use only, so a server that earns money needs their written permission. Another address is for tests |
| `SVALO_GYM_LIST` | off | `on` gives the list of shared gyms (`/api/gym-list`) to everybody, without an account. Otherwise only people of this server get it. Gyms without an address are never in the public one. Before switching it on, read "The list for finding a gym" below |
| `SVALO_OPEN_REPORTS` | off | `pictures` is `on`, and a report may bring a picture of the app along: 5 a day from one address, 40 a day in all, 10 MB together, each gone after 30 days. `on` takes feedback from people without an account here (`/api/reports`), from pages of any address. Only for the server of those who make an app that sends there (`feedback-host.txt` of the app), and only after your privacy page says so. `on` is without pictures. 30 a day from one address, 100 a day and 500 in all, gone 30 days after you are done with one and after a year in any case. Whatever stands in it, anybody can have written it. Off again, nothing new comes in, but people can still take back what they sent |
| `SVALO_RULES` | none | A folder with your rules for shared gyms, in your own words: `en.txt`, `cs.txt` or any other two letters, at least one, and `version` with one line such as `1`. People are asked once, before they first share a gym or a change, and again when you raise the version. Plain text, 8000 characters each: a blank line parts paragraphs, `- ` begins a list item. Read at the start, so restart after a change. The server has to be able to read the folder and needs no right to write there. Without it nobody is asked anything. Reporting a gym and hiding a person work without it too, and reports only ever go to you |
| `SVALO_NEWS` | off | `on` lets a timer, which you set up yourself, ask GitHub about a newer server for you, the owner. The account page in the app shows the answer. Steps: [docs/self-hosting.md](../docs/self-hosting.md), part 7. The first question goes out an hour after the first start with it |
| `SVALO_NEWS_FROM` | `svalo-app/svalo` | Whose releases count, `owner/name` at GitHub. A build of your own names yours. A release counts if its tag is `v1.2.3` and it has a file `server-1.2.3.json`, named after the server in it. A name that ends with ` (security)` marks a repair of a weak spot |
| `SVALO_NEWS_WISH`, `SVALO_NEWS_TOLD` | `/run/svalo/news-wanted`, `/var/lib/svalo-news/news.json` | The two files between the server and the timer |
| `SVALO_LOG_REFUSED` | off | `on` writes to the system's log which addresses were turned away, see "Refused visitors" below. An address is personal data: say so in your privacy page first |
| `SVALO_MAIL_HOST`, `SVALO_MAIL_USER`, `SVALO_MAIL_PASSWORD`, `SVALO_MAIL_FROM` | off | Any mail service that speaks SMTP encrypted from the first byte (port 465): the name of its machine, the user and password it gave you, and the bare address that mails come from. With all four, people can sign in with an address and a code by mail, or with a password, as they like. Another service takes other settings and a restart, nothing else. Each mail names `<SVALO_ORIGIN>/privacy` as the page behind "Unsubscribe" in mail programs, so something should be there that says what the mails are for and how to take the address out. A password with signs such as `$`, `"`, `\` or a space needs the quoting of the file it stands in. Tried only against a pretended service. Name the service in your privacy page first. Once somebody uses this, taking it away locks out whoever has no other way |
| `SVALO_MAIL_CONNECT` | the host, port 465 | Where to connect instead, such as `127.0.0.1:8098`, if only something else on the machine may go outside and passes the bytes on. The certificate still has to be for `SVALO_MAIL_HOST`, so whatever stands in between sees nothing. `SVALO_MAIL_HOST=localhost` sends without encryption and is only for tests: the server does not start with it unless `SVALO_ORIGIN` is on `http://localhost` too |
| `SVALO_CODES_A_DAY` | 200 | How many mails with codes go out in a day at most, three quarters of them for strange devices. Leave room for warnings below what your service allows |
| `SVALO_GOOGLE_ID`, `SVALO_GOOGLE_SECRET` | off | A client number of your own at Google, kind "web application", with the return address `<SVALO_ORIGIN>/api/google/back`. With both, there is a Google button. Never tried with the real one. Leave `/api/google/back` out of your web server's log: Google puts a one-time code into that address |
| `SVALO_APP_LINK` | off | The address of a verified link that opens the official Android app, `https://svalo.app/app`. Only for the server that this app belongs to |
| `SVALO_GOOGLE` | the real one | Another address, for tests |
| `SVALO_KEY_FILE` | the database's name with `.key` | Opens the stored Hevy keys, and is mixed into every password. Made when the first of either is stored. **Not in the backups.** Without it no password fits any more, and people need a new one by mail: keep a copy of it apart from them |
| `SVALO_TRIAL` | off | Set while a copy of the database is only tried out: nothing is sent to other services |

The server calls three services by itself, each only when it is switched on, always encrypted: `api.hevyapp.com` and `oauth2.googleapis.com` over HTTPS, and your mail service. The system has to let it out and look up names; nothing else needs to be open.

The web server in front has to pass on `/api/*`, `/mcp`, `/oauth/*` and `/.well-known/oauth-*`, send `X-Forwarded-For`, and leave the server's own headers alone (the consent page brings its own content policy).

## Tests

```
cargo test
cargo clippy --all-targets
node tools/try.mjs target/debug/svalo-server     # real browser with a pretend passkey, an AI connecting, backup and restore
```

| File | Checks |
|---|---|
| `tests/account.rs` | Invites, passkeys (also forged, copied and repeated ones), pairing, devices, export, deletion, requests from other websites |
| `tests/sync.rs` | Conflicts, lost answers, deletion, restored backups, and three phones with random edits that must agree in the end |
| `tests/gyms.rs` | Shared edits, conflicts, undo, private gyms |
| `tests/shared_gyms.rs` | What counts at once and what waits for a second person or 30 days, every way around it that we could think of, the address, and the list for finding a gym |
| `tests/coach.rs` | What a coach can do, and everything they cannot |
| `tests/ai.rs` | What an AI can do, and everything it cannot; machines from a photo; the protocol; connecting through the browser |
| `tests/numbers.rs` | Work per muscle, progress, older workouts, names and local time for an AI; two people who differ only in body weight look the same to one that may not see it |
| `tests/counts.rs` | Hard sets, colours and the word "stronger" are exactly the app's, for 20 invented people in four time zones |
| `tests/own.rs` | Custom exercises: what is refused, that only the person's own coach and AI plan with them, and that nobody sees the note |
| `tests/feedback.rs` | Only the owner reads it, the sender can withdraw it, only the agreed fields are taken; pictures: only small JPEGs, only for the owner, and gone in every way they should be |
| `tests/friends.rs` | Only days, only between people who both show theirs |
| `tests/hevy.rs` | The key never comes out, only the listed calls go out, nothing is sent twice. Uses a stand-in, never the real Hevy |
| `tests/run.rs` | Runs: what is refused, and that no coach, AI or friend gets them |
| `tests/together.rs` | Rooms: waiting, restart, wrong pass, every limit, and that the pass opens nothing else |
| `tests/open.rs` | Requests that never end, what a stranger may send, and two people in one browser |
| `tests/load.rs` | What one request may cost, and an answer that nobody reads |
| `tests/back.rs` | Spare keys and the link to get back in, against somebody who found the paper: what stays closed for seven days, that nothing which grew out of it escapes, "This wasn't me", and that no real workout can be pushed out or erased meanwhile |
| `tests/moved.rs` | The copy somebody leaves behind: who can lock it and where to, when it is deleted and when never, taking it back, an older copy of the database |
| `tests/files.rs` | Backup, restore, damaged and newer files |
| `tests/security.rs` | What nobody may be able to do: one test for each weak spot a review found |
| `tests/operator.rs` | The commands `report`, `uninvite`, `signout`, `pause` and `resume`: what they tell and end; every request of the program, for a paused person; what the log says about refused visitors |
| `tests/hostile23.rs` | What the security review tried against those commands |
| `tests/hostile24.rs` | What a security review found: coming twice with the same paper, filling the account up for good, hanging up in the middle |
| `tests/ways.rs` | Passwords, codes by mail, Google and the Android app through the browser, against a pretend mail service and a pretend Google: somebody with the password, with the mailbox, with the Google account, with the unlocked phone, or who sends links |
| `tests/smtp.rs` | Handing mails to a pretended service with a wrong certificate, no encryption, endless or very slow answers, a refused password |
| `tests/limits.rs` | What is forgotten and when; every limit exactly at its edge and one past it |
| `tests/weight.rs` | Body weight for a coach and an AI: off at first, one switch each, closed at once, and the app's guess of 80 kg is never shown as typed |
| `tests/hurts.rs` | What hurt, for a coach: only with its own switch, only from the yes on, never for an AI, a friend or another coach, and gone from old versions when taken out |
| `tests/outside.rs` | Feedback from people without an account: closed unless switched on, what it takes, its limits, taking it back (also once it is shut), and when it goes; pictures: drawn anew, only real ones, their own limits |
| `tests/upgrade.rs` | A database left by an older version: sign-ins, passkeys, workouts, coach, AI and invites all still work. After a change to the tables, add one more to `tests/old` |
| `tests/catalog.rs` | The server and the app agree on what a gym allows |
| `tests/newer.rs` | An app newer than this server: a coach and an AI keep its exercises where they are, and add none |

After changing exercises, equipment or versions in the app: `node tools/catalog.mjs` and `node tools/counts.mjs`, then `cargo test --test catalog --test counts`. After changing how the app counts sets or strength: the second of each, and the same change in `src/training/`. `counts.mjs` runs the app's own code, so the app needs its packages (`npm ci`).

## Build for the server

```
rustup target add aarch64-unknown-linux-musl
pip install ziglang && cargo install cargo-zigbuild --locked
cargo zigbuild --release --target aarch64-unknown-linux-musl
```

The result, `target/aarch64-unknown-linux-musl/release/svalo-server`, needs nothing else on the server.

## How it is kept safe

- **Sign-in.** Passkeys, checked by webauthn-rs, or a spare key (below). All codes and tokens are random and stored as hashes, so a stolen database lets nobody in. A sign-in lasts while the device is in use and ends after 180 days without. Every new device is announced to the person, and removing one works at once. After 100 wrong tokens in a minute, an address has to wait.
- **Steps that let someone in for good** (an invite, another passkey, another phone, a coach, an AI, opening the history, body weight or what hurt) and deleting the account need a passkey used in the last 10 minutes.
- **A spare key** (`account/back.rs`) is 20 random signs, 32^20 = 1.27 × 10^30 of them. The phone makes a value out of it that is bound to this server's domain, and the server stores only the hash of that value. With a passkey in the account it works once. If the answer gets lost, the same phone can ask again for ten minutes with a random header of its own.
- **Who comes back without the passkey is new for seven days** (`returns`), with the spare key as with the link from `recover`, if anybody was signed in during the last 30 days. The limit belongs to everything that grew out of it, passkeys, keys and devices, not to one sign-in: they let nobody in, lock nobody out, delete no account, and open nothing of other people. Every older device can end all of it with one tap, without a passkey. A second way in that was there before ends the seven days, because a stranger hardly has two.
- **A password** (`account/password.rs`) has 15 to 128 signs. Refused are 648,512 that stand in public lists of leaked ones (`data/leaked.bin`, made by `tools/leaked.py`; 648,512 x 5 bytes = 3.2 MB), repeated pieces, rows of the keyboard, and little more than the address, the name or "svalo". Kept is Argon2id with 19 MiB and 2 passes, with a secret from the key file mixed in, so a stolen database alone is no help for guessing. Two at a time, 2 x 19 = 38 MiB; whoever waits longer than 5 seconds is asked to try again.
- **Guessing a password** ends at 100 tries a day for one account from strange devices: 100 x 365 = 36,500 a year. Devices that were signed in before (`known`) are counted apart, so nobody can lock a person out of them. A wrong password and an unknown address look the same and take as long.
- **Mails** (`shared/post.rs`, `shared/letter.rs`, `account/mail.rs`) bring a code, never a link: mail services rewrite links, and scanners open them. Each goes out as plain text and with a look, both made from the same words. The look loads nothing, so nobody learns when a mail is read, and whatever somebody typed stays words in it. The code is worth nothing without the word that stays with the device that asked. One hour, for signing in ten minutes, once, 5 tries: 5 / 32^8 = 4.5 x 10^-12. One mailbox gets 10 a day because of strangers, and 10 more for devices of that person. Of 200 codes a day (`SVALO_CODES_A_DAY`) strangers get at most 150. Warnings are counted apart, 30 a day for one person. Every change of a way in is told by mail, and an address that was replaced can take that back for 7 days.
- **To the mail service** (`shared/smtp.rs`) the server speaks only encrypted from the first byte, and gives its password only to the holder of a certificate for `SVALO_MAIL_HOST`. After a refused password no mail goes out until a restart, because a service shuts out who keeps asking; the log says so once. The log says the number of the answer, never the address or the service's words. Nothing typed by anybody can bring a line of its own into a mail.
- **A code by mail signs in** without a password. On a strange device that is new for seven days; on one with a mark it is not. It is worth as much as the mailbox: on a phone that is unlocked, anybody can read that. So it never opens the owner's pages, what only it confirmed and would shut the person out waits 7 days, and a passkey, key or password made with it counts for no more during that time (`only_lent`, `made_with`). It can still be talked out of somebody by a false page or a phone call, which a passkey can't: hence the passkey first, the warning in each mail, and the seven days.
- **Google** (`account/google.rs`) tells us a number and nothing else, and hears of nobody who does not tap its button. State, nonce and PKCE; the answer comes straight from Google; a cookie of its own ties the round to the browser where it began, or somebody could send a person their own link. It is connected only from inside an account or with an invite, never by an equal address. What only Google or a mail confirmed and nobody could take back waits 7 days (`account/later.rs`).
- **An unlocked phone with its mailbox does not end an older password or spare key at once.** A password or spare key that only a mail or Google confirmed works right away, and the one from before works beside it for seven days (`stays_beside` in `account/ways.rs`). Any device can press "Stop". While something waits, the last other device that could do that is not sent away without a passkey, password or spare key.
- **What has just come in has its own limit of requests** (`new <person>` in `shared/auth.rs`), so it cannot keep the person from saying "This wasn't me".
- **Two ways end the seven days only if one break-in could not have found both.** So a mail and Google never do together, because the mailbox is often at Google (`second` in `account/ways.rs`).
- **The owner's pages and invites** need a passkey or the spare key. A password, a mail or Google is not enough there.
- **The Android app through the browser** (`account/browser.rs`): the code in the link works once, for one minute, and only with a secret that never left the app. The app is as new and as confirmed as the sign-in in the browser.
- **A new sign-in cannot destroy training.** What a record held right before it is kept in any case, 30 days longer than the sign-in is new, whatever number of changes or MB come after (`BEFORE` in `sync/store.rs`). Its own changes push out nothing older. "This wasn't me" can put all of it back. Erasing for good, as with what hurt, waits until it is no longer new.
- **The link from `recover`** waits three days, because somebody may have told whoever runs the server a story. Before its time it says nothing but when that is. If an old device was stolen, first `signout <id> --passkeys`, then `recover <id> --now`, after seeing or calling the person: otherwise that device could refuse whoever comes with the link.
- **Other websites** cannot use a person's sign-in: strict cookie, a header of our own, and a check of the origin.
- **A coach** reaches one person's templates through one check that is repeated on every request. There is no request that changes a workout or deletes a template.
- **Machines from a photo.** The photo stays with the person's own AI. `propose_machine` leaves a proposal with kinds from the catalog and plain numbers, says what is unsure, and changes no gym. The app applies what the person ticked through the same edits as by hand, so a shared gym shows who did it and can take it back.
- **Custom exercises** can come from a stranger's template link. They are checked when saved (`exercise/own.rs`): short names without invisible characters, ids and keys of plain letters, numbers in range. An AI gets the name marked as a name, only muscles and exercises that we know too, and never the note. A coach or an AI cannot create one. Its movement (`move`, `exercise/movement.rs`) has 8,000 bytes of its own; no coach and no AI ever gets it.
- **Body weight** leaves the server for a coach or an AI only while that one's own switch is on, and only with the workouts. `coach::history` takes it out for everybody else, so a new reader of workouts gets none by mistake. The switch is on the server and not in the synced settings, where an old phone could bring it back.
- **Numbers worked out of workouts** (`src/training/`) for an AI follow the same two switches. Without body weight, nothing is told that contains it, and hard sets and verdicts are judged with the same guess for everybody: a year of hard sets would tell the weight, and "stronger" with the same sets that somebody gained some. So many distinct exercises or times that nobody has them are not counted, which keeps one person from filling the memory.
- **A wrong AI key** counts against its address, a good one never does: everybody who uses the same AI service comes from its addresses.
- **What hurt** goes to a coach only, never to an AI, and only while that coach's own switch is on. The time of the yes is kept (`coaches.hurts_since`), and older workouts are shown without it. Every reader of workouts has to say in `coach::Sees` what it may see. Only known joints and muscles leave the server. What the person takes out also goes out of the old versions of that workout (`sync/store.rs`).
- **Shared gyms** can be changed by everybody, so what takes something away waits: for a second person who says the same, or for 30 days in which nobody says otherwise. Undo follows the same rules. Five changes a day count on one person's word, the rest waits. Three people who undo everything by the same person shut them out of that gym for 90 days. Who doubts something stands only in the list of edits, and there not on a hosted server. All rules are in `gym/edits.rs`.
- **The list for finding a gym** is the same for everybody and holds no person. The app loads a whole country, so the server does not learn which gym somebody looks for. Each country is packed once and sent as it is, at most 10 times a minute to one visitor.
- **A gym at somebody's home** has no address (`home`). Who added a gym and the owner of the server can say so at once, at any time; then its address, place and position go out of the gym and out of its history, and nobody else can put them back. Anybody else can claim it: that waits for a second person, who added it, or the owner, and never passes by time, because the address is then gone for good. Strangers do not get the gym meanwhile, so one person can have only three such claims, on a public server none in their first 7 days, and the owner sees them all (`GET /api/gym-homes`). Backups keep an address until they are replaced.
- **An AI** has its own kind of key that opens nothing under `/api`. Its tools read, or leave a proposal. Exercises that do not exist or that the gym does not allow are refused. Any service may ask to be let in; the consent page shows its full address, warns about an unknown one, and sends nobody to it before they agree.
- **One person cannot slow down or fill the server for the others.** Two requests of a person at a time, 20 MB of storage (100 bytes for each row included), answers of a few MB, limits per minute, and 60 seconds for any request. What coaches write has 4 MB of that, AI proposals 2 MB. Built for musl the program stays under 80 MB in the heaviest case tried; with glibc set `MALLOC_ARENA_MAX=1`, or it keeps far more.
- **Half-sent requests and unread answers.** At most 128 requests of one address are under way at once (rooms counted apart), and 3,000 of all; only `/api/health` answers beyond that. Without a sign-in a request has at most 64 KB, and an AI's key is checked before its message is read. A connection whose other side takes nothing for 30 seconds is ended (`shared/line.rs`), and a person's turn lasts until the answer has gone out. The service needs `LimitNOFILE` well above 3,000.
- **Two people in one browser.** The website names the person it shows. If the browser's sign-in has become somebody else's, it gets `signed_out` instead of the other one's data.
- **Sent movements** (`movement` in feedback) are checked for shape and size only: known fields, plain keys, short lists, few levels, nothing invisible. The exact ranges are in the app's reader, which runs again wherever one is opened, so the server never says that a movement is sound.
- **Feedback** is read by the owner alone. The sender decides if the owner sees their name. Without it the app and the interface show none, but the database still knows who sent it. The technical fields are a fixed list; anything more is refused. The one open list is `seen.facts`: names and short texts, which the app shows line by line before sending. A picture must be a JPEG by its first bytes and stated size, at most 300 KB, and leaves only as text inside JSON to the owner. All pictures together take at most 30 MB, those of one person 6 MB. Pictures and details go with the message, with the account, 30 days after the owner is done with it, and after 180 days in any case. Copies stay in your backups until those are replaced. **A picture from somebody without an account** is never kept as it came (`feedback/redraw.rs`): it is read into plain dots and written anew, so a place, words or anything behind its end stay out. Reader and writer are built without unsafe code. Only one is drawn at a time, a file with many rounds or more than 2 million dots is refused before that, and at most 16 requests of that size are under way. These pictures have 10 MB of their own, so a flood takes no room from people with an account. What a picture shows, no program can judge: the owner sees none before tapping on it.
- **A room** (Taking Turns with a phone each, `together/mod.rs`) works without an account: who has the code can join. So it opens nothing else. It lives in memory, holds the newest message of at most 8 phones, locked with a key that the server never gets, and is gone after 12 hours, a restart, or when the device that opened it signs out. The server keeps only a hash of the pass. A wrong pass and an unknown room look the same. Rooms, sizes, waiting requests and requests per address are limited, so that nobody can fill the memory or hold all connections. The server does see when messages come and from which address.
- **Runs** (`sync/run.rs`) are kept for the person alone.
- **Friends** get dates and a name, under an id that leads to nothing else.
- **A Hevy key** is stored encrypted (AES-256-GCM, bound to its person). What opens it is a file beside the database, readable only by the server's user and not part of any backup. So a stolen backup does not give the keys away. After moving to another machine without that file, people type their key again. It does not help against someone who controls the running server. The key appears in no answer, export or log, and redirects are not followed, because they could carry it elsewhere.
- **Commands of whoever runs the server** (`account/operator.rs`) work only on the machine itself. No request does the same, so a stolen owner's phone gives no power over other accounts. For 30 days after a sign-in ended, the database keeps the day it was last used and the day it ended (`last_day`, `signed_out`): whoever makes a link to get back in has to know that somebody was signed in a moment ago.
- **A paused person** is refused by default: requests ask for a `Person`, and only the few that ask for `EvenPaused` let them through.
- **The copy somebody leaves behind** (`account/moved.rs`). Whoever moves to another server can lock their account here. From then on a `Person` may only read (`GET`) and take back what they shared (`DELETE`), everything else gets `moved`; a request that reads with `POST` asks for `EvenMoved` and checks itself. AIs and coaches can change nothing either. It is deleted after 30 days only if a passkey, the spare key or the password confirmed that: whoever holds an unlocked phone can lock, not delete. Any device can stop it. The address of the new server is shown to the person alone, never in a mail, and this server never calls it. After an older copy of the database was put back, the lock stays and nothing is deleted without a new yes.
- **Refused visitors** (`shared/refused.rs`, only with `SVALO_LOG_REFUSED=on`). When an address reaches a limit, one line for that minute: `refused <kind> <address>`, where IPv6 is shortened to the household. The kinds are `key` (a sign-in or an AI's key), `signin`, `join`, `pair` and `room`. At most 12 lines a minute for each kind, 5 × 12 = 60 for all, so that nobody can fill the log or hide one kind behind another; `refused-more <kind> <number>` says how many got none. Once an hour `refused-total <kind> <number>` counts all wrong tries, also of those who stayed below the limit. Tries of an address that already has to wait are not judged and not counted. Never a code, name, id or path, and nothing of it in the database. One address can be a whole gym or a mobile network, and an old phone with an ended sign-in counts too: it says "refused", not "attack".
- **News of a newer server** (`news.rs`). The server itself asks nobody. Another user on the machine does, who can't read the database or the settings. The server leaves a file with the name of the repository while the owner wants news, and takes it away when it is switched off or stops: without it no question goes out. What comes back is read as versions and days only, checked on both sides, and the link in the app is made from the number. So whoever controls the answer could at most name a wrong number. Nothing is ever installed.
- **Not covered:** whoever has administrator rights on the server can read the data. The database file is not encrypted.
- Deleted data disappears from old versions after 30 days, after a new sign-in's changes up to 7 days later, and from backups when those are replaced.

## A program with more on top

`src/plan.rs` has doors for a program of one's own that uses this one as a library: how long an account lasts, who may join without an invite, more commands, addresses and tables. Its `main` calls `plan::set` and then `program::main`. This server alone puts nothing behind them: no account ends, and nobody joins without an invite. Such a program writes its name into the database, and from then on this server doesn't open that file any more, because it would not know what the other tables are for.
