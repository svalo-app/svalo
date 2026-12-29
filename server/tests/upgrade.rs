//! Real people's data is on a server, so every version has to take over what an older one left.
//! After a change to the tables, add a file with the database of the version before to tests/old.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use svalo_server::shared::{db::Db, time::now};

/// The old database, with its dates moved to today, because sign-ins and codes run out.
fn upgraded(sql: &str, name: &str) -> (Server, std::path::PathBuf) {
    let folder = std::env::temp_dir().join(format!("svalo-upgrade-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();
    let file = folder.join("svalo.db");
    let c = rusqlite::Connection::open(&file).unwrap();
    c.execute_batch(sql).unwrap();
    c.execute_batch(&format!(
        "UPDATE sessions SET used = {0}; UPDATE invites SET expires = {0} + 100000; UPDATE versions SET replaced = {0}",
        now()
    ))
    .unwrap();
    drop(c);
    (server_with(config(), Db::open(&file).unwrap()), folder)
}

#[tokio::test]
async fn data_and_sign_ins_of_an_older_version_stay() {
    let mut seen = 0;
    for file in std::fs::read_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/old")).unwrap() {
        let file = file.unwrap().path();
        seen += 1;
        let (s, folder) = upgraded(&std::fs::read_to_string(&file).unwrap(), &file.file_stem().unwrap().to_string_lossy());
        s.app.tidy().await; // what the running server does each hour
        // the phones that were signed in still are
        let me = s.send("evas-old-phone", "GET", "/api/me", Value::Null).await.ok();
        assert_eq!((&me["name"], &me["owner"], &me["mayInvite"]), (&json!("Eva"), &json!(true), &json!(true)));
        let petr = s.send("petrs-old-phone", "GET", "/api/me", Value::Null).await.ok();
        assert_eq!((&petr["name"], &petr["owner"], &petr["mayInvite"]), (&json!("Petr"), &json!(false), &json!(false)));
        // nothing is missing or changed
        let all = s.send("evas-old-phone", "POST", "/api/sync", json!({ "v": 1, "cursor": null, "changes": [] })).await.ok();
        let of = |kind: &str, id: &str| {
            all["records"].as_array().unwrap().iter().find(|r| r["kind"] == kind && r["id"] == id).unwrap()["body"].clone()
        };
        let mut w1 = workout("w1", 1_700_000_000_000, "back-squat");
        w1["name"] = json!("Upper, corrected");
        w1["gym"] = json!("example");
        let mut w2 = workout("w2", 1_700_200_000_000, "dip");
        w2["gym"] = json!("example");
        assert_eq!(all["records"].as_array().unwrap().len(), 5);
        assert_eq!((of("workout", "w1"), of("workout", "w2")), (w1, w2));
        assert_eq!(
            (of("note", "dip"), of("settings", "me")),
            (json!({ "text": "Handle 3, žluté" }), json!({ "gymId": "example", "bodyKg": 81.5 }))
        );
        assert_eq!(of("template", "t")["name"], "Legs by Petr");
        assert_eq!(all["gyms"][0]["answers"]["smith"], "here");
        // a phone goes on from where it was, without sending or loading everything again
        let next = s.send("evas-old-phone", "POST", "/api/sync", json!({ "v": 1, "cursor": all["cursor"], "changes": [] })).await.ok();
        assert_eq!((&next["resend"], &next["records"]), (&json!(false), &json!([])));
        // old versions, the coach, the AI and the invite still work
        let old = s.send("evas-old-phone", "GET", "/api/records/workout/w1/versions", Value::Null).await.ok();
        assert_eq!(old["versions"][1]["body"]["name"], "Upper");
        let clients = s.send("petrs-old-phone", "GET", "/api/coach", Value::Null).await.ok()["clients"].clone();
        let path = format!("/api/coach/clients/{}/workouts", clients[0]["id"].as_str().unwrap());
        assert_eq!(s.send("petrs-old-phone", "GET", &path, Value::Null).await.ok()["workouts"].as_array().unwrap().len(), 2);
        assert_eq!(s.tool("evas-old-ai", "get_overview", json!({})).await.unwrap()["may_see_history"], true);
        // what they opened before is not more open now
        assert_eq!((&clients[0]["history"], &clients[0]["weight"], &clients[0]["hurts"]), (&json!(true), &json!(false), &json!(false)));
        assert_eq!(s.tool("evas-old-ai", "get_overview", json!({})).await.unwrap()["may_see_body_weight"], false);
        Passkey::new(3).join(&s, "evas-old-invite", "Olga").await.ok();
        // and so do the passkeys
        for (seed, person) in [(1, &me), (2, &petr)] {
            let mut key = Passkey::new(seed);
            key.user = uuid(person["id"].as_str().unwrap());
            assert_eq!(key.sign_in(&s, "", &Lies::default()).await.ok()["me"]["id"], person["id"]);
        }
        drop(s);
        remove(&folder);
    }
    assert!(seen > 0);
}
fn uuid(text: &str) -> Vec<u8> {
    webauthn_rs::prelude::Uuid::parse_str(text).unwrap().as_bytes().to_vec()
}
/// After an older copy was put back: the data is there, every key and code of that time is dead, and a passkey opens the door.
#[tokio::test]
async fn a_copy_that_was_put_back_has_the_data_but_no_open_doors() {
    let (s, folder) = upgraded(include_str!("old/early-1.sql"), "put-back");
    let id = s.send("evas-old-phone", "GET", "/api/me", Value::Null).await.ok()["id"].as_str().unwrap().to_owned();
    s.app.db.now(|t| svalo_server::shared::db::put_back(t)).unwrap();
    s.send("evas-old-phone", "GET", "/api/me", Value::Null).await.fails("signed_out");
    assert_eq!(s.mcp("evas-old-ai", "tools/list", json!({})).await.status, 401);
    assert_eq!(Passkey::new(3).join(&s, "evas-old-invite", "Olga").await.status, 403);
    let mut key = Passkey::new(1);
    key.user = uuid(&id);
    let token = key.sign_in(&s, "", &Lies::default()).await.ok()["token"].as_str().unwrap().to_owned();
    let all = s.send(&token, "POST", "/api/sync", json!({ "v": 1, "cursor": null, "changes": [] })).await.ok();
    assert_eq!(all["records"].as_array().unwrap().len(), 5);
    assert_eq!(s.send(&token, "GET", "/api/coach", Value::Null).await.ok()["coaches"], json!([]));
    drop(s);
    remove(&folder);
}

/// The table of new sign-ins was rebuilt once. What hangs on them must not get lost, or a finder of the paper would be free.
#[tokio::test]
async fn an_earlier_new_sign_in_stays_new() {
    let sql = include_str!("old/early-9.sql").to_owned()
        + &format!(
            "INSERT INTO returns (id, user, how, device, at, until, seq, spare) SELECT 'r', user, 'spare', 'Finder', {0}, {0} + 500000000, 3, x'07' FROM sessions WHERE hash = x'{1}';
             UPDATE sessions SET back = 'r' WHERE hash = x'{1}';
             INSERT INTO return_records (back, kind, id, rev, hurt) VALUES ('r', 'workout', 'w1', 1, 1);
             INSERT INTO passkeys (id, user, name, data, created, back) SELECT 'k', user, 'Own', '{{}}', 1, 'r' FROM sessions WHERE back = 'r';
             INSERT INTO spare_keys (hash, user, created, back) SELECT x'08', user, 1, 'r' FROM sessions WHERE back = 'r';",
            now(),
            svalo_server::shared::secret::hash("petrs-old-phone").iter().map(|b| format!("{b:02x}")).collect::<String>(),
        );
    let (s, folder) = upgraded(&sql, "returns");
    for table in ["sessions", "passkeys", "spare_keys", "return_records"] {
        assert_eq!(s.count(&format!("SELECT count(*) FROM {table} WHERE back = 'r'")), 1, "{table}");
    }
    assert_eq!(s.count("SELECT count(*) FROM pragma_foreign_key_check"), 0);
    let me = s.send("petrs-old-phone", "GET", "/api/me", Value::Null).await.ok();
    assert_eq!((&me["returns"][0]["mine"], &me["returns"][0]["records"]), (&json!(true), &json!(1)));
    s.sql("INSERT INTO returns (id, user, how, device, at, until, seq) SELECT 'g', user, 'google', 'x', 1, 1, 1 FROM returns");
    drop(s);
    remove(&folder);
}

/// The table of messages was rebuilt once, so that one can come from nobody. Each keeps its number, its sender and its picture.
#[tokio::test]
async fn messages_and_their_pictures_stay() {
    let sql = include_str!("old/early-10.sql");
    let (s, folder) = upgraded(sql, "messages");
    assert_eq!(s.count("SELECT count(*) FROM pragma_foreign_key_check"), 0);
    let all = s.send("evas-old-phone", "GET", "/api/feedback/all", Value::Null).await.ok()["feedback"].clone();
    let short: Vec<_> = all.as_array().unwrap().iter().map(|m| (m["n"].as_i64(), m["who"].as_str(), m["done"].as_bool())).collect();
    assert_eq!(short, [(Some(2), Some("Petr"), Some(true)), (Some(1), Some("Eva"), Some(false))]);
    assert_eq!((s.count("SELECT n FROM feedback_pictures"), s.count("SELECT count(*) FROM feedback")), (1, 2));
    // A number that was deleted before doesn't come back
    let message = json!({ "kind": "app", "text": "New" });
    s.send("petrs-old-phone", "PUT", "/api/feedback/petr-0009", message).await.ok();
    assert_eq!(s.count("SELECT max(n) FROM feedback"), 8);
    // What hangs together still goes together
    s.send("evas-old-phone", "DELETE", "/api/feedback/all/1", Value::Null).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM feedback_pictures"), 0);
    s.sql("DELETE FROM users WHERE name = 'Petr'");
    assert_eq!(s.count("SELECT count(*) FROM feedback"), 0);
    drop(s);
    remove(&folder);
}
