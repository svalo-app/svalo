//! Requests that are under way: how many one address may have, what a stranger may send, and whose sign-in a page uses.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use axum::{
    body::{Body, Bytes},
    http::Request,
};
use common::*;
use std::convert::Infallible;
use tower::ServiceExt;

/// A request whose sender has gone quiet in the middle.
fn stuck(path: &str, from: &str) -> Request<Body> {
    Request::post(path)
        .header("content-type", "application/json")
        .header("x-svalo", "1")
        .header("x-forwarded-for", from)
        .body(Body::from_stream(tokio_stream::pending::<Result<Bytes, Infallible>>()))
        .unwrap()
}

#[tokio::test]
async fn half_sent_requests_of_one_address_do_not_pile_up() {
    let s = server();
    let router = svalo_server::router(s.app.clone());
    let mut held = tokio::task::JoinSet::new();
    for _ in 0..200 {
        held.spawn(router.clone().oneshot(stuck("/api/signin/finish", "1.1.1.1")));
    }
    // 128 are held, the rest are told at once
    for _ in 0..72 {
        assert_eq!(held.join_next().await.unwrap().unwrap().unwrap().status(), 429);
    }
    tokio::task::yield_now().await;
    assert!(held.try_join_next().is_none());
    let health = async |from| s.raw("GET", "/api/health", &[("x-forwarded-for", from)], String::new()).await.status;
    assert_eq!(health("1.1.1.1").await, 429);
    assert_eq!(health("2.2.2.2").await, 200);
    // Whoever waits for friends in a room is counted apart
    let room = s.raw("GET", "/api/rooms/none/phones", &[("x-forwarded-for", "1.1.1.1")], String::new()).await;
    assert_ne!(room.status, 429, "{}", room.text);
    // Once they hang up, everything is free again
    held.shutdown().await;
    assert_eq!(health("1.1.1.1").await, 200);
}
#[tokio::test]
async fn without_a_key_nothing_of_a_message_to_the_ai_part_is_read() {
    let s = server();
    let router = svalo_server::router(s.app.clone());
    let answer = tokio::time::timeout(std::time::Duration::from_secs(5), router.oneshot(stuck("/mcp", "1.1.1.1"))).await;
    assert_eq!(answer.expect("it waited for the content").unwrap().status(), 401);
}
#[tokio::test]
async fn without_a_sign_in_only_small_requests_are_read() {
    let s = server();
    let big = |n: usize| json!({ "code": "x".repeat(n) });
    s.send("", "POST", "/api/invites/look", big(70 << 10)).await.fails("invalid");
    let r = s.send("", "POST", "/api/signin/finish", big(70 << 10)).await.fails("invalid");
    assert!(r["error"]["message"].as_str().unwrap().contains("too large"), "{r}");
    let r = s.raw("POST", "/oauth/register", &[("content-type", "application/json")], big(70 << 10).to_string()).await;
    assert!(r.status.is_client_error(), "{} {}", r.status, r.text);
    // A sync, and a question of an AI that is connected, may be larger
    let eva = s.person("Eva");
    let note = json!({ "kind": "note", "id": "dip", "base": 0, "body": { "text": "x".repeat(200 << 10) } });
    eva.post("/api/sync", json!({ "v": 1, "cursor": null, "changes": [note] })).await.ok();
}

fn cookie(r: &Reply) -> String {
    r.headers["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned()
}
/// Two people, one browser: connecting an AI signs the second one in there, while the first one's app is open.
#[tokio::test]
async fn an_app_that_shows_one_person_never_syncs_with_another_ones_account() {
    let s = server();
    let web = |cookie: String, who: Option<String>, path: &'static str, body: Value| {
        let s = &s;
        async move {
            let mut h = vec![("content-type", "application/json"), ("x-svalo", "1"), ("origin", ORIGIN), ("cookie", cookie.as_str())];
            if let Some(who) = &who {
                h.push(("x-svalo-person", who));
            }
            s.raw("POST", path, &h, body.to_string()).await
        }
    };
    let mut anna = Passkey::new(1);
    let start = s.send("", "POST", "/api/join/start", json!({ "invite": s.invite("join", None, false), "name": "Anna" })).await.ok();
    let made = anna.create(&start["options"], &Lies::default());
    let r = web(String::new(), None, "/api/join/finish", json!({ "flow": start["flow"], "credential": made, "device": "Browser" })).await;
    let who = r.ok()["me"]["id"].as_str().map(str::to_owned);
    let mut jar = cookie(&r);
    let change = |id: &str| json!({ "kind": "workout", "id": id, "base": 0, "body": workout(id, 1_700_000_000_000, "pull-up") });
    let sync = |id: &str| json!({ "v": 1, "cursor": null, "changes": [change(id)] });
    web(jar.clone(), who.clone(), "/api/sync", sync("anna-1")).await.ok();
    // apps from before this say nothing, and go on as they did
    web(jar.clone(), None, "/api/sync", sync("anna-0")).await.ok();

    let mut boris = Passkey::new(2);
    boris.join(&s, &s.invite("join", None, false), "Boris").await.ok();
    let start = web(jar.clone(), None, "/api/signin/start", json!({})).await.ok();
    let shown = boris.sign(&start["options"], &Lies::default());
    let r = web(jar.clone(), who.clone(), "/api/signin/finish", json!({ "flow": start["flow"], "credential": shown, "device": "Browser" }))
        .await;
    r.ok();
    if r.headers.contains_key("set-cookie") {
        jar = cookie(&r);
    }

    web(jar.clone(), who, "/api/sync", sync("anna-2")).await.fails("signed_out");
    let wrong = "SELECT count(*) FROM records r JOIN users u ON u.id = r.user WHERE u.name = 'Boris'";
    assert_eq!(s.count(wrong), 0, "Anna's workout was saved in Boris's account");
}

#[tokio::test]
async fn the_apps_pages_come_with_protection_and_answers_keep_their_own() {
    let web = std::env::temp_dir().join(format!("svalo-test-{}-web", std::process::id()));
    std::fs::create_dir_all(&web).unwrap();
    std::fs::write(web.join("index.html"), "<p>Svalo").unwrap();
    std::fs::write(web.join("app.js"), "1").unwrap();
    let s = server_with(Config { web: Some(web.clone()), ..config() }, Db::in_memory().unwrap());
    for path in ["/", "/app.js", "/missing"] {
        let r = s.raw("GET", path, &[], String::new()).await;
        assert_eq!(r.status.as_u16(), if path == "/missing" { 404 } else { 200 });
        let csp = r.headers["content-security-policy"].to_str().unwrap();
        assert!(csp.starts_with("default-src 'none'; script-src 'self'; ") && csp.ends_with("; frame-ancestors 'none'"), "{csp}");
        assert!(!csp.contains("  "), "{csp}");
        assert_eq!(r.headers["x-content-type-options"], "nosniff");
        assert_eq!(r.headers["cache-control"], "no-cache");
    }
    let api = s.raw("GET", "/api/health", &[], String::new()).await;
    assert!(!api.headers.contains_key("content-security-policy"));
    assert_eq!(api.headers["referrer-policy"], "no-referrer");
    remove(&web);
}
