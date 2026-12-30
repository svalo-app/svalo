//! An own server hears about newer ones: what goes out, who hears it, and that off means off. GitHub is made up here.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use std::{
    io::{Read, Write},
    net::TcpListener,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use svalo_server::{config::NewsSettings, news, shared::time::now};
use url::Url;

const HOUR: i64 = 3_600_000;
const DAY: i64 = 24 * HOUR;
const RUNNING: &str = env!("CARGO_PKG_VERSION");

/// Answers every request with the same bytes and keeps what it was asked.
struct GitHub {
    at: Url,
    asked: Arc<Mutex<Vec<String>>>,
    answer: Arc<Mutex<(String, String)>>,
}
impl GitHub {
    fn new(releases: &Value) -> Self {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let at = format!("http://{}", l.local_addr().unwrap()).parse().unwrap();
        let g = GitHub { at, asked: Arc::default(), answer: Arc::new(Mutex::new(("200 OK".into(), releases.to_string()))) };
        let (asked, answer) = (g.asked.clone(), g.answer.clone());
        std::thread::spawn(move || {
            for c in l.incoming() {
                let mut c = c.unwrap();
                let (mut head, mut some) = (vec![], [0; 4096]);
                while !head.windows(4).any(|w| w == b"\r\n\r\n") {
                    let n = c.read(&mut some).unwrap();
                    head.extend_from_slice(&some[..n]);
                    if n == 0 {
                        break;
                    }
                }
                asked.lock().unwrap().push(String::from_utf8(head).unwrap());
                let (status, body) = answer.lock().unwrap().clone();
                let _ = write!(c, "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
            }
        });
        g
    }
    fn says(&self, status: &str, body: &str) {
        *self.answer.lock().unwrap() = (status.into(), body.into());
    }
    fn count(&self) -> usize {
        self.asked.lock().unwrap().len()
    }
}
/// As GitHub writes it, with much around it that nobody reads.
fn release(tag: &str, server: &str, name: &str) -> Value {
    json!({ "tag_name": tag, "name": name, "draft": false, "prerelease": false, "published_at": "2027-01-02T10:00:00Z",
        "html_url": "https://evil.example/", "body": "<script>words</script>",
        "assets": [{ "name": "svalo.apk" }, { "name": format!("server-{server}.json"), "browser_download_url": "https://evil.example/" }] })
}
struct World {
    s: Server,
    folder: PathBuf,
}
impl World {
    fn new() -> Self {
        let folder = std::env::temp_dir().join(format!("svalo-news-{}", svalo_server::shared::secret::id().unwrap()));
        std::fs::create_dir(&folder).unwrap();
        let news = NewsSettings { from: "svalo-app/svalo".into(), wish: folder.join("wanted"), told: folder.join("news.json") };
        World { s: server_with(Config { news: Some(news), ..config() }, Db::in_memory().unwrap()), folder }
    }
    fn wish(&self) -> PathBuf {
        self.folder.join("wanted")
    }
    fn told(&self) -> PathBuf {
        self.folder.join("news.json")
    }
    fn ask(&self, g: &GitHub) {
        news::ask(&self.wish(), &self.told(), &g.at).unwrap();
    }
    /// A day later for whoever asks.
    fn next_day(&self) {
        let mut v: Value = serde_json::from_str(&std::fs::read_to_string(self.told()).unwrap()).unwrap();
        v["asked"] = json!(v["asked"].as_i64().unwrap() - DAY);
        std::fs::write(self.told(), v.to_string()).unwrap();
    }
    /// The first hour is over.
    async fn settled(&self) {
        self.s.app.minute().await;
        self.s.sql(&format!("UPDATE meta SET value = '{}' WHERE key = 'news_since'", now() - HOUR));
        self.s.app.minute().await;
    }
    fn owner(&self) -> Person<'_> {
        let p = self.s.person("Olga");
        self.s.sql(&format!("UPDATE users SET owner = 1 WHERE id = '{}'", p.id));
        p
    }
}
impl Drop for World {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}
async fn kinds(p: &Person<'_>) -> Vec<(String, String)> {
    let all = p.get("/api/notices").await.ok()["notices"].as_array().unwrap().clone();
    all.iter().map(|n| (n["kind"].as_str().unwrap().into(), n["who"].as_str().unwrap().into())).collect()
}

#[tokio::test]
async fn the_owner_alone_hears_of_a_newer_server_once() {
    let w = World::new();
    let (olga, eva) = (w.owner(), w.s.person("Eva"));
    let g = GitHub::new(&json!([release("v9.0.1", "9.0.0", "Svalo 9.0.1"), release("v9.0.0", "9.0.0", "Svalo 9.0.0")]));
    w.settled().await;
    w.ask(&g);
    w.s.app.minute().await;
    w.s.app.minute().await;
    assert_eq!(kinds(&olga).await, [("new_server".to_owned(), "9.0.0".to_owned())]);
    assert_eq!(kinds(&eva).await, []);
    let news = olga.get("/api/server").await.ok()["news"].clone();
    assert_eq!((&news["on"], &news["from"], &news["running"]), (&json!(true), &json!("svalo-app/svalo"), &json!(RUNNING)));
    // the link is ours, and nothing of what the release says is in any answer
    let link = "https://github.com/svalo-app/svalo/releases/tag/v9.0.1";
    assert_eq!(news["newer"], json!({ "version": "9.0.0", "day": "2027-01-02", "security": false, "link": link }));
    let file = std::fs::read_to_string(w.told()).unwrap();
    assert!(!file.contains("evil") && !file.contains("script"), "{file}");
    // the next one is news again
    g.says("200 OK", &json!([release("v9.1.0", "9.1.0", "Svalo 9.1.0")]).to_string());
    w.next_day();
    w.ask(&g);
    w.s.app.minute().await;
    assert_eq!(kinds(&olga).await.len(), 2);
}
#[tokio::test]
async fn what_goes_out_is_one_plain_question_a_day() {
    let w = World::new();
    w.owner();
    let g = GitHub::new(&json!([]));
    w.settled().await;
    for _ in 0..3 {
        w.ask(&g);
    }
    assert_eq!(g.count(), 1);
    let asked = g.asked.lock().unwrap()[0].to_lowercase();
    assert!(asked.starts_with("get /repos/svalo-app/svalo/releases?per_page=20 http/1.1\r\n"), "{asked}");
    let mut names: Vec<_> = asked.lines().skip(1).filter_map(|l| l.split_once(':')).map(|(n, _)| n.to_owned()).collect();
    names.sort();
    assert_eq!(
        names,
        ["accept", "accept-encoding", "host", "user-agent"].into_iter().filter(|n| names.contains(&(*n).to_owned())).collect::<Vec<_>>()
    );
    assert!(asked.contains("user-agent: svalo\r\n") && !asked.contains(RUNNING), "{asked}");
    w.next_day();
    w.ask(&g);
    assert_eq!(g.count(), 2);
}
#[tokio::test]
async fn nobody_asks_in_the_first_hour_or_when_it_is_off() {
    let w = World::new();
    let olga = w.owner();
    let g = GitHub::new(&json!([release("v9.0.0", "9.0.0", "Svalo 9.0.0")]));
    w.s.app.minute().await;
    assert!(!w.wish().exists(), "there is an hour to switch it off");
    w.ask(&g);
    let off = json!({ "news": false });
    assert_eq!(olga.send("PATCH", "/api/server", off.clone()).await.ok()["news"]["on"], false);
    w.settled().await;
    assert!(!w.wish().exists());
    w.ask(&g);
    assert_eq!(g.count(), 0);
    // on, and off again at once, not only a minute later
    olga.send("PATCH", "/api/server", json!({ "news": true })).await.ok();
    assert_eq!(std::fs::read_to_string(w.wish()).unwrap(), "svalo-app/svalo\n");
    w.ask(&g);
    assert_eq!(g.count(), 1);
    let r = olga.send("PATCH", "/api/server", off).await.ok();
    assert!(!w.wish().exists());
    assert_eq!((&r["news"]["newer"], &r["news"]["asked"], &r["inviting"]), (&Value::Null, &Value::Null, &json!("owner")));
    w.s.app.minute().await;
    assert_eq!(kinds(&olga).await, []);
    // whoever switched it off stays asked nothing after a restart, and nobody else may switch it
    w.s.person("Eva").send("PATCH", "/api/server", json!({ "news": true })).await.fails("forbidden");
    olga.send("PATCH", "/api/server", json!({})).await.fails("invalid");
}
#[tokio::test]
async fn a_repair_is_said_twice_and_not_only_for_the_newest() {
    let w = World::new();
    let olga = w.owner();
    let g = GitHub::new(&json!([release("v9.0.1", "9.0.1", "Svalo 9.0.1"), release("v9.0.0", "9.0.0", "Svalo 9.0.0 (security)")]));
    w.settled().await;
    w.ask(&g);
    w.s.app.minute().await;
    let one = ("new_server_repair".to_owned(), "9.0.1".to_owned());
    assert_eq!(kinds(&olga).await, std::slice::from_ref(&one));
    assert_eq!(olga.get("/api/server").await.ok()["news"]["newer"]["security"], true);
    let week = "UPDATE meta SET value = json_set(value, '$.at', json_extract(value, '$.at') - 604800000) WHERE key = 'news_told'";
    for _ in 0..2 {
        w.s.sql(week);
        w.s.app.minute().await;
        w.s.app.minute().await;
        assert_eq!(kinds(&olga).await, [one.clone(), one.clone()]);
    }
    // a plain one that turns out to be a repair is said again
    let w = World::new();
    let olga = w.owner();
    w.settled().await;
    g.says("200 OK", &json!([release("v9.0.0", "9.0.0", "Svalo 9.0.0")]).to_string());
    w.ask(&g);
    w.s.app.minute().await;
    g.says("200 OK", &json!([release("v9.0.1", "9.0.0", "Svalo 9.0.1 (security)")]).to_string());
    w.next_day();
    w.ask(&g);
    w.s.app.minute().await;
    assert_eq!(kinds(&olga).await, [("new_server_repair".to_owned(), "9.0.0".to_owned()), ("new_server".to_owned(), "9.0.0".to_owned())]);
}
#[tokio::test]
async fn after_the_update_the_message_goes() {
    let w = World::new();
    let olga = w.owner();
    let g = GitHub::new(&json!([release("v9.0.0", "9.0.0", "Svalo 9.0.0")]));
    w.settled().await;
    w.ask(&g);
    w.s.app.minute().await;
    assert_eq!(kinds(&olga).await.len(), 1);
    // the same list, seen by a server that has it: as if the newest were the running one
    g.says("200 OK", &json!([release(&format!("v{RUNNING}"), RUNNING, "Svalo (security)")]).to_string());
    w.next_day();
    w.ask(&g);
    w.s.app.minute().await;
    assert_eq!(kinds(&olga).await, []);
    assert_eq!(olga.get("/api/server").await.ok()["news"]["newer"], Value::Null);
}
#[tokio::test]
async fn strange_answers_are_no_news_and_keep_what_was_known() {
    let w = World::new();
    let olga = w.owner();
    let good = json!([release("v9.0.0", "9.0.0", "Svalo 9.0.0")]).to_string();
    let g = GitHub::new(&json!([]));
    w.settled().await;
    let with = |change: &dyn Fn(&mut Value)| {
        let mut r = release("v9.0.0", "9.0.0", "Svalo 9.0.0");
        change(&mut r);
        json!([r]).to_string()
    };
    let nothing = [
        ("404 Not Found", good.clone()),
        ("403 rate limit exceeded", "{}".into()),
        ("301 Moved Permanently", good.clone()),
        ("200 OK", "not json".into()),
        ("200 OK", "{\"message\":\"x\"}".into()),
        ("200 OK", "[1, null, {}, []]".into()),
        ("200 OK", with(&|r| r["draft"] = json!(true))),
        ("200 OK", with(&|r| r["prerelease"] = json!(true))),
        ("200 OK", with(&|r| r["tag_name"] = json!("v9.0.0-1"))),
        ("200 OK", with(&|r| r["tag_name"] = json!("v9.0.0/../../evil"))),
        ("200 OK", with(&|r| r["assets"] = json!([{ "name": "svalo.apk" }]))),
        ("200 OK", with(&|r| r["assets"] = json!([{ "name": "server-9.0.0.json.exe" }, { "name": "server-<b>.json" }]))),
        ("200 OK", with(&|r| r["published_at"] = json!("tomorrow, ä"))),
        ("200 OK", with(&|r| r["body"] = json!("x".repeat(2 << 20)))),
    ];
    for (status, body) in &nothing {
        g.says(status, body);
        w.ask(&g);
        w.s.app.minute().await;
        assert_eq!(kinds(&olga).await, [], "{status} {}", &body[..body.len().min(300)]);
        w.next_day();
    }
    assert_eq!(g.count(), nothing.len());
    g.says("200 OK", &good);
    w.ask(&g);
    w.next_day();
    g.says("500 Oops", "");
    w.ask(&g);
    w.s.app.minute().await;
    assert_eq!(kinds(&olga).await.len(), 1, "one bad day forgets nothing");
}
#[tokio::test]
async fn the_server_believes_nothing_that_the_other_side_left() {
    let w = World::new();
    let olga = w.owner();
    w.settled().await;
    let good = json!({ "version": "9.0.0", "server": "9.0.0", "day": "2027-01-02", "repair": false });
    let file = |from: &str, r: Value| json!({ "from": from, "asked": 1, "releases": [r] }).to_string();
    let odd = |field: &str, value: Value| {
        let mut r = good.clone();
        r[field] = value;
        file("svalo-app/svalo", r)
    };
    for text in [
        String::new(),
        "[".repeat(10_000),
        file("evil/svalo", good.clone()),
        odd("server", json!("9.0.0 <a href=x>")),
        odd("version", json!("9/../../../evil")),
        odd("day", json!("soon")),
        odd("repair", json!("yes")),
        file("svalo-app/svalo", good.clone()) + &" ".repeat(20_000) + "x",
    ] {
        std::fs::write(w.told(), &text).unwrap();
        w.s.app.minute().await;
        assert_eq!(kinds(&olga).await, [], "{}", &text[..text.len().min(200)]);
        assert_eq!(olga.get("/api/server").await.ok()["news"]["newer"], Value::Null);
    }
    // something that never ends or never begins does not hold the server up
    std::fs::remove_file(w.told()).unwrap();
    for (made, args) in [("mkfifo", vec![w.told()]), ("ln", vec!["-sf".into(), "/dev/zero".into(), w.told()])] {
        assert!(std::process::Command::new(made).args(&args).status().unwrap().success());
        let all = async {
            w.s.app.minute().await;
            olga.get("/api/server").await.ok()
        };
        let r = tokio::time::timeout(std::time::Duration::from_secs(5), all).await.expect("it waits");
        assert_eq!(r["news"]["asked"], Value::Null);
        std::fs::remove_file(w.told()).unwrap();
    }
}
#[tokio::test]
async fn without_the_setting_there_is_no_switch_and_no_file() {
    let s = server();
    let olga = s.person("Olga");
    s.sql("UPDATE users SET owner = 1");
    s.app.minute().await;
    assert_eq!(olga.get("/api/server").await.ok(), json!({ "inviting": "owner", "hosted": false }));
    olga.send("PATCH", "/api/server", json!({ "news": true })).await.fails("invalid");
    assert_eq!(s.count("SELECT count(*) FROM meta WHERE key LIKE 'news%'"), 0);
}
/// The program itself, as the timer runs it: without any setting, and without a word where there is nothing to do.
#[test]
fn the_command_needs_no_settings_and_no_database() {
    let g = GitHub::new(&json!([release("v9.0.0", "9.0.0", "Svalo 9.0.0")]));
    let w = std::env::temp_dir().join(format!("svalo-news-{}", svalo_server::shared::secret::id().unwrap()));
    std::fs::create_dir(&w).unwrap();
    let run = |at: &str, told: &Path| {
        let mut c = std::process::Command::new(env!("CARGO_BIN_EXE_svalo-server"));
        let r = c.env_clear().env("SVALO_NEWS_AT", at).current_dir(&w).arg("news").arg(w.join("wanted")).arg(told).output().unwrap();
        (r.status.success(), String::from_utf8(r.stdout).unwrap() + &String::from_utf8(r.stderr).unwrap())
    };
    let told = w.join("news.json");
    assert_eq!(run(g.at.as_str(), &told), (true, String::new()));
    assert!(!told.exists() && g.count() == 0, "no wish, no question");
    for bad in ["", "../../user", "a/b?x=1", "a/b/c"] {
        std::fs::write(w.join("wanted"), bad).unwrap();
        assert_eq!(run(g.at.as_str(), &told), (true, String::new()));
    }
    assert_eq!(g.count(), 0);
    std::fs::write(w.join("wanted"), "svalo-app/svalo\n").unwrap();
    assert!(!run("http://example.com", &told).0, "not without encryption");
    assert_eq!(run(g.at.as_str(), &told), (true, String::new()));
    assert!(told.exists() && g.count() == 1);
    assert!(!w.join("svalo.db").exists());
    assert!(!run(g.at.as_str(), &w.join("missing/news.json")).0, "a wrong folder is said");
    remove(&w);
}
