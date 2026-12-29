//! Reports without an account: only where the settings open it, little of it, never given back, and gone by itself.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use base64::{Engine, engine::general_purpose::STANDARD};
use common::*;
use svalo_server::{
    feedback::outside::drop_recent,
    shared::time::{DAY, HOUR, now},
};

const ID: &str = "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0";
fn open() -> Server {
    server_with(Config { open_reports: true, ..config() }, Db::in_memory().unwrap())
}
fn report() -> Value {
    json!({ "kind": "app", "about": "broken", "text": "The list jumps",
        "app": { "version": "0.3.0 (70, 9512dc7800, custom a1b2c3d4e5 changed)", "platform": "android" },
        "seen": { "facts": { "theme": "dark" }, "steps": [[1, "home"]], "errors": [[0, "TypeError: x"]] } })
}
fn id(n: u32) -> String {
    format!("{n:032}")
}
/// `from`: another address for each, as the web server in front tells it.
async fn put(s: &Server, from: u32, id: &str, body: Value) -> Reply {
    let address = format!("10.{}.{}.{}", from >> 16 & 255, from >> 8 & 255, from & 255);
    let headers = [("content-type", "application/json"), ("x-forwarded-for", &*address), ("origin", "https://gym.of-somebody.example")];
    s.raw("PUT", &format!("/api/reports/{id}"), &headers, body.to_string()).await
}
fn boss(s: &Server) -> Person<'_> {
    let p = s.person("Olga");
    s.sql("UPDATE users SET owner = 1");
    p
}

#[tokio::test]
async fn closed_unless_the_settings_open_it() {
    let s = server();
    assert_ne!(put(&s, 1, ID, report()).await.status, 200);
    s.send("", "PUT", &format!("/api/reports/{ID}"), report()).await.fails("not_found");
    assert_eq!(s.count("SELECT count(*) FROM feedback"), 0);
}
#[tokio::test]
async fn what_was_sent_before_it_was_shut_can_still_be_taken_back() {
    let s = server();
    s.sql(&format!("INSERT INTO feedback (id, user, kind, text, app, at) VALUES ('{ID}', NULL, 'app', 'x', '{{}}', {})", now()));
    let page = ("origin", "https://gym.of-somebody.example");
    let asked = s.raw("OPTIONS", &format!("/api/reports/{ID}"), &[page], String::new()).await;
    assert_eq!((asked.status.as_u16(), &asked.headers["access-control-allow-origin"]), (204, &"*".parse().unwrap()));
    s.raw("DELETE", &format!("/api/reports/{}", id(5)), &[page], String::new()).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM feedback"), 1);
    s.raw("DELETE", &format!("/api/reports/{ID}"), &[page], String::new()).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM feedback"), 0);
}
#[tokio::test]
async fn after_a_flood_the_last_hours_go_at_once() {
    let s = open();
    let eva = s.person("Eva");
    for n in 0..4 {
        put(&s, n, &id(n), report()).await.ok();
    }
    eva.send("PUT", "/api/feedback/aaaa-1111", json!({ "kind": "app", "text": "Mine" })).await.ok();
    s.sql(&format!("UPDATE feedback SET at = {} WHERE id = '{}'", now() - 5 * HOUR, id(0)));
    s.sql(&format!("UPDATE feedback SET done = 1, done_at = 1 WHERE id = '{}'", id(1)));
    for odd in ["", "0", "-1", "all", "1.5", "99999"] {
        assert!(s.app.db.now(|t| drop_recent(t, odd)).is_err(), "{odd}");
    }
    assert_eq!(s.app.db.now(|t| drop_recent(t, "4")).map_err(|e| e.message).unwrap(), json!({ "deleted": 3 }));
    assert_eq!(s.count(&format!("SELECT count(*) FROM feedback WHERE id = '{}'", id(0))), 1);
    assert_eq!(s.count("SELECT count(*) FROM feedback WHERE user IS NOT NULL"), 1);
}
#[tokio::test]
async fn the_owner_reads_it_and_nobody_is_named() {
    let s = open();
    let (boss, eva) = (boss(&s), s.person("Eva"));
    let first = put(&s, 1, ID, report()).await;
    assert_eq!((first.ok(), &first.headers["access-control-allow-origin"]), (json!({}), &"*".parse().unwrap()));
    assert!(!first.headers.contains_key("access-control-allow-credentials"));
    // The answer was lost: sent again it is still one, and says nothing about what is there
    assert_eq!(put(&s, 1, ID, json!({ "kind": "app", "text": "Something else" })).await.ok(), json!({}));
    // The same id of somebody with an account is another message
    eva.send("PUT", &format!("/api/feedback/{ID}"), json!({ "kind": "app", "text": "Mine" })).await.ok();
    let all = boss.get("/api/feedback/all").await.ok();
    assert_eq!((&all["waiting"], all["feedback"].as_array().unwrap().len()), (&json!(2), 2));
    let (hers, theirs) = (&all["feedback"][0], &all["feedback"][1]);
    assert_eq!((&hers["who"], hers.get("outside")), (&json!("Eva"), None));
    assert_eq!((&theirs["who"], &theirs["outside"], &theirs["text"]), (&Value::Null, &json!(true), &json!("The list jumps")));
    assert_eq!((&theirs["seen"]["facts"]["theme"], &theirs["seen"]["picture"]), (&json!("dark"), &json!(false)));
    assert_eq!(theirs["app"]["version"], "0.3.0 (70, 9512dc7800, custom a1b2c3d4e5 changed)");
    assert!(theirs.get("id").is_none(), "with the id it could be taken back");
    assert_eq!(s.count("SELECT count(*) FROM notices WHERE kind = 'feedback' AND who = ''"), 1);
    // Nobody can ask for it, and it is in nobody's list or export
    for method in ["GET", "POST", "PATCH"] {
        assert_eq!(s.send("", method, &format!("/api/reports/{ID}"), json!({})).await.status, 405);
    }
    assert!(!eva.get("/api/feedback").await.text.contains("jumps") && !eva.get("/api/export").await.text.contains("jumps"));
    // The owner is done with it, and can delete it
    let n = theirs["n"].as_i64().unwrap();
    boss.send("PATCH", &format!("/api/feedback/all/{n}"), json!({ "done": true })).await.ok();
    assert_eq!(boss.get("/api/feedback/all?open=true").await.ok()["waiting"], 1);
    boss.send("DELETE", &format!("/api/feedback/all/{n}"), Value::Null).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM feedback WHERE user IS NULL"), 0);
}
#[tokio::test]
async fn whoever_knows_the_id_takes_it_back_and_nothing_else() {
    let s = open();
    let eva = s.person("Eva");
    put(&s, 1, ID, report()).await.ok();
    eva.send("PUT", &format!("/api/feedback/{ID}"), json!({ "kind": "app", "text": "Mine" })).await.ok();
    eva.send("DELETE", "/api/me", Value::Null).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM feedback"), 1, "a report from outside is not hers");
    let eva = s.person("Eva");
    eva.send("PUT", &format!("/api/feedback/{ID}"), json!({ "kind": "app", "text": "Mine" })).await.ok();
    s.send("", "DELETE", &format!("/api/reports/{}", id(5)), Value::Null).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM feedback"), 2);
    s.send("", "DELETE", &format!("/api/reports/{ID}"), Value::Null).await.ok();
    assert_eq!((s.count("SELECT count(*) FROM feedback"), s.count("SELECT count(*) FROM feedback WHERE user IS NULL")), (1, 0));
}
#[tokio::test]
async fn a_sign_in_changes_nothing_and_other_doors_stay_shut_to_strange_pages() {
    let s = open();
    let eva = s.person("Eva");
    let page = ("origin", "https://gym.of-somebody.example");
    let cookie = format!("__Host-svalo={}", eva.token);
    let json = ("content-type", "application/json");
    s.raw("PUT", &format!("/api/reports/{ID}"), &[page, json, ("cookie", &cookie)], report().to_string()).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM feedback WHERE user IS NULL"), 1);
    let asked = s.raw("OPTIONS", &format!("/api/reports/{ID}"), &[page], String::new()).await;
    assert_eq!((asked.status.as_u16(), &asked.headers["access-control-allow-headers"]), (204, &"content-type".parse().unwrap()));
    for path in ["/api/feedback", "/api/me", "/api/health"] {
        let r = s.raw("GET", path, &[page, ("cookie", &cookie)], String::new()).await;
        assert_eq!((r.status.as_u16(), r.headers.get("access-control-allow-origin")), (403, None), "{path}");
    }
}
#[tokio::test]
async fn only_what_is_agreed_is_taken() {
    let s = open();
    let with = |key: &str, value: Value| {
        let mut m = report();
        m[key] = value;
        m
    };
    let jpeg = "/9j/4AAGSkZJRv/AAAsIAAoACgEBEQA=";
    for (k, bad) in [
        with("text", json!("x".repeat(2001))),
        with("app", json!({ "server": "https://gym.example.com" })),
        with("who", json!("Eva")),
        with("seen", json!({ "picture": jpeg })),
        with("seen", json!({ "picture": "x" })),
        json!({ "kind": "app" }),
    ]
    .into_iter()
    .enumerate()
    {
        put(&s, 1000 + k as u32, ID, bad).await.fails("invalid");
    }
    for short in ["short-id", "a".repeat(65).as_str(), &"é".repeat(32), "0f1e2d3c_4b5a_6978_8796_a5b4c3d2e1f0"] {
        put(&s, 2000, &short.replace('é', "%C3%A9"), report()).await.fails("invalid");
    }
    // Larger than anything the app sends, and cut off before it is read as JSON
    put(&s, 3000, ID, with("filler", json!("x".repeat(500_000)))).await.fails("invalid");
    assert!(put(&s, 3001, ID, with("filler", json!("x".repeat(500_000)))).await.text.contains("too large"));
    assert_eq!(s.count("SELECT count(*) FROM feedback"), 0);
}
#[tokio::test]
async fn nobody_can_flood_it() {
    let s = open();
    let boss = boss(&s);
    // One address
    let mut last = 200;
    for n in 0..11 {
        last = put(&s, 1, &id(n), report()).await.status.as_u16();
    }
    assert_eq!((last, s.count("SELECT count(*) FROM feedback")), (429, 10));
    // Many addresses, and then nobody any more today. People with an account still can
    for n in 100..190 {
        put(&s, n, &id(n), report()).await.ok();
    }
    put(&s, 500, &id(500), report()).await.fails("too_many");
    put(&s, 501, &id(100), report()).await.ok(); // one that is here already
    s.person("Eva").send("PUT", "/api/feedback/aaaa-1111", json!({ "kind": "app", "text": "Mine" })).await.ok();
    // Over the days up to 500, then only what the owner is done with makes room
    s.sql(
        "WITH RECURSIVE i(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM i WHERE x < 400)
         INSERT INTO feedback (id, at, kind, text, app) SELECT 'earlier-' || x, 1, 'app', 'x', '{}' FROM i",
    );
    s.sql(&format!("UPDATE feedback SET at = {} WHERE user IS NULL", now() - 2 * DAY));
    put(&s, 600, &id(600), report()).await.fails("too_many");
    let n = s.count("SELECT min(n) FROM feedback WHERE user IS NULL");
    boss.send("PATCH", &format!("/api/feedback/all/{n}"), json!({ "done": true })).await.ok();
    put(&s, 601, &id(601), report()).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM feedback WHERE user IS NULL"), 500);
    assert_eq!(s.count("SELECT count(*) FROM feedback WHERE user IS NOT NULL"), 1, "hers never makes room for theirs");
}
#[tokio::test]
async fn one_address_has_a_limit_for_the_day_too() {
    let s = open();
    s.app.days.add("report 10.0.0.1".into());
    for _ in 0..29 {
        s.app.days.add("report 10.0.0.1".into());
    }
    put(&s, 1, ID, report()).await.fails("too_many");
    put(&s, 2, ID, report()).await.ok();
}
// ---- pictures

fn with_pictures() -> Server {
    server_with(Config { open_reports: true, open_pictures: true, ..config() }, Db::in_memory().unwrap())
}
/// A real one with a pattern in it, as a phone's camera would leave it: a place, words, and something behind its end.
fn jpeg(width: u16, height: u16) -> Vec<u8> {
    let dots: Vec<u8> = (0..u32::from(width) * u32::from(height)).flat_map(|n| [(n / 7) as u8, (n / 300) as u8, 90]).collect();
    let mut file = vec![];
    let mut e = jpeg_encoder::Encoder::new(&mut file, 80);
    e.add_app_segment(1, b"Exif\0\0GPS 50.0755 14.4378".to_vec()).unwrap();
    e.add_app_segment(13, b"secret words".to_vec()).unwrap();
    e.encode(&dots, width, height, jpeg_encoder::ColorType::Rgb).unwrap();
    file.extend(b"<script>alert(1)</script>");
    file
}
fn showing(file: &[u8]) -> Value {
    let mut m = report();
    m["seen"]["picture"] = json!(STANDARD.encode(file));
    m
}
fn holds(file: &[u8], what: &[u8]) -> bool {
    file.windows(what.len()).any(|w| w == what)
}
#[tokio::test]
async fn a_picture_is_drawn_anew_and_only_the_owner_gets_it() {
    let s = with_pictures();
    let (boss, eva) = (boss(&s), s.person("Eva"));
    let file = jpeg(720, 1560);
    assert!(holds(&file, b"GPS") && file.len() > 65_536, "larger than a request without an account may be elsewhere");
    assert_eq!(put(&s, 1, ID, showing(&file)).await.ok(), json!({ "picture": true }));
    // The answer was lost, and once more without it
    assert_eq!(put(&s, 1, ID, showing(&file)).await.ok(), json!({ "picture": true }));
    assert_eq!(put(&s, 1, ID, report()).await.ok(), json!({}));
    let theirs = &boss.get("/api/feedback/all").await.ok()["feedback"][0];
    assert_eq!((&theirs["outside"], &theirs["seen"]["picture"]), (&json!(true), &json!(true)));
    let path = format!("/api/feedback/all/{}/picture", theirs["n"]);
    let kept = STANDARD.decode(boss.get(&path).await.ok()["picture"].as_str().unwrap()).unwrap();
    for hidden in [&b"GPS"[..], b"Exif", b"secret", b"script"] {
        assert!(holds(&file, hidden) && !holds(&kept, hidden));
    }
    assert!(kept.ends_with(&[0xff, 0xd9]));
    let mut new = jpeg_decoder::Decoder::new(&*kept);
    let (new_dots, mut old) = (new.decode().unwrap(), jpeg_decoder::Decoder::new(&*file));
    assert_eq!((new.info().unwrap().width, new.info().unwrap().height), (720, 1560));
    let off: u64 = new_dots.iter().zip(old.decode().unwrap()).map(|(a, b)| u64::from(a.abs_diff(b))).sum();
    assert!(off / (new_dots.len() as u64) < 12, "it still shows the same");
    eva.get(&path).await.fails("forbidden");
    assert_ne!(s.send("", "GET", &path, Value::Null).await.status, 200);
}
#[tokio::test]
async fn only_where_the_settings_say_so_and_only_real_pictures() {
    let s = open();
    let file = jpeg(720, 1560);
    // Large ones are read to the end and refused with a word, so that the app can send the report without it
    put(&s, 1, ID, showing(&file)).await.fails("invalid");
    let s = with_pictures();
    let small = jpeg(64, 64);
    let frame = small.windows(2).position(|w| w == [0xff, 0xc0]).unwrap();
    let scan = small.windows(2).position(|w| w == [0xff, 0xda]).unwrap();
    let mut progressive = vec![];
    let mut e = jpeg_encoder::Encoder::new(&mut progressive, 80);
    e.set_progressive(true);
    e.encode(&[9; 64 * 64 * 3], 64, 64, jpeg_encoder::ColorType::Rgb).unwrap();
    let mut inks = vec![];
    jpeg_encoder::Encoder::new(&mut inks, 80).encode(&[9; 64 * 64 * 4], 64, 64, jpeg_encoder::ColorType::Cmyk).unwrap();
    // Says that it is huge, and holds nothing of it
    let mut huge = small.clone();
    huge[frame + 5..frame + 9].copy_from_slice(&[0x0f, 0xff, 0x0f, 0xff]);
    // Asks for the same work a thousand times
    let mut again = small[..scan].to_vec();
    (0..1000).for_each(|_| again.extend(&small[scan..scan + 14]));
    let bad =
        [progressive, inks, huge, again, small[..scan].to_vec(), b"<svg onload=alert(1)>".to_vec(), b"\xff\xd8<html>".to_vec(), vec![]];
    for (k, file) in (100..).zip(bad) {
        put(&s, k, ID, showing(&file)).await.fails("invalid");
    }
    put(&s, 200, ID, json!({ "kind": "app", "text": "x".repeat(500_000) })).await.fails("invalid");
    assert_eq!(s.count("SELECT count(*) FROM feedback"), 0);
    // Broken at random: refused or drawn, and the server goes on
    let mut dice = 7_u32;
    for k in 0..400_u32 {
        let mut f = small.clone();
        for _ in 0..1 + k % 6 {
            dice = dice.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let at = (dice >> 8) as usize % f.len();
            f[at] = dice as u8;
        }
        let done = tokio::task::spawn_blocking(move || svalo_server::feedback::redraw::redraw(&f, (64, 64), 300 << 10)).await;
        assert!(done.is_ok(), "{k}: the reader stumbled");
    }
}
#[tokio::test]
async fn pictures_have_limits_of_their_own_and_go_first() {
    let s = with_pictures();
    let file = jpeg(64, 64);
    // One address: the sixth report of the day comes without its picture
    for n in 0..6 {
        assert_eq!(put(&s, 1, &id(n), showing(&file)).await.ok(), json!({ "picture": n < 5 }), "{n}");
    }
    // All together
    for n in 10..60 {
        assert_eq!(put(&s, n, &id(n), showing(&file)).await.ok(), json!({ "picture": n < 45 }), "{n}");
    }
    assert_eq!(s.count("SELECT count(*) FROM feedback"), 56);
    assert_eq!(s.count("SELECT count(*) FROM feedback_pictures"), 40);
    s.sql(&format!("UPDATE feedback SET at = {} WHERE id = '{}'", now() - 31 * DAY, id(0)));
    s.app.tidy().await;
    assert_eq!((s.count("SELECT count(*) FROM feedback"), s.count("SELECT count(*) FROM feedback_pictures")), (56, 39), "the words stay");
    s.app.db.now(|t| drop_recent(t, "1")).map_err(|e| e.message).unwrap();
    assert_eq!((s.count("SELECT count(*) FROM feedback"), s.count("SELECT count(*) FROM feedback_pictures")), (1, 0));
}
#[tokio::test]
async fn pictures_of_strangers_take_no_room_from_people_with_an_account() {
    let s = with_pictures();
    let eva = s.person("Eva");
    put(&s, 1, &id(1), report()).await.ok();
    s.sql(&format!("INSERT INTO feedback_pictures SELECT n, zeroblob({}) FROM feedback", 10 << 20));
    assert_eq!(put(&s, 2, &id(2), showing(&jpeg(64, 64))).await.ok(), json!({ "picture": false }));
    // One that the owner is done with makes room
    s.sql("UPDATE feedback SET done = 1, done_at = at WHERE id LIKE '%1'");
    assert_eq!(put(&s, 2, &id(3), showing(&jpeg(64, 64))).await.ok(), json!({ "picture": true }));
    s.sql(&format!("UPDATE feedback_pictures SET jpeg = zeroblob({})", 31 << 20));
    let hers = eva.send("PUT", "/api/feedback/aaaa-1111", showing(&jpeg(64, 64))).await.ok();
    assert_eq!(hers["seen"]["picture"], true);
}

#[tokio::test]
async fn all_of_it_goes_by_itself() {
    let s = open();
    let eva = s.person("Eva");
    for n in 0..5 {
        put(&s, n, &id(n), report()).await.ok();
    }
    eva.send("PUT", "/api/feedback/aaaa-1111", json!({ "kind": "app", "text": "Mine" })).await.ok();
    let at = |n: u32, sql: &str| s.sql(&format!("UPDATE feedback SET {sql} WHERE id = '{}'", id(n)));
    at(0, &format!("at = {}", now() - 366 * DAY));
    at(1, &format!("at = {}", now() - 364 * DAY));
    at(2, &format!("done = 1, done_at = {}", now() - 31 * DAY));
    at(3, &format!("done = 1, done_at = {}", now() - 29 * DAY));
    s.sql(&format!("UPDATE feedback SET at = {}, done = 1, done_at = 1 WHERE user IS NOT NULL", now() - 400 * DAY));
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM feedback WHERE user IS NULL"), 3);
    assert_eq!(s.count(&format!("SELECT count(*) FROM feedback WHERE id IN ('{}', '{}')", id(0), id(2))), 0);
    assert_eq!(s.count("SELECT count(*) FROM feedback WHERE user IS NOT NULL"), 1, "with an account the words stay");
}
