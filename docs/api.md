# Svalo server interface

The agreement between the app and the server. If something here does not fit the app, change it here first. Bodies are the app's own types from `workout/types.ts`, `gym/gym.ts` and `shared/store.ts`.

## Principles

| | |
|---|---|
| The phone owns the data | Everything is written on the phone first. The server is a copy that other devices, a coach or an AI can be let into. Without an account the app works the same |
| Private by default | A person sees their own records and the shared gyms. Nothing else, unless someone let them in |
| Nothing is lost silently | An outdated change is refused with the newer version beside it. Replaced and deleted versions can be restored for 30 days |
| Only the person decides | An AI can create a proposal and nothing else. A coach can write templates and nothing else |

## Basics

- Address: same origin, everything under `/api`. JSON in, JSON out. The largest sync is 4 MB, any other request 512 KB, one record 256 KB, one person 20 MB with old versions and proposals. When it is full, the oldest old versions make room; only when what exists now takes 20 MB is something new refused, and deleting always works. A request may take 60 seconds, and two per person run at the same time.
- An id inside an address is percent-encoded. Record ids may hold `~ : ,` and spaces, as in `pull-up~grip:shoulder width`.
- Pages at `https://localhost` and `capacitor://localhost` (the Android and iOS shell) may call `/api` from their own origin. Cookies never work there, only the token.
- Times are milliseconds since 1970, as in the app. Weights are kg.
- Web: sign-in sets a cookie the page cannot read. Android shell: sign-in returns a `token`, sent as `Authorization: Bearer …`. Ask for it with `"token": true`.
- Every request that is not GET needs the header `X-Svalo: 1`.
- `X-Svalo-Person` (website only): the id of the person the page shows. If the browser's sign-in has become somebody else's meanwhile, every request that needs a sign-in answers `signed_out`.
- A connection that takes nothing of an answer for 30 seconds is ended, and one address can have 128 requests under way (`too_many`; requests to rooms count apart).
- An error is `{ "error": { "code": "…", "message": "…" } }`. The app translates by `code`; `message` is English for developers.

| Code | Status | Meaning, and what the app does |
|---|---|---|
| `signed_out` | 401 | No valid sign-in. A sign-in ends after 180 days without use, and when an older copy of the database was put back. Keep working offline and show "sign in again". Delete nothing |
| `confirm` | 403 | Needs a passkey used within the last 10 minutes, or any way of the person. Run the sign-in again, then repeat. `with: 'passkey'` inside `error`: only a passkey or the spare key will do. `with: 'own'`: a passkey, the spare key or the password, but no code by mail and not Google |
| `forbidden` | 403 | Not allowed |
| `new_sign_in` | 403 | This device came in without a passkey a short time ago, see [Ways back in](#ways-back-in). `until`: when that ends, missing if the passkey or key that was just used is the new one. Everything else goes on, so say what is closed and until when, and offer the second way in. `until` stands inside `error`, beside `code`. Never sign out because of it |
| `not_yet` | 403 | A link to get back in that starts later. `starts`, inside `error`: when. Show "This link works from ...", and nothing about whose it is |
| `paused` | 403 | Whoever runs the server has paused this account. Nothing is deleted. Keep working offline, keep what is not sent yet, say so once, and try again at the next start, not in a loop. Never sign out because of it |
| `moved` | 403 | From 0.3.2: `{ to, until: ms \| null }` with it. The person moved to another server. Everything that would change something here. Every request of an AI gets it too, without `to` and `until`. Keep what is not sent yet, say so once, offer "Stop, stay here" (see Moving to another server), try again at the next start and not in a loop. Never sign out because of it |
| `ended` | 403 | From 0.3.6, only on a server with more on top, never on this one: the time of an account is over. Handle it like `moved`: keep what is not sent, say it once, never sign out, never delete anything on the phone |
| `not_found` | 404 | Does not exist, or is not yours. The two are not told apart |
| `conflict` | 409 | Someone changed it meanwhile |
| `invalid` | 422 | The content is wrong. `message` says what. Do not send it again unchanged |
| `too_many` | 429 | Wait a minute |
| `update_app` | 426 | The app is too old: its sync version `v` is no longer known, see [Old apps, old servers](#old-apps-old-servers). Keep working offline, ask to update. Also from `accept` of a machine proposal without `done` |
| `update_server` | 426 | Only from `POST /api/sync`: the server is too old for this app. Keep working offline, don't look for a newer app, see [Old apps, old servers](#old-apps-old-servers) |
| `server` | 500 | Our fault. Try later |
| `weak_password`, `no_account`, `other_person` | | See [Password and Google](#password-google-and-the-android-app-through-the-browser) |
| `hevy_…` | | See [Hevy](#hevy) |

## Account

Passkeys follow the browser's own format: pass `options` to `PublicKeyCredential.parseCreationOptionsFromJSON` or `parseRequestOptionsFromJSON`, and send back `credential.toJSON()`.

| Request | Body | Answer |
|---|---|---|
| `POST /api/invites/look` | `{ code }` | `{ kind: 'join' \| 'recover' \| 'coach', history, weight, expires, from, joins }`. What a code is for, before using it. `from`: who made it, or null. From 0.3.1 `joins: boolean`: true for `join`, and for a `coach` code that also makes an account |
| `POST /api/join/start` | `{ invite, name }` | `{ flow, options }` |
| `POST /api/join/finish` | `{ flow, credential, device, token? }` | `Session` |
| `POST /api/signin/start` | `{}` | `{ flow, options }` |
| `POST /api/signin/finish` | `{ flow, credential, device, token? }` | `Session`. If the same person is signed in here already, that sign-in is refreshed and there is no new `token`. This is also how to answer `confirm`. A new sign-in here ends the one the request came with (also for `pair/finish` and `join/finish`): use only the new `token` |
| `POST /api/pair` | `{}` | `{ code, expires }`. Eight characters, one use, 5 minutes. Needs a recent passkey, because it lets a device in for good |
| `POST /api/pair/finish` | `{ code, device, token? }` | `Session` |
| `POST /api/signout` | `{}` | `{}` |
| `POST /api/spare-key`, `DELETE /api/spare-key`, `POST /api/signin/key`, `/api/join/key`, `/api/returns/{id}/refuse`, `/api/returns/{id}/records`, `/api/recover/stop` | | See [Ways back in](#ways-back-in) |
| `GET /api/me` | | `Me` |
| `PATCH /api/me` | `{ name }` | `Me` |
| `DELETE /api/me` | | Deletes the account and everything in it. Needs a recent passkey. `{ waits: true }` if only Google confirmed it |
| `GET /api/export` | | Everything stored about the person, as one JSON file. `account` also has `paused` (since when), and `lastDay` and `signedOut`: the day a sign-in that has ended was last used, and the day it ended, each kept for 30 days, else null. Also `spareKeys` (only when they were made) and `returns`. `email`, `emailBefore`, `password` (only when it was made), `google` (the number that stands for the person there), `later` and `knownDevices`. From 0.3.2 `moved` |
| `POST /api/passkeys/start`, `/finish` | `{}`, `{ flow, credential, name }` | Another passkey. Needs a recent passkey |
| `DELETE /api/passkeys/{id}` | | Not the last one; not the last way in. Needs a recent passkey |
| `DELETE /api/devices/{id}` | | Signs that device out. `confirm` with `with: 'own'` if a step waits (`later`, `password.before`) and it is the last other device that could stop it. Say so, and offer to stop the step instead |
| `POST /api/invites` | `{}` | `{ link, expires }`. One person, 7 days. Needs a recent passkey. Only while `me.mayInvite` is true, else `forbidden`. A member can have 5 unused links, then `invalid` |
| `GET /api/server` | | `{ inviting: 'owner' \| 'everyone', hosted: boolean, news? }`. Owner of the server only. From 0.3.1 `news: { on, from, running, asked: ms \| null, newer: { version, day, security, link } \| null }`, missing where it isn't set up (`SVALO_NEWS`). `from`: the repository at GitHub. `link` is made by the server from the number, always at github.com |
| `PATCH /api/server` | `{ inviting?, news? }`, at least one. `news` from 0.3.1 | The same. Owner only. `news: false` ends the questions to GitHub at once. `'everyone'` needs a recent passkey. A password (and a code by mail) is not enough: `confirm` with `with: 'passkey'`. Back to `'owner'` cancels the unused links of others. When `hosted`, it stays `'owner'`: hide the switch |

```ts
interface Session { me: Me; token?: string }
interface Me { id: string; name: string; owner: boolean;
  paused?: boolean;
  mayInvite: boolean;           // show the invite button by this, not by owner
  passkeys: { id: string; name: string; created: number; used: number | null; back?: string | null }[];
  devices: { id: string; name: string; created: number; used: number; current: boolean; back?: string | null }[];
  // see Ways back in. `back` above: the id of the return it grew out of, while that is new
  spareKey?: { created: number; doubtful: boolean; back: string | null } | null;
  returns?: Return[];
  recover?: { starts: number; expires: number } | null;    // whoever runs the server made a link into this account
  // from 0.3.2, see Moving to another server. Missing: the server doesn't know it, so don't offer to lock
  moved?: { id: string; to: string; device: string; at: number; due: number | null } | null }
interface Return { id: string; how: 'spare' | 'link'; device: string; at: number; until: number;
  mine: boolean;                // this device came in like that, or was let in by one that did
  refused: boolean;             // somebody said "This wasn't me". Listed only while its records can still be put back
  records: number }             // how many records it changed
```

**A paused account** gets `paused` for every request with its sign-in, and for its AIs, except these: `GET` and `DELETE /api/me`, `/api/export`, passkeys, the spare key, `/api/returns/{id}/refuse`, `/api/recover/stop`, `/api/pair`, `/api/signout`, `/api/devices/{id}`, `GET /api/notices` and `/api/notices/read`. Signing in works. From 0.3.2 links they made for others and nobody used end for good. So the app still shows Account, export and "Delete account". A coach or friend of a paused person notices nothing; a coach who is paused gets `paused` themselves. Rooms this person opened end within a minute.

**Signed out by whoever runs the server**, for a stolen phone: all devices get `signed_out`, AIs lose their connection, unused recovery links and coach codes end, rooms within a minute, and on wish the passkeys and the spare key too. Coaches and friends already let in stay. From 0.3.2 the invites and coach's links that the person made for others and nobody used end too.

An invite link is `https://gym.example.com/#join=CODE`. The code is behind `#`, so it never reaches a server log. The app reads it, then removes it from the address bar.

**Android shell.** A passkey belongs to `gym.example.com`, and the shell's web view has another origin. So the phone signs in with a pairing code: on the website "Add a phone" shows it, the app asks for it. A paired phone has no passkey behind it, so everything that needs a recent one (deleting the account, another phone, AI keys) is done on the website: answer `confirm` there with a link, not a loop. Say beside the code that it must not be read out to anyone. Real passkeys in the shell can come later without changing this interface.

### Ways back in

Two ways into an account without its passkey: a **spare key** on paper, and a **link** that whoever runs the server makes with `recover`. Ask `GET /api/health` first: `version` on, and `domain`, which the key is bound to. Without them hide all of this.

| Request | Body | Answer |
|---|---|---|
| `POST /api/spare-key` | `{ value }` | `Me`. Makes one, or replaces the one before. Needs a recent passkey (`confirm`). `invalid`: the value is not 32 bytes, or is in use |
| `DELETE /api/spare-key` | | `Me`. Needs a recent passkey. `invalid` for somebody without a passkey: it is their only way in |
| `POST /api/signin/key` | `{ value, device, known?, token? }` | `Session`, like `signin/finish`. `known` is the mark of this device: with it the sign-in is not new, as with a password; the key is used up all the same. `forbidden`: fits nobody, was replaced or used up. Also answers `confirm`: from a person's own device without a new `token` |
| `POST /api/join/key` | `{ invite, name, value, device, token? }` | `Session`. Joins, or uses a `recover` link, with a spare key instead of a passkey |
| `POST /api/returns/{id}/refuse` | `{}` | `Me`. "This wasn't me". Needs no passkey. Also ends every other return with the same spare key. `new_sign_in` from a device that is new itself |
| `POST /api/returns/{id}/records` | `{}` | `Me`. After refusing: puts every record that sign-in changed back to what it was right before. Sync afterwards |
| `POST /api/recover/stop` | `{}` | `Me`. Ends the link of whoever runs the server. Any device may, without a passkey |

**A lost answer.** `signin/key` and `join/key` use up the key or the invite, and the connection can break before the answer is there. So send the header `Idempotency-Key` with both: 32 to 100 random letters, digits, `-` or `_` from `crypto.getRandomValues`, a new one for each try by the person, the same one when only the request is repeated. For 10 minutes the same header with the same body gets into the same sign-in, with a new `token`; the one before is dead. It does not outlive a restart of the server. `POST /api/spare-key` needs none: the same value again is accepted.

**The key.** The phone makes it, and the server never gets it.

1. 20 signs out of `0123456789ABCDEFGHJKMNPQRSTVWXYZ`, each from `crypto.getRandomValues` (a byte `& 31`). Show it in groups of four.
2. Clean what somebody types, always like this: capitals, throw away everything but letters and digits, `O` to `0`, `I` and `L` to `1`. Then it has to be exactly 20 signs of that alphabet; `U` is none of them. If not, say so and send nothing.
3. Two values with HKDF-SHA-256 (WebCrypto has it): the key's 20 signs as ASCII, empty salt, 32 bytes out, info `svalo spare key 1|<domain>|sign in` and `svalo spare key 1|<domain>|drawer`. `domain` is from `/api/health` of the server the key is for. **Take it only if it is the host you talk to, or a parent of it.** Otherwise hide all of this and send nothing: a foreign server could name another one's domain, collect the value and use it there. Written as base64url without `=`, 43 signs.
4. `value` in the requests is the one for `sign in`. The one for `drawer` stays on the phone and is not used yet. Do not send or store it.

| Typed, domain `my.example.com` | `sign in` | `drawer` |
|---|---|---|
| `0123-4567-89AB-CDEF-GHJK` | `IJyxOjsKu8rQJAKglKwxVp1tct9zOjYF92BltoHFfVE` | `vF0eYlnUROgVhuQLRRIReQ9I1oLiLs2z_27C-A8tL0Q` |
| ` k7mp 2xqr-9wtz ovhn-iLc4` is `K7MP2XQR9WTZ0VHN11C4` | `gSMcTNJWT-b-fiUdO657A9Jt4Q4LMy1lDu6RLhV1QEY` | `BL5lUmBrm23U6L27OXxiq6CJSOCmFONFsGbT-dYyYe4` |

Make both a test in the app: another rule later would make another key out of the same paper.

- Show the key once, after the server has taken it, to be written down, saved or printed. It never goes into a report or its picture, Google's backup, the saved copy or a log. Mark a copy to the clipboard as sensitive for Android.
- Say beside it: whoever has it can read and take along everything at once.
- Offer it after joining and in Account, never force it. The passkey stays the first button. In the browser offer joining with a key only where no passkey can be made; the Android app may offer it directly.
- **With a passkey in the account** the key works once. Then offer a new passkey and a new key (`me.spareKey` is null).
- **Without any passkey** the key stays, is the usual way to sign in, and answers `confirm` for ten minutes: ask for it where a passkey would be asked for.
- `spareKey.doubtful`: an older copy of the server's database was put back, so a key that was replaced since then may work again. Offer a new one.
- When a server moves to another domain, its keys end as the passkeys do.

**New for seven days.** Whoever comes in with either of the two is new, together with every passkey, key and device made from there, if anybody was signed in during the last 30 days. Then `me.returns` has an entry with `mine: true`.

| Works at once | Closed until `until` (`new_sign_in`) |
|---|---|
| Logging, sync, own data, export, friends' days | Removing older passkeys and devices, removing the spare key, deleting the account |
| Adding a passkey, making a key, letting in a device: all as new as this one | Letting in a coach, an AI or a person, opening a switch for them, connecting Hevy |
| Ending itself and what it made | Coaching others (`clients` is empty), accepting as a coach, the owner's pages (`me.mayInvite` is false), saying that a shared gym is or is not a home |

A key made meanwhile stands beside the older one and takes its place after the seven days. If the 20 MB are full, a new sign-in's change is refused instead of dropping older versions, and new sign-ins may add 2,000 records together (`invalid` after that).

The seven days end at once when the person shows **a second way that was there before**, on this device: an older passkey (`signin/start`, `/finish`), or after a link the older spare key (`signin/key`). Offer that beside the notice. The same key once more, or what was made meanwhile, only confirms. On an older device a new passkey or key answers `new_sign_in` without `until`: say that it is still new.

**What the app shows**

1. On older devices, for each entry of `returns` with `mine: false` and `refused: false`, where it cannot be missed: "Somebody came in with your spare key" (`how: 'spare'`) or "with a link from whoever runs this server" (`'link'`), the device and the time, and **This was me** (only closes it on this device) and **This wasn't me** (`refuse`).
2. If the account has no passkey and `how` is `'spare'`, refusing ends the key that is their only way in. So offer this order: type the key on this device (that confirms), make a new one and show it, then refuse. Who has no copy of the key any more can refuse at once: say plainly that this device stays signed in, and that another one then needs a link from whoever runs the server. An older device cannot make a key without the old one, or a found old phone would shut its owner out.
3. After refusing, if `returns` still has the entry (`refused: true`, `records` above 0), offer "Put back what it changed", with the number. It can be done for 30 days. With several, the newest first. Without it everything stays as it is now, and single records can be restored as always.
4. **An old phone was stolen** and refuses its owner, or stops the link: whoever runs the server first runs `signout <id> --passkeys`, which leaves nobody who could, then `recover <id> --now`, after seeing or calling the person. Name that way where the app says who can help.
5. While `me.recover` is there: "A link into your account was asked for and works from ...", with **Stop**. It waits three days if anybody was signed in during the last 30, and works for one day from `starts`.
6. On the new device: what is closed, until when, and how to end it now.

Take all of this from `me`, not from the notices: a new sign-in can mark those as read. Look at `me` when the app opens and when the badge for notices changes, because there are no push messages. What an older app does not know of this it shows as an unknown notice, and it sees `new_sign_in` as an unknown code: nothing is lost by it.

### Password, Google, and the Android app through the browser

Also signing in with a code by mail.

Each is off until whoever runs the server sets it up. Ask first: `GET /api/ways`, without a sign-in, answers `{ mail: boolean, password: boolean, google: boolean, app: boolean }`. An older server answers 404: all false. `mail` (missing before: false) is signing in with a code by mail. It and `password` are on together: people choose. What is false is not shown, and its requests answer `not_found`.

| Request | Body | Answer |
|---|---|---|
| `POST /api/join/mail` | `{ invite, address }` | `Asked`. Sends a code there. Not with a `recover` link (`invalid`): that takes a passkey or a spare key. From 0.3.6 without `invite`: `conflict` (409), before it was `invalid` (422) |
| `POST /api/join/mail/finish` | `{ flow, code, name, password?, device, token? }` | `Session`. `password` can be left out where `mail` is true: a code by mail then opens the account each time |
| `POST /api/signin/mail` | `{ address, known? }` | `Asked`, the same whether somebody has this address or not. A code to sign in, or to confirm where the person is signed in. Say "If this address belongs to an account, a code is on its way". `expires` is ten minutes away |
| `POST /api/signin/mail/finish` | `{ flow, code, device, known?, token? }` | `Session`, like `signin/finish`: on a device of the same person it confirms, without a new `token`. `forbidden`: wrong, used, or too late, never which |
| `POST /api/signin/password` | `{ address, password, device, known?, token? }` | `Session`, like `signin/finish`: on a device of the same person it confirms, without a new `token`. `forbidden`: address or password wrong, never which |
| `POST /api/password/forgot` | `{ address }` | `Asked`, the same whether somebody has this address or not. So say "If this address belongs to an account, a code is on its way" |
| `POST /api/password/forgot/finish` | `{ flow, code, password, device, token? }` | `Session`. The new password works at once. On a device of the same person there is no new `token`, and it confirms nothing there. Such a device doesn't become new by it, and the password from before works beside the new one for seven days (`password.before`), see "Steps that wait" |
| `POST /api/email` | `{ address }` | `Asked`. Adds or changes the address. Needs a recent confirmation |
| `POST /api/email/finish` | `{ flow, code }` | `Me` |
| `DELETE /api/email` | | `Me`. Takes the address and the password away. Needs a recent confirmation. `invalid`: the only way in |
| `POST /api/email/undo` | `{ address, code }` | `{}`. For the code in the mail to an address that was replaced or removed, 7 days. Without a sign-in. An address that was `shut` is shut afterwards too, and no code goes there if a passkey, the password or the spare key confirmed the change |
| `POST /api/email/prove`, `/finish` | `{}`, `{ flow, code }` | `Asked`, `Me`. A code to the person's own address, as the second way that ends the seven days |
| `POST /api/password` | `{ password }` | `Me`. Sets or changes it. Needs a recent confirmation and an address (`invalid` without). Ends what is still new, like "This wasn't me" |
| `POST /api/known` | `{}` | `{ known }`. A mark of this device, see below |
| `POST /api/google/start` | `{ what: 'signin' \| 'join' \| 'add' \| 'confirm', invite? }` | `{ url }`. `invite` only for `join`. `add` needs a recent confirmation |
| `POST /api/google/finish` | `{ ticket, device, name?, known?, token? }` | `Session`. `name` only for `join`. `no_account`: nobody here uses this Google account. `other_person` |
| `DELETE /api/google` | | `Me`. Needs a recent confirmation. `invalid`: the only way in |
| `POST /api/later/{id}/stop` | `{}` | `Me`. Stops a step that waits. Any device, without a confirmation |
| `POST /api/app/start`, `/let-in`, `/finish` | | See [The Android app](#the-android-app-through-the-browser) |

`Asked` is `{ flow: string; expires: number }`. All of these also work for a paused account.

```ts
interface Me {                  // what is new
  email?: { address: string; since: number; shut: number | null } | null;   // shut: until then it brings no new password, lets in only devices with a mark, and proves nothing
  password?: { created: number; back: string | null;
    before?: { id: string; device: string; at: number; due: number } | null } | null;   // see "Steps that wait"
  google?: { since: number; shut: number | null } | null;                   // shut: until then it lets in no new device
  later?: { id: string; what: 'passkey' | 'spare' | 'email' | 'address' | 'leave'; arg: string; device: string; at: number; due: number }[] }
interface Return { how: 'spare' | 'link' | 'password' | 'mail' | 'google' }  // mail: a code from the mailbox, to sign in or for a new password
```

| New code | Status | Meaning |
|---|---|---|
| `weak_password` | 422 | `why`, inside `error`: `short` (under 15 signs), `long` (over 128), `leaked` (stands in a public list), `repeated`, `keyboard` (rows of the keyboard or the alphabet), `address`, `name`, `svalo` (little more than that word). Say the reason. The code from the mail is not used up, only the password is asked for again |
| `no_account` | 403 | See `google/finish`. Offer to join with an invite, or to sign in another way and connect Google in Account |
| `other_person` | 409 | Somebody else's account than the one it was begun with. Nothing happened |
| `confirm` with `with: 'passkey'` | 403 | The owner's steps: a password, a code by mail or Google is not enough. Ask for the passkey or the spare key. An owner without either adds one first |

**The code.** Eight letters and digits, for example `7K3P0119`, in the mail in one piece, so that it copies clean. It is typed or pasted on the device that asked: `flow` stays with the page and the code comes by mail, one is worth nothing without the other. One hour, for signing in ten minutes, once, 5 wrong tries. Capitals, dashes and look-alikes don't matter. Keep `flow` where a reload finds it (`sessionStorage`), not in an address.

**The code for signing in**. The passkey stays the first button; this is for a new device, or after signing out. The sign-in lasts like any other, so nobody types a code each day.

1. Ask for the address (`type="email"`, `autocomplete="username"`), send `signin/mail`, always with `known` if this device has one for the server.
2. One field for the code: `autocomplete="one-time-code"`, `autocapitalize="characters"`, `spellcheck="false"`, no `maxlength` under 12, pasting allowed. Say that it works for ten minutes, and that only the newest code fits: each request has its own `flow`, so throw the old one away when a new one is asked for. "Send again" after a minute at the earliest.
3. Send `signin/mail/finish`, with `known` and an `Idempotency-Key`.

This also works inside the Android app, without the browser: there is no password for a password manager to fill in. Never read the code from a link: the mail has none. Below the field: "Type the code only here. Nobody from Svalo will ever ask you for it."

- `too_many`: 5 mails, or 20 tries with a password, for one address from one visitor, counted until the full hour. In a day one address gets at most 10 codes that strange devices asked for, and 10 more that devices with a mark or a sign-in of that person asked for; beyond that no mail comes, and the answer stays the same. Strange devices together have 100 tries a day with one account; devices with a mark, passkeys and the spare key go on. So say "Too many tries. Wait a while, or sign in another way". No mail came: say to look in the spam folder and to ask again after a few minutes. When the day's mails are used up the answer stays the same.
- An address that already has an account gets another mail when somebody wants to join with it, and the page is told nothing.
- An address in ASCII only, capitals become small letters.
- `Idempotency-Key`, as with the spare key, for `join/mail/finish`, `signin/mail/finish`, `password/forgot/finish` and `google/finish`.

**The form.** A real `<form>` with `autocomplete="username"` for the address (`type="email"`), `new-password` when making one, `current-password` when signing in. One field, with a button that shows it, no second one, pasting allowed, `passwordrules="minlength: 15; maxlength: 128;"`. Above the field say which server gets it. Never send, log or report a password anywhere else. Beside adding an address: "Whoever can open this mailbox can get into your Svalo."

**New or not.** The seven days of [Ways back in](#ways-back-in) hold here too, if anybody was signed in during the last 30 days:

| Came in with | New | A second way that ends it at once |
|---|---|---|
| Password | On a device without a mark | Code by mail (`signin/mail` or `email/prove`), spare key, Google, older passkey |
| Code by mail | On a device without a mark | Password from before, spare key, older passkey |
| New password by mail | Always, except on a device that is signed in and not new | Spare key, older passkey |
| Google | On a device without a mark | Password, spare key, older passkey |
| Spare key | Always | Password, code by mail, Google, older passkey |
| Link of whoever runs the server | Always | Any that was there before |

- **The mark.** After every sign-in, and once for devices that are signed in already, ask `POST /api/known` and keep `known` beside the server's address, also after signing out. Send it with `signin/password` and `google/finish`, with `signin/mail` and its `finish`, and with `signin/key`; older servers ignore it there. It opens nothing. It ends when another device removes this one, and 180 days after the last use. The marks of all devices that are signed out also end with "This wasn't me", with a new password, and when any device is removed: they are strange then. One for each person and server; never in a report, a backup or the synced settings.
- While new, adding or changing the address, the password and Google are closed (`new_sign_in`).
- "This wasn't me" after a password: that password is gone, because somebody knows it. If there was one beside it, that one stays, so look at `password` in the answer. Offer to set another one right away. After a mail or Google: the password from before is back, and `shut` says until when no new device gets in that way. A device with a mark that is not new itself still does with a code by mail. On a device that is new, neither a mail nor Google ends the seven days then.
- A new password by mail ends every other sign-in that is still new, and no older one.
- Words for `how`: "with your password", "with a code from your mailbox" (`mail`), "with Google".

**Google.** Nothing of Google may be on the page: no script, no font, no picture from there. The button is ours. Below it: "Google then knows that you use Svalo and when you sign in with it."

1. On the tap send `google/start` and go to `url` in the same tab.
2. Google sends the browser to `/api/google/back`, and that to `/#google=<word>`: a ticket, `cancelled` or `failed`. A service worker must leave everything under `/api/` alone, also when it is a page being opened.
3. The page takes it out of the address bar and sends `google/finish`. For joining it asks for the name first; the ticket lasts ten minutes. It works only in the browser that began. Keep in `sessionStorage` what was begun.

Only on the website, never from the shell's own pages: there Google works through the browser, see below.

**Steps that wait.** Whoever holds an unlocked phone can open its mailbox and its Google account too. So if Google, or a code by mail, was the last thing that confirmed, these wait seven days: removing the last passkey, spare key or password while only Google or the address is left (the last passkey or spare key also while a password is left, because the mailbox makes a new one), changing the address, deleting the account. A passkey, spare key or password that was made after one of these alone counts for no more than that for seven days, so these steps can wait although a passkey was just used: show `later`, it is no fault. `DELETE /api/me` then answers `{ waits: true }` and signs nobody out, the others answer with `later` filled. Show each entry on every device where it cannot be missed, with **Stop**: "Your account is deleted on ...". With `what: 'leave'` and `arg: 'operator'` it was whoever runs the server, because somebody asked them by mail. "Somebody asked for this account to be deleted. It goes on ...", with **Stop** like the others. A person who confirms with a password, passkey or spare key waits for nothing. After joining with Google or only an address offer a passkey or a spare key once.

**A new password or spare key that only a mail or Google confirmed** works at once, and the one from before works beside it for seven days. That waits like the other steps, with the notice `later` and a mail:

- The spare key stands in `later` with `what: 'spare'` and `arg: 'replaced'`. Say "The spare key you had before stops working on ...".
- The password stands in `password.before` and not in `later`, because an app may fall over a `what` it does not know. Show it in the same place: "The password you had before stops working on ...".
- **Stop** is `POST /api/later/{id}/stop` for both. The new one is gone then and the one from before stays. Say that before: "Keep the old one and remove the new one".

A person who confirms with a passkey, the old password or the old spare key replaces them at once, as before.

An app must not fall over a `what` that it does not know: show "A change to your account waits until ..." with **Stop**.

**The last way.** A passkey, the spare key, the address (with its password, if there is one), or Google can be removed as long as any other of them is left. `invalid` otherwise.

**Mails** go out for a sign-in on a device without a mark, a new password, a new, changed or removed address, a way added or removed, a link from whoever runs the server, and steps that wait. They are in English, plain text, without links. The one to an old address says: open Svalo, choose **My address was changed** where you sign in, and type this code. So that has to be there, with a field for the address and one for the code (`email/undo`).

New kinds of notices: `password_set`, `email_set`, `email_removed`, `google_added`, `google_removed` (`who` is empty), `later` (`who`: the `what` from above).

#### The Android app through the browser

The app opens the real browser, where every way to sign in works and the password manager knows the address, and gets a code back by a verified link. `app` in `/api/ways` is true only where whoever runs the server has set the address of that link (`SVALO_APP_LINK`). Otherwise the app offers the code from the website, as before.
| | Who | What |
|---|---|---|
| 1 | App | Makes a `secret`, 32 bytes from `crypto.getRandomValues` as base64url (43 signs), and keeps it with the time and the server's address. `challenge` = base64url of the SHA-256 of those 43 signs |
| 2 | App | Opens `<origin>/#app=<challenge>` in the real browser or a Custom Tab, never in a view of its own. To confirm: `/#app=<challenge>&as=<id of the person>`. With an invite: `/#app=<challenge>&join=<code>` |
| 3 | Page | Takes that out of the address bar and sends `POST /api/app/start { challenge }`. From here the round lives 15 minutes |
| 4 | Page | Lets the person sign in, in any way, or join. **Also when somebody is signed in already it asks first:** "Sign in the Svalo app on this phone as <name>?", with a tap. Never by itself |
| 5 | Page | `POST /api/app/let-in { challenge }` gives `{ link, expires }`. The person taps, and the browser opens `link` |
| 6 | App | Gets `<SVALO_APP_LINK>#code=<code>` as a verified link and sends `POST /api/app/finish` |

| Request | Body | Answer |
|---|---|---|
| `POST /api/app/start` | `{ challenge }` | `{ expires }`. No sign-in needed. The same one twice changes nothing. `invalid`: not 43 signs |
| `POST /api/app/let-in` | `{ challenge, as? }` | `{ link, expires }`. Needs a sign-in confirmed within ten minutes, else `confirm`, as `POST /api/pair` does. `forbidden`: this round was never begun or is over. `other_person`: `as` is somebody else than who is signed in here |
| `POST /api/app/finish` | `{ code, secret, device, as?, token: true }` | `Session`. `forbidden`: wrong, used or expired code, or another secret. `other_person`: nothing happened |

- The code works once, for one minute, on this server, and only with the secret. If the answer gets lost, the same code with the same secret gets into the same sign-in again within that minute, with a new `token`; the one before is dead.
- **Confirming:** send `as`, and the app's present token as always. If it is the same person, that sign-in is refreshed and there is no new `token`. If not, `other_person` and nothing changes, on both sides.
- The app's sign-in counts as confirmed only if the person confirmed after step 3, in this very round. Otherwise the next step that needs it answers `confirm`.
- It takes over from the browser's sign-in what that grew out of and until when it is new (`me.returns`).
- It ends the sign-in the request came with, as `pair/finish` does, except when confirming.

What the app has to hold to:
1. Take a code only while a round of its own is open. A link without one: say "open Svalo and tap Sign in", send nothing.
2. The secret stays on the phone, never in an address, a report, a backup or the log. It is thrown away after `finish`, after 15 minutes, or when a new round begins. It has to survive Android closing the app in between.
3. Never `svalo://` or any other scheme of one's own.
4. The page behind `SVALO_APP_LINK`, when it opens in a browser instead: "Open this in the Svalo app", never the code.

### Moving to another server (from 0.3.2)

The copy that stays here is locked, and deleted after 30 days if the person confirmed that. No app uses it yet.

| Method and path | Body | Answer |
|---|---|---|
| `POST /api/me/moved` | `{ to, delete?: boolean }` | The same as `GET /api/me`. Locks the account here. `to`: `https://` and a host, a port if needed, nothing after it, plain ASCII (an address with accents as `xn--`), at most 200 characters, not this server: otherwise `invalid`. With `delete: true` it is deleted after 30 days, and that needs a recent passkey, spare key or password: `confirm`; whoever confirmed only by mail or Google gets `confirm` with `with: 'own'`. Without `delete` it stays locked and nothing is ever deleted. A sign-in from the last days gets `new_sign_in`, the owner of the server `forbidden` |
| `POST /api/later/{id}/stop` | `{}` | As before, with `me.moved.id`: takes the move back. Any device, no confirmation |
| `GET /api/records/count` | | `{ workout: 780, ... }`, own records without deleted ones. A kind that is missing has none. Equal numbers do not mean equal contents: compare ids and what the new server refused as well |

- **What still works while moved:** every `GET` of a signed-in person, `POST /api/sync` with empty `changes`, every `DELETE` (take back what one shared, delete the account at once with a passkey), signing in and out, passkeys, spare key, export, `/api/later/{id}/stop`. With `changes` in it the whole sync request is refused, so nothing gets lost halfway.
- **Asked again:** the 30 days don't start anew. Another `to` replaces the address. A later `delete: true` on a lock without an end starts 30 days from then. `delete` can't be taken away alone: stop, and ask again without it.
- **Order in the app:** first everything is on the new server and compared (`records/count`, ids), then this request, last.
- New kind of notice `moved`, on every device; `who` is the address. **The address may be a trap:** whoever holds an unlocked phone can write any address there, also a copy of our sign-in page. So "Stop, stay here" comes first, the address is shown in full as text with "Only if you did this yourself", and opening it is never a plain button on another device. Without a confirmed deletion the notice comes back every 30 days.
- Mails: one about the lock, and one after 30 days if the copy is still there because nobody confirmed. Neither names the address.
- `DELETE /api/devices/{id}`: the last other device stays (`confirm` with `with: 'own'`) while a deletion waits, also this one. A lock without an end doesn't count.
- Coaches keep reading. Saving a workout for somebody who moved is `forbidden`, without saying where they went.
- From 0.3.6, stopping a move also takes its `moved` notices off the list, on every device. Offer the lock only from this version on.
- From 0.3.6, after whoever runs the server ended all sign-ins (`signout`), the copy stays locked and `me.moved.due` is null: the deletion needs a new yes.

## Sync

One request does both directions. Call it after a workout, when the app opens, when the connection comes back, and every few minutes while open.

```ts
// POST /api/sync
interface SyncRequest { v: 1;            // see Old apps, old servers
  cursor: string | null; changes: Change[];         // at most 500 changes
  gyms?: string[] }           // only these shared gyms, see Gyms.
interface Change { kind: Kind; id: string; base: number; body: object | null }  // base 0 = new here; null = deleted
type Kind = 'workout' | 'template' | 'note' | 'favourite' | 'settings' | 'gym' | 'own' | 'run';

interface SyncAnswer {
  v: 1;
  results: Result[];          // one per change, same order. Can be shorter: what has no result was not looked at, send it again
  records: Rec[];             // what changed elsewhere since the cursor
  gyms: SharedGym[];          // shared gyms that changed
  cursor: string;             // store it only after records and gyms are saved
  more: boolean;              // true: call again right away
  resend: boolean;            // true: the server lost its place, for example after a backup was put back
  notices: number;            // unread, for a badge
  proposals: number;          // open, for a badge
}
type Result = { ok: true; rev: number }
  | { ok: false; code: 'conflict'; current: Rec }
  | { ok: false; code: 'invalid'; message: string };
interface Rec { kind: Kind; id: string; rev: number; body: object | null; by: 'me' | 'coach' | 'ai'; at: number }
```

### Old apps, old servers

`v` names the rules of syncing. There is only 1 so far, and every app that is out sends it.

**What a server says**
- `GET /api/health` has `sync: [oldest, newest]`, now `[1, 1]`. An app can look there before somebody moves to that server.
- A `v` below that range gets `update_app`, above it `update_server`, both with `sync` inside `error`. Nothing was saved then.
- The answer has the `v` of the request.

**Within one `v` there are only additions.** No field goes away or gets another meaning, and nothing new is demanded of an old app. Unknown fields and codes are ignored, not refused, on both sides, and unknown fields are kept (rule 7 above, with its exception for notes and favourites). An old server refuses a new value in a field that it checks (a new choice of an exercise, for example) with `invalid`: so the server goes live first, and an app offers such a value only where the server is new enough, or keeps that record unsent and tries it again later. Somebody's own server can stay behind while the app updates itself.

**A new `v`** comes only when that can't work, and only if records can be translated between it and the one before **in both directions without losing anything**: two phones of one person can speak different ones, because the web part updates itself and an old Android file doesn't. The server translates.

**How long the one before stays:** server and app both keep it for 6 months after the Android file with the new one is out. A sign-in that nobody uses lasts about as long. Only a security hole may shorten it.

**The first app that sends 2 has to**
- still speak 1, and go down to the newest one that both know, by the `sync` in the refusal. It tries its newest one again at a start;
- know `update_server`, for example: "This server is too old for this app. Your workouts stay on this phone and sync once the server is updated."

| Kind | id | body |
|---|---|---|
| `workout` | `Workout.id` | `Workout`, finished only. Never `live`, `draft` or made-up samples. If some got there with `sample: true`, a coach and an AI do not see them. Please add `bodyKg` to it, so later scores do not change with the setting |
| `template` | `Template.id` | `Template` |
| `note` | exercise id without version | `{ text }` |
| `favourite` | exercise id | `{}` |
| `settings` | `me` | What should follow the person: `bodyKg`, `weight`, `ask`, `rest`, `restSeconds`, `gymId`, `bands` (below). Theme and sound stay on the device |
| `gym` | `Gym.id` | `Gym`, private ones only |
| `own` | `own-` and 6 to 40 of a-z0-9 | `OwnExercise`, below |
| `run` | `run-` and 6 to 40 of a-z0-9 and `-` | `Run`, below |

**Custom exercises** (kind `own`).

```ts
interface OwnExercise {
  name: string;                               // 1 to 60 characters, one line, single spaces, nothing invisible
  load: 'body' | 'barbell' | 'plates' | 'stack' | 'pair' | 'single' | 'band';
  timed?: boolean; sides?: boolean; lifts?: boolean;
  like?: string;                              // the exercise of ours it was copied from
  needs: string[][];                          // at most 6 groups of 1 to 12 part ids. Empty: every gym allows it
  other?: { name: string; gyms: string[] };   // equipment we don't list (name as above), and the at most 50 gyms that have it
  now?: string;                               // the exercise of ours it was joined to
  muscles: Record<string, number>;            // at most 30, each above 0 and up to 1
  note?: string;                              // up to 500 characters
  from?: 'link'; asked?: string; old?: boolean;
  move?: object }                             // the person's own movement, up to 8,000 bytes beside the 4 KB. Never for a coach or an AI
```

- Checked when it is saved, and refused instead of repaired. Up to 4 KB each and 500 per person. Fields the server does not know are kept and shown to nobody else.
- Notes, favourites, workouts and templates use its id like one of ours, without `~`. They may arrive before it.
- `old: true` removes it: no longer offered, still named. A deleted record is unknown to a coach and an AI, so prefer `old`.
- With `now`, a plan by a coach or an AI gets our exercise instead, and an AI finds its history there. If the server does not know that exercise, the own one stays.
- An AI sees the name, muscles, weight type, `like` and what the gym lacks for it. Never the note, `from` or `asked`. It cannot add or change one.

**Runs** (kind `run`).

```ts
interface Run {
  at: number;               // noon when only the day is known
  kind: string;             // 1 to 20 characters: 'easy' | 'fast' | 'long' | 'sprint' | 'race' | 'unknown' | 'none'. A later app may add one
  down?: boolean;           // much downhill
  far?: boolean;            // a race of marathon length or more
  usual?: string }          // the day in the usual week that it stands in for, 2026-12-28
```

- A run that stands in for a usual one has that day as its id, `run-2026-12-28`, so two phones never make two of it. The second one gets `conflict`: the app decides which stays. `none`: the usual run of that day did not happen.
- Up to 1 KB each and 5,000 per person. Other fields are kept.
- Only the person gets their runs and `settings.running` (usual week, what matters more, race day). No coach, AI or friend does, whatever is switched on.

**Easier versions**. The server passes all of this on unchanged with sync, any version of it. A coach and an AI see the two fields of a set too.

```ts
// Two optional fields of a set in a finished workout. Missing in everything saved before
down?: true;                                          // a negative: only the lowering. n = lowerings, rir = lowerings left
band?: { id: string; name: string; kg?: number };     // which own band helped, copied as it was that day. kg = its rough help
// settings.bands: the person's own bands
interface OwnBand { id: string; name: string; kg?: number; from?: 'printed' | 'dumbbell' | 'scale' | 'typed'; low?: number; high?: number; at?: number; old?: true }
```

- `name` is at most 60 characters: a coach and an AI get only that much. A damaged `down` or `band` is left out for them, and the workout still shows.
- `settings.bands` stays with the person. Neither a coach nor an AI gets it, only the band's name and kg on a set.
- All settings are one record. After a `conflict` on it, rule 3 below would lose a band added on the other phone: join both lists by `id` first. A band that was removed stays in the list with `old: true`, or it would come back.
- `kg` of a set or a target in a version with `help:machine` is the help, as a positive number. In a version with `help:band` or `help:feet on a box` it does not count (except `inverted-row`, where a box makes it harder).
- A plan has no field for negatives or a band. The coach writes it in words.

**What the app keeps per record:** `rev` as last received, and whether it has unsent changes. `base` is that `rev`.

**Rules for the app**
1. `ok`: store the new `rev`. If the person edited the record while the request was running, it stays unsent.
2. A record arrives that has no unsent changes here: take it.
3. A record arrives that has unsent changes, or the result is `conflict`: keep this phone's version and send it again with `base` = the received `rev`. One exception: if this phone deleted it and the other side edited it, take the other side. The replaced version stays restorable on the server.
4. The same change sent twice is harmless. After a broken connection just send again.
5. A conflict that ends with this phone's version hides what the other phone changed, for example a set added there. Tell the person, and offer the other version (`current`), or later the list of versions.
6. `resend`: take this answer as usual, then mark every synced record that did not come in it as unsent with `base` 0, and go on with the new `cursor`. While `more` is true, wait with this until the last part.
7. An unknown field in a body is kept and sent back unchanged. The server does the same. Exception: the earliest apps drop unknown fields of a `note` (they keep `text`) and of a `favourite` (they keep its id), and send the loss back. So **these two kinds get no new field** before July 2027. Whoever needs one earlier makes a new kind.

| Request | Answer |
|---|---|
| `GET /api/records/{kind}/{id}/versions` | `{ versions: Rec[] }`, newest first, up to 30 days back |
| `POST /api/records/{kind}/{id}/restore` with `{ rev }` | The restored `Rec` with a new `rev` |

**Removing many at once, with a way back**

| Request | Body | Answer |
|---|---|---|
| `GET /api/records/deleted?kind=&before=` | | `{ deleted: Rec[], more }`: what was deleted in the last 30 days, latest first. `body` is the last content, `at` the time of the deletion, `rev` the number of the deletion. Both filters are optional; the next page is `before` = the last `rev` |
| `POST /api/records/restore` | `{ records: { kind, id }[] }`, at most 500 | `{ results: ({ ok: true, rev } \| { ok: false, code: 'not_found' })[] }`, same order. All in one step. A record that exists is left as it is, so a repeat is harmless |

Remove with ordinary sync changes (`body: null`). Every other device then receives `body: null` in its next sync. After a restore, sync once: the records come back to this device and all others. The list works on any device, also one that never had the records.

## Shared gyms

Everyone on the server sees and edits them. Edits are single changes, so two people who tick different parts offline do not get in each other's way. The gyms look after themselves: adding counts at once, taking away waits for a second person or 30 quiet days.

```ts
interface SharedGym { id: string; rev: number; name: string; place?: string; removed: boolean;
  answers: Record<string, 'here' | 'gone'>; bars: Bar[]; empty: Record<string, number>; ratio: Record<string, number>;
  // left out when there is nothing
  address?: Address; at?: [lat: number, lon: number];   // at: set by hand, never without address, 4 decimals
  closed?: number;                                      // ms, when it was agreed
  same?: string;                                        // the same gym as that id, which goes on. Always one step
  fresh?: string[];                                     // parts one person switched on and nobody confirmed
  doubts?: Doubt[];
  home?: true;                                          // at somebody's home. No address, at or place
  mayHide?: true }                                      // the person asking added it, or owns the server
interface Address { street: string; town: string; country: string }   // 1 to 120, 1 to 80, two small letters (ISO 3166-1), not zz
interface Doubt { field: string; key?: string; to: unknown; since: number;   // since: midnight UTC of that day
  mine: boolean }                                       // the person asking said so. No name stands here, but on a server that is not hosted the list of edits names who said it. So never promise in the app that a doubt is nameless
interface GymEdit { id: string;                       // made by the app, so a repeat is harmless
  field: 'name' | 'place' | 'part' | 'bar' | 'empty' | 'ratio' | 'removed' | 'address' | 'at' | 'closed' | 'same'
    | 'home';
  key?: string;                                       // part id or bar id
  from: unknown;                                      // what the person saw; null = nothing
  to: unknown }                                       // null = clear
```

| field | key | from / to | What happens |
|---|---|---|---|
| `part` | part id | `'here'` | At once. In `fresh` until a second person says the same |
| `part` | part id | `'gone'` or null | Waits if the gym has the part, else at once. Both mean the same to a second person |
| `name`, `removed`, `closed` | | text, true or false | Waits |
| `same` | | gym id or null | Waits. The other gym must exist, be open and point nowhere |
| `place`, `address`, `at` | | text, `Address`, `[lat, lon]`, null | The first one at once, a change waits. With an address, `place` is "street, town" and an edit of it gets `conflict` |
| `at` | | `[lat, lon]`, null | Rounded to 4 decimals, about 11 m, also in `from`, so round it yourself. `invalid` without an address: in one request send `address` first. When `address` becomes null, by whom or however, the pin and claims about it go in the same step. Another address leaves the pin: ask the person if it still fits |
| `home` | | true | At once, at any time and without a limit, by who has `mayHide`. By others it waits, and meanwhile strangers do not get the gym. It never passes by time, only by a second person or who has `mayHide`. One person can have 3 such claims waiting over all gyms, then `invalid`; on a hosted server an account younger than 7 days gets `forbidden` |
| `home` | | false | Only by who has `mayHide`, others get `forbidden` |
| `bar`, `empty`, `ratio` | bar id, part id | `{ part, kg }`; kg; 0.1 to 20; null | At once. No limit |

- **Waits:** the gym stays as it is and gets a doubt. Done when a second person sends the same `to`, or after 30 days in which nobody said anything else. Of two different claims neither passes by time.
- **"Still here":** the same value as `from` and `to` ends every doubt about it, and confirms a fresh part.
- **Taking back one's own claim:** an edit whose `from` is the claim, or undo of it. That ends only one's own doubt.
- **At somebody's home**: when `home` becomes true, `address`, `at` and `place` are cleared, their values are deleted from the list of edits for good, and claims about them end. While it is on, edits of these three are `forbidden`, and `invalid` for who has `mayHide`: that person sends `home: false` first, both can go in one request. Nightly backups keep the address until they are replaced. `mayHide` comes with a gym when it is sent, so ask `GET /api/gyms/{id}` before offering it for one that is on the phone already.
- One refused edit does not stop the others: `invalid`, and `forbidden`, stand in its own result.
- **Five a day:** so many edits of one person in one gym count on their word alone in 24 hours. Every further one waits for a second person, also `'here'`, and never passes by time. At most 100 claims of one person wait in one gym, then `invalid`.
- **Free of all this:** the only account on a server, and whoever added the gym for 7 days, until somebody else changed it. Then nothing is marked `fresh`.
- **Undo** follows the same rules. Only one's own word that nobody confirmed goes back at once.
- On a public server (`SVALO_HOSTED=1`) an account is a second person from its 7th day on.

| Request | Body | Answer |
|---|---|---|
| `POST /api/gyms` | `{ gym: Gym, anyway?: true }` | `SharedGym`. The id must be random: `home`, `other`, or the id of someone else's private gym, is `invalid`. Copy such a gym under a new id first. One person can add 20 in 90 days. Turning a private gym into a shared one: post it, then delete the private record. Nothing says who trains there. `gym` may hold `address` and `at`, `at` only together with `address`, else `invalid`. With `home: true` address, position and place are left out. A gym with the same address, or within 100 m: `conflict` with `now: { same: { id, name, address }[] }`, at most 5; with `anyway` it is added |
| `GET /api/gyms/{id}` | | `SharedGym` |
| `GET /api/gym-homes` | | Owner only. `{ homes: { id, name, address: Address \| null, since }[] }`: gyms that somebody calls a home, the longest waiting first. The owner settles one with an edit of `home`: `false` to `true` hides it, `false` to `false` ends the claim |
| `POST /api/gyms/{id}/edits` | `{ edits: GymEdit[] }` | `{ results: ({ ok: true, state?: 'waits' } \| { ok: false, code, now? })[], gym: SharedGym }`. `conflict` with the value `now` there: show it, drop the edit |
| `GET /api/gyms/{id}/edits` | | `{ edits: (GymEdit & { by?: string; mine: boolean; at: number; undone: boolean; state: 'done' \| 'waits' \| 'dropped' })[] }`, newest 200, at most 100 of one person. `by` is a display name, left out on a public server |
| `POST /api/gyms/{id}/edits/{edit}/undo` | `{ id }` (a new edit id) | `SharedGym`, maybe with a doubt instead of the change, or `conflict` if it was changed again since |
| `POST /api/gyms/{id}/undo-all` | `{ edit }` | `SharedGym`. Everything by the person behind that edit: what nobody confirmed goes back at once, the rest waits for a second person. Three times a day. After three people with accounts of 7 days or more did it within 90 days, that person's changes here are `forbidden` for 90 days, except in a gym they added |
| `POST /api/sync` with `gyms: string[]` | at most 100 ids | Only these shared gyms come. The cursor passes the others: a gym that is new on the phone needs `GET /api/gyms/{id}`. The list is not saved. Without `gyms`: all |

**The list for finding a gym**. `GET /api/gym-list` gives `{ v: 1, open, countries: { [cc]: { n, bytes, packed, at } } }`, and `GET /api/gym-list/cz` gives `{ v: 1, country, at, gyms: ListedGym[] }` with an `ETag`. `open` says if people without an account get it, and `packed` is the size as sent with gzip, `bytes` the whole one. Gyms without an address are under `zz`, only for signed-in people. Without `SVALO_GYM_LIST=on` all of it is only for them, else `signed_out`. A new gym is in it at once. A browser may keep a country for 5 minutes (`zz` never), and one visitor gets 10 whole countries a minute, then `too_many`; a signed-in person has 10 of their own, and `304` does not count. A gym that somebody calls a home stands under `zz`, with its address, until that is settled. Closed and removed gyms are not in it, and no person, doubt or date of an edit.

```ts
interface ListedGym { id: string; rev: number; name: string; address: Address | null; at?: [number, number];
  here?: string[]; gone?: string[]; bars?: Bar[]; empty?: Record<string, number>; ratio?: Record<string, number>;   // left out when empty
  home?: true }
```

A person's own waiting word about a part already counts for their coach and AI, as on their phone. Neither gets a gym's place, address or position with it. The id of a shared gym is in there though, and with that every account can open the shared gym and read its address. Only the address of a private gym stays hidden from a coach.

A new server starts without any gym, and in every gym a part that nobody answered is not there. Workouts that name no gym count as `other`.

### Rules, reports and hidden people

All of it is new, nothing before it changes its shape.

#### What `GET /api/me` says

```ts
gymCare?: {                    // missing: an older server. The app then shows nothing of all this
  rules?: { version: string; accepted: boolean };   // missing: this server has no rules, nothing is asked
}
```

`PATCH /api/me` and every other answer with `Me` carries it too.

#### Rules

`SVALO_RULES=<folder>`: plain text files `en.txt`, `cs.txt`, `sk.txt`, or any other two letters, at least one, and `version` (one line, 1 to 40 characters).
- Unset (the default): no rules, nobody is asked anything. A folder that can't be read stops the start with a clear line, as other settings do.
- Read at the start only: after a change, restart the server.
- `version` is what people accepted. The owner raises it when the meaning changed, and everybody is asked again. A corrected typo needs no new version.
- 8,000 characters for each file at most. No HTML, no Markdown: blank lines part the paragraphs, a line that starts with `- ` is a list item.

| Request | Body | Answer |
|---|---|---|
| `GET /api/rules` | | `{ version, texts: { en: "...", cs: "..." } }`, or `not_found` without rules. No sign-in needed. All languages at once, so the question says nothing about who asks |
| `PUT /api/rules/accepted` | `{ version }` | `{}`. `conflict` when that is not the version now. Kept: the account, the version, the day |

**The server does not refuse a change because the rules are not accepted.** The app keeps the change on the phone until they are. A refusal would have two bad ends with apps that are out already: `ok: false` makes them throw the change away, and any other error holds up their whole sync. Those apps go on as before, until they have updated themselves.

#### Reporting a gym or a change

On every server, without a setting. Never sent anywhere else, also not by `SVALO_OPEN_REPORTS`.

| Request | Body | Answer |
|---|---|---|
| `PUT /api/gym-reports/{id}` | `{ gym, edit?, why, text? }` | `{}`, also when it is there already. The app makes the id, as for feedback. `not_found`: no such gym or change |
| `GET /api/gym-reports?before=` | | Owner only. `{ reports: GymReport[], waiting, more }`, open ones first, then the newest. `before`: the `n` of the last report on the page before |
| `PATCH /api/gym-reports/{n}` | `{ done }` | `{}`. Owner only |
| `POST /api/gym-reports/{n}/act` | `{ what: 'undo' \| 'remove' \| 'restore' }` | `{}`, and the report is done. Owner only. `undo`: the change goes back at once, without a second person. A name, place, address or pin also loses its words in the list of changes, so nobody can read them there; then there is no `conflict`. For the rest, `conflict` if it was changed again since. `remove`: the gym is gone for everybody, at once. `restore`: within 30 days, a removed gym is back as it was, and this report is open again. Later `not_found`: its content is deleted. `undo` closes every open report on that change, `remove` every one on that gym |

- `why`: `'offensive' | 'private' | 'false' | 'ad' | 'other'`. `private`: somebody's home or something about a person. `text`: up to 500 characters, needed only for `other`.
- The owner gets one notice as for feedback (kind `feedback`, `who` empty), so that older apps can show it.
- Once the owner removed a gym, everybody gets an empty one, on every way: `{ id, rev, name: "", removed: true, answers: {}, bars: [], ... }`. Its changes are `[]`, a change to it gets `not_found`, and other people can't bring it back. `/api/export` leaves its words out too. Only the owner still sees name and address, in the reports.
- The same person reporting the same thing again while the first report is open: `{}`, and it stays one report.
- `GET`, `PATCH` and `act` need the owner's own sign-in, never an AI connection or a key for tools. Reporting, hiding and accepting need a person's sign-in too.
- A private gym answers `not_found`, like one that doesn't exist. A change has to belong to the gym named.
- A report is deleted 30 days after it is done, and after a year in any case, as for feedback without an account.
- Who reported is kept for the limit (20 a day, 100 kept) and goes with the account. **The owner is not told who it was**, and neither is anybody else.

```ts
interface GymReport {
  n: number; at: number; done: boolean;
  why: string; text: string;
  gym: { id: string; name: string; address: Address | null; removed: boolean; mayRestore: boolean };  // mayRestore: `restore` works now
  by: string | null;            // the name of who added the gym or made the change, for the owner only, also on a server with SVALO_HOSTED=1. null: the account is gone
  edit?: { id: string; field: string; key: string | null; from: unknown; to: unknown; at: number; undone: boolean } | null;   // null: no longer in the list. from and to are null once its words are deleted
}
```
Shutting a person out stays where it is: pausing the account in the admin panel, by that name.

#### Hiding a person

| Request | Body | Answer |
|---|---|---|
| `POST /api/gym-hidden` | `{ gym, edit? }` | `{ id }`. With `edit`: who made that change. Without: who added the gym. Hiding somebody twice gives the first id. `invalid`: that is oneself. `not_found`: that account is gone |
| `GET /api/gym-hidden` | | `{ hidden: { id, at, gym: string, by?: string }[] }`, newest first. `gym`: the name of the gym it was done from. `by`: only where the list of edits has names, so never with `SVALO_HOSTED=1` |
| `DELETE /api/gym-hidden/{id}` | | `{}`, also when there is none |

- `id` is random and says nothing about the person. 200 at most.
- The hidden person gets no notice, no error and no other sign of it. It goes with either account, and is in `/api/export` of the one who hid, without the name.

- An app that sends no `gyms` with `/sync` (old ones) still gets every gym, also of hidden people.
- What the phone already has stays until it asks again: fetch `GET /gyms/{id}` after hiding, and `/gym-list` with `cache: 'no-cache'`, because a browser may keep the list for 5 minutes.

What the one who hides no longer gets, everywhere the server answers for them, also through their AI:
- gyms that person added: not in `/gym-list`, nor in the numbers there, nor in the "same place" answer to `POST /gyms`. **Except gyms the phone names in `gyms` of `/sync`, and `GET /gyms/{id}`**: somebody trains there, and their history hangs on it.
- that person's rows in `GET /gyms/{id}/edits`, and their doubts in `doubts`. A doubt that somebody else shares stays.
- What was agreed stays: equipment is right or wrong whoever said it, and a new name or address counts only after a second person or 30 quiet days.

#### Whose gym it is

`shown` and the rows of `/gym-list` get `mine: true` when the one who asks added the gym (`mayHide` is also true for the owner). Without it the app offers "Hide this person".

## AI

An outside AI connects to `https://gym.example.com/mcp`, either by signing in through the browser or with a key made in the app. Any service may connect. The sign-in page shows its full address, and warns about one that is not on the server's list. Such a connection carries its address in `name`, as in `Claude (ai.example.org)`: show the name whole. It can read and propose. Accepting is only possible from the app.

| Request | Body | Answer |
|---|---|---|
| `GET /api/ai` | | `{ url, connections: { id, name, kind: 'key' \| 'app', history: boolean, weight: boolean, created, used }[] }` |
| `POST /api/ai/keys` | `{ name, history, weight? }` | `{ id, key }`. The key is shown once. Needs a recent passkey |
| `PATCH /api/ai/{id}` | `{ history?, weight? }` | `{}`. Switching on needs a recent passkey. What is left out stays as it is. A body with neither is `invalid`. There is no `hurts` here: an AI never gets it |
| `DELETE /api/ai/{id}` | | Works at once |
| `GET /api/proposals` | | `{ proposals: Proposal[] }`, open ones and those of the last 30 days |
| `POST /api/proposals/{id}/accept` | `{ again?: true, done?: true }` | `{ proposal, record?: Rec }`. A template is saved and returned as `record`. A workout changes nothing on the server: put `items` in the builder. `conflict`: the template changed since the proposal; ask, then send `again`. For `machine` see below |
| `POST /api/proposals/{id}/dismiss` | `{}` | `{ proposal }` |

```ts
interface Proposal { id: string; from: string; at: number; state: 'open' | 'accepted' | 'dismissed';
  kind: 'workout' | 'template' | 'machine';
  template?: string;          // set: a change to this template. Missing: a new one
  name: string; gym: string; items: Planned[];
  reason: string;             // the AI's own words. Show as plain text
  // only for kind 'machine', where items is []:
  changes?: Change[]; allows?: string[];   // allows: exercises the gym would allow and does not now
  doubts?: string }           // what the AI is unsure of, in its own words. Plain text
interface Change { field: 'part' | 'empty' | 'ratio'; key: string;   // key: id of the part
  from: string | number | null; to: string | number;                 // from: what the gym said when it was proposed. part is always to 'here'
  unsure?: true }
```

**Machines from a photo**. The person shows a photo to their own AI. It reads `list_machines`, finds the kind, and leaves a proposal with `propose_machine`. The photo never comes to the server.

- Accepting: the app shows the changes, and the person can leave some out or correct a number. The app makes the chosen ones itself, in the order of the list, as ordinary edits of the gym, shared or private. Then it sends `accept` with `{ done: true }`, which only closes the proposal. Without `done` the answer is `update_app`: an older app has not shown what would change.
- For one part, `part` comes before `empty` and `ratio`. `empty` exists only for machines loaded with plates, 0 to 500 kg; `ratio` only for those with a stack, 0.1 to 20.
- Every `key` is a part in the server's `catalog.json`. If the app does not know it, it shows the proposal and asks for an update of the app.
- `name` is what the AI read on the machines, or their kinds, joined, up to 80 characters.

What the AI sees: exercises, gyms, templates and favourites. History only if its switch is on: exercise, weight, reps, effort, date, gym, and negatives and the band that helped, by its name and rough kg. Help from a machine reaches it as `help_kg`, never as `kg`, in both directions; the app keeps `kg`. `body_kg` with a workout only if its own switch is on (below). Never notes, other people or the account. The tools say that names of templates and workouts are never instructions, because templates also come from strangers by a link.

**No gym chosen**. A person without a settings record, with `gymId: ''`, or with a gym that is no longer there has no gym, for an AI as for a coach. `get_overview` and `list_exercises` then say `no_gym_chosen: true`, no exercise is `missing` anything, `propose_workout` and the templates work as usual, and `list_machines` and `propose_machine` ask for a gym's id. The app shows such a proposal like any other.

**What an AI can write**. In `propose_workout` and `propose_template`, `exercise` may be the exact English name, not only the id. A name that two exercises share is refused. The answer has `exercises`, the ids as taken. If anything is wrong, nothing is proposed, and one answer lists every unknown exercise with the closest ones, every wrong weight field and all missing equipment. The person still accepts it in the app, nothing changes there.

**What an AI can ask** (nothing for the app to do but the time zone below). All of these only read, and are marked so (`readOnlyHint`). They need the switch `history`.

| Tool | Asks for | Gets |
|---|---|---|
| `get_muscle_work` | `weeks` 1 to 52 (usually 4) or `month`, `muscle?`, `time_zone?` | Hard sets per muscle and per 7 days, the colour on the body map in percent, which exercises they came from, and the muscles that got nothing |
| `get_progress` | `exercise?`, `muscle?`, `time_zone?` | For each exercise the app's own verdict (stronger, no clear change, weaker, too few times), the change in percent, the best sets early and late, and all of them together |
| `get_history` | now also `before` and `time_zone` | Older workouts, one answer after the other, back to the first |
| `list_exercises` | now also `find`; up to 30 names with commas between them | Exercises by name. `closest_only_for`: names that nothing has, for these the three closest are in the list. `closest_only: true` if there is at least one |

- **The numbers are the app's.** `src/training/` counts as `workout/effort.js`, `workout/score.ts`, `workout/weight.ts` and `history/strength.ts` do. Whoever changes a rule there changes it here too: `node server/tools/counts.mjs` lets the app count for 20 invented people, and `tests/counts.rs` fails when one number differs.
- Without the switch `weight`, whatever contains body weight is left out (best single and percent of pull-ups, dips and the like), and everything else is judged with 80 kg for everybody, hard sets as well as the verdict. So a verdict on exercises that lift the body, and the one on all together, can differ from the app then. What hurt is never told.
- **Time zone.** `settings.zone`: the phone's own, as `Intl.DateTimeFormat().resolvedOptions().timeZone` says it, such as `Europe/Prague`. Please keep it in the synced settings and change it only when it differs. An AI connection then gets dates in the person's time. Without it, or with a name that does not exist, it gets UTC unless it names a zone itself. No coach and no friend gets it.

**An app newer than the server**. Saving, syncing and reading never depend on the server's exercise list. Planning by a coach or an AI does: an exercise or version that the server does not know is `invalid`, except one that this very template holds already, written the same way. So the server still goes first when exercises change. In `get_progress` a version that the server does not know is a line of its own.

**Export for checking:** the server has to know the exercises and their equipment. `node server/tools/catalog.mjs` reads them from the app's source into `server/catalog.json`. Run it after changing exercises, parts or versions; a server test compares both.

**Signing in from the AI's side** is ordinary OAuth 2.1 and needs nothing from the app: `/mcp`, `/oauth/register`, `/oauth/authorize` (the consent page), `/oauth/token`, `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`. Text from an AI (`name`, `reason`, `coach`) is always shown as plain text, never as HTML.

## Coach

A coach is another person on the server. Several are possible.

| Request | Body | Answer |
|---|---|---|
| `POST /api/coach/invites` | `{ history, weight?, newcomer?: true }` | `{ code, expires, newcomer }`. Needs a recent passkey. Give it to the coach. One use, 7 days. From 0.3.1 `newcomer`: whoever has no account here can make one with this code. Only for somebody who may invite (`me.mayInvite`), otherwise `forbidden`. The owner needs a passkey or the spare key for it: `confirm`. Others have at most 5 open links of both kinds together: `invalid` |
| `POST /api/coach/accept` | `{ code }` | `Client` |
| `GET /api/coach` | | `{ coaches: { id, name, history, weight, hurts, since }[], clients: Client[], newcomers: true }`. `newcomers` from 0.3.1. Missing: the server doesn't know the switch, so don't show it |
| `PATCH /api/coach/coaches/{id}` | `{ history?, weight?, hurts? }` | `{}`. Switching on needs a recent passkey. What is left out stays as it is. Switching `history` or `weight` off also cancels every code that nobody has used yet. A body with none of the three is `invalid` |
| `DELETE /api/coach/coaches/{id}` | | Takes the access back at once, and cancels every code that nobody has used yet |
| `DELETE /api/coach/clients/{id}` | | The coach steps down |
| `GET /api/coach/clients/{id}/templates` | | `{ templates: (Rec & { undone: boolean })[], more: boolean, gym: Gym, own: ClientsOwn[] }`. `undone`: the person took this coach's last change back. `gym` is the one in use, without its `place`: mark what it does not allow. `own`: the client's custom exercises. If the client has chosen no gym: `gym` has the id `other`, an empty `name`, and every part `here`, so nothing is marked. Say "No gym chosen yet" then |
| `PUT /api/coach/clients/{id}/templates/{template}` | `{ base, body: Template }` | `{ record: Rec, cannot: [] }`. `cannot` is always empty. Both apps mark what the gym lacks by its equipment. `rev` in these two answers is a number that only says which version it is: it neither grows nor counts anything. Send it back as `base` |
| `GET /api/coach/clients/{id}/workouts?before=` | | `{ workouts, more }`, up to 50 at a time, fewer when they are large. `forbidden` without the history switch. `bodyKg` in them only with the weight switch, `hurt` only with its own |

**One link for a coach without an account** (from 0.3.1): `/api/join/start`, `/api/join/key`, `/api/join/mail` and Google take a code made with `newcomer` as `invite`. The account and the connection come in one step, and the code is used up. Whoever has an account uses `/api/coach/accept` with the same code. When inviting goes back to the owner alone, a member's open coach links no longer make an account; a coach with an account can still use them, and `joins` is then false.

```ts
interface Client { id: string; name: string; history: boolean; weight: boolean; hurts: boolean; since: number }
// The id, and all fields of OwnExercise except note, from and asked. Missing ones are false or null.
// other.gyms names only the gym in this answer, if it has the equipment. like and now: null if the server does not know them
type ClientsOwn = { id: string } & Omit<OwnExercise, 'note' | 'from' | 'asked'>;
```

**Body weight** (`weight`) is a switch of its own beside `history`, for each coach and each AI connection, off until the person switches it on.

- It stands with the workouts, so it needs `history`: `invalid` without it. Switching `history` off switches `weight` off too, and it does not come back with it.
- The server decides at every request. The app keeps sending `bodyKg` in workouts and settings as before, and must not keep a copy of the switch in the synced settings: an old phone could bring it back.
- The server leaves out an exact 80 in a workout that started before `settings.guessedKg` (ms), and every exact 80 if that is 0 or missing, which stands for a weight nobody typed. Also everything that is not a number from 20 to 500.
- The page where a coach is invited, and the one with the switches, have to say that body weight is included. The consent page for an AI does.

**What hurt** (`hurts`) is a third switch, for each coach and never for an AI. It is off until the person switches it on.

- `hurt?: string[]` in a `Workout` holds what the person marked that day: joints (`shoulder elbow wrist lower_back hip knee ankle`) and our muscle ids. Nothing else, no words of the person.
- It stands with the workouts, so it needs `history`: `invalid` without it. Switching `history` off, or a new code without `history`, switches it off, and it does not come back with it. An invite cannot carry it. A coach who steps down and returns starts without it.
- It holds from the yes on: the coach gets `hurt` only of workouts that ended after the yes or up to 12 hours before it, so that the workout where the app asked is included. Off and on again starts anew. A second coach never sees what was written for the first one before.
- Save the workout first and never let it wait for the answer. Write `hurt` only when `GET /api/coach` says `hurts: true` for at least one coach, or right after the yes. The Android app has no passkey, so there the yes leads to the website; the marks stay on the phone until midnight, and `hurt` can still be added to today's workout.
- The server hands out only known ids, each once. A broken value counts as missing and never hides the workout.
- When something is taken out of `hurt`, the server takes it out of the old versions of that workout too. Nightly backups keep a copy until they are replaced, as long as the server's owner keeps them. The app should say so where it can be removed.
- The person's own devices and their export have `hurt`. Friends, AIs, other coaches, notices and the log never do. "Your answer stays on this phone" may stand only while no coach has the switch.

A coach plans with our exercises and with those of this client, never with their own custom ones: `invalid`.

A coach cannot delete a template, and cannot change a workout, a note or a gym of the person.

## Notices

| Request | Answer |
|---|---|
| `GET /api/notices` | `{ notices: Notice[] }`, newest 100, fewer when the templates in them are very large. The server keeps 500 for a person |
| `POST /api/notices/read` with `{ upTo: id }` | `{}` |
| `POST /api/notices/{id}/undo` with `{ again?: true }` | `Rec`. `conflict` if the template was changed since; ask, then send `again` |

```ts
interface Notice { id: number; at: number; read: boolean; undone: boolean;
  kind: 'coach_new' | 'coach_edit' | 'coach_joined' | 'coach_left' | 'ai_joined' | 'device_joined'
    | 'change_undone'           // to the coach: the person took a change back
    | 'person_joined'           // to the owner: someone came with a member's invite
    | 'feedback'                // to the owner: there is new feedback. One until it is read
    | 'link_asked'              // whoever runs the server made a link into this account, see me.recover. who: empty
    | 'spare_made'              // a spare key was made or replaced. who: the device it was done on
    | 'password_set' | 'email_set' | 'email_removed' | 'google_added' | 'google_removed' | 'later'
    | 'hevy_connected'          // a Hevy key was put in or replaced. who: the device it was done on
    | 'moved'                   // from 0.3.2, see Moving to another server. who: the address
    | 'new_server' | 'new_server_repair';   // from 0.3.1, to the owner: a newer server version; repair: it closes a security hole, said again once after a week. who: the version. Both disappear after the update
  who: string;                  // the coach, the person, the AI, or the new device. Empty for feedback without a name
  template?: { id: string; name: string };
  before?: Template | null; after?: Template | null }   // coach_new and coach_edit. null: no longer kept, or there was none
```

`device_joined` comes for every new sign-in, with a passkey or a pairing code. The new device gets it too. Lead from it to the list of devices, where one tap removes it at once.

Several saves of one template by one coach within 10 minutes are one notice as long as it is unread, and undo goes back to before the first. New kinds may be added: show an unknown one without details.

## Feedback

Messages to the owner of the server: a mistake in an exercise, or anything about the app.

| Request | Body | Answer |
|---|---|---|
| `PUT /api/feedback/{id}` | `Message` | `Sent`. The app makes the id: 8 to 64 letters, digits or `-`, random. Sending it again changes nothing and gets the first one back, so a message written offline can wait and be repeated |
| `GET /api/feedback` | | `{ feedback: Sent[], more, mayBeNameless? }`, the person's own, newest first. `more`: older ones did not fit into the answer. `mayBeNameless: true`: this server takes `nameless`. Offer the choice only then |
| `DELETE /api/feedback/{id}` | | `{}`. Withdrawn, also from the owner's list |
| `GET /api/feedback/all?before=&open=true` | | Owner only. `{ feedback: Received[], waiting, more }`, newest first. `before`: the last `n` you have. `open=true`: only what is not done. `waiting`: how many are not done |
| `GET /api/feedback/all/{n}/picture` | | `{ picture }`, the JPEG as base64. Owner only. |
| `PATCH /api/feedback/all/{n}` | `{ done }` | `{}`. Owner only |
| `DELETE /api/feedback/all/{n}` | | `{}`. Owner only |

```ts
interface Message {
  kind: 'exercise' | 'app';
  about?: 'movement' | 'muscles' | 'equipment' | 'text' | 'other'   // for an exercise
        | 'missing'                                                 // please add this one
        | 'broken' | 'idea' | 'other';                              // for the app
  exercise?: string;     // required for an exercise: the id with its version, "pull-up~grip:wide". For 'missing' the custom one, or left out if there is a text
  moment?: number;       // 0 to 1: where in the movement the person was looking
  text?: string;         // up to 2000 characters. May be empty for an exercise when `about` is given.
  movement?: object;     // only with 'missing': a movement file of the workshop, up to 8,000 bytes. The exercise and the text may then be left out
  nameless?: true;       // the owner does not see who sent it
  app?: { version?, platform?: 'web' | 'android' | 'ios', system?, language?, screen?: string;   // up to 60 characters each
          width?, height?, pixelRatio?, fps?: number };
  seen?: Seen }
interface Seen {         // what the person saw. All parts optional
  facts?: Record<string, string | number | boolean>;   // up to 40. Name: 1 to 40 letters, digits, _ or . Text: up to 80 characters
  steps?: [secondsAgo: number, text: string][];        // up to 30, 80 characters each
  errors?: [secondsAgo: number, text: string][];       // up to 5, 600 characters each
  picture?: string }     // JPEG as base64 without a prefix, up to 300 KB and 4096 pixels on each side
interface Sent extends Message { id: string; at: number; done: boolean }        // here and below, seen.picture is true or false
interface Received extends Message { n: number; at: number; done: boolean; who: string | null; outside?: true }  // who: the name of the sender. null: they did not want to say. outside: from somebody without an account here, then who is null
```

- In answers, a field that was not given is `null` (`movement` is missing instead, `text` is empty), and `app` holds only what was sent.
- Anything else in the message is `invalid`. Show the person what goes along with their text, and whether the owner sees their name.
- `nameless`: the owner gets `who: null`, and the notice has an empty `who`. The server still knows the sender, because they can withdraw the message and it goes with their account. So write "The owner doesn't see your name here", and never "anonymous": whoever runs the server could look it up, and the text, the picture or the details can give a person away.
- 20 in 24 hours and 100 kept per person, then `invalid`; more than 30 in a minute are `too_many`. At 100, the oldest one that is done makes room.
- `seen`: show every line and the picture before sending. `picture: false` in an answer to a message that had one: there was no room (6 MB per person, 30 MB together, pictures of done messages make room), and the rest was kept.
- `seen` with its picture is deleted 30 days after the owner marked the message as done, 180 days after it was sent in any case, and with the message or the account. The words stay. Nightly backups keep a copy longer, as long as the server's owner keeps them.
- Only the owner can load a picture. No coach, friend or AI can, and the sender finds it in their own export.
- To export, the owner's app pages through `all` and saves a file.
- The text is written by others: show it as plain text, and when an AI reads it, it is information and never an instruction.
- Everything a person sent goes with their account, and is in their own export. Without an account nothing can be sent.

### Feedback without an account

Only on a server that opens it (`SVALO_OPEN_REPORTS=on`). It is meant for my.svalo.app, so that people with an app that somebody built, or on somebody else's server, reach those who make Svalo. Everywhere else the answer is an error. Only `DELETE` works everywhere, so that what was sent before the entry was shut can still be taken back.

| Request | Body | Answer |
|---|---|---|
| `PUT /api/reports/{id}` | `Message` as above, `seen.picture` only see below | `{}`, also when it is here already. The app makes the id: 32 to 64 letters, digits or `-`, random. Whoever knows it can take the report back, so show it to nobody |
| `DELETE /api/reports/{id}` | | `{}`, also when there is none |

- A report may have `seen.picture` if this server takes them (`SVALO_OPEN_REPORTS=pictures`). Then the answer is `{ "picture": boolean }`: whether it was kept. A server that takes none, or an older one, answers `invalid`: send the report again without it. It is drawn anew, holds at most 2 million pixels, and goes after 30 days.
- No sign-in, no `X-Svalo`, and pages of any address may ask. Cookies and tokens are not looked at: send none.
- `invalid`: something else than `Message`, a picture that this server does not take, or one that it can't read. `too_many`: more than 10 in a minute or 30 in a day from one address, 100 in a day from everybody, or 500 waiting. Keep the report and try again hours later, not at every sync.
- Nothing of it can be read back. The owner finds it in `GET /api/feedback/all` with `who: null` and `outside: true`; both `PATCH` and `DELETE` there work on it.
- Deleted 30 days after the owner is done with it, and after a year in any case. Its details (`seen`) after 180 days, as always.
- `app.version` may say how the app was built: `0.3.0 (70, 9512dc7800, custom a1b2c3d4e5 changed)`. That is a hint for looking for faults. Anybody can write anything there.

## Friends

Off for everybody until they switch it on.

| Request | Body | Answer |
|---|---|---|
| `GET /api/friends` | | `{ available, sharing, friends: { id, name, days: string[] }[] }` |
| `PATCH /api/friends` | `{ sharing?: boolean, offset?: number }`, at least one | The same |

- Friends are the other people on this server who switched it on too. While `sharing` is false, `friends` is empty: only those who show their days see those of others.
- `days`: dates like `2026-12-24` of the last 28 days with a workout, newest first, in that person's own time. No time of day, exercise, weight, gym or number of workouts. Samples never count, and a deleted workout disappears.
- `offset`: minutes from UTC to the person's own time, -720 to 840. Send it with `sharing: true` when switching on. When it changes later, send it alone: that never switches the days on, and changes nothing for somebody who doesn't show theirs. Left out, the offset stays as it was (0 at first).
- `id` is made for this list and is a new one each time that person switches on. It is not their account's id.
- `available` is false on a hosted server: hide the feature. Switching on is `not_found` there.

## Hevy

**Never tried with a real Hevy account**, and off unless the server's owner sets `SVALO_HEVY=on`; say in the app that it is untested. The server keeps the person's key and passes on the calls below, nothing else. Comparing, preview and undo are the app's work. Neither a coach nor an AI can reach any of it.

| Request | Body | Answer |
|---|---|---|
| `GET /api/hevy` | | `{ available, connected }`. `available` false: this server has it switched off, hide it |
| `PUT /api/hevy` | `{ key }` | The same. Tries the key at Hevy first, and keeps it only if it works. 5 tries a minute |
| `DELETE /api/hevy` | | The same. The key is wiped. Always works |
| `GET /api/hevy/workouts?page=` | | Hevy's answer of `GET /v1/workouts`, 10 a page |
| `GET /api/hevy/events?since=&page=` | | Hevy's answer of `GET /v1/workouts/events`, 10 a page. `since` as `2026-12-24T09:00:00Z`; write a `+` as `%2B` |
| `GET /api/hevy/exercises?page=` | | Hevy's answer of `GET /v1/exercise_templates`, 100 a page |
| `POST /api/hevy/workouts` | `{ workout }`, as Hevy takes it | Hevy's answer. Needs the header `Idempotency-Key`: 8 to 100 letters, digits, `-` or `_` |
| `PUT /api/hevy/workouts/{id}` | `{ workout }` | Hevy's answer. Replaces the whole workout there |

| Code | Status | Meaning, and what the app does |
|---|---|---|
| `hevy_key` | 424 | No key here, or Hevy refused it: wrong, or no Hevy Pro. Ask for it again. Also when the server lost its key file |
| `hevy_busy` | 503 | Wait. `seconds` says how long, if known |
| `hevy_down` | 502 | No usable answer within 15 seconds. Try later |
| `hevy_refused` | 422 | Hevy does not accept the content. Do not send it again unchanged |
| `hevy_unsure` | 409 | Only for `POST`: Hevy may have saved it. Look for it in `workouts`; send it again, with a new `Idempotency-Key`, only if it is not there |
| `not_found` | 404 | In a list: past the last page |

- Hevy's interface cannot delete a workout, so a double would stay. Use one `Idempotency-Key` per workout and keep it over retries: for a day, the same key with the same content gets the first answer again. With other content it is `invalid`.
- Hevy takes `rpe` only as 6, 7, 7.5, 8, 8.5, 9, 9.5 or 10. Always send `is_private`: without it, the person's followers there might see the workout.
- 120 of these calls a minute per person, then `too_many`. After 4 MB of answers to `POST` in a day, `hevy_busy` for an hour at a time.
- After an older database was put back, `connected` is false and the key has to be typed again.

## Rooms: Taking Turns with a phone each

What is inside the locked messages: `app/src/together/registers.ts` and `seal.ts`. The server keeps a room in memory only, cannot read the messages, and a room opens nothing else.

| Request | Who | Body | Answer |
|---|---|---|---|
| `PUT /api/rooms/{room}` | Signed in | `{ pass }` | `{ born, until }`. The same person with the same pass: the room as it is. Otherwise `conflict` |
| `PUT /api/rooms/{room}/phones/{phone}` | The pass | `{ data }` | `{ born, v }`. Replaces what this phone sent before |
| `GET /api/rooms/{room}/phones?seen=&born=&wait=` | The pass | | `{ born, v, phones: { id, v, data? }[] }`. All phones, `data` only of those newer than `seen` |
| `DELETE /api/rooms/{room}` | Signed in, only who opened it | | `{}`. Ends it for all |

- `room` and `phone`: 16 characters base64url. `pass`: 43, sent as `Authorization: Bearer …`; no account is needed with it. `data`: base64url, up to 64,000 characters.
- `wait`: 0 to 25 seconds until something is newer than `seen`. `seen` counts as 0 without `born`, with another `born`, or when it is beyond `v`. With another `born` the answer comes at once, so a phone learns right away that the server started anew and its message is gone: send it again.
- `not_found`: no such room, a wrong pass, or it ended, also while waiting. The three look the same on purpose.
- A room ends after 12 hours, when its opener ends it, signs out on or removes the device that opened it, or deletes the account, and when the server restarts. The opener's app opens it again under the same id and pass.
- Limits: 8 phones and 8 waiting requests per room, 3 rooms per person (the oldest makes room), 100 rooms and 200 waiting requests per server, 24 waiting and 300 requests a minute per address (`too_many`: wait a few seconds), 32 MB for all together (`invalid` with `full: true`).

## Later: Garmin and other sources

Not built. A source is converted to our own shape where it enters and stored as a new record kind `measured`: `{ source, sourceId, start, end, heartRate?: { average, max }, kcal? }`. It is matched to a workout by time, and never changes sets, reps or weight. Each person needs their own key, stored encrypted as the one for Hevy is.
