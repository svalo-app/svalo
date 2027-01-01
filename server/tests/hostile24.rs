//! Security's tests for the spare key: a stranger with the spare key who comes more than once, fills the account, or hangs up.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use std::time::Duration;
use svalo_server::shared::time::now;

fn value(seed: u8) -> String {
    use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
    URL_SAFE_NO_PAD.encode([seed; 32])
}
fn token(r: &Value) -> String {
    r["token"].as_str().unwrap().to_owned()
}
/// Olga joined on a phone that makes no passkeys, so her key works as often as it is used.
async fn olga(s: &Server) -> Person<'_> {
    let join = json!({ "invite": s.invite("join", None, false), "name": "Olga", "value": value(3), "device": "Old", "token": true });
    let r = s.send("", "POST", "/api/join/key", join).await.ok();
    Person { server: s, id: r["me"]["id"].as_str().unwrap().into(), token: token(&r) }
}
async fn comes_in<'a>(s: &'a Server, id: &str, device: &str) -> Person<'a> {
    let r = s.send("", "POST", "/api/signin/key", json!({ "value": value(3), "device": device, "token": true })).await.ok();
    Person { server: s, id: id.into(), token: token(&r) }
}
async fn change(p: &Person<'_>, id: &str, text: &str) {
    let base = p.server.count(&format!("SELECT coalesce(max(rev), 0) FROM records WHERE kind = 'note' AND id = '{id}'"));
    let r = p.sync(Value::Null, json!([{ "kind": "note", "id": id, "base": base, "body": { "text": text } }])).await;
    assert_eq!(r["results"][0]["ok"], true, "{r}");
}
async fn text(p: &Person<'_>, id: &str) -> Value {
    let all = p.sync(Value::Null, json!([])).await;
    all["records"].as_array().unwrap().iter().find(|r| r["id"] == id).map_or(Value::Null, |r| r["body"]["text"].clone())
}
/// Refuses everything that can be refused, and puts everything back, in the order the app shows it.
async fn take_all_back(p: &Person<'_>, backwards: bool) {
    let list = |me: Value| {
        let mut ids: Vec<String> = me["returns"].as_array().unwrap().iter().map(|r| r["id"].as_str().unwrap().to_owned()).collect();
        if backwards {
            ids.reverse();
        }
        ids
    };
    for id in list(p.get("/api/me").await.ok()) {
        p.post(&format!("/api/returns/{id}/refuse"), json!({})).await;
    }
    for id in list(p.get("/api/me").await.ok()) {
        p.post(&format!("/api/returns/{id}/records"), json!({})).await.ok();
    }
}

/// The second visit begins where the first one had already changed things. That is not what was there before.
#[tokio::test]
async fn a_stranger_who_comes_twice_leaves_nothing_behind() {
    for backwards in [false, true] {
        let s = server();
        let olga = olga(&s).await;
        change(&olga, "dip", "real").await;
        for n in 0..3 {
            let stranger = comes_in(&s, &olga.id, "Stranger").await;
            change(&stranger, "dip", &format!("stranger {n}")).await;
        }
        take_all_back(&olga, backwards).await;
        assert_eq!(text(&olga, "dip").await, "real", "backwards: {backwards}");
    }
}
/// Whoever holds the paper is behind every visit with it. One tap is enough.
#[tokio::test]
async fn one_tap_ends_every_visit_with_the_same_paper() {
    let s = server();
    let olga = olga(&s).await;
    let (a, b) = (comes_in(&s, &olga.id, "a").await, comes_in(&s, &olga.id, "b").await);
    let id = olga.get("/api/me").await.ok()["returns"][0]["id"].as_str().unwrap().to_owned();
    olga.post(&format!("/api/returns/{id}/refuse"), json!({})).await.ok();
    a.get("/api/me").await.fails("signed_out");
    b.get("/api/me").await.fails("signed_out");
}
/// Deleted records stay as empty rows for ever, and 20,000 rows are the most. So this would end logging for good.
#[tokio::test]
async fn a_flood_of_new_records_does_not_use_up_the_account() {
    let s = server();
    let olga = olga(&s).await;
    for visit in 0..2 {
        let stranger = comes_in(&s, &olga.id, "Stranger").await;
        for n in 0..41 {
            let many: Vec<Value> = (0..500)
                .map(|i| json!({ "kind": "note", "id": format!("v{visit}-{n}-{i}"), "base": 0, "body": { "text": "x" } }))
                .collect();
            stranger.post("/api/sync", json!({ "v": 1, "cursor": null, "changes": many })).await;
        }
    }
    println!("rows {}", s.count("SELECT count(*) FROM records"));
    take_all_back(&olga, false).await;
    change(&olga, "dip", "next workout").await;
    assert!(s.count("SELECT count(*) FROM records") < 5000);
}
/// The connection breaks before the server got to it, and once more when its answer was on the way. The key is used up then, and only
/// asking again can help.
#[tokio::test(flavor = "multi_thread")]
async fn hanging_up_in_the_middle_does_not_lose_the_key() {
    let s = server();
    let eva = s.person("Eva");
    let mut key = Passkey::new(1);
    key.join(&s, &s.invite("recover", Some(&eva.id), false), "").await.ok();
    s.sql(&format!("DELETE FROM returns; UPDATE sessions SET passkey_at = {}", now()));
    eva.post("/api/spare-key", json!({ "value": value(7) })).await.ok();
    let headers = [("content-type", "application/json"), ("x-svalo", "1"), ("idempotency-key", "0123456789abcdef0123456789abcdef")];
    let body = json!({ "value": value(7), "device": "New", "token": true }).to_string();
    // The database is busy for a moment, and the phone gives up meanwhile
    let app = s.app.clone();
    let busy = std::thread::spawn(move || {
        app.db
            .now(|_| {
                std::thread::sleep(Duration::from_millis(600));
                Ok(())
            })
            .map_err(|e| e.message)
    });
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(tokio::time::timeout(Duration::from_millis(200), s.raw("POST", "/api/signin/key", &headers, body.clone())).await.is_err());
    busy.join().unwrap().unwrap();
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(s.count("SELECT count(*) FROM spare_keys"), 1, "nobody waited for it any more, so it was not used");
    s.raw("POST", "/api/signin/key", &headers, body.clone()).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM spare_keys"), 0, "used up");
    let r = s.raw("POST", "/api/signin/key", &headers, body).await.ok();
    s.send(&token(&r), "GET", "/api/me", Value::Null).await.ok();
}
/// Two of the same request at once, as a phone sends them that changes from Wi-Fi to mobile data.
#[tokio::test(flavor = "multi_thread")]
async fn asking_twice_at_once_gets_in_too() {
    let s = server();
    let eva = s.person("Eva");
    let mut key = Passkey::new(1);
    key.join(&s, &s.invite("recover", Some(&eva.id), false), "").await.ok();
    s.sql(&format!("DELETE FROM returns; UPDATE sessions SET passkey_at = {}", now()));
    eva.post("/api/spare-key", json!({ "value": value(7) })).await.ok();
    let headers = [("content-type", "application/json"), ("x-svalo", "1"), ("idempotency-key", "0123456789abcdef0123456789abcdef")];
    let body = json!({ "value": value(7), "device": "New", "token": true }).to_string();
    let app = s.app.clone();
    let busy = std::thread::spawn(move || {
        app.db
            .now(|_| {
                std::thread::sleep(Duration::from_millis(400));
                Ok(())
            })
            .map_err(|e| e.message)
    });
    tokio::time::sleep(Duration::from_millis(100)).await;
    let (a, b) =
        tokio::join!(s.raw("POST", "/api/signin/key", &headers, body.clone()), s.raw("POST", "/api/signin/key", &headers, body.clone()));
    busy.join().unwrap().unwrap();
    a.ok();
    b.ok();
    assert_eq!(s.count("SELECT count(*) FROM sessions WHERE device = 'New'"), 1);
}
