//! Ways back in without the passkey: the spare key, the link of whoever runs the server, and what somebody who came in like that
//! can and cannot do for seven days. A finder of the paper is the attacker here, a person without their phone the one to help.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use svalo_server::shared::time::{DAY, now};

/// What a phone makes out of a spare key: 32 bytes.
fn value(seed: u8) -> String {
    use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
    URL_SAFE_NO_PAD.encode([seed; 32])
}
async fn key_in(s: &Server, token: &str, seed: u8, device: &str) -> Reply {
    s.send(token, "POST", "/api/signin/key", json!({ "value": value(seed), "device": device, "token": true })).await
}
fn token(r: &Value) -> String {
    r["token"].as_str().unwrap().to_owned()
}
/// Confirmed, without a passkey's detour.
fn confirm(s: &Server) {
    s.sql(&format!("UPDATE sessions SET passkey_at = {}", now()));
}
async fn make(p: &Person<'_>, seed: u8) -> Reply {
    p.post("/api/spare-key", json!({ "value": value(seed) })).await
}
/// Eva with a passkey, a spare key and a phone, and somebody who found the paper.
async fn found(s: &Server) -> (Person<'_>, Passkey, Person<'_>) {
    let eva = s.person("Eva");
    let mut key = Passkey::new(1);
    key.join(s, &s.invite("recover", Some(&eva.id), false), "").await.ok();
    s.sql("DELETE FROM returns; DELETE FROM sessions WHERE device = 'Phone'");
    confirm(s);
    make(&eva, 7).await.ok();
    let finder = token(&key_in(s, "", 7, "Finder").await.ok());
    let finder = Person { server: s, id: eva.id.clone(), token: finder };
    (eva, key, finder)
}
async fn the_return(p: &Person<'_>) -> Value {
    p.get("/api/me").await.ok()["returns"][0].clone()
}
async fn refuse(p: &Person<'_>) -> Value {
    let id = the_return(p).await["id"].as_str().unwrap().to_owned();
    p.post(&format!("/api/returns/{id}/refuse"), json!({})).await.ok();
    json!(id)
}
async fn add_passkey(s: &Server, token: &str, key: &mut Passkey) -> Reply {
    let start = s.send(token, "POST", "/api/passkeys/start", json!({})).await;
    if !start.status.is_success() {
        return start;
    }
    let start = start.json();
    let credential = key.create(&start["options"], &Lies::default());
    s.send(token, "POST", "/api/passkeys/finish", json!({ "flow": start["flow"], "credential": credential, "name": "Own" })).await
}
async fn body(p: &Person<'_>, kind: &str, id: &str) -> Value {
    let all = p.sync(Value::Null, json!([])).await;
    all["records"].as_array().unwrap().iter().find(|r| r["kind"] == kind && r["id"] == id).map_or(Value::Null, |r| r["body"].clone())
}
/// Changes a record, whatever it holds now.
async fn change(p: &Person<'_>, kind: &str, id: &str, body: Value) -> Value {
    let base = p.server.count(&format!("SELECT coalesce(max(rev), 0) FROM records WHERE kind = '{kind}' AND id = '{id}'"));
    p.sync(Value::Null, json!([{ "kind": kind, "id": id, "base": base, "body": body }])).await["results"][0].clone()
}

// ---- the key

#[tokio::test]
async fn a_spare_key_needs_a_confirmation_and_the_server_keeps_only_its_hash() {
    let s = server();
    let eva = s.person("Eva");
    s.sql("UPDATE sessions SET passkey_at = 0");
    make(&eva, 7).await.fails("confirm");
    confirm(&s);
    for bad in ["", "AAAA", "?", &format!("{}=", value(7)), &format!("{}A", value(7))] {
        eva.post("/api/spare-key", json!({ "value": bad })).await.fails("invalid");
    }
    let me = make(&eva, 7).await.ok();
    assert_eq!((&me["spareKey"]["doubtful"], &me["spareKey"]["back"]), (&json!(false), &Value::Null));
    for column in ["hex(hash)", "hash"] {
        let kept: Vec<u8> =
            s.app.db.now(|t| Ok(t.query_row(&format!("SELECT CAST({column} AS BLOB) FROM spare_keys"), [], |r| r.get(0))?)).unwrap();
        assert!(!kept.windows(8).any(|w| w == [7; 8] || w == &value(7).as_bytes()[..8]));
    }
    // it goes nowhere: not to the export, and nobody else can take the same one
    let export = eva.get("/api/export").await;
    assert!(!export.text.contains(&value(7)) && export.json()["spareKeys"][0]["created"].is_i64());
    let petr = s.person("Petr");
    confirm(&s);
    make(&petr, 7).await.fails("invalid");
    // a new one ends the old one
    make(&eva, 8).await.ok();
    key_in(&s, "", 7, "x").await.fails("forbidden");
    assert_eq!(s.count("SELECT count(*) FROM spare_keys"), 1);
}
#[tokio::test]
async fn it_opens_the_account_once_if_there_is_a_passkey_and_every_device_is_told() {
    let s = server();
    let (eva, _, finder) = found(&s).await;
    let me = finder.get("/api/me").await.ok();
    assert_eq!((&me["id"], &me["spareKey"], &me["mayInvite"]), (&json!(eva.id), &Value::Null, &json!(false)));
    key_in(&s, "", 7, "again").await.fails("forbidden");
    let (r, mine) = (the_return(&eva).await, the_return(&finder).await);
    assert_eq!((&r["how"], &r["device"], &r["mine"], &mine["mine"]), (&json!("spare"), &json!("Finder"), &json!(false), &json!(true)));
    assert_eq!(r["until"].as_i64().unwrap() - r["at"].as_i64().unwrap(), 7 * DAY);
    let notices = eva.get("/api/notices").await.text;
    assert!(notices.contains("device_joined") && notices.contains("Finder") && notices.contains("spare_made"), "{notices}");
}
#[tokio::test]
async fn somebody_without_a_passkey_joins_and_signs_in_and_confirms_with_the_key() {
    let s = server();
    let invite = s.invite("join", None, false);
    let join = json!({ "invite": invite, "name": "Olga", "value": value(3), "device": "Old phone", "token": true });
    let r = s.send("", "POST", "/api/join/key", join.clone()).await.ok();
    s.send("", "POST", "/api/join/key", join).await.fails("forbidden");
    let olga = Person { server: &s, id: r["me"]["id"].as_str().unwrap().into(), token: token(&r) };
    assert_eq!((&r["me"]["name"], &r["me"]["passkeys"], &r["me"]["returns"]), (&json!("Olga"), &json!([]), &json!([])));
    olga.send("DELETE", "/api/spare-key", Value::Null).await.fails("invalid");
    // confirming keeps the sign-in and the key
    s.sql("UPDATE sessions SET passkey_at = 0");
    olga.post("/api/pair", json!({})).await.fails("confirm");
    let again = key_in(&s, &olga.token, 3, "Old phone").await.ok();
    assert_eq!((&again["token"], again["me"]["devices"].as_array().unwrap().len()), (&Value::Null, 1));
    olga.post("/api/pair", json!({})).await.ok();
    // a second device is new, because the first could object, and the key stays: it is the only way in
    let second = key_in(&s, "", 3, "New phone").await.ok();
    assert_eq!(second["me"]["returns"][0]["mine"], true);
    key_in(&s, "", 3, "Third").await.ok();
    // the same key again says nothing new
    let second = Person { server: &s, id: olga.id.clone(), token: token(&second) };
    key_in(&s, &second.token, 3, "New phone").await.ok();
    second.send("DELETE", "/api/me", Value::Null).await.fails("new_sign_in");
}
/// The key is used up by then, so without this the person would have neither key nor sign-in.
/// As with a password: the paper on the person's own phone is no surprise, and on any other it is.
#[tokio::test]
async fn on_a_known_device_the_key_makes_nobody_new() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let mut passkey = Passkey::new(1);
    passkey.join(&s, &s.invite("recover", Some(&eva.id), false), "").await.ok();
    s.sql("DELETE FROM returns; DELETE FROM sessions WHERE device = 'Phone'");
    let mark = async |p: &Person<'_>| p.post("/api/known", json!({})).await.ok()["known"].as_str().unwrap().to_owned();
    let enter = async |known: &str| {
        confirm(&s);
        make(&eva, 7).await.ok();
        let body = json!({ "value": value(7), "device": "Laptop", "known": known, "token": true });
        s.send("", "POST", "/api/signin/key", body).await.ok()
    };
    let known = mark(&eva).await;
    let r = enter(&known).await;
    assert_eq!(r["me"]["returns"], json!([]));
    assert_eq!(s.count("SELECT count(*) FROM spare_keys"), 0, "where there is a passkey the key is used up all the same");
    key_in(&s, "", 7, "Laptop").await.fails("forbidden");
    let laptop = Person { server: &s, id: eva.id.clone(), token: token(&r) };
    // the mark went along to this sign-in. Sent away by another device, it is worth nothing any more
    let id = s.app.db.now(|t| Ok(t.query_row("SELECT session FROM known", [], |r| r.get::<_, String>(0))?)).unwrap();
    eva.send("DELETE", &format!("/api/devices/{id}"), Value::Null).await.ok();
    laptop.get("/api/me").await.fails("signed_out");
    let r = enter(&known).await;
    assert_eq!((&r["me"]["returns"][0]["mine"], &r["me"]["returns"][0]["how"]), (&json!(true), &json!("spare")));
    // a mark that a new sign-in made hands that on, and is not a second one
    let stranger = Person { server: &s, id: eva.id.clone(), token: token(&r) };
    let its = mark(&stranger).await;
    let r = enter(&its).await;
    assert_eq!((r["me"]["returns"].as_array().unwrap().len(), &r["me"]["returns"][0]["mine"]), (1, &json!(true)));
    // somebody else's mark, one that never was, and none at all
    s.sql("DELETE FROM returns");
    for (n, not) in [mark(&petr).await.as_str(), "svalo_d_nothing", ""].into_iter().enumerate() {
        let r = enter(not).await;
        let all = r["me"]["returns"].as_array().unwrap();
        assert!(all.len() == n + 1 && all.iter().any(|x| x["mine"] == true), "{not}: {all:?}");
    }
}
#[tokio::test]
async fn a_lost_answer_can_be_asked_for_again() {
    let s = server();
    let eva = s.person("Eva");
    let mut key = Passkey::new(1);
    key.join(&s, &s.invite("recover", Some(&eva.id), false), "").await.ok();
    s.sql("DELETE FROM returns; DELETE FROM sessions WHERE device = 'Phone'");
    make(&eva, 7).await.ok();
    let ask = |path: &'static str, body: Value, again: &'static str| {
        let s = &s;
        async move {
            s.raw("POST", path, &[("content-type", "application/json"), ("x-svalo", "1"), ("idempotency-key", again)], body.to_string())
                .await
        }
    };
    const MINE: &str = "0123456789abcdef0123456789abcdef";
    const OTHER: &str = "x123456789abcdef0123456789abcdef";
    let body = json!({ "value": value(7), "device": "New", "token": true });
    ask("/api/signin/key", body.clone(), "short").await.fails("invalid");
    let first = token(&ask("/api/signin/key", body.clone(), MINE).await.ok());
    let devices = s.count("SELECT count(*) FROM sessions");
    let second = ask("/api/signin/key", body.clone(), MINE).await.ok();
    assert_eq!((s.count("SELECT count(*) FROM sessions"), &second["me"]["returns"][0]["mine"]), (devices, &json!(true)));
    s.send(&first, "GET", "/api/me", Value::Null).await.fails("signed_out");
    // nobody else gets in with it
    ask("/api/signin/key", body.clone(), OTHER).await.fails("forbidden");
    ask("/api/signin/key", json!({ "value": value(8), "device": "New" }), MINE).await.fails("forbidden");
    // and not after "This wasn't me"
    refuse(&eva).await;
    ask("/api/signin/key", body, MINE).await.fails("forbidden");

    let join = json!({ "invite": s.invite("join", None, false), "name": "Olga", "value": value(3), "device": "Old phone", "token": true });
    let id = ask("/api/join/key", join.clone(), MINE).await.ok()["me"]["id"].clone();
    let again = ask("/api/join/key", join.clone(), MINE).await.ok();
    assert_eq!(again["me"]["id"], id);
    ask("/api/join/key", join, OTHER).await.fails("forbidden");
    // making the same key twice is no fault either
    let olga = Person { server: &s, id: id.as_str().unwrap().into(), token: token(&again) };
    make(&olga, 4).await.ok();
    make(&olga, 4).await.ok();
}
#[tokio::test]
async fn wrong_keys_are_counted_and_stopped() {
    let s = server();
    let mut seen = vec![];
    for _ in 0..31 {
        seen.push(key_in(&s, "", 9, "x").await.status.as_u16());
    }
    assert_eq!((seen[0], seen[30]), (403, 429));
}
#[tokio::test]
async fn nobody_to_object_means_no_limits() {
    let s = server();
    let eva = s.person("Eva");
    confirm(&s);
    make(&eva, 7).await.ok();
    s.sql(&format!("DELETE FROM sessions; UPDATE users SET last_day = {0}, signed_out = {0}", now() - 31 * DAY));
    let r = key_in(&s, "", 7, "New phone").await.ok();
    assert_eq!(r["me"]["returns"], json!([]));
    s.send(&token(&r), "DELETE", "/api/me", Value::Null).await.ok();
    // signing out a moment before changes nothing: a thief could have done that
    let petr = s.person("Petr");
    confirm(&s);
    make(&petr, 8).await.ok();
    petr.post("/api/signout", json!({})).await.ok();
    assert_eq!(key_in(&s, "", 8, "x").await.ok()["me"]["returns"][0]["mine"], true);
}

// ---- seven days

#[tokio::test]
async fn a_new_sign_in_locks_nobody_out_and_lets_nobody_in() {
    let s = server();
    let (eva, key, finder) = found(&s).await;
    let petr = s.person("Petr");
    let _client = petr.coached_by(&eva, true);
    s.sql(&format!("UPDATE users SET owner = 1 WHERE id = '{}'", eva.id));
    confirm(&s);
    let client = petr.coached_by(&eva, true).await;
    let code = petr.post("/api/coach/invites", json!({ "history": true })).await.ok()["code"].clone();
    let me = eva.get("/api/me").await.ok();
    let old_phone = me["devices"].as_array().unwrap().iter().find(|d| d["back"].is_null()).unwrap()["id"].as_str().unwrap().to_owned();
    let old_key = me["passkeys"][0]["id"].as_str().unwrap().to_owned();
    let shut: Vec<(&str, String, Value)> = vec![
        ("DELETE", format!("/api/passkeys/{old_key}"), Value::Null),
        ("DELETE", format!("/api/devices/{old_phone}"), Value::Null),
        ("DELETE", "/api/spare-key".into(), Value::Null),
        ("DELETE", "/api/me".into(), Value::Null),
        ("POST", "/api/invites".into(), json!({})),
        ("POST", "/api/ai/keys".into(), json!({ "name": "x", "history": true })),
        ("POST", "/api/coach/invites".into(), json!({ "history": true })),
        // other people's things
        ("POST", "/api/coach/accept".into(), json!({ "code": code })),
        ("GET", format!("/api/coach/clients/{client}/workouts"), Value::Null),
        ("GET", format!("/api/coach/clients/{client}/templates"), Value::Null),
        ("PUT", format!("/api/coach/clients/{client}/templates/t"), json!({ "base": 0, "body": template("t", "x", &["dip"]), "note": "" })),
        ("DELETE", format!("/api/coach/clients/{client}"), Value::Null),
        ("GET", "/api/feedback/all".into(), Value::Null),
    ];
    for (method, path, body) in shut {
        let r = finder.send(method, &path, body).await;
        let e = r.fails("new_sign_in");
        assert_eq!(r.status, 403, "{path}");
        assert!(e["error"]["until"].as_i64().unwrap() > now(), "{path}");
    }
    assert_eq!(finder.get("/api/coach").await.ok()["clients"], json!([]));
    assert_eq!(eva.get("/api/coach").await.ok()["clients"].as_array().unwrap().len(), 1);
    // own training works at once
    eva.save("note", "dip", 0, json!({ "text": "mine" })).await;
    assert_eq!(body(&finder, "note", "dip").await["text"], "mine");
    finder.get("/api/export").await.ok();
    finder.get("/api/friends").await.ok();
    // the older phone may do everything
    let _ = key;
    eva.post("/api/coach/invites", json!({ "history": true })).await.ok();
}
/// Otherwise a finder would add a passkey, sign in with it, and be free.
#[tokio::test]
async fn all_that_grows_out_of_it_is_as_new_and_goes_with_it() {
    let s = server();
    let (eva, _, finder) = found(&s).await;
    let mut own = Passkey::new(9);
    add_passkey(&s, &finder.token, &mut own).await.ok();
    make(&finder, 8).await.ok();
    let by_passkey = token(&own.sign_in(&s, "", &Lies::default()).await.ok());
    let by_key = token(&key_in(&s, "", 8, "b").await.ok());
    let code = finder.post("/api/pair", json!({})).await.ok()["code"].clone();
    let paired = token(&s.send("", "POST", "/api/pair/finish", json!({ "code": code, "device": "c", "token": true })).await.ok());
    let waiting = finder.post("/api/pair", json!({})).await.ok()["code"].clone();
    confirm(&s);
    for t in [&by_passkey, &by_key, &paired] {
        s.send(t, "DELETE", "/api/me", Value::Null).await.fails("new_sign_in");
    }
    // using the finder's own passkey or key on the older phone gives it nothing
    s.sql("UPDATE sessions SET passkey_at = 0 WHERE device = 'test'");
    own.sign_in(&s, &eva.token, &Lies::default()).await.fails("new_sign_in");
    key_in(&s, &eva.token, 8, "x").await.fails("forbidden"); // was used up
    // a new sign-in cannot call another one off
    let id = the_return(&eva).await["id"].as_str().unwrap().to_owned();
    finder.post(&format!("/api/returns/{id}/refuse"), json!({})).await.fails("new_sign_in");
    s.person("Petr").post(&format!("/api/returns/{id}/refuse"), json!({})).await.fails("not_found");

    // one tap, without a passkey
    refuse(&eva).await;
    for t in [&finder.token, &by_passkey, &by_key, &paired] {
        s.send(t, "GET", "/api/me", Value::Null).await.fails("signed_out");
    }
    own.sign_in(&s, "", &Lies::default()).await.fails("forbidden");
    s.send("", "POST", "/api/pair/finish", json!({ "code": waiting, "device": "d", "token": true })).await.fails("forbidden");
    let me = eva.get("/api/me").await.ok();
    assert_eq!((me["passkeys"].as_array().unwrap().len(), me["devices"].as_array().unwrap().len()), (1, 1));
    assert_eq!((&me["returns"], &me["spareKey"]), (&json!([]), &Value::Null));
    eva.post(&format!("/api/returns/{id}/refuse"), json!({})).await.fails("not_found");
}
#[tokio::test]
async fn a_key_that_a_finder_makes_only_stands_beside_the_old_one() {
    let s = server();
    let r = s.send(
        "",
        "POST",
        "/api/join/key",
        json!({ "invite": s.invite("join", None, false), "name": "Olga", "value": value(3), "device": "Old", "token": true }),
    );
    let olga = token(&r.await.ok());
    let finder = token(&key_in(&s, "", 3, "Finder").await.ok());
    s.send(&finder, "POST", "/api/spare-key", json!({ "value": value(4) })).await.ok();
    s.send(&finder, "POST", "/api/spare-key", json!({ "value": value(5) })).await.ok();
    key_in(&s, "", 4, "x").await.fails("forbidden");
    key_in(&s, &olga, 5, "x").await.fails("new_sign_in");
    key_in(&s, &olga, 3, "x").await.ok();
    assert_eq!(s.count("SELECT count(*) FROM spare_keys"), 2);
    // nobody objected for seven days: now it is the only one
    s.sql(&format!("UPDATE returns SET until = {}", now() - 1));
    s.app.tidy().await;
    key_in(&s, "", 3, "x").await.fails("forbidden");
    key_in(&s, &olga, 5, "x").await.ok();
    assert_eq!(s.count("SELECT count(*) FROM spare_keys"), 1);
}
/// The key that was found has to go too, also when it is the only way in and was not used up.
#[tokio::test]
async fn refusing_ends_the_key_that_was_found() {
    let s = server();
    let r = s.send(
        "",
        "POST",
        "/api/join/key",
        json!({ "invite": s.invite("join", None, false), "name": "Olga", "value": value(3), "device": "Old", "token": true }),
    );
    let r = r.await.ok();
    let olga = Person { server: &s, id: r["me"]["id"].as_str().unwrap().into(), token: token(&r) };
    key_in(&s, "", 3, "Finder").await.ok();
    make(&olga, 6).await.ok(); // the app does this first, or she would have no way in
    refuse(&olga).await;
    key_in(&s, "", 3, "x").await.fails("forbidden");
    key_in(&s, "", 6, "Olga again").await.ok();
}
#[tokio::test]
async fn after_seven_days_it_is_a_sign_in_like_any_other() {
    let s = server();
    let (eva, _, finder) = found(&s).await;
    confirm(&s);
    s.sql(&format!("UPDATE returns SET until = {}", now() - 1));
    // also before the hourly tidying
    finder.post("/api/coach/invites", json!({ "history": true })).await.ok();
    assert_eq!(eva.get("/api/me").await.ok()["returns"], json!([]));
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM sessions WHERE back IS NOT NULL"), 0);
    assert_eq!(s.count("SELECT count(*) FROM returns"), 1, "kept, because old versions hang on it");
    s.sql(&format!("UPDATE returns SET until = {}", now() - 31 * DAY));
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM returns"), 0);
}
#[tokio::test]
async fn a_second_older_way_in_ends_the_limits_at_once() {
    let s = server();
    let (eva, mut key, finder) = found(&s).await;
    // the older passkey
    key.sign_in(&s, &finder.token, &Lies::default()).await.ok();
    assert_eq!(finder.get("/api/me").await.ok()["returns"], json!([]));
    let old = s.app.db.now(|t| Ok(t.query_row("SELECT id FROM sessions WHERE device = 'test'", [], |r| r.get::<_, String>(0))?)).unwrap();
    finder.send("DELETE", &format!("/api/devices/{old}"), Value::Null).await.ok();
    eva.get("/api/me").await.fails("signed_out");

    // the spare key, after the link of whoever runs the server
    let petr = s.person("Petr");
    confirm(&s);
    make(&petr, 5).await.ok();
    let mut new = Passkey::new(4);
    let back = token(&new.join(&s, &s.invite("recover", Some(&petr.id), false), "").await.ok());
    s.send(&back, "DELETE", "/api/me", Value::Null).await.fails("new_sign_in");
    // what it made itself says nothing
    new.sign_in(&s, &back, &Lies::default()).await.ok();
    s.send(&back, "POST", "/api/spare-key", json!({ "value": value(6) })).await.ok();
    key_in(&s, &back, 6, "x").await.ok();
    s.send(&back, "DELETE", "/api/me", Value::Null).await.fails("new_sign_in");
    key_in(&s, &back, 5, "x").await.ok();
    s.send(&back, "DELETE", "/api/me", Value::Null).await.ok();
}

// ---- nothing is lost

#[tokio::test]
async fn fifty_one_changes_do_not_remove_the_real_workout() {
    let s = server();
    let (eva, _, finder) = found(&s).await;
    s.sql(&format!("DELETE FROM sessions WHERE device = 'Finder'; DELETE FROM returns; UPDATE users SET last_day = {}", now()));
    drop(finder);
    confirm(&s);
    eva.save("workout", "w1", 0, workout("w1", 1_798_072_187_000, "dip")).await;
    eva.save("workout", "w2", 0, workout("w2", 1_798_072_187_000, "pull-up")).await;
    make(&eva, 7).await.ok();
    let finder = Person { server: &s, id: eva.id.clone(), token: token(&key_in(&s, "", 7, "Finder").await.ok()) };
    for n in 0..60 {
        let mut w = workout("w1", 1_798_072_187_000, "dip");
        w["name"] = json!(format!("no {n}"));
        assert_eq!(change(&finder, "workout", "w1", w).await["ok"], true);
    }
    change(&finder, "workout", "w2", Value::Null).await;
    change(&finder, "note", "dip", json!({ "text": "stranger" })).await;
    assert_eq!(the_return(&eva).await["records"], 3);
    // the person trains on, and that must not be lost either
    eva.save("workout", "w3", 0, workout("w3", 1_798_100_000_000, "dip")).await;
    change(&finder, "workout", "w3", Value::Null).await;
    assert!(s.count("SELECT count(*) FROM versions WHERE id = 'w1'") <= 52);

    let id = the_return(&eva).await["id"].as_str().unwrap().to_owned();
    eva.post(&format!("/api/returns/{id}/records"), json!({})).await.fails("not_found"); // not before it was refused
    refuse(&eva).await;
    let r = the_return(&eva).await;
    assert_eq!((&r["refused"], &r["records"]), (&json!(true), &json!(4)));
    // the older phone changing it often does not push it out either
    for n in 0..55 {
        change(&eva, "workout", "w1", json!({ "id": "w1", "n": n })).await;
    }
    s.app.tidy().await;
    let me = eva.post(&format!("/api/returns/{id}/records"), json!({})).await.ok();
    assert_eq!(me["returns"], json!([]));
    assert_eq!(body(&eva, "workout", "w1").await, workout("w1", 1_798_072_187_000, "dip"));
    assert_eq!(body(&eva, "workout", "w2").await, workout("w2", 1_798_072_187_000, "pull-up"));
    assert_eq!(body(&eva, "workout", "w3").await, workout("w3", 1_798_100_000_000, "dip"));
    assert_eq!(body(&eva, "note", "dip").await, Value::Null);
    eva.post(&format!("/api/returns/{id}/records"), json!({})).await.fails("not_found");
}
#[tokio::test]
async fn a_full_account_refuses_the_finder_and_drops_nothing_older() {
    let s = server();
    let (eva, _, finder) = found(&s).await;
    s.sql("DELETE FROM returns; DELETE FROM sessions WHERE device = 'Finder'");
    drop(finder);
    eva.save("workout", "w1", 0, workout("w1", 1_798_072_187_000, "dip")).await;
    eva.save("note", "dip", 0, json!({ "text": "first" })).await;
    change(&eva, "note", "dip", json!({ "text": "second" })).await;
    confirm(&s);
    make(&eva, 7).await.ok();
    let finder = Person { server: &s, id: eva.id.clone(), token: token(&key_in(&s, "", 7, "Finder").await.ok()) };
    let big = |n: usize| json!({ "text": format!("{n}{}", "x".repeat(200_000)) });
    let mut full = false;
    for n in 0..130 {
        for (id, body) in [(format!("n{n}"), big(n)), ("w1".into(), json!({ "id": "w1", "n": n }))] {
            let kind = if id == "w1" { "workout" } else { "note" };
            let base = s.count(&format!("SELECT coalesce(max(rev), 0) FROM records WHERE kind = '{kind}' AND id = '{id}'"));
            let changes = json!([{ "kind": kind, "id": id, "base": base, "body": body }]);
            let r = finder.post("/api/sync", json!({ "v": 1, "cursor": null, "changes": changes })).await;
            full |= r.text.contains("storage on this server is full");
        }
    }
    assert!(full, "it filled up");
    assert_eq!(s.count("SELECT count(*) FROM versions WHERE kind = 'note' AND id = 'dip'"), 1, "an older version stays");
    let id = refuse(&eva).await;
    eva.post(&format!("/api/returns/{}/records", id.as_str().unwrap()), json!({})).await.ok();
    assert_eq!(body(&eva, "workout", "w1").await, workout("w1", 1_798_072_187_000, "dip"));
    // and there is room again
    assert_eq!(change(&eva, "workout", "w9", workout("w9", 1_798_100_000_000, "dip")).await["ok"], true);
}
#[tokio::test]
async fn versions_of_that_moment_outlive_the_thirty_days() {
    let s = server();
    let (eva, _, finder) = found(&s).await;
    eva.save("note", "a", 0, json!({ "text": "real" })).await;
    eva.save("note", "b", 0, json!({ "text": "b1" })).await;
    change(&eva, "note", "b", json!({ "text": "b2" })).await;
    change(&finder, "note", "a", Value::Null).await;
    s.sql(&format!(
        "UPDATE versions SET replaced = {0}; UPDATE returns SET state = 'settled', until = {1}",
        now() - 36 * DAY,
        now() - 29 * DAY
    ));
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM versions WHERE id = 'a'"), 1);
    assert_eq!(s.count("SELECT count(*) FROM versions WHERE id = 'b'"), 0);
    s.sql(&format!("UPDATE returns SET until = {}", now() - 31 * DAY));
    s.app.tidy().await;
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM versions"), 0);
}
/// Taking out what hurt erases it from the old versions, so a stranger could erase with it.
#[tokio::test]
async fn erasing_for_good_waits_until_nobody_can_object() {
    let s = server();
    let (eva, _, finder) = found(&s).await;
    let mut w = workout("w1", 1_798_072_187_000, "dip");
    w["hurt"] = json!(["knee"]);
    eva.save("workout", "w1", 0, w.clone()).await;
    change(&finder, "workout", "w1", workout("w1", 1_798_072_187_000, "dip")).await;
    let kept = || s.count("SELECT count(*) FROM versions WHERE json_extract(body, '$.hurt[0]') = 'knee'");
    assert_eq!(kept(), 1);
    s.sql(&format!("UPDATE returns SET until = {}", now() - 1));
    s.app.tidy().await;
    assert_eq!(kept(), 0);
    // on an older phone it goes at once, as always
    let mut w2 = w.clone();
    w2["id"] = json!("w2");
    eva.save("workout", "w2", 0, w2).await;
    change(&eva, "workout", "w2", workout("w2", 1_798_072_187_000, "dip")).await;
    assert_eq!(kept(), 0);
}

// ---- the link of whoever runs the server

#[tokio::test]
async fn the_link_waits_three_days_and_says_nothing_before() {
    let s = server();
    let eva = s.person("Eva Nováková");
    let make = |at_once: bool| s.app.db.now(|t| account::operator::recover(t, &s.app.config, &eva.id, at_once)).unwrap();
    let r = make(false);
    let code = r["link"].as_str().unwrap().split_once("#join=").unwrap().1.to_owned();
    let (starts, ends) = (r["starts"].as_i64().unwrap(), r["expires"].as_i64().unwrap());
    assert!((starts - now() - 3 * DAY).abs() < 5000 && ends - starts == DAY);
    for (path, body) in [
        ("/api/join/start", json!({ "invite": code, "name": "" })),
        ("/api/invites/look", json!({ "code": code })),
        ("/api/join/key", json!({ "invite": code, "name": "", "value": value(1), "device": "x" })),
    ] {
        let r = s.send("", "POST", path, body).await;
        assert_eq!(r.fails("not_yet")["error"]["starts"], starts, "{path}");
        assert!(!r.text.contains("Eva") && !r.text.contains(&eva.id), "{path}");
    }
    let me = eva.get("/api/me").await.ok();
    assert_eq!(me["recover"], json!({ "starts": starts, "expires": ends }));
    assert!(eva.get("/api/notices").await.text.contains("link_asked"));
    // ending the devices first does not shorten it
    s.app.db.now(|t| account::operator::sign_out(t, &eva.id, true)).unwrap();
    assert!(make(false)["starts"].as_i64().unwrap() > now() + 2 * DAY);
    assert!(make(true)["starts"].as_i64().unwrap() <= now());
    s.sql(&format!("UPDATE users SET last_day = {0}, signed_out = {0}", now() - 31 * DAY));
    assert!(make(false)["starts"].as_i64().unwrap() <= now(), "nobody is left who could object");
}
#[tokio::test]
async fn any_device_stops_the_link_and_a_new_one_ends_the_one_before() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    eva.post("/api/recover/stop", json!({})).await.fails("not_found");
    let first = s.invite("recover", Some(&eva.id), false);
    let second = s.invite("recover", Some(&eva.id), false);
    let look = |code: String| s.send("", "POST", "/api/join/start", json!({ "invite": code, "name": "" }));
    s.send("", "POST", "/api/join/start", json!({ "invite": first, "name": "" })).await.fails("forbidden");
    look(second.clone()).await.ok();
    petr.post("/api/recover/stop", json!({})).await.fails("not_found");
    assert_eq!(eva.post("/api/recover/stop", json!({})).await.ok()["recover"], Value::Null);
    look(second).await.fails("forbidden");
    let r = s.app.db.now(account::operator::report).unwrap();
    let of = r["people"].as_array().unwrap().iter().find(|p| p["id"] == json!(eva.id)).unwrap();
    assert_eq!(of["recover"]["stopped"], true);
}
#[tokio::test]
async fn who_came_by_the_link_is_new_too_and_can_be_refused() {
    let s = server();
    let eva = s.person("Eva");
    let mut key = Passkey::new(4);
    let back = token(&key.join(&s, &s.invite("recover", Some(&eva.id), false), "").await.ok());
    let r = the_return(&eva).await;
    assert_eq!((&r["how"], &r["device"]), (&json!("link"), &json!("Phone")));
    s.send(&back, "DELETE", "/api/me", Value::Null).await.fails("new_sign_in");
    refuse(&eva).await;
    s.send(&back, "GET", "/api/me", Value::Null).await.fails("signed_out");
    assert_eq!(s.count("SELECT count(*) FROM passkeys"), 0);
}

// ---- moving and putting back

#[tokio::test]
async fn keys_do_not_survive_another_address_and_are_doubtful_after_an_older_copy() {
    let s = server();
    let eva = s.person("Eva");
    confirm(&s);
    make(&eva, 7).await.ok();
    s.app.db.now(|t| svalo_server::shared::db::put_back(t)).unwrap();
    let r = key_in(&s, "", 7, "x").await.ok();
    assert_eq!(r["me"]["spareKey"]["doubtful"], true);
    s.app.db.now(|t| account::passkeys::moved(t, &s.app.config)).unwrap();
    key_in(&s, "", 7, "x").await.fails("forbidden");
    assert_eq!(s.send("", "GET", "/api/health", Value::Null).await.ok()["domain"], "gym.example.com");
}
