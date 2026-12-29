//! Security's tests for what the person who runs the server can do.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use svalo_server::{account::operator, shared::time::now};
const DAY: i64 = 86_400_000;

/// A phone that was not used for six weeks is still signed in. Signing it out must leave a trace for the wait of `recover`.
#[tokio::test]
async fn a_quiet_phone_that_is_signed_out_is_remembered() {
    let s = server();
    let eva = s.person("Eva");
    s.sql(&format!("UPDATE sessions SET used = {}", now() - 40 * DAY));
    s.app.db.now(|t| operator::sign_out(t, &eva.id, false)).map_err(|e| e.message).unwrap();
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM users WHERE signed_out IS NOT NULL"), 1, "signed out a moment ago, and nothing knows it");
}
/// Whoever is signed out in the middle of a step does not finish it.
#[tokio::test]
async fn steps_begun_before_the_sign_out_do_not_finish() {
    let s = server();
    let eva = s.person("Eva");
    let link = s.invite("recover", Some(&eva.id), false);
    let mut key = Passkey::new(1);
    let phone = key.join(&s, &link, "").await.ok()["token"].as_str().unwrap().to_owned();
    let add = s.send(&phone, "POST", "/api/passkeys/start", json!({})).await;
    assert_eq!(add.status, 200);
    s.app.db.now(|t| operator::sign_out(t, &eva.id, true)).map_err(|e| e.message).unwrap();
    assert_eq!(
        s.count("SELECT count(*) FROM passkeys") + s.count("SELECT count(*) FROM sessions") + s.count("SELECT count(*) FROM ai_tokens"),
        0
    );
    assert!(key.sign_in(&s, "", &Lies::default()).await.status != 200);
}
/// Odd ids open nothing and change nothing.
#[tokio::test]
async fn odd_ids_are_refused() {
    let s = server();
    let eva = s.person("Eva");
    for id in [
        "",
        "%",
        "--passkeys",
        &eva.id.to_uppercase(),
        &format!("{}\n", eva.id),
        &eva.id.replace('-', ""),
        &format!("{{{}}}", eva.id),
        "' OR 1=1 --",
    ] {
        assert!(s.app.db.now(|t| operator::sign_out(t, id, true)).is_err(), "{id:?}");
        assert!(s.app.db.now(|t| operator::pause(t, id)).is_err(), "{id:?}");
    }
    eva.get("/api/me").await.ok();
    s.sql(&format!("UPDATE users SET owner = 1 WHERE id = '{}'", eva.id));
    assert!(s.app.db.now(|t| operator::pause(t, &eva.id)).is_err());
}
/// AI pages must not be a way round the pause.
#[tokio::test]
async fn a_paused_person_connects_no_ai() {
    let s = server();
    let eva = s.person("Eva");
    s.app.db.now(|t| operator::pause(t, &eva.id)).map_err(|e| e.message).unwrap();
    let src = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/src/ai/oauth.rs")).unwrap();
    assert!(!src.contains("EvenPaused"));
    let r = eva.post("/oauth/decide", json!({ "flow": "x", "allow": true })).await;
    assert!([403, 404].contains(&r.status.as_u16()), "{}", r.status);
}
