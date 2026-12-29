//! Messages to the owner: only they read them, and the sender can take them back.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;

fn mistake() -> Value {
    json!({ "kind": "exercise", "about": "movement", "exercise": "pull-up~grip:wide", "moment": 0.4, "text": "Elbows bend\nthe wrong way",
        "app": { "version": "1.1.49", "platform": "android", "screen": "exercise", "width": 393, "fps": 58.5 } })
}
fn owner(s: &Server) -> Person<'_> {
    let p = s.person("Maro");
    s.sql(&format!("UPDATE users SET owner = 1 WHERE id = '{}'", p.id));
    p
}
#[tokio::test]
async fn it_reaches_the_owner_once_and_goes_when_withdrawn() {
    let s = server();
    let (boss, eva, petr) = (owner(&s), s.person("Eva"), s.person("Petr"));
    let sent = eva.send("PUT", "/api/feedback/aaaa-1111", mistake()).await.ok();
    assert_eq!((&sent["exercise"], &sent["moment"], &sent["done"]), (&json!("pull-up~grip:wide"), &json!(0.4), &json!(false)));
    assert_eq!(eva.send("PUT", "/api/feedback/aaaa-1111", mistake()).await.ok(), sent); // the answer was lost
    petr.send("PUT", "/api/feedback/aaaa-1111", json!({ "kind": "app", "text": "Nice" })).await.ok(); // the same id by chance
    let r = boss.get("/api/feedback/all").await.ok();
    assert_eq!((&r["waiting"], &r["more"], r["feedback"].as_array().unwrap().len()), (&json!(2), &json!(false), 2));
    let first = &r["feedback"][1];
    assert_eq!((&first["kind"], &r["feedback"][0]["kind"]), (&json!("exercise"), &json!("app")));
    assert_eq!((&first["who"], &first["text"], &first["app"]["fps"]), (&json!("Eva"), &json!("Elbows bend\nthe wrong way"), &json!(58.5)));
    // one notice, however many messages, until it was read
    assert_eq!(s.count("SELECT count(*) FROM notices WHERE kind = 'feedback'"), 1);
    let id = boss.get("/api/notices").await.ok()["notices"][0]["id"].clone();
    boss.post("/api/notices/read", json!({ "upTo": id })).await.ok();
    boss.send("PUT", "/api/feedback/bbbb-1111", json!({ "kind": "app", "about": "idea", "text": "Mine" })).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM notices WHERE kind = 'feedback'"), 1); // not about their own
    // done is seen by the sender
    let n = first["n"].as_i64().unwrap();
    boss.send("PATCH", &format!("/api/feedback/all/{n}"), json!({ "done": true })).await.ok();
    assert_eq!(eva.get("/api/feedback").await.ok()["feedback"][0]["done"], true);
    assert_eq!(boss.get("/api/feedback/all?open=true").await.ok()["feedback"].as_array().unwrap().len(), 2);
    let export = eva.get("/api/export").await.ok();
    assert_eq!((&export["feedback"][0]["app"]["platform"], &export["feedback"][0]["done"]), (&json!("android"), &json!(true)));
    // withdrawn only by its sender, and gone with the account
    petr.send("DELETE", "/api/feedback/aaaa-1111", Value::Null).await.ok();
    assert_eq!(eva.get("/api/feedback").await.ok()["feedback"].as_array().unwrap().len(), 1);
    eva.send("DELETE", "/api/me", Value::Null).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM feedback"), 1);
    boss.send("DELETE", &format!("/api/feedback/all/{n}"), Value::Null).await.ok(); // already gone
    boss.send("PATCH", &format!("/api/feedback/all/{n}"), json!({ "done": false })).await.fails("not_found");
}
#[tokio::test]
async fn nobody_but_the_owner_reads_it() {
    let s = server();
    let (boss, eva, petr) = (owner(&s), s.person("Eva"), s.person("Petr"));
    eva.send("PUT", "/api/feedback/aaaa-1111", mistake()).await.ok();
    let n = boss.get("/api/feedback/all").await.ok()["feedback"][0]["n"].as_i64().unwrap();
    for p in [&eva, &petr] {
        p.get("/api/feedback/all").await.fails("forbidden");
        p.send("PATCH", &format!("/api/feedback/all/{n}"), json!({ "done": true })).await.fails("forbidden");
        p.send("DELETE", &format!("/api/feedback/all/{n}"), Value::Null).await.fails("forbidden");
    }
    let id = eva.coached_by(&petr, true).await;
    for r in [petr.get("/api/feedback").await, petr.get("/api/export").await, petr.get(&format!("/api/coach/clients/{id}/workouts")).await]
    {
        assert!(!r.text.contains("Elbows"));
    }
    let ai = eva.key(true).await;
    s.send(&ai, "GET", "/api/feedback", Value::Null).await.fails("signed_out");
}
#[tokio::test]
async fn only_what_is_agreed_is_taken_and_not_too_much() {
    let s = server();
    let eva = s.person("Eva");
    let with = |key: &str, value: Value| {
        let mut m = mistake();
        m[key] = value;
        m
    };
    for bad in [
        with("text", json!("x".repeat(2001))),
        with("about", json!("idea")),
        with("moment", json!(1.1)),
        with("exercise", Value::Null),
        with("exercise", json!("")),
        with("app", json!({ "location": "Brno" })),
        with("app", json!({ "platform": "windows" })),
        with("app", json!({ "system": "x".repeat(61) })),
        with("app", json!({ "fps": -1 })),
        with("userAgent", json!("x")),
        json!({ "kind": "app", "text": " " }),
        json!({ "kind": "exercise", "exercise": "dip", "text": "" }),
        json!({ "kind": "app", "text": "x", "exercise": "dip" }),
    ] {
        assert_eq!(eva.send("PUT", "/api/feedback/aaaa-1111", bad.clone()).await.json()["error"]["code"], "invalid", "{bad}");
    }
    eva.send("PUT", "/api/feedback/short", mistake()).await.fails("invalid");
    assert_eq!(eva.send("PUT", "/api/feedback/all", mistake()).await.status, 405);
    eva.send("PUT", "/api/feedback/no-words-needed", json!({ "kind": "exercise", "about": "muscles", "exercise": "dip", "text": "" }))
        .await
        .ok();
    for n in 1..20 {
        eva.send("PUT", &format!("/api/feedback/message-{n}"), mistake()).await.ok();
    }
    eva.send("PUT", "/api/feedback/message-20", mistake()).await.fails("invalid");
    // over the days up to 100, then only what the owner is done with makes room
    s.sql(
        "WITH RECURSIVE i(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM i WHERE x < 80)
        INSERT INTO feedback (user, id, at, kind, text, app) SELECT user, 'earlier-' || x, at, 'app', 'x', '{}' FROM feedback, i WHERE n = 1",
    );
    s.sql("UPDATE feedback SET at = at - 86400001");
    eva.send("PUT", "/api/feedback/one-more-1", mistake()).await.fails("invalid");
    s.sql("UPDATE feedback SET done = 1 WHERE n = 5");
    eva.send("PUT", "/api/feedback/one-more-1", mistake()).await.ok();
    assert_eq!((s.count("SELECT count(*) FROM feedback"), s.count("SELECT count(*) FROM feedback WHERE n = 5")), (100, 0));
    // sending and withdrawing in a loop ends as well
    let mut last = 200;
    for _ in 0..30 {
        eva.send("DELETE", "/api/feedback/one-more-1", Value::Null).await.ok();
        last = eva.send("PUT", "/api/feedback/one-more-1", mistake()).await.status.as_u16();
    }
    assert_eq!(last, 429);
}
fn as_text(bytes: &[u8]) -> String {
    use base64::{Engine, engine::general_purpose::STANDARD};
    STANDARD.encode(bytes)
}
/// The beginning of a real JPEG, filled up to `size` bytes.
fn jpeg(width: u16, height: u16, size: usize) -> Vec<u8> {
    let mut f = vec![0xff, 0xd8, 0xff, 0xe0, 0, 6, b'J', b'F', b'I', b'F', 0xff, 0xc0, 0, 11, 8];
    f.extend(height.to_be_bytes());
    f.extend(width.to_be_bytes());
    f.extend([1, 1, 0x11, 0]);
    f.resize(size.max(f.len()), 7);
    f
}
fn seen(picture: &[u8]) -> Value {
    let mut m = mistake();
    m["seen"] = json!({
        "facts": { "exercise.ms": 12.5, "look": "First\u{e0041}  version", "webgl": true },
        "steps": [[3.5, "Opened  Pull-up"], [0, "Tapped Report"]],
        "errors": [[2, "TypeError: x\n  at y\u{202e}"]],
        "picture": as_text(picture)
    });
    m
}
#[tokio::test]
async fn what_the_person_saw_reaches_only_the_owner() {
    let s = server();
    let (boss, eva, petr) = (owner(&s), s.person("Eva"), s.person("Petr"));
    let picture = jpeg(390, 844, 5000);
    let sent = eva.send("PUT", "/api/feedback/aaaa-1111", seen(&picture)).await.ok();
    let expected = json!({
        "facts": { "exercise.ms": 12.5, "look": "First version", "webgl": true },
        "steps": [[3.5, "Opened Pull-up"], [0.0, "Tapped Report"]], "errors": [[2.0, "TypeError: x\n  at y"]], "picture": true
    });
    assert_eq!(sent["seen"], expected);
    assert_eq!(eva.send("PUT", "/api/feedback/aaaa-1111", seen(&picture)).await.ok(), sent);
    let r = boss.get("/api/feedback/all").await;
    assert_eq!(r.ok()["feedback"][0]["seen"], expected);
    assert!(!r.text.contains(&as_text(&picture)[..40]));
    let path = format!("/api/feedback/all/{}/picture", r.json()["feedback"][0]["n"]);
    let got = boss.get(&path).await;
    assert_eq!(got.ok(), json!({ "picture": as_text(&picture) }));
    assert_eq!(got.headers["content-type"], "application/json");
    // not a stranger, not her coach, not her AI, not even herself, and nobody without a sign-in
    let coach = s.person("Jana");
    let id = eva.coached_by(&coach, true).await;
    for p in [&eva, &petr, &coach] {
        p.get(&path).await.fails("forbidden");
    }
    assert!(!coach.get(&format!("/api/coach/clients/{id}/workouts")).await.text.contains("webgl"));
    s.send("", "GET", &path, Value::Null).await.fails("signed_out");
    s.send(&eva.key(true).await, "GET", &path, Value::Null).await.fails("signed_out");
    boss.get("/api/feedback/all/999/picture").await.fails("not_found");
    let export = eva.get("/api/export").await.ok();
    assert_eq!(
        (&export["feedback"][0]["seen"]["facts"]["webgl"], &export["feedbackPictures"][0]["jpeg"]),
        (&json!(true), &json!(as_text(&picture)))
    );
    // without details everything is as before
    let plain = petr.send("PUT", "/api/feedback/bbbb-1111", mistake()).await.ok();
    assert_eq!(plain["seen"], Value::Null);
    let mut m = mistake();
    m["seen"] = json!({ "facts": { "a": 1 } });
    assert_eq!(petr.send("PUT", "/api/feedback/cccc-1111", m).await.ok()["seen"], json!({ "facts": { "a": 1 }, "picture": false }));
}
#[tokio::test]
async fn a_picture_goes_in_every_way_it_should() {
    let s = server();
    let (boss, eva) = (owner(&s), s.person("Eva"));
    let pictures = || s.count("SELECT count(*) FROM feedback_pictures");
    let details = || s.count("SELECT count(*) FROM feedback WHERE seen IS NOT NULL");
    let send = async |id: &str| {
        eva.send("PUT", &format!("/api/feedback/{id}"), seen(&jpeg(10, 10, 100))).await.ok();
        s.count("SELECT max(n) FROM feedback")
    };
    // withdrawn, deleted by the owner
    send("message-1").await;
    assert_eq!(pictures(), 1);
    eva.send("DELETE", "/api/feedback/message-1", Value::Null).await.ok();
    assert_eq!(pictures(), 0);
    let n = send("message-2").await;
    boss.send("DELETE", &format!("/api/feedback/all/{n}"), Value::Null).await.ok();
    assert_eq!(pictures(), 0);
    // 30 days after it was done. Marked twice, the first time counts; opened again, it stays
    let day = 86_400_000i64;
    let (done, open, old) = (send("message-3").await, send("message-4").await, send("message-5").await);
    for n in [done, open] {
        boss.send("PATCH", &format!("/api/feedback/all/{n}"), json!({ "done": true })).await.ok();
    }
    s.sql(&format!("UPDATE feedback SET done_at = done_at - {}", 29 * day));
    s.app.tidy().await;
    assert_eq!((pictures(), details()), (3, 3));
    s.sql(&format!("UPDATE feedback SET done_at = done_at - {}", 2 * day));
    boss.send("PATCH", &format!("/api/feedback/all/{done}"), json!({ "done": true })).await.ok();
    boss.send("PATCH", &format!("/api/feedback/all/{open}"), json!({ "done": false })).await.ok();
    s.app.tidy().await;
    assert_eq!((pictures(), details(), s.count("SELECT count(*) FROM feedback")), (2, 2, 3), "the words stay");
    // never marked: after 180 days
    s.sql(&format!("UPDATE feedback SET at = at - {} WHERE n = {old}", 181 * day));
    s.app.tidy().await;
    assert_eq!((pictures(), details()), (1, 1));
    // with the account
    eva.send("DELETE", "/api/me", Value::Null).await.ok();
    assert_eq!((pictures(), s.count("SELECT count(*) FROM feedback")), (0, 0));
}
#[tokio::test]
async fn only_small_jpegs_and_agreed_details() {
    let s = server();
    let eva = s.person("Eva");
    let good = jpeg(390, 844, 100);
    let mut no_size = good.clone();
    no_size[11] = 0xda;
    let mut endless = vec![0xff, 0xd8];
    endless.extend([0xff, 0xe0, 0, 2].repeat(10_000));
    let png = b"\x89PNG\r\n\x1a\n0000IHDR".to_vec();
    let html = b"<html><script>alert(1)</script>".to_vec();
    let short = vec![0xff, 0xd8, 0xff, 0xe0, 0, 0];
    let bad_files =
        [png, html, vec![], vec![0xff, 0xd8, 0xff], short, no_size, endless, jpeg(0, 10, 100), jpeg(10, 5000, 100), jpeg(10, 10, 307_201)];
    for f in bad_files {
        let r = eva.send("PUT", "/api/feedback/aaaa-1111", seen(&f)).await;
        r.fails("invalid");
    }
    let with = |v: Value| {
        let mut m = mistake();
        m["seen"] = v;
        m
    };
    let facts = |n: usize| Value::Object((0..n).map(|i| (format!("f{i}"), json!(1))).collect());
    for bad in [
        json!({ "place": "Brno" }),
        json!({ "facts": facts(41) }),
        json!({ "facts": { "a b": 1 } }),
        json!({ "facts": { "": 1 } }),
        json!({ "facts": { "a": null } }),
        json!({ "facts": { "a": [1] } }),
        json!({ "facts": { "a": "x".repeat(81) } }),
        json!({ "steps": vec![json!([1, "x"]); 31] }),
        json!({ "steps": [[-1, "x"]] }),
        json!({ "steps": [["x", 1]] }),
        json!({ "steps": [[1, "x", 2]] }),
        json!({ "errors": vec![json!([1, "x"]); 6] }),
        json!({ "errors": [[1, "x".repeat(601)]] }),
        json!({ "picture": "data:image/jpeg;base64,/9j/" }),
        json!("text"),
    ] {
        let r = eva.send("PUT", "/api/feedback/aaaa-1111", with(bad.clone())).await;
        assert_eq!(r.json()["error"]["code"], "invalid", "{bad}");
    }
    assert_eq!(s.count("SELECT count(*) FROM feedback"), 0);
    // the largest that is allowed, together with everything else
    let mut m = seen(&jpeg(1440, 3200, 307_200));
    m["text"] = json!("ž".repeat(2000));
    m["seen"]["facts"] = facts(40);
    m["seen"]["steps"] = json!(vec![json!([1, "ž".repeat(80)]); 30]);
    m["seen"]["errors"] = json!(vec![json!([1, "ž".repeat(600)]); 5]);
    assert_eq!(eva.send("PUT", "/api/feedback/aaaa-1111", m).await.ok()["seen"]["picture"], true);
}
#[tokio::test]
async fn pictures_cannot_fill_the_disk() {
    let s = server();
    let (boss, eva, petr) = (owner(&s), s.person("Eva"), s.person("Petr"));
    let large = seen(&jpeg(10, 10, 307_200));
    let send = async |p: &Person<'_>, n: usize| {
        s.sql("UPDATE feedback SET at = at - 86400001");
        p.send("PUT", &format!("/api/feedback/message-{n}"), large.clone()).await.ok()["seen"]["picture"] == true
    };
    // 6 MB of one person: 20 x 300 KB = 6,000 KB of 6,144
    for n in 0..20 {
        assert!(send(&eva, n).await, "{n}");
    }
    assert!(!send(&eva, 20).await, "the message is kept without it");
    assert_eq!(s.count("SELECT count(*) FROM feedback"), 21);
    assert!(send(&petr, 0).await, "others still can");
    // what is done makes room, the oldest first
    for n in [2, 3] {
        boss.send("PATCH", &format!("/api/feedback/all/{n}"), json!({ "done": true })).await.ok();
    }
    assert!(send(&eva, 21).await);
    assert_eq!(
        (s.count("SELECT count(*) FROM feedback_pictures WHERE n = 2"), s.count("SELECT count(*) FROM feedback_pictures WHERE n = 3")),
        (0, 1)
    );
    // 30 MB of all together
    s.sql("INSERT INTO feedback_pictures SELECT n, zeroblob(25 << 20) FROM feedback WHERE id = 'message-20'");
    assert!(!send(&petr, 1).await);
}

/// A picture can be anything a stranger sends.
#[tokio::test]
async fn odd_pictures_and_details_never_break_the_server() {
    let s = server();
    let boss = owner(&s);
    let mut eva = s.person("Eva");
    let mut x = 88_172_645_463_325_252u64;
    let mut dice = |n: usize| {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        (x % n as u64) as usize
    };
    let (mut taken, mut refused) = (0, 0);
    for k in 0..2000 {
        // one person may send 30 a minute
        if k % 25 == 0 {
            eva = s.person(&format!("Eva {k}"));
        }
        let mut f = jpeg(dice(5000) as u16, dice(5000) as u16, 40 + dice(200));
        for _ in 0..=dice(6) {
            let at = dice(f.len());
            f[at] = [0, 1, 2, 0xff, 0xc0, 0xd8, 0xda, dice(256) as u8][dice(8)];
        }
        f.truncate(dice(f.len()) + 1);
        let r = eva.send("PUT", &format!("/api/feedback/fuzz-{k:06}"), seen(&f)).await;
        if r.status.is_success() {
            taken += 1;
            s.sql("DELETE FROM feedback");
        } else {
            refused += 1;
            r.fails("invalid");
        }
    }
    assert!(taken > 100 && refused > 100, "{taken} {refused}");
    assert_eq!(boss.get("/api/feedback/all").await.ok()["feedback"], json!([]));
    assert_eq!(s.count("SELECT count(*) FROM feedback_pictures"), 0);
}

fn movement() -> Value {
    json!({ "svalo": "movement", "v": 1, "name": "Drag curl", "like": "biceps-curl:barbell", "position": "standing",
        "body": { "trunk": { "pitch": 0 }, "legs": { "mode": "stance", "ankle": { "x": -0.12, "z": 0 }, "knee": 8 },
            "arms": { "mode": "swing", "flexion": [6, -18, -32], "bend": [8, 62, 112] } },
        "props": [{ "kind": "barbell", "half": 0.9, "plate": 0.12 }], "pace": { "kind": "curl", "seconds": [2, 0.2, 1.4, 0.2] },
        "phases": ["Arms long", "Bar up", "Top", "Down"], "note": "Elbows go back, žluté", "by": "Eva" })
}
fn made(m: Value) -> Value {
    json!({ "kind": "exercise", "about": "missing", "exercise": "own-dragcurl1", "movement": m })
}
#[tokio::test]
async fn a_movement_reaches_the_owner_as_it_was_sent() {
    let s = server();
    let (boss, eva, petr) = (owner(&s), s.person("Eva"), s.person("Petr"));
    let sent = eva.send("PUT", "/api/feedback/aaaa-1111", made(movement())).await.ok();
    assert_eq!((&sent["movement"], &sent["text"]), (&movement(), &json!("")), "no words are needed, and older apps get an empty text");
    assert_eq!(eva.send("PUT", "/api/feedback/aaaa-1111", made(movement())).await.ok(), sent);
    let mut nameless = made(movement());
    nameless.as_object_mut().unwrap().remove("exercise");
    eva.send("PUT", "/api/feedback/bbbb-1111", nameless).await.ok();
    let all = boss.get("/api/feedback/all").await.ok();
    assert_eq!((&all["feedback"][1]["movement"], &all["feedback"][1]["who"]), (&movement(), &json!("Eva")));
    assert_eq!(eva.get("/api/export").await.ok()["feedback"][0]["movement"], movement());
    // a message without one says nothing about it, as before
    petr.send("PUT", "/api/feedback/aaaa-1111", mistake()).await.ok();
    assert!(petr.get("/api/feedback").await.ok()["feedback"][0].get("movement").is_none());
    // only the owner, and gone when withdrawn
    let id = eva.coached_by(&petr, true).await;
    petr.get("/api/feedback/all").await.fails("forbidden");
    assert!(!petr.get(&format!("/api/coach/clients/{id}/workouts")).await.text.contains("Drag curl"));
    eva.send("DELETE", "/api/feedback/aaaa-1111", Value::Null).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM feedback WHERE movement IS NOT NULL"), 1);
}
#[tokio::test]
async fn only_what_has_the_shape_of_a_movement() {
    let s = server();
    let eva = s.person("Eva");
    let with = |path: &str, v: Value| {
        let mut m = movement();
        *m.pointer_mut(path).unwrap() = v;
        m
    };
    let mut extra = movement();
    extra["html"] = json!("<script>");
    let mut nameless = movement();
    nameless.as_object_mut().unwrap().remove("name");
    let mut deep = json!(1);
    for _ in 0..8 {
        deep = json!({ "a": deep });
    }
    let bad = [
        json!("text"),
        json!([]),
        json!({}),
        extra,
        nameless,
        with("/svalo", json!("template")),
        with("/v", json!(2)),
        with("/name", json!("x".repeat(61))),
        with("/name", json!(" ")),
        with("/note", json!("x".repeat(501))),
        with("/note", json!("a\u{200b}b")),
        with("/by", json!("two\nlines")),
        with("/body", json!([1])),
        with("/props", json!({})),
        with("/body/trunk/pitch", json!(1e9)),
        with("/body/trunk/pitch", Value::Null),
        with("/body/trunk", json!({ "__proto__": 1 })),
        with("/body/trunk", deep),
        with("/body/arms/bend", json!(vec![1; 25])),
        with("/phases", json!(vec!["ž".repeat(200); 24])),
    ];
    for m in bad {
        let r = eva.send("PUT", "/api/feedback/aaaa-1111", made(m.clone())).await;
        assert_eq!(r.json()["error"]["code"], "invalid", "{m}");
    }
    for (kind, about) in [("exercise", json!("movement")), ("exercise", Value::Null), ("app", json!("idea"))] {
        let m = json!({ "kind": kind, "about": about, "text": "x", "movement": movement() });
        eva.send("PUT", "/api/feedback/aaaa-1111", m).await.fails("invalid");
    }
    eva.send("PUT", "/api/feedback/aaaa-1111", json!({ "kind": "exercise", "about": "missing" })).await.fails("invalid");
    assert_eq!(s.count("SELECT count(*) FROM feedback"), 0);
}
#[tokio::test]
async fn long_lists_are_cut() {
    let s = server();
    let (boss, eva) = (owner(&s), s.person("Eva"));
    let mut large = movement();
    // JSON of about 7.9 KB
    large["phases"] = json!(vec!["x".repeat(300); 24]);
    let mut m = made(large);
    m["text"] = json!("ž".repeat(2000));
    eva.send("PUT", "/api/feedback/aaaa-1111", m).await.ok();
    s.sql(
        "WITH RECURSIVE i(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM i WHERE x < 99)
        INSERT INTO feedback (user, id, at, kind, about, text, app, movement) SELECT user, 'more-' || x, at, kind, about, text, app, movement FROM feedback, i WHERE n = 1",
    );
    for (p, path) in [(&eva, "/api/feedback"), (&boss, "/api/feedback/all")] {
        let r = p.get(path).await;
        let all = r.ok();
        let shown = all["feedback"].as_array().unwrap().len();
        assert!(r.text.len() < 1_100_000 && all["more"] == json!(shown < 100), "{path}: {shown}, {} bytes", r.text.len());
    }
}
/// Whether the owner sees the name is up to the sender.
#[tokio::test]
async fn the_sender_can_leave_the_name_out() {
    let s = server();
    let (boss, eva) = (owner(&s), s.person("Eva"));
    assert_eq!(eva.get("/api/feedback").await.ok()["mayBeNameless"], true);
    let sent = eva.send("PUT", "/api/feedback/aaaa-1111", json!({ "kind": "app", "text": "Hm", "nameless": true })).await.ok();
    assert_eq!(sent["nameless"], true);
    let seen = [boss.get("/api/feedback/all").await, boss.get("/api/notices").await];
    assert_eq!((&seen[0].json()["feedback"][0]["who"], &seen[1].json()["notices"][0]["who"]), (&Value::Null, &json!("")));
    assert!(seen.iter().all(|r| !r.text.contains("Eva") && !r.text.contains(&eva.id)), "neither the name nor the account");
    // it is still hers: to read, to take back, and in her export
    assert_eq!(eva.get("/api/export").await.ok()["feedback"][0]["nameless"], true);
    eva.send("PUT", "/api/feedback/bbbb-1111", json!({ "kind": "app", "text": "Me" })).await.ok();
    assert_eq!(boss.get("/api/feedback/all").await.ok()["feedback"][0]["who"], "Eva", "only that one message");
    eva.send("DELETE", "/api/feedback/aaaa-1111", Value::Null).await.ok();
    assert_eq!(boss.get("/api/feedback/all").await.ok()["waiting"], 1);
}
