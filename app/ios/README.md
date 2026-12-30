# The iPhone app
The same pages as on Android, in Capacitor's web view, and four small parts in Swift. iPhones with iOS 17.4 or newer, no iPads yet. On older ones the website goes on the Home Screen, as before.

**On hold, no release planned.** Svalo for iPhone is the website on the Home Screen.

State: written on 30 December 2026 without a Mac. Never built by Xcode yet, so expect small repairs at the first run of the workflow "iPhone".

| Path | What |
|---|---|
| `build.mjs` | Makes the pages (`dist-iphone/`), puts them and the plugins into `xcode/`, writes the version. Runs on any computer |
| `package.json` | Capacitor's part for iOS. Apart from `../package.json`, or web updates for Android would refuse to be made (`tools/web-package.mjs`). `npm test` compares the versions |
| `xcode/Svalo.xcconfig` | App id and team: what somebody changes for their own build, with the addresses in `App/App/Svalo.entitlements`, which is empty here |
| `xcode/App/App/Svalo/` | Our Swift parts |
| `xcode/App/WalkTests/` | Uses the app in a simulator: a set, the rest alarm while another app is open, and whether the set stays |
| `.github/workflows/iphone.yml` | Builds the app and uses it in a simulator, on a Mac of GitHub. It runs only when somebody starts it by hand, and needs no secret |
| `apple/` | For the websites, see below |

## What is different from Android
| | Android | iPhone |
|---|---|---|
| Rest is over, app not open | A service of the app rings | A notification of iOS, planned at the start of the rest. It keeps to the silent switch and to Focus |
| Rest is over, app open | The page rings | The phone rings, also with the silent switch on, as music does. The app's own switch turns it off |
| Logging on the lock screen | Yes | Not yet. It needs a Live Activity, and its buttons ask for the phone to be unlocked |
| Signing in | The browser, back by a link | Safari's window over the app. Apple refuses apps that send people away to sign in |
| New pages by themselves | Yes, signed | No. Only a newer app brings them |
| Backup | Google's, only after a yes | The iPhone's own, only after a yes. Asked and answered in the same place. The one file for it is `Documents/backup/svalo.json`, emptied with a no. `Backup.swift` keeps everything else out: the web view's storage with the sign-in, and `Library/NoCloud` with the second copy |

## Building
On a Mac with Xcode 27: `npm ci`, `npm ci --prefix ios`, `node ios/build.mjs`, then open `ios/xcode/App/App.xcodeproj`. Node 24, because Capacitor's tool wants it.

Everything of Capacitor's comes from npm and is fixed by `package-lock.json`. One Swift package comes from GitHub, `ion-ios-filesystem`, and `App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved` fixes its commit. The workflow builds only with what stands there. After an update of `@capacitor/filesystem`: open the project in Xcode, or run `swift package resolve` in `CapApp-SPM`, read what changed in that library, and put its new `Package.resolved` there.

## The links that open the app
Only for your own server and your own Apple team: add `com.apple.developer.associated-domains` to `Svalo.entitlements`, a list with `applinks:<host>` and `webcredentials:<host>`. The two files in `apple/` are those of the official app, so change the app id in them too.

iOS asks each website whether a link belongs to the app. `apple/<host>.json`, with `TEAMID` replaced by the ten characters of the Apple team, goes to `https://<host>/.well-known/apple-app-site-association`: without an ending, as `application/json`, without a redirect. Apple keeps a copy, so a change can take a day to reach phones. Without it signing in falls back to Safari itself.

## Signing
To put it on a real iPhone, open the project in Xcode with your own app id and team.
