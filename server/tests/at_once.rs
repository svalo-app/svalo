//! Forty requests at the same moment for something that works once.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use std::sync::Arc;
use tokio::sync::Barrier;

const MANY: usize = 40;
/// All of them wait for each other, then go. Returns how many worked, and every answer that is not a plain refusal.
async fn at_once(s: &'static Server, asks: Vec<(String, &'static str, String, Value)>) -> usize {
    let gate = Arc::new(Barrier::new(asks.len()));
    let all: Vec<_> = asks
        .into_iter()
        .enumerate()
        .map(|(i, (token, method, path, body))| {
            let gate = gate.clone();
            tokio::spawn(async move {
                gate.wait().await;
                let (bearer, from) = (format!("Bearer {token}"), format!("10.9.{}.{}", i >> 8, i & 255));
                let mut h = vec![("content-type", "application/json"), ("x-svalo", "1"), ("x-forwarded-for", from.as_str())];
                if !token.is_empty() {
                    h.push(("authorization", &bearer));
                }
                s.raw(method, &path, &h, body.to_string()).await
            })
        })
        .collect();
    let mut good = 0;
    for a in all {
        let r = a.await.unwrap();
        assert!(!r.status.is_server_error(), "{} {}", r.status, r.text);
        good += usize::from(r.status.is_success());
    }
    good
}
fn leaked() -> &'static Server {
    Box::leak(Box::new(server()))
}
fn value(i: usize) -> String {
    format!("{:A<42}A", format!("k{i:02}")).chars().take(43).collect::<String>().replace(' ', "A")
}

#[tokio::test(flavor = "multi_thread", worker_threads = 8)]
async fn one_invite_lets_one_person_in() {
    for _ in 0..5 {
        let s = leaked();
        let code = s.invite("join", None, false);
        let n = at_once(
            s,
            (0..MANY)
                .map(|i| {
                    (
                        String::new(),
                        "POST",
                        "/api/join/key".into(),
                        json!({ "invite": code, "name": format!("P{i}"), "value": value(i), "device": "d", "token": true }),
                    )
                })
                .collect(),
        )
        .await;
        assert_eq!((n, s.count("SELECT count(*) FROM users")), (1, 1));
    }
}
#[tokio::test(flavor = "multi_thread", worker_threads = 8)]
async fn one_coach_code_makes_one_coach() {
    for _ in 0..5 {
        let s = leaked();
        let anna = s.person("Anna");
        let code = anna.post("/api/coach/invites", json!({ "history": true })).await.ok()["code"].clone();
        let n = at_once(
            s,
            (0..MANY).map(|i| (s.person(&format!("P{i}")).token, "POST", "/api/coach/accept".into(), json!({ "code": code }))).collect(),
        )
        .await;
        assert_eq!((n, s.count("SELECT count(*) FROM coaches")), (1, 1));
    }
}
#[tokio::test(flavor = "multi_thread", worker_threads = 8)]
async fn one_pair_code_lets_one_phone_in() {
    for _ in 0..5 {
        let s = leaked();
        let code = s.person("Anna").post("/api/pair", json!({})).await.ok()["code"].clone();
        let n = at_once(
            s,
            (0..MANY)
                .map(|_| (String::new(), "POST", "/api/pair/finish".into(), json!({ "code": code, "device": "d", "token": true })))
                .collect(),
        )
        .await;
        assert_eq!((n, s.count("SELECT count(*) FROM sessions")), (1, 2));
    }
}
#[tokio::test(flavor = "multi_thread", worker_threads = 8)]
async fn a_spare_key_beside_a_passkey_works_once() {
    for _ in 0..5 {
        let s = leaked();
        let anna = s.person("Anna");
        anna.post("/api/spare-key", json!({ "value": value(1) })).await.ok();
        s.sql(&format!("INSERT INTO passkeys (id, user, name, data, created) VALUES ('x', '{}', 'k', '{{}}', 1)", anna.id));
        let n = at_once(
            s,
            (0..MANY)
                .map(|_| (String::new(), "POST", "/api/signin/key".into(), json!({ "value": value(1), "device": "d", "token": true })))
                .collect(),
        )
        .await;
        assert_eq!((n, s.count("SELECT count(*) FROM sessions"), s.count("SELECT count(*) FROM spare_keys")), (1, 2, 0));
    }
}
#[tokio::test(flavor = "multi_thread", worker_threads = 8)]
async fn limits_hold_when_all_ask_together() {
    let s = leaked();
    let anna = s.person("Anna");
    let n = at_once(
        s,
        (0..MANY)
            .map(|i| (anna.token.clone(), "PUT", format!("/api/feedback/message-{i:03}"), json!({ "kind": "app", "text": "x" })))
            .collect(),
    )
    .await;
    assert!(n <= 20 && s.count("SELECT count(*) FROM feedback") == n as i64, "{n}");
    let n = at_once(
        s,
        (0..MANY)
            .map(|i| (anna.token.clone(), "POST", "/api/ai/keys".into(), json!({ "name": format!("a{i}"), "history": false })))
            .collect(),
    )
    .await;
    assert!(n <= 20 && s.count("SELECT count(*) FROM ai_connections") == n as i64, "{n}");
}
/// Two phones change the same record: one wins, the other one hears of it. Nothing is lost quietly.
#[tokio::test(flavor = "multi_thread", worker_threads = 8)]
async fn two_phones_at_once_lose_nothing_quietly() {
    let s = leaked();
    let anna = s.person("Anna");
    let rev = anna.save("note", "n", 0, json!({ "text": "a" })).await;
    let code = anna.post("/api/pair", json!({})).await.ok()["code"].clone();
    let other = s.send("", "POST", "/api/pair/finish", json!({ "code": code, "device": "d", "token": true })).await.ok()["token"]
        .as_str()
        .unwrap()
        .to_owned();
    let ask = |t: &str, x: &str| {
        (
            t.to_owned(),
            "POST",
            "/api/sync".to_owned(),
            json!({ "v": 1, "cursor": null, "changes": [{ "kind": "note", "id": "n", "base": rev, "body": { "text": x } }] }),
        )
    };
    at_once(s, vec![ask(&anna.token, "b"), ask(&other, "c")]).await;
    assert_eq!(s.count("SELECT count(*) FROM versions"), 1);
}
