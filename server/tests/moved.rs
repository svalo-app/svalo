//! The copy that somebody leaves behind when they go to another server: who can lock it, when it is deleted, and taking it back.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use svalo_server::shared::{db, time::now};

const NEW: &str = "https://my.svalo.app";
const DAY: i64 = 86_400_000;

async fn days(s: &Server, n: i64) {
    s.sql(&format!("UPDATE later SET at = at - {0}, due = due - {0}", n * DAY));
    s.app.tidy().await;
}
/// They showed a passkey a moment ago, or did not.
fn shown(s: &Server, how: Option<&str>) {
    match how {
        Some(how) => s.sql(&format!("UPDATE sessions SET passkey_at = {}, proof = '{how}'", now())),
        None => s.sql("UPDATE sessions SET passkey_at = NULL, proof = NULL"),
    }
}
async fn moved(p: &Person<'_>) -> Value {
    p.get("/api/me").await.ok()["moved"].clone()
}
async fn kinds(p: &Person<'_>) -> Vec<(String, String)> {
    let all = p.get("/api/notices").await.ok();
    let word = |v: &Value| v.as_str().unwrap().to_owned();
    all["notices"].as_array().unwrap().iter().map(|n| (word(&n["kind"]), word(&n["who"]))).collect()
}

#[tokio::test]
async fn after_thirty_days_it_is_gone_and_not_a_day_sooner() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    eva.save("note", "dip", 0, json!({ "text": "mine" })).await;
    assert_eq!(moved(&eva).await, Value::Null);
    let me = eva.post("/api/me/moved", json!({ "to": NEW, "delete": true })).await.ok();
    let m = &me["moved"];
    assert_eq!((&m["to"], &me["mayInvite"], &me["later"]), (&json!(NEW), &json!(false), &json!([])));
    let left = m["due"].as_i64().unwrap() - now();
    assert!((30 * DAY - 60_000..=30 * DAY).contains(&left), "{left}");
    assert_eq!(kinds(&eva).await, [("moved".into(), NEW.into())]);
    let e = eva.post("/api/invites", json!({})).await.fails("moved");
    assert_eq!(e["error"]["until"], m["due"]);

    days(&s, 29).await;
    // Asking again neither puts it off nor brings it nearer, with or without the word "delete"
    let due = moved(&eva).await["due"].clone();
    for more in [json!({ "to": NEW, "delete": true }), json!({ "to": NEW })] {
        assert_eq!(eva.post("/api/me/moved", more).await.ok()["moved"]["due"], due);
    }
    assert_eq!(kinds(&eva).await.len(), 1);
    assert_eq!(eva.sync(Value::Null, json!([])).await["records"][0]["body"]["text"], "mine");
    days(&s, 1).await;
    eva.get("/api/me").await.fails("signed_out");
    assert_eq!(s.count("SELECT count(*) FROM users"), 1);
    assert_eq!(s.count("SELECT count(*) FROM records"), 0);
    // and it does not come back with an older copy of the database
    assert_eq!(s.count("SELECT count(*) FROM meta WHERE key = 'gone' AND length(value) > 30"), 1);
    petr.get("/api/me").await.ok();
}
#[tokio::test]
async fn any_device_takes_it_back_without_a_confirmation() {
    let s = server();
    let eva = s.person("Eva");
    let code = eva.post("/api/pair", json!({})).await.ok()["code"].clone();
    let other = s.send("", "POST", "/api/pair/finish", json!({ "code": code, "device": "Other", "token": true })).await.ok();
    let other = other["token"].as_str().unwrap().to_owned();
    eva.post("/api/me/moved", json!({ "to": NEW, "delete": true })).await.ok();
    shown(&s, None);
    let id = moved(&eva).await["id"].as_str().unwrap().to_owned();
    s.person("Petr").post(&format!("/api/later/{id}/stop"), json!({})).await.fails("not_found");
    let me = s.send(&other, "POST", &format!("/api/later/{id}/stop"), json!({})).await.ok();
    assert_eq!(me["moved"], Value::Null);
    // Somebody else may have typed that address
    assert!(kinds(&eva).await.iter().all(|k| k.0 != "moved"));
    eva.save("note", "dip", 0, json!({ "text": "still here" })).await;
    days(&s, 40).await;
    eva.get("/api/me").await.ok();
}
/// Whoever holds one unlocked phone must not send away the other one that could still stop the end.
#[tokio::test]
async fn the_last_other_device_stays_while_the_end_is_near() {
    let s = server();
    let eva = s.person("Eva");
    let code = eva.post("/api/pair", json!({})).await.ok()["code"].clone();
    s.send("", "POST", "/api/pair/finish", json!({ "code": code, "device": "Other", "token": true })).await.ok();
    eva.post("/api/me/moved", json!({ "to": NEW, "delete": true })).await.ok();
    shown(&s, None);
    let me = eva.get("/api/me").await.ok();
    let other = me["devices"].as_array().unwrap().iter().find(|d| d["current"] == false).unwrap()["id"].as_str().unwrap().to_owned();
    let path = format!("/api/devices/{other}");
    assert_eq!(eva.send("DELETE", &path, Value::Null).await.fails("confirm")["error"]["with"], "own");
    s.sql("UPDATE later SET what = 'locked'"); // nothing is lost there
    eva.send("DELETE", &path, Value::Null).await.ok();
}
#[tokio::test]
async fn without_a_confirmation_it_is_locked_and_never_deleted() {
    let s = server();
    let eva = s.person("Eva");
    shown(&s, None);
    eva.post("/api/me/moved", json!({ "to": NEW, "delete": true })).await.fails("confirm");
    assert_eq!(moved(&eva).await, Value::Null, "refused is not half done");
    // The Android app has no passkey. A lock can be taken back, so its sign-in is enough
    assert_eq!(eva.post("/api/me/moved", json!({ "to": NEW })).await.ok()["moved"]["due"], Value::Null);
    for _ in 0..4 {
        days(&s, 31).await;
        assert_eq!(kinds(&eva).await, [("moved".into(), NEW.into())], "said again, and only once in the list");
        eva.post("/api/invites", json!({})).await.fails("moved");
    }
    // A code by mail or Google lies on the same unlocked phone
    for lent in ["mail", "google"] {
        shown(&s, Some(lent));
        let e = eva.post("/api/me/moved", json!({ "to": NEW, "delete": true })).await.fails("confirm");
        assert_eq!(e["error"]["with"], "own");
    }
    for own in ["passkey", "spare", "password"] {
        s.sql("UPDATE later SET what = 'locked', due = 9000000000000");
        shown(&s, Some(own));
        let due = eva.post("/api/me/moved", json!({ "to": NEW, "delete": true })).await.ok()["moved"]["due"].as_i64().unwrap();
        assert!((29 * DAY..=30 * DAY).contains(&(due - now())), "{own}: thirty days from the yes, not from the lock");
    }
    days(&s, 30).await;
    eva.get("/api/me").await.fails("signed_out");
}
#[tokio::test]
async fn who_may_not_and_where_to() {
    let s = server();
    let (eva, olga) = (s.person("Eva"), s.person("Olga"));
    s.sql(&format!("UPDATE users SET owner = 1 WHERE id = '{}'", olga.id));
    olga.post("/api/me/moved", json!({ "to": NEW })).await.fails("forbidden");
    for bad in ["http://my.svalo.app", "https://my.svalo.app/x", "https://gym.example.com", "https://a@my.svalo.app", ""] {
        eva.post("/api/me/moved", json!({ "to": bad })).await.fails("invalid");
    }
    s.send("", "POST", "/api/me/moved", json!({ "to": NEW })).await.fails("signed_out");
    // somebody who has just come back without the passkey could be a finder
    s.sql(&format!(
        "INSERT INTO returns (id, user, how, device, at, until, state, seq) VALUES ('r1', '{}', 'spare', 'x', {}, {}, 'new', 0); UPDATE sessions SET back = 'r1' WHERE user = '{0}'",
        eva.id,
        now(),
        now() + DAY
    ));
    eva.post("/api/me/moved", json!({ "to": NEW })).await.fails("new_sign_in");
    s.sql("UPDATE sessions SET back = NULL");
    eva.post("/api/me/moved", json!({ "to": NEW })).await.ok();
    // Another address is shown at once, and the end stays
    let m = eva.post("/api/me/moved", json!({ "to": "https://Home.example.com:8443/" })).await.ok()["moved"].clone();
    assert_eq!((&m["to"], &m["due"]), (&json!("https://home.example.com:8443"), &Value::Null));
    assert_eq!(s.count("SELECT count(*) FROM later"), 1);
}
/// Deleting at once, and an end that was set before, go on as they are.
#[tokio::test]
async fn it_can_be_deleted_sooner() {
    let s = server();
    let eva = s.person("Eva");
    eva.post("/api/me/moved", json!({ "to": NEW, "delete": true })).await.ok();
    shown(&s, Some("mail"));
    assert_eq!(eva.send("DELETE", "/api/me", Value::Null).await.ok()["waits"], true);
    let me = eva.get("/api/me").await.ok();
    assert_eq!((me["later"].as_array().unwrap().len(), &me["moved"]["to"]), (1, &json!(NEW)));
    days(&s, 7).await;
    eva.get("/api/me").await.fails("signed_out");
    let petr = s.person("Petr");
    petr.post("/api/me/moved", json!({ "to": NEW })).await.ok();
    petr.send("DELETE", "/api/me", Value::Null).await.ok();
    assert_eq!(s.count("SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM later)"), 0);
}
/// The person may have taken the move back after the copy of the database was made. Then nobody would expect that all is deleted.
#[tokio::test]
async fn an_older_copy_of_the_database_deletes_nothing_by_itself() {
    let s = server();
    let eva = s.person("Eva");
    eva.post("/api/me/moved", json!({ "to": NEW, "delete": true })).await.ok();
    s.app.db.now(|t| db::put_back(t)).unwrap();
    days(&s, 40).await;
    assert_eq!(s.count("SELECT count(*) FROM users"), 1);
    assert_eq!(s.count("SELECT count(*) FROM later WHERE what = 'locked'"), 1);
}
/// Whoever runs the server ends all sign-ins of a stolen phone. The copy must neither open again nor be deleted while nobody can stop it.
#[tokio::test]
async fn signed_out_by_the_operator_it_stays_locked_and_is_not_deleted() {
    let s = server();
    let eva = s.person("Eva");
    eva.post("/api/me/moved", json!({ "to": NEW, "delete": true })).await.ok();
    s.sql(&format!(
        "INSERT INTO later (id, user, what, arg, device, at, due) VALUES ('l', '{}', 'leave', '', 'x', 1, 9000000000000)",
        eva.id
    ));
    s.app.db.now(|t| svalo_server::account::operator::sign_out(t, &eva.id, false)).unwrap();
    let left = "SELECT count(*) FROM later WHERE what = 'locked'";
    assert_eq!((s.count("SELECT count(*) FROM later"), s.count(left)), (1, 1), "every other step is forgotten");
    days(&s, 40).await;
    assert_eq!((s.count("SELECT count(*) FROM users"), s.count(left)), (1, 1));
}
#[tokio::test]
async fn a_room_ends_within_a_minute() {
    let s = server();
    let eva = s.person("Eva");
    let (pass, room) = ("p".repeat(43), "a".repeat(16));
    eva.send("PUT", &format!("/api/rooms/{room}"), json!({ "pass": pass })).await.ok();
    eva.post("/api/me/moved", json!({ "to": NEW })).await.ok();
    s.app.minute().await;
    assert_eq!(s.send(&pass, "GET", &format!("/api/rooms/{room}/phones"), Value::Null).await.status, 404);
}
