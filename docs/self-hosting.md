# Your own Svalo server

The server is one program with one database file. It needs little: about 80 MB of memory at most, any small Linux machine, and a name with HTTPS, because passkeys work only there (or on `localhost`).

**Choose the address first and keep it.** Passkeys, and what a browser has logged, belong to it. After a move to another address nobody can sign in with their old passkey.

The names below are examples: replace `gym.example.com` with yours.

## 1. Build

On your computer, not on a small server:

```
cd app && npm ci && npm run build
cd ../server && cargo build --release
```

This gives the pages in `app/dist/` and the program `server/target/release/svalo-server`. For a server with another processor or an older Linux see [Build for the server](../server/README.md#build-for-the-server).

## 2. Put it there

| What | Where |
|---|---|
| `svalo-server` | `/opt/svalo/svalo-server` |
| What is in `app/dist/` | `/var/www/svalo/` |
| The database, made at the first start | `/var/lib/svalo/svalo.db` |

`/etc/svalo.env`:

```
SVALO_ORIGIN=https://gym.example.com
SVALO_LISTEN=127.0.0.1:8095
SVALO_DB=/var/lib/svalo/svalo.db
SVALO_NEWS=on
```

`SVALO_NEWS` belongs to [part 7](#7-news-of-a-newer-server). Leave it out if you don't want that. The file can hold passwords later, so only root may read it:

```
sudo chown root:root /etc/svalo.env
sudo chmod 600 /etc/svalo.env
```

All settings: [server/README.md](../server/README.md#settings).

`/etc/systemd/system/svalo.service`:

```
[Unit]
Description=Svalo server
After=network-online.target
Wants=network-online.target

[Service]
User=svalo
Group=svalo
EnvironmentFile=/etc/svalo.env
ExecStart=/opt/svalo/svalo-server
WorkingDirectory=/var/lib/svalo
StateDirectory=svalo
StateDirectoryMode=0700
RuntimeDirectory=svalo
UMask=0077
Restart=always
RestartSec=3
MemoryMax=512M
LimitNOFILE=65536
NoNewPrivileges=yes
CapabilityBoundingSet=
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes

[Install]
WantedBy=multi-user.target
```

```
sudo useradd --system --home-dir /var/lib/svalo --shell /usr/sbin/nologin svalo
sudo systemctl daemon-reload
sudo systemctl enable --now svalo
```

## 3. The web server in front

It brings HTTPS, serves the pages and passes the rest on. With [Caddy](https://caddyserver.com), which gets the certificate by itself:

```
gym.example.com {
	header Strict-Transport-Security "max-age=31536000"

	# The program sets its own headers here. Not logged: addresses can hold one-time codes
	@server path /api /api/* /mcp /oauth/* /.well-known/oauth-*
	log_skip @server
	handle @server {
		request_body {
			max_size 5MB
		}
		reverse_proxy 127.0.0.1:8095
	}

	handle {
		root * /var/www/svalo
		encode zstd gzip
		header {
			Referrer-Policy "same-origin"
			X-Content-Type-Options "nosniff"
			Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://tiles.openfreemap.org https://my.svalo.app; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
		}
		# A template sent by link. What is in it stands after the "#" and never reaches the server
		rewrite /t /index.html
		# A name with a fingerprint never changes, everything else is asked for each time
		@hashed path_regexp -[0-9a-f]{10}\.(js|css|woff2|bin)$
		@other not path_regexp -[0-9a-f]{10}\.(js|css|woff2|bin)$
		header @hashed Cache-Control "public, max-age=31536000, immutable"
		header @other Cache-Control "no-cache"
		file_server
	}
}
```

The first other address in `connect-src` is the map of a gym. Whoever opens one is asked first, and then their browser fetches the pieces of map from [OpenFreeMap](https://openfreemap.org), not from your server. Leave the address out if you don't want that: the map then says that it didn't load, and everything else works.

The second one is for feedback. People on your server choose who gets theirs: the makers of the app (that is us, at my.svalo.app, chosen at first), you, or both. We get no name, a picture of the screen only from somebody who adds it, and not the address of your server, and the app asks us for nothing before somebody taps Send. Leave the address out if you don't want that: the app then says that this website may not send there, and people can still choose you.

Another web server works too. It has to pass on the same addresses and leave the program's own headers alone. In `X-Forwarded-For` it has to add the visitor's address at the end, or replace the header, and never pass it on as it came: the program believes the last address there, and its limits go by it.

## 4. The first person

```
sudo systemd-run --pipe --wait --uid=svalo -p EnvironmentFile=/etc/svalo.env /opt/svalo/svalo-server invite --owner
```

Open the link it prints. Whoever uses it owns the server and can invite others in the app.

## 5. Copies

```
/opt/svalo/svalo-server backup <file>
```

run the same way as above makes a complete, checked copy while the server runs. Do it every day and keep copies on another machine. Beside the database lies `svalo.key` as soon as somebody uses a password or connects Hevy. It is never in these copies: keep one of it apart from them, because no password works without it. `svalo.gone` beside it lists the accounts that were deleted in the last 35 days, only as random ids. Copy it along too, and put it beside the database before you put a copy back. Otherwise those accounts come back. How to put a copy back: [Commands](../server/README.md#commands).

## 6. The Android app

The app begins with the official server, `https://my.svalo.app`. There are two ways to use yours:

- **Without building anything:** on the phone, open Account, tap "My server has another address" and type yours. Your website shows the sign-in code.
- **An app of your own:** write your address into `app/android-host.txt`, the only line in it, then follow [The Android app](../app/README.md#the-android-app). It is called "Svalo Custom" with the id `app.svalo.custom`. When you share it, give it a name and an id of its own, and write the address of your source into `SOURCE` in `app/src/config.ts`: the licence asks for it.

The code can be typed into any app, and whoever made that app can then read and change everything in the account. So type it only into an app you trust.

**Installing your own build.** From 2027 on, Android phones with Google's apps refuse apps whose maker isn't registered with Google, country by country. On your own phone install it with `adb install`, or [turn on apps from unverified developers](https://support.google.com/android/answer/17588095). For up to 50 phones Google has a [free account without ID](https://developer.android.com/developer-verification/guides/limited-distribution). To share it with everybody, give it an id of its own and [register it](https://developer.android.com/developer-verification/guides). Don't register `app.svalo.custom`: everybody who builds from here uses that id. More about the rule and the protest against it: [keepandroidopen.org](https://keepandroidopen.org/).

To offer your file on your website, put it beside the pages as `svalo-app.apk`, with a `svalo-app.json` that names its id and version, so that the app can say when there is a newer one:

```
{"id":"app.svalo.custom","versionName":"1.2.3","versionCode":123,"size":8000000,"sha256":"<64 characters>","date":"2030-01-31"}
```

`versionCode` has to be higher each time, and a file with another id is ignored. The app looks on the server that the person is signed in to. If your file lies elsewhere, write that address into `app/android-news.txt`, for example `https://example.com/app`. It has to answer itself: GitHub's link to the latest release leads elsewhere and doesn't work. For template links to open the app, your site also needs `/.well-known/assetlinks.json` with your app id and the fingerprint of your key, see [Android's guide](https://developer.android.com/training/app-links/verify-android-applinks).

## 7. News of a newer server

Once a day your server's computer asks GitHub whether there is a newer Svalo: `https://api.github.com/repos/svalo-app/svalo/releases`. If so, you, the owner, see a note in the app with the version and a link. Nobody else sees it, and nothing is installed by itself.

GitHub sees the address of your server and the name "Svalo", so it can tell that a Svalo server runs there. Nothing else is sent: not your version, no id, nothing about people.

The server doesn't ask itself. A small timer does, as a user that can't read your database or your settings. `/etc/systemd/system/svalo-news.service`:

```
[Unit]
Description=Ask GitHub for a newer Svalo server
After=network-online.target
Wants=network-online.target
# The server puts it there while its owner wants news. Without it nothing is asked
ConditionPathExists=/run/svalo/news-wanted

[Service]
Type=oneshot
User=svalo-news
Group=svalo-news
ExecStart=/opt/svalo/svalo-server news /run/svalo/news-wanted /var/lib/svalo-news/news.json
StateDirectory=svalo-news
UMask=0022
TimeoutStartSec=60
MemoryMax=64M
InaccessiblePaths=-/etc/svalo.env -/var/lib/svalo
NoNewPrivileges=yes
CapabilityBoundingSet=
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
RestrictNamespaces=yes
LockPersonality=yes
```

`/etc/systemd/system/svalo-news.timer`:

```
[Unit]
Description=Look every hour whether to ask for a newer Svalo server, which happens once a day

[Timer]
OnCalendar=hourly
RandomizedDelaySec=1h

[Install]
WantedBy=timers.target
```

```
sudo useradd --system --home-dir /var/lib/svalo-news --shell /usr/sbin/nologin svalo-news
sudo systemctl daemon-reload
sudo systemctl enable --now svalo-news.timer
```

The first question goes out an hour after the start at the earliest. To switch it off: Account, "Tell me about new versions". Or leave out `SVALO_NEWS=on` and the timer, then nothing of it is there. A build of your own names its repository with `SVALO_NEWS_FROM=you/your-svalo`.

## A new version

Back up first. Then replace the program and restart it, and after that the pages: a new page can need a new server, not the other way round. The program updates its tables by itself; the way back to an older one is the copy from before.
