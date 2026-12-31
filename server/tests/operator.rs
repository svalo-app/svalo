//! The commands of whoever runs the server: what they tell, what they end, and what a paused person can still do.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use rusqlite::Transaction;
use svalo_server::{
    account::operator,
    shared::{db::Db, fail::Fail, time::now},
};

const DAY: i64 = 86_400_000;
const NOBODY: &str = "00000000-0000-4000-8000-000000000000";

fn run(s: &Server, command: impl FnOnce(&Transaction) -> Result<Value, Fail>) -> Value {
    s.app.db.now(command).map_err(|e| e.message).unwrap()
}
fn why(s: &Server, command: impl FnOnce(&Transaction) -> Result<Value, Fail>) -> String {
    s.app.db.now(command).unwrap_err().message
}
fn report(s: &Server) -> Value {
    s.app.db.look(operator::report).map_err(|e| e.message).unwrap()
}
fn person(r: &Value, id: &str) -> Value {
    r["people"].as_array().unwrap().iter().find(|p| p["id"] == id).unwrap().clone()
}
fn keys(v: &Value) -> Vec<&str> {
    v.as_object().unwrap().keys().map(String::as_str).collect()
}

// ---- report

#[tokio::test]
async fn the_report_has_exactly_these_fields_and_nothing_of_the_training() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr <img src=x>"));
    s.sql(&format!("UPDATE users SET owner = 1 WHERE id = '{}'", eva.id));
    eva.save("workout", "secretw", 0, workout("secretw", 1_798_072_187_000, "pull-up")).await;
    eva.save("note", "dip", 0, json!({ "text": "secretnote" })).await;
    eva.send("PUT", "/api/feedback/aaaa-1111", json!({ "kind": "app", "text": "secretwords", "app": {} })).await.ok();
    let key = eva.key(true).await;
    let code = s.invite("join", None, true);
    let r = report(&s);
    assert_eq!(keys(&r), ["at", "invites", "people", "v", "version", "waits"]);
    assert_eq!((&r["v"], &r["version"]), (&json!(1), &json!(env!("CARGO_PKG_VERSION"))));
    let p = &person(&r, &eva.id);
    assert_eq!(
        keys(p),
        [
            "bytes", "deleted", "devices", "google", "id", "joined", "mail", "name", "owner", "passkeys", "password", "paused", "recover",
            "spareKey", "used"
        ]
    );
    assert_eq!((&p["id"], &p["name"], &p["owner"], &p["paused"]), (&json!(eva.id), &json!("Eva"), &json!(true), &json!(false)));
    assert_eq!((&p["devices"], &p["passkeys"], &p["recover"]), (&json!(1), &json!(0), &Value::Null));
    assert_eq!(p["used"].as_i64().unwrap() % DAY, 0, "the day, not the time");
    assert!(now() - p["used"].as_i64().unwrap() < 2 * DAY);
    assert!(p["bytes"].as_i64().unwrap() > 200);
    assert_eq!((&person(&r, &petr.id)["name"], &person(&r, &petr.id)["bytes"]), (&json!("Petr <img src=x>"), &json!(0)));
    assert_eq!(keys(&r["invites"][0]), ["expires", "n", "owner"]);
    let text = r.to_string();
    for word in ["secret", "pull-up", &code, &key, &eva.token, "test"] {
        assert!(!text.contains(word), "{word}");
    }
    assert!(!text.contains('\n'), "one line");
}
#[tokio::test]
async fn it_shows_the_last_day_also_after_every_sign_in_ended() {
    let s = server();
    let eva = s.person("Eva");
    let used = now() - 5 * DAY;
    s.sql(&format!("UPDATE sessions SET used = {used}"));
    let of = || report(&s)["people"][0].clone();
    assert_eq!(of()["used"], used - used % DAY);
    // whichever way they end
    s.sql("DELETE FROM sessions");
    assert_eq!((&of()["used"], &of()["devices"]), (&json!(used - used % DAY), &json!(0)));
    s.app.tidy().await;
    assert_eq!(of()["used"], used - used % DAY);
    // an older sign-in that ends later does not take it back
    s.sql(&format!(
        "INSERT INTO sessions VALUES (x'01', 'old', '{}', 'x', 0, {}, NULL, NULL, NULL, NULL); DELETE FROM sessions",
        eva.id,
        used - 9 * DAY
    ));
    assert_eq!(of()["used"], used - used % DAY);
    s.sql(&format!("UPDATE users SET last_day = {}", now() - 31 * DAY));
    s.app.tidy().await;
    assert_eq!(of()["used"], Value::Null, "forgotten after 30 days");
}
#[tokio::test]
async fn a_new_day_counts_even_within_an_hour() {
    let s = server();
    let eva = s.person("Eva");
    // a minute before midnight, seen from a request a minute after it: here the other way around, with today's midnight
    let midnight = now() - now() % DAY;
    s.sql(&format!("UPDATE sessions SET used = {}", midnight - 1));
    eva.get("/api/me").await.ok();
    assert!(s.count("SELECT used FROM sessions") >= midnight);
}

// ---- invites

#[tokio::test]
async fn an_invite_ends_by_its_number_and_numbers_never_come_back() {
    let s = server();
    let (one, two) = (s.invite("join", None, true), s.invite("join", None, false));
    let list = report(&s)["invites"].clone();
    assert_eq!((&list[0]["n"], &list[0]["owner"], &list[1]["n"], &list[1]["owner"]), (&json!(1), &json!(true), &json!(2), &json!(false)));
    assert_eq!(run(&s, |t| operator::uninvite(t, "2")), json!({ "ok": true }));
    assert_eq!(Passkey::new(1).join(&s, &two, "Olga").await.status, 403);
    assert_eq!(why(&s, |t| operator::uninvite(t, "2")), "No unused invite has this number");
    for odd in ["", "x", "1 OR 1", "1.0", "-1", "0", "99999999999999999999", one.as_str()] {
        why(&s, |t| operator::uninvite(t, odd));
    }
    Passkey::new(2).join(&s, &one, "Eva").await.ok();
    s.invite("join", None, false);
    assert_eq!(report(&s)["invites"][0]["n"], 3);
    // a link for a person already here is not an invite, and an ended one is not shown
    let eva = report(&s)["people"][0]["id"].as_str().unwrap().to_owned();
    s.invite("recover", Some(&eva), false);
    assert_eq!(report(&s)["invites"].as_array().unwrap().len(), 1);
    s.sql("UPDATE invites SET expires = 1 WHERE kind = 'join'");
    assert_eq!(report(&s)["invites"], json!([]));
    why(&s, |t| operator::uninvite(t, "3"));
}
/// Links that were made before invites had numbers.
#[tokio::test]
async fn older_invites_get_numbers() {
    let folder = std::env::temp_dir().join(format!("svalo-operator-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();
    let file = folder.join("svalo.db");
    let c = rusqlite::Connection::open(&file).unwrap();
    c.execute_batch(include_str!("old/early-7.sql")).unwrap();
    let later = now() + DAY;
    c.execute_batch(&format!(
        "UPDATE invites SET expires = {later};
         INSERT INTO invites (hash, kind, owner, expires) VALUES (x'01', 'join', 1, {later}), (x'02', 'join', 0, {});
         INSERT INTO invites (hash, kind, user, expires) SELECT x'03', 'recover', id, {later} FROM users WHERE owner = 1;",
        later + 1
    ))
    .unwrap();
    drop(c);
    let s = server_with(config(), Db::open(&file).unwrap());
    let r = report(&s);
    let n: Vec<i64> = r["invites"].as_array().unwrap().iter().map(|i| i["n"].as_i64().unwrap()).collect();
    assert_eq!(n, (1..=n.len() as i64).collect::<Vec<_>>());
    assert!(n.len() >= 3);
    s.invite("join", None, false);
    assert_eq!(report(&s)["invites"].as_array().unwrap().last().unwrap()["n"], n.len() as i64 + 1);
    assert!(r["people"].as_array().unwrap().iter().any(|p| p["recover"]["expires"] == later));
    drop(s);
    remove(&folder);
}
#[tokio::test]
async fn a_new_link_to_get_back_in_ends_the_one_before() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let other = s.invite("recover", Some(&petr.id), false);
    let (first, second) = (s.invite("recover", Some(&eva.id), false), s.invite("recover", Some(&eva.id), false));
    let look = async |code: &str| s.send("", "POST", "/api/invites/look", json!({ "code": code })).await.status.as_u16();
    assert_eq!((look(&first).await, look(&second).await, look(&other).await), (403, 200, 200));
    let r = person(&report(&s), &eva.id)["recover"].clone();
    assert!(r["starts"].as_i64().unwrap() <= now() && r["expires"].as_i64().unwrap() > now() && r["stopped"] == false, "{r}");
}

// ---- signout

#[tokio::test]
async fn signing_out_closes_every_door_of_one_person_and_no_other() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let mut key = Passkey::new(1);
    let link = s.invite("recover", Some(&eva.id), false);
    let phone = key.join(&s, &link, "").await.ok()["token"].as_str().unwrap().to_owned();
    let (ai, petrs_ai) = (eva.key(true).await, petr.key(true).await);
    let coach = eva.post("/api/coach/invites", json!({ "history": true })).await.ok()["code"].clone();
    let pair = eva.post("/api/pair", json!({})).await.ok()["code"].clone();
    let link = s.invite("recover", Some(&eva.id), false);
    let petrs = s.invite("recover", Some(&petr.id), false);
    let join = s.invite("join", None, false);
    assert_eq!(
        run(&s, |t| operator::sign_out(t, &eva.id, false)),
        json!({ "devices": 2, "ai": 1, "passkeys": 0, "spareKeys": 0, "password": false, "google": false, "mail": false })
    );
    for token in [&eva.token, &phone] {
        s.send(token, "GET", "/api/me", Value::Null).await.fails("signed_out");
    }
    assert_eq!(s.mcp(&ai, "tools/list", json!({})).await.status, 401);
    assert_eq!(s.count("SELECT count(*) FROM ai_tokens"), 1);
    petr.post("/api/coach/accept", json!({ "code": coach })).await.fails("forbidden");
    s.send("", "POST", "/api/pair/finish", json!({ "code": pair, "device": "x", "token": true })).await.fails("forbidden");
    assert_eq!(Passkey::new(5).join(&s, &link, "").await.status, 403);
    // everybody else goes on
    petr.get("/api/me").await.ok();
    assert_eq!(s.mcp(&petrs_ai, "tools/list", json!({})).await.status, 200);
    Passkey::new(6).join(&s, &petrs, "").await.ok();
    Passkey::new(7).join(&s, &join, "Olga").await.ok();
    // the passkey still opens the door, until it is taken away as well
    let token = key.sign_in(&s, "", &Lies::default()).await.ok()["token"].as_str().unwrap().to_owned();
    assert_eq!(
        run(&s, |t| operator::sign_out(t, &eva.id, true)),
        json!({ "devices": 1, "ai": 0, "passkeys": 1, "spareKeys": 0, "password": false, "google": false, "mail": false })
    );
    s.send(&token, "GET", "/api/me", Value::Null).await.fails("signed_out");
    key.sign_in(&s, "", &Lies::default()).await.fails("forbidden");
    let link = s.invite("recover", Some(&eva.id), false);
    Passkey::new(8).join(&s, &link, "").await.ok();
}
/// The command runs beside the server and cannot reach its memory.
#[tokio::test]
async fn rooms_end_within_a_minute_after_a_sign_out_or_a_pause() {
    let s = server();
    let (eva, petr, olga) = (s.person("Eva"), s.person("Petr"), s.person("Olga"));
    let pass = "p".repeat(43);
    let id = |n: char| n.to_string().repeat(16);
    for (p, n) in [(&eva, 'a'), (&petr, 'b'), (&olga, 'c')] {
        p.send("PUT", &format!("/api/rooms/{}", id(n)), json!({ "pass": pass })).await.ok();
    }
    run(&s, |t| operator::sign_out(t, &eva.id, false));
    run(&s, |t| operator::pause(t, &petr.id));
    s.app.minute().await;
    for (n, status) in [('a', 404), ('b', 404), ('c', 200)] {
        assert_eq!(s.send(&pass, "GET", &format!("/api/rooms/{}/phones", id(n)), Value::Null).await.status, status, "{n}");
    }
}

// ---- pause

/// Every request of the program, so that a new one has to be put on one of the two sides on purpose.
#[tokio::test]
async fn a_paused_person_can_see_to_the_account_and_leave_and_nothing_else() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    eva.save("note", "dip", 0, json!({ "text": "mine" })).await;
    let ai = eva.key(true).await;
    assert_eq!(eva.get("/api/me").await.ok()["paused"], false);
    assert_eq!(run(&s, |t| operator::pause(t, &eva.id)), json!({ "ok": true }));
    let since = s.count("SELECT max(paused) FROM users");
    run(&s, |t| operator::pause(t, &eva.id));
    assert_eq!(s.count("SELECT max(paused) FROM users"), since, "twice changes nothing");
    assert_eq!(person(&report(&s), &eva.id)["paused"], true);

    // From the source, so that a request added later cannot be forgotten here
    let open = [
        "GET /me",
        "DELETE /me",
        "POST /me/moved",
        "GET /export",
        "GET /notices",
        "POST /notices/read",
        "POST /passkeys/start",
        "POST /passkeys/finish",
        "DELETE /passkeys/{id}",
        "POST /pair",
        "POST /spare-key",
        "DELETE /spare-key",
        "POST /returns/{id}/refuse",
        "POST /recover/stop",
        "POST /signin/key",
        "POST /join/key",
        "POST /signout",
        "POST /known",
        "POST /later/{id}/stop",
        "POST /password",
        "POST /email",
        "DELETE /email",
        "POST /email/finish",
        "POST /email/prove",
        "POST /email/prove/finish",
        "DELETE /google",
        "POST /app/let-in",
        "DELETE /devices/{id}",
        // these ask for no sign-in at all
        "GET /health",
        "POST /join/start",
        "POST /join/finish",
        "POST /signin/start",
        "POST /signin/finish",
        "POST /pair/finish",
        "GET /ways",
        "POST /join/mail",
        "POST /join/mail/finish",
        "POST /signin/mail",
        "POST /signin/mail/finish",
        "POST /signin/password",
        "POST /password/forgot",
        "POST /password/forgot/finish",
        "POST /email/undo",
        "POST /google/start",
        "GET /google/back",
        "POST /google/finish",
        "POST /app/start",
        "POST /app/finish",
        "POST /invites/look",
        "GET /rooms/{room}/phones",
        "PUT /rooms/{room}/phones/{phone}",
        "GET /rules",
        // on a door of its own: tests/outside.rs
        "PUT /api/reports/{id}",
        "DELETE /api/reports/{id}",
    ];
    let all = routes();
    assert!(all.len() > 60, "{}", all.len());
    for route in &open {
        assert!(all.iter().any(|r| r == route), "{route} is gone");
    }
    for route in &all {
        let (method, path) = route.split_once(' ').unwrap();
        let path = path.replace("{n}", "1").replace("{id}", "1").replace("{edit}", "1").replace("{kind}", "note");
        let path: String = path.split('/').map(|p| if p.starts_with('{') { "x" } else { p }).collect::<Vec<_>>().join("/");
        if open.contains(&route.as_str()) {
            continue;
        }
        // What has to be read of a request comes after the question who sends it
        let r = eva.send(method, &format!("/api{path}"), json!({})).await;
        assert_eq!((r.status.as_u16(), &r.json()["error"]["code"]), (403, &json!("paused")), "{route}: {}", r.text);
    }
    assert_eq!(s.mcp(&ai, "tools/list", json!({})).await.fails("paused")["error"]["code"], "paused");

    // what stays open
    let me = eva.get("/api/me").await.ok();
    assert_eq!((&me["paused"], &me["name"]), (&json!(true), &json!("Eva")));
    assert!(eva.get("/api/export").await.text.contains("mine"));
    eva.get("/api/notices").await.ok();
    eva.post("/api/notices/read", json!({ "upTo": 0 })).await.ok();
    let code = eva.post("/api/pair", json!({})).await.ok()["code"].clone();
    let second = s.send("", "POST", "/api/pair/finish", json!({ "code": code, "device": "Second", "token": true })).await.ok();
    assert_eq!(second["me"]["paused"], true);
    let second = second["token"].as_str().unwrap().to_owned();
    s.send(&second, "POST", "/api/sync", json!({ "v": 1, "cursor": null, "changes": [] })).await.fails("paused");
    s.send(&second, "POST", "/api/signout", json!({})).await.ok();
    petr.get("/api/me").await.ok();
    petr.sync(Value::Null, json!([])).await;

    // nothing was lost, and everything works again
    assert_eq!(run(&s, |t| operator::resume(t, &eva.id)), json!({ "ok": true }));
    assert_eq!(eva.sync(Value::Null, json!([])).await["records"][0]["body"]["text"], "mine");
    assert_eq!(s.mcp(&ai, "tools/list", json!({})).await.status, 200);

    run(&s, |t| operator::pause(t, &eva.id));
    eva.send("DELETE", "/api/me", Value::Null).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM users"), 1);
}
/// The same list for the copy that somebody left behind here. Reading and taking back stay open.
#[tokio::test]
async fn whoever_moved_away_can_change_nothing_here_any_more() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    eva.save("note", "dip", 0, json!({ "text": "mine" })).await;
    let ai = eva.key(true).await;
    let client = eva.coached_by(&petr, true).await;
    let templates = format!("/api/coach/clients/{client}/templates");
    petr.send("PUT", &format!("{templates}/t1"), json!({ "base": 0, "body": template("t1", "Before", &["dip"]) })).await.ok();
    eva.post("/api/me/moved", json!({ "to": "https://my.svalo.app" })).await.ok();

    // Their account, and ways in and out. Also what asks for no sign-in
    let open = [
        "POST /me/moved",
        "POST /notices/read",
        "POST /passkeys/start",
        "POST /passkeys/finish",
        "POST /pair",
        "POST /spare-key",
        "POST /returns/{id}/refuse",
        "POST /recover/stop",
        "POST /signout",
        "POST /known",
        "POST /later/{id}/stop",
        "POST /password",
        "POST /email",
        "POST /email/finish",
        "POST /email/prove",
        "POST /email/prove/finish",
        "POST /app/let-in",
        // reads, see below
        "POST /sync",
        "POST /signin/key",
        "POST /join/key",
        "POST /join/start",
        "POST /join/finish",
        "POST /signin/start",
        "POST /signin/finish",
        "POST /pair/finish",
        "POST /join/mail",
        "POST /join/mail/finish",
        "POST /signin/mail",
        "POST /signin/mail/finish",
        "POST /signin/password",
        "POST /password/forgot",
        "POST /password/forgot/finish",
        "POST /email/undo",
        "POST /google/start",
        "POST /google/finish",
        "POST /app/start",
        "POST /app/finish",
        "POST /invites/look",
        "PUT /rooms/{room}/phones/{phone}",
        "PUT /api/reports/{id}",
    ];
    // Each of these only takes something back or away. A new one has to be put here on purpose
    let takes_back = [
        "DELETE /me",
        "DELETE /ai/{id}",
        "DELETE /api/reports/{id}",
        "DELETE /coach/clients/{id}",
        "DELETE /coach/coaches/{id}",
        "DELETE /devices/{id}",
        "DELETE /email",
        "DELETE /feedback/all/{n}",
        "DELETE /feedback/{id}",
        "DELETE /google",
        "DELETE /gym-hidden/{id}",
        "DELETE /hevy",
        "DELETE /passkeys/{id}",
        "DELETE /rooms/{room}",
        "DELETE /spare-key",
    ];
    let all = routes();
    for route in open.iter().chain(&takes_back) {
        assert!(all.iter().any(|r| r == route), "{route} is gone");
    }
    let mut closed = 0;
    for route in &all {
        let (method, path) = route.split_once(' ').unwrap();
        if method == "GET" || open.contains(&route.as_str()) {
            continue;
        }
        if method == "DELETE" {
            assert!(takes_back.contains(&route.as_str()), "{route}");
            continue;
        }
        let path = path.replace("{n}", "1").replace("{id}", "1").replace("{edit}", "1").replace("{kind}", "note");
        let path: String = path.split('/').map(|p| if p.starts_with('{') { "x" } else { p }).collect::<Vec<_>>().join("/");
        let r = eva.send(method, &format!("/api{path}"), json!({})).await;
        assert_eq!((r.status.as_u16(), &r.json()["error"]["code"]), (403, &json!("moved")), "{route}: {}", r.text);
        closed += 1;
    }
    assert!(closed > 20, "{closed}");
    assert_eq!(
        s.mcp(&ai, "tools/list", json!({})).await.fails("moved")["error"]["to"],
        serde_json::Value::Null,
        "where to is only for the person"
    );

    // Another phone still gets everything, but what it has to say is not taken, and it hears where to
    assert_eq!(eva.sync(Value::Null, json!([])).await["records"].as_array().unwrap().len(), 2);
    let new = json!({ "kind": "note", "id": "row", "base": 0, "body": { "text": "late" } });
    let e = eva.post("/api/sync", json!({ "v": 1, "cursor": null, "changes": [new] })).await.fails("moved");
    assert_eq!((&e["error"]["to"], &e["error"]["until"]), (&json!("https://my.svalo.app"), &Value::Null));
    assert_eq!(eva.get("/api/records/count").await.ok(), json!({ "note": 1, "template": 1 }));
    eva.get("/api/records/deleted").await.ok();
    assert!(eva.get("/api/export").await.text.contains("\"moved\":[{\"address\":\"https://my.svalo.app\""));

    // The coach reads on, changes nothing, and does not hear where they went
    petr.get(&templates).await.ok();
    let r = petr.send("PUT", &format!("{templates}/t2"), json!({ "base": 0, "body": template("t2", "After", &["dip"]) })).await;
    r.fails("forbidden");
    assert!(!r.text.contains("svalo.app"), "{}", r.text);
    eva.send("DELETE", &format!("/api/coach/coaches/{client}"), Value::Null).await.ok();
    petr.get(&templates).await.fails("not_found");
}
/// "GET /me" and so on, as the source declares them.
fn routes() -> Vec<String> {
    fn files(folder: &std::path::Path, to: &mut Vec<std::path::PathBuf>) {
        for f in std::fs::read_dir(folder).unwrap() {
            let f = f.unwrap().path();
            if f.is_dir() { files(&f, to) } else { to.push(f) }
        }
    }
    let mut all = vec![];
    files(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/src")), &mut all);
    let mut out = vec![];
    for f in all {
        let text: String = std::fs::read_to_string(f).unwrap().split_whitespace().collect();
        for part in text.split(".route(\"").skip(1) {
            let (path, rest) = part.split_once("\",").unwrap();
            if path.starts_with("/mcp") || path.starts_with("/oauth/") || path.starts_with("/.well-known") {
                continue;
            }
            let end = rest.find(".route(").or_else(|| rest.find(".layer(")).unwrap_or_else(|| rest.find("))").unwrap() + 1);
            let handlers = &rest[..end];
            for m in ["get", "post", "put", "patch", "delete"] {
                if handlers.contains(&format!("{m}(")) {
                    out.push(format!("{} {path}", m.to_uppercase()));
                }
            }
        }
    }
    out.sort();
    out.dedup();
    out
}
/// Others keep what they had, and hear nothing about it.
#[tokio::test]
async fn a_coach_of_a_paused_person_goes_on_and_a_paused_coach_does_not() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let id = eva.coached_by(&petr, true).await;
    let path = format!("/api/coach/clients/{id}/templates");
    run(&s, |t| operator::pause(t, &eva.id));
    petr.get(&path).await.ok();
    run(&s, |t| operator::resume(t, &eva.id));
    run(&s, |t| operator::pause(t, &petr.id));
    petr.get(&path).await.fails("paused");
    eva.get("/api/coach").await.ok();
}
#[tokio::test]
async fn the_owner_is_never_paused_and_ids_are_checked() {
    let s = server();
    let eva = s.person("Eva");
    s.sql("UPDATE users SET owner = 1");
    assert_eq!(why(&s, |t| operator::pause(t, &eva.id)), "The owner cannot be paused");
    assert_eq!(s.count("SELECT count(*) FROM users WHERE paused IS NOT NULL"), 0);
    let odd = [
        String::new(),
        "%".into(),
        "nobody".into(),
        eva.id.to_uppercase(),
        eva.id.replace('-', ""),
        format!("{} ", eva.id),
        format!("{{{}}}", eva.id),
    ];
    type Command = fn(&Transaction, &str) -> Result<Value, Fail>;
    let commands: [Command; 4] =
        [operator::pause, operator::resume, |t, id| operator::sign_out(t, id, false), |t, id| operator::sign_out(t, id, true)];
    for command in commands {
        for id in &odd {
            assert_eq!(why(&s, |t| command(t, id)), "This is not the id of a person", "{id:?}");
        }
        assert_eq!(why(&s, |t| command(t, NOBODY)), "Nobody has this id");
    }
    eva.get("/api/me").await.ok();
}

// ---- the program itself

#[tokio::test]
async fn the_program_answers_with_one_line_of_json() {
    let folder = std::env::temp_dir().join(format!("svalo-operator-program-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();
    let file = folder.join("svalo.db");
    let (id, _) = svalo_server::account::plain_person(&Db::open(&file).unwrap(), "Žofie \"Z\"").unwrap();
    let says = |words: &[&str]| {
        let mut c = std::process::Command::new(env!("CARGO_BIN_EXE_svalo-server"));
        for (name, _) in std::env::vars().filter(|(name, _)| name.starts_with("SVALO_")) {
            c.env_remove(name);
        }
        let run = c.args(words).env("SVALO_ORIGIN", "https://gym.example.com").env("SVALO_DB", &file).output().unwrap();
        (run.status.success(), String::from_utf8(run.stdout).unwrap(), String::from_utf8(run.stderr).unwrap())
    };
    let (ok, link, _) = says(&["invite"]);
    assert!(ok && link.starts_with("https://gym.example.com/#join="));
    let (ok, text, _) = says(&["report"]);
    assert!(ok && text.trim_end().lines().count() == 1);
    let r: Value = serde_json::from_str(&text).unwrap();
    assert_eq!((&r["people"][0]["name"], &r["invites"][0]["n"]), (&json!("Žofie \"Z\""), &json!(1)));
    assert_eq!(says(&["uninvite", "1"]), (true, "{\"ok\":true}\n".into(), String::new()));
    assert_eq!(says(&["pause", &id]), (true, "{\"ok\":true}\n".into(), String::new()));
    assert_eq!(says(&["resume", &id]), (true, "{\"ok\":true}\n".into(), String::new()));
    assert_eq!(
        says(&["signout", &id]).1,
        "{\"ai\":0,\"devices\":1,\"google\":false,\"mail\":false,\"passkeys\":0,\"password\":false,\"spareKeys\":0}\n"
    );
    assert_eq!(
        says(&["signout", &id, "--passkeys"]).1,
        "{\"ai\":0,\"devices\":0,\"google\":false,\"mail\":false,\"passkeys\":0,\"password\":false,\"spareKeys\":0}\n"
    );
    assert_eq!(says(&["drop-reports", "24"]), (true, "{\"deleted\":0}\n".into(), String::new()));
    for words in [
        &["pause", NOBODY][..],
        &["drop-reports"],
        &["drop-reports", "all"],
        &["uninvite", "1"],
        &["signout", &id, "--all"],
        &["signout"],
        &["report", "x"],
    ] {
        let (ok, out, why) = says(words);
        assert!(!ok && out.is_empty() && !why.is_empty(), "{words:?}");
    }
    remove(&folder);
}
/// What stands in the log, from the real program: once for an address, without a code, and nothing when it is off.
#[test]
fn the_log_names_the_kind_and_the_address_only() {
    use std::{
        io::{Read, Write},
        net::TcpStream,
        process::{Command, Stdio},
    };
    let folder = std::env::temp_dir().join(format!("svalo-operator-log-{}", std::process::id()));
    for on in [true, false] {
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir_all(&folder).unwrap();
        let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let mut c = Command::new(env!("CARGO_BIN_EXE_svalo-server"));
        for (name, _) in std::env::vars().filter(|(name, _)| name.starts_with("SVALO_")) {
            c.env_remove(name);
        }
        c.env("SVALO_ORIGIN", "https://gym.example.com").env("SVALO_DB", folder.join("svalo.db"));
        c.env("SVALO_LISTEN", format!("127.0.0.1:{port}")).stdout(Stdio::null()).stderr(Stdio::piped());
        if on {
            c.env("SVALO_LOG_REFUSED", "on");
        }
        let mut server = c.spawn().unwrap();
        let ask = |method: &str, path: &str, from: &str, more: &str, body: &str| -> u16 {
            let mut to = (0..200)
                .find_map(|_| {
                    TcpStream::connect(("127.0.0.1", port)).map_err(|_| std::thread::sleep(std::time::Duration::from_millis(50))).ok()
                })
                .unwrap();
            write!(
                to,
                "{method} {path} HTTP/1.1\r\nHost: x\r\nX-Svalo: 1\r\nX-Forwarded-For: {from}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{more}Connection: close\r\n\r\n{body}",
                body.len()
            )
            .unwrap();
            let mut answer = String::new();
            to.read_to_string(&mut answer).unwrap();
            answer.split(' ').nth(1).unwrap().parse().unwrap()
        };
        // All of it within one minute, or the counts start anew in the middle
        let left = 60_000 - now() % 60_000;
        if left < 25_000 {
            std::thread::sleep(std::time::Duration::from_millis(left as u64 + 50));
        }
        for n in 0..110 {
            let want = if n < 100 { 401 } else { 429 };
            assert_eq!(ask("GET", "/api/me", "9.9.9.9", "Authorization: Bearer secrettoken\r\n", ""), want, "{n}");
        }
        for n in 0..25 {
            let want = if n < 20 { 403 } else { 429 };
            assert_eq!(ask("POST", "/api/invites/look", "2001:db8:1:2:3:4:5:6", "", "{\"code\":\"secretcode\"}"), want, "{n}");
        }
        for _ in 0..3 {
            let body = "{\"code\":\"SECRET12\",\"device\":\"x\"}";
            assert_eq!(ask("POST", "/api/pair/finish", "8.8.8.8", "", body), 403);
        }
        // Windows cannot ask a program to stop, only end it, and then the counts of the hour are not written any more
        let asked = cfg!(unix);
        if asked {
            assert!(Command::new("kill").arg(server.id().to_string()).status().unwrap().success());
        } else {
            server.kill().unwrap();
        }
        let mut log = String::new();
        server.stderr.take().unwrap().read_to_string(&mut log).unwrap();
        server.wait().unwrap();
        let want = if on { "refused key 9.9.9.9\nrefused join 2001:db8:1:2\n" } else { "" };
        let counts = if on && asked { "refused-total key 100\nrefused-total join 20\nrefused-total pair 3\n" } else { "" };
        assert_eq!(log, format!("{want}{counts}"));
        remove(&folder);
    }
}

/// Somebody asked by mail to have an account deleted. It could be anybody.
#[tokio::test]
async fn deleting_always_waits_seven_days_and_any_device_can_stop_it() {
    let s = server();
    let (eva, petr, karel) = (s.person("Eva"), s.person("Petr"), s.person("Karel"));
    karel.coached_by(&petr, true).await;
    let delete = |id: &str| s.app.db.now(|t| operator::delete(t, &s.app.config, id));
    s.sql(&format!("UPDATE users SET owner = 1 WHERE id = '{}'", eva.id));
    assert!(delete(&eva.id).is_err() && delete(NOBODY).is_err());
    // also with nobody signed in for a month
    let gone = s.person("Gone");
    gone.post("/api/signout", json!({})).await.ok();
    s.sql("UPDATE users SET last_day = 1, signed_out = 1");
    for id in [&petr.id, &gone.id] {
        assert!((delete(id).unwrap()["due"].as_i64().unwrap() - now() - 7 * DAY).abs() < 5000);
    }
    s.sql("UPDATE later SET due = due - 1000000");
    let due = s.count(&format!("SELECT due FROM later WHERE user = '{}'", petr.id));
    assert_eq!(delete(&petr.id).unwrap()["due"], due, "the first time stays");
    assert_eq!(person(&report(&s), &petr.id)["deleted"], due);
    let me = petr.get("/api/me").await.ok();
    assert_eq!(
        (me["later"].as_array().unwrap().len(), &me["later"][0]["arg"], &me["later"][0]["due"]),
        (1, &json!("operator"), &json!(due))
    );
    assert_eq!(s.count(&format!("SELECT count(*) FROM notices WHERE kind = 'later' AND user = '{}'", petr.id)), 1);
    s.app.tidy().await;
    // a paused person can stop it, without a passkey, and nobody else
    s.sql("UPDATE sessions SET passkey_at = 1");
    run(&s, |t| operator::pause(t, &petr.id));
    let stop = format!("/api/later/{}/stop", me["later"][0]["id"].as_str().unwrap());
    karel.post(&stop, json!({})).await.fails("not_found");
    petr.post(&stop, json!({})).await.ok();
    assert!(s.app.db.now(|t| operator::keep(t, &petr.id)).is_err());
    delete(&petr.id).unwrap();
    run(&s, |t| operator::keep(t, &petr.id));
    s.sql("UPDATE later SET due = 1");
    s.app.tidy().await;
    petr.get("/api/me").await.ok();
    assert_eq!(s.count("SELECT count(*) FROM users WHERE name = 'Gone'"), 0);
    // nobody stops it, and signing everybody out changes nothing about it
    delete(&petr.id).unwrap();
    run(&s, |t| operator::sign_out(t, &petr.id, true));
    s.sql("UPDATE later SET due = 1");
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM users WHERE name = 'Petr'"), 0);
    assert!(karel.get("/api/notices").await.text.contains("coach_left"));
    eva.get("/api/me").await.ok();
}
#[tokio::test]
async fn nobody_stands_longer_than_promised_in_the_list_of_deleted_accounts() {
    use svalo_server::shared::{
        db::{meta, set_meta},
        time::{DAY, now},
    };
    let (s, today) = (server(), now() / DAY);
    s.app.db.now(|t| Ok(set_meta(t, "gone", &format!("{} old\n{} new\n", today - 36, today - 35))?)).unwrap();
    // Nobody else leaves, and still the database forgets
    s.app.tidy().await;
    assert_eq!(s.app.db.now(|t| Ok(meta(t, "gone")?)).unwrap(), Some(format!("{} new\n", today - 35)));
}

// ---- links that were still open

/// Whoever lost the server's trust lets nobody else in, neither with an invite nor as a coach.
#[tokio::test]
async fn unused_links_end_with_a_pause_a_sign_out_and_a_move() {
    for how in ["pause", "sign out", "move"] {
        let s = server();
        let (eva, petr) = (s.person("Eva"), s.person("Petr"));
        s.sql("INSERT OR REPLACE INTO meta VALUES ('inviting', 'everyone')");
        let mut codes = vec![];
        for p in [&eva, &petr] {
            let link = p.post("/api/invites", json!({})).await.ok()["link"].as_str().unwrap().to_owned();
            codes.push(link.split_once("#join=").unwrap().1.to_owned());
            for newcomer in [true, false] {
                let code = p.post("/api/coach/invites", json!({ "history": true, "newcomer": newcomer })).await.ok()["code"].clone();
                codes.push(code.as_str().unwrap().to_owned());
            }
        }
        let back = s.invite("recover", Some(&eva.id), false);
        match how {
            "pause" => drop(run(&s, |t| operator::pause(t, &eva.id))),
            "sign out" => drop(run(&s, |t| operator::sign_out(t, &eva.id, false))),
            _ => drop(eva.post("/api/me/moved", json!({ "to": "https://my.svalo.app" })).await.ok()),
        }
        for (n, code) in codes.iter().enumerate() {
            let r = s.send("", "POST", "/api/invites/look", json!({ "code": code })).await;
            if n < 3 { drop(r.fails("forbidden")) } else { drop(r.ok()) }
        }
        // A way back into the account itself ends only with the sign-out, as before
        let r = s.send("", "POST", "/api/invites/look", json!({ "code": back })).await;
        assert_eq!(r.status.is_success(), how != "sign out", "{how}");
        assert_eq!(report(&s)["invites"].as_array().unwrap().len(), 2, "{how}: only Petr's");
    }
}
