//! Whether there is a newer server than this one, for its owner. Nothing is ever installed by itself.
//!
//! The server has no way out, so it does not ask. A command of its own does, `ask`, run by a timer as another user who can read
//! nothing of ours. The two only leave each other a file: the server's `wish` says that and where it may ask, and without it no
//! request goes out. What it `told` holds versions and days, and the server takes nothing else from it.
use crate::{
    App,
    config::NewsSettings,
    shared::{
        db,
        fail::Fail,
        notice, outside,
        time::{DAY, HOUR, now},
    },
};
use rusqlite::{Transaction, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    fs,
    io::Read,
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use url::Url;

/// The timer comes more often, so that a switch counts soon.
const ASK_AGAIN: i64 = 23 * HOUR;
/// Time to switch it off before the first question.
const FIRST: i64 = HOUR;
/// A repair of a weak spot is said twice.
const REMIND: i64 = 7 * DAY;
const LONGEST: Duration = Duration::from_secs(10);
/// Of the answer. Twenty releases with their texts stay far below.
const LARGEST: u64 = 1 << 20;
const RELEASES: usize = 20;
const LARGEST_FILE: u64 = 16 << 10;
/// The name of a release that repairs a weak spot ends with it, see .github/release.mjs.
const REPAIR: &str = " (security)";

/// Three plain numbers. Anything else is no version of ours.
fn version(text: &str) -> Option<[u32; 3]> {
    let parts: Vec<u32> = text
        .split('.')
        .map(|p| (matches!(p.len(), 1..=5) && p.bytes().all(|c| c.is_ascii_digit())).then(|| p.parse().ok()).flatten())
        .collect::<Option<_>>()?;
    parts.try_into().ok()
}
fn text(v: [u32; 3]) -> String {
    let [a, b, c] = v;
    format!("{a}.{b}.{c}")
}
/// `owner/name` at GitHub, and nothing that leads elsewhere in its address.
pub fn is_repository(name: &str) -> bool {
    let part = |p: &str| {
        (1..=100).contains(&p.len()) && !p.starts_with('.') && p.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
    };
    name.split_once('/').is_some_and(|(owner, name)| part(owner) && part(name))
}
/// The other side could put anything in the place of its file. Whatever would let the reader wait is no file.
fn small(file: &Path) -> Option<String> {
    let mut how = fs::OpenOptions::new();
    how.read(true);
    #[cfg(target_os = "linux")]
    std::os::unix::fs::OpenOptionsExt::custom_flags(&mut how, 0o4000); // O_NONBLOCK
    let file = how.open(file).ok().filter(|f| f.metadata().is_ok_and(|m| m.is_file()))?;
    let mut text = String::new();
    file.take(LARGEST_FILE + 1).read_to_string(&mut text).ok()?;
    (text.len() as u64 <= LARGEST_FILE).then_some(text)
}
/// Whole or not at all, and readable for the other side: there is no secret in it.
fn leave(file: &Path, text: &str) -> std::io::Result<()> {
    let half = file.with_extension("part");
    fs::write(&half, text)?;
    #[cfg(unix)]
    fs::set_permissions(&half, std::os::unix::fs::PermissionsExt::from_mode(0o644))?;
    fs::rename(&half, file)
}

#[derive(Debug, Default, Deserialize, PartialEq, Serialize)]
struct Told {
    from: String,
    asked: i64,
    releases: Vec<Release>,
}
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
struct Release {
    /// Of the release. An app can come out without a new server.
    version: String,
    server: String,
    day: String,
    repair: bool,
}
fn told(file: &Path, from: &str) -> Option<Told> {
    serde_json::from_str::<Told>(&small(file)?).ok().filter(|t| t.from == from)
}

// ---- the command that asks, outside of the server

/// Does nothing without a wish, or if it asked less than a day ago. What goes wrong outside is no news either: the next try is
/// a day later.
pub fn ask(wish: &Path, answer: &Path, at: &Url) -> Result<(), String> {
    let Some(from) = small(wish).map(|w| w.trim().to_owned()).filter(|w| is_repository(w)) else { return Ok(()) };
    let before = told(answer, &from).unwrap_or_default();
    let now = now();
    if (now - ASK_AGAIN..=now).contains(&before.asked) {
        return Ok(());
    }
    let releases = releases(at, &from).unwrap_or(before.releases);
    let told = serde_json::to_string(&Told { from, asked: now, releases }).map_err(|e| e.to_string())?;
    leave(answer, &told).map_err(|e| format!("{}: {e}", answer.display()))
}
fn releases(at: &Url, from: &str) -> Option<Vec<Release>> {
    let mut address = at.clone();
    address.set_path(&format!("/repos/{from}/releases"));
    address.set_query(Some(&format!("per_page={RELEASES}")));
    let mut r = outside::agent(LONGEST).get(address.as_str()).header("accept", "application/vnd.github+json").call().ok()?;
    if r.status().as_u16() != 200 {
        return None;
    }
    let all: Vec<Value> = serde_json::from_str(&r.body_mut().with_config().limit(LARGEST).read_to_string().ok()?).ok()?;
    Some(all.iter().take(RELEASES).filter_map(release).collect())
}
fn release(r: &Value) -> Option<Release> {
    let is = |what: &str| r.get(what).and_then(Value::as_bool);
    let word = |what: &str| r.get(what).and_then(Value::as_str);
    if is("draft") != Some(false) || is("prerelease") != Some(false) {
        return None;
    }
    let of = version(word("tag_name")?.strip_prefix('v')?)?;
    let files = r.get("assets")?.as_array()?;
    let server = files.iter().find_map(|a| version(a.get("name")?.as_str()?.strip_prefix("server-")?.strip_suffix(".json")?))?;
    let day = word("published_at")?.get(..10).filter(|d| is_day(d))?.to_owned();
    Some(Release { version: text(of), server: text(server), day, repair: word("name").is_some_and(|n| n.ends_with(REPAIR)) })
}
fn is_day(d: &str) -> bool {
    d.len() == 10 && d.bytes().enumerate().all(|(i, c)| if matches!(i, 4 | 7) { c == b'-' } else { c.is_ascii_digit() })
}

// ---- in the server

#[derive(Default)]
pub struct News {
    /// So that a missing folder is one line in the log, and not one a minute.
    said: AtomicBool,
}
#[derive(Debug, PartialEq)]
struct Newer {
    server: String,
    day: String,
    /// The release it is in, or the newest one with the same server.
    release: String,
    repair: bool,
}
/// Everything in the file is looked at again: this side does not trust the other one.
fn newer(told: &Told, running: &str) -> Option<Newer> {
    let running = version(running)?;
    let good = told.releases.iter().take(RELEASES).filter(|r| is_day(&r.day));
    let all: Vec<_> = good.filter_map(|r| Some((version(&r.server)?, version(&r.version)?, r))).filter(|(s, ..)| *s > running).collect();
    let (server, release, r) = all.iter().max_by_key(|(server, release, _)| (*server, *release))?;
    Some(Newer { server: text(*server), day: r.day.clone(), release: text(*release), repair: all.iter().any(|(.., r)| r.repair) })
}

const SWITCH: &str = "news";
const SINCE: &str = "news_since";
const LAST: &str = "news_told";
/// What the owner was told last.
#[derive(Deserialize, Serialize)]
struct Last {
    server: String,
    repair: bool,
    at: i64,
    again: bool,
}
fn is_on(t: &Transaction) -> Result<bool, Fail> {
    Ok(db::meta(t, SWITCH)?.as_deref() != Some("off"))
}
pub fn switch(t: &Transaction, on: bool) -> Result<(), Fail> {
    Ok(db::set_meta(t, SWITCH, if on { "on" } else { "off" })?)
}
/// For the owner's page. Nothing where nobody was set up to ask.
pub fn show(t: &Transaction, settings: Option<&NewsSettings>) -> Result<Option<Value>, Fail> {
    let Some(s) = settings else { return Ok(None) };
    let on = is_on(t)?;
    let told = told(&s.told, &s.from).filter(|_| on);
    let running = env!("CARGO_PKG_VERSION");
    let newer = told.as_ref().and_then(|t| newer(t, running)).map(|n| {
        json!({ "version": n.server, "day": n.day, "security": n.repair, "link": format!("https://github.com/{}/releases/tag/v{}", s.from, n.release) })
    });
    Ok(Some(json!({ "on": on, "from": s.from, "running": running, "asked": told.map(|t| t.asked), "newer": newer })))
}
/// Once a minute, and when the owner switches: the wish is there or not, and the owner hears what was found.
pub async fn look(app: &Arc<App>) {
    let Some(s) = app.config.news.clone() else { return };
    let done = app
        .db
        .run(move |t| {
            let since = match db::meta(t, SINCE)?.and_then(|s| s.parse::<i64>().ok()) {
                Some(since) => since,
                None => {
                    db::set_meta(t, SINCE, &now().to_string())?;
                    now()
                }
            };
            let on = is_on(t)?;
            if on && let Some(told) = told(&s.told, &s.from) {
                tell(t, newer(&told, env!("CARGO_PKG_VERSION")))?;
            }
            Ok(wish(&s, on && now() >= since + FIRST))
        })
        .await;
    match done {
        Ok(Ok(())) => app.news.said.store(false, Ordering::Relaxed),
        Ok(Err(why)) => {
            if !app.news.said.swap(true, Ordering::Relaxed) {
                eprintln!("error: SVALO_NEWS: {why}");
            }
        }
        Err(_) => {}
    }
}
fn wish(s: &NewsSettings, wanted: bool) -> Result<(), String> {
    let there = small(&s.wish);
    let text = format!("{}\n", s.from);
    let done = match (wanted, there) {
        (true, Some(there)) if there == text => Ok(()),
        (true, _) => leave(&s.wish, &text),
        (false, _) => fs::remove_file(&s.wish).or_else(|e| if e.kind() == std::io::ErrorKind::NotFound { Ok(()) } else { Err(e) }),
    };
    done.map_err(|e| format!("{}: {e}", s.wish.display()))
}
/// Each version once, a repair of a weak spot once more after a week. After the update the message is no news any more.
fn tell(t: &Transaction, newer: Option<Newer>) -> Result<(), Fail> {
    let last: Option<Last> = db::meta(t, LAST)?.and_then(|l| serde_json::from_str(&l).ok());
    let Some(n) = newer else {
        if last.is_some() {
            t.execute("DELETE FROM notices WHERE kind IN ('new_server', 'new_server_repair')", [])?;
            t.execute("DELETE FROM meta WHERE key = ?1", params![LAST])?;
        }
        return Ok(());
    };
    let known = last.as_ref().filter(|l| l.server == n.server && (l.repair || !n.repair));
    let again = match known {
        None => false,
        Some(l) if n.repair && !l.again && now() - l.at >= REMIND => true,
        Some(_) => return Ok(()),
    };
    notice::owners(t, if n.repair { "new_server_repair" } else { "new_server" }, &n.server)?;
    let last = Last { server: n.server, repair: n.repair, at: now(), again };
    Ok(db::set_meta(t, LAST, &serde_json::to_string(&last)?)?)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    #[test]
    fn versions_and_repositories() {
        assert!(version("0.10.0") > version("0.9.9") && version("1.0.0") > version("0.99.99"));
        for bad in ["", "1", "1.2", "1.2.3.4", "1.2.3-1", "v1.2.3", "1.2.x", "1..3", "+1.2.3", "1.2.123456", " 1.2.3"] {
            assert_eq!(version(bad), None, "{bad}");
        }
        for good in ["svalo-app/svalo", "a/b", "Me_2/my.svalo"] {
            assert!(is_repository(good), "{good}");
        }
        for bad in ["", "svalo", "a/b/c", "a/..", "../a", "a/b?x", "a/b#x", "a/", "/b", "a b/c", "https://github.com/a/b", "a/b\nc", "a/ä"]
        {
            assert!(!is_repository(bad), "{bad}");
        }
    }
    fn r(version: &str, server: &str, repair: bool) -> Release {
        Release { version: version.into(), server: server.into(), day: "2027-01-02".into(), repair }
    }
    #[test]
    fn only_a_newer_server_counts() {
        let of = |releases: Vec<Release>| newer(&Told { from: "a/b".into(), asked: 1, releases }, "0.3.1");
        assert_eq!(of(vec![]), None);
        // a new app, a repaired app, and something older bring no news for the server
        assert_eq!(of(vec![r("0.3.3", "0.3.1", true), r("0.3.0", "0.3.0", true)]), None);
        let n = of(vec![r("0.4.1", "0.4.0", false), r("0.4.0", "0.4.0", false), r("0.3.9", "0.3.2", true), r("0.3.0", "0.3.0", false)])
            .unwrap();
        assert_eq!((n.server.as_str(), n.release.as_str(), n.repair), ("0.4.0", "0.4.1", true));
        let odd = Release { day: "<b>2027-01".into(), ..r("9.0.0", "9.0.0", true) };
        assert_eq!(of(vec![odd, r("x", "9.0.0", true), r("9.0.0", "9.0", true)]), None);
    }
}
