//! What nobody may be able to do, whoever they are. Runs with every build.
//! Each test is one weak spot that a review found once, or could have found.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use svalo_server::shared::db as file;

const MB: usize = 1 << 20;
/// One record close to the largest allowed, made of many small values: the shape that takes the most memory when read.
fn heavy() -> Value {
    json!({ "a": vec![0; 120_000] })
}
/// A sign-in that never had a passkey behind it, like a paired phone or a borrowed one after ten minutes.
fn forget_passkey(s: &Server) {
    s.sql("UPDATE sessions SET passkey_at = NULL");
}
fn stored(s: &Server) -> i64 {
    s.count(
        "SELECT (SELECT coalesce(sum(octet_length(body)), 0) FROM records) + (SELECT coalesce(sum(octet_length(body)), 0) FROM versions)",
    )
}
fn long_plan(name: &str) -> Value {
    json!({ "name": name, "reason": "r", "items": vec![json!({ "exercise": "dip", "sets": 3, "instruction": "\u{1F4AA}".repeat(500) }); 30] })
}

// ---- lasting access needs the passkey (W3)

#[tokio::test]
async fn a_borrowed_phone_cannot_let_anyone_in_for_good() {
    let s = server();
    let eva = s.person("Eva");
    let jana = s.person("Jana");
    let link = eva.coached_by(&jana, false).await;
    let coach = eva.get("/api/coach").await.ok()["coaches"][0]["id"].as_str().unwrap().to_owned();
    let ai = eva.post("/api/ai/keys", json!({ "name": "AI", "history": false })).await.ok()["id"].as_str().unwrap().to_owned();
    s.sql("UPDATE users SET owner = 1");
    forget_passkey(&s);
    let mut open = vec![];
    for (method, path, body) in [
        ("POST", "/api/invites".to_owned(), json!({})),
        ("POST", "/api/pair".into(), json!({})),
        ("POST", "/api/passkeys/start".into(), json!({})),
        ("POST", "/api/ai/keys".into(), json!({ "name": "x", "history": false })),
        ("POST", "/api/coach/invites".into(), json!({ "history": true })),
        ("PATCH", format!("/api/coach/coaches/{coach}"), json!({ "history": true })),
        ("PATCH", format!("/api/ai/{ai}"), json!({ "history": true })),
        ("DELETE", "/api/me".into(), Value::Null),
    ] {
        let r = eva.send(method, &path, body).await;
        if r.status.is_success() || r.json()["error"]["code"] != "confirm" {
            open.push(format!("{method} {path}: {}", r.status));
        }
    }
    assert!(open.is_empty(), "possible without a recent passkey: {open:#?}");
    // taking access away must stay easy
    eva.send("PATCH", &format!("/api/ai/{ai}"), json!({ "history": false })).await.ok();
    eva.send("PATCH", &format!("/api/coach/coaches/{coach}"), json!({ "history": false })).await.ok();
    eva.send("DELETE", &format!("/api/coach/coaches/{coach}"), Value::Null).await.ok();
    jana.get(&format!("/api/coach/clients/{link}/templates")).await.fails("not_found");
}

// ---- what was taken away stays away (W2)

#[tokio::test]
async fn an_old_code_does_not_open_the_history_again() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let spare = eva.post("/api/coach/invites", json!({ "history": true })).await.ok()["code"].clone();
    let id = eva.coached_by(&jana, true).await;
    let coach = eva.get("/api/coach").await.ok()["coaches"][0]["id"].as_str().unwrap().to_owned();
    eva.send("PATCH", &format!("/api/coach/coaches/{coach}"), json!({ "history": false })).await.ok();
    jana.post("/api/coach/accept", json!({ "code": spare })).await;
    jana.get(&format!("/api/coach/clients/{id}/workouts")).await.fails("forbidden");
}
#[tokio::test]
async fn a_pairing_code_dies_with_the_sign_in_that_made_it() {
    let s = server();
    let eva = s.person("Eva");
    let second = s.app.db.now(|t| svalo_server::shared::auth::new_session(t, &eva.id, "own", None, None)).unwrap();
    let code = eva.post("/api/pair", json!({})).await.ok()["code"].clone();
    let stolen = eva.get("/api/me").await.ok()["devices"].as_array().unwrap().iter().find(|d| d["current"] == true).unwrap()["id"].clone();
    s.send(&second, "DELETE", &format!("/api/devices/{}", stolen.as_str().unwrap()), Value::Null).await.ok();
    let r = s.send("", "POST", "/api/pair/finish", json!({ "code": code, "device": "thief", "token": true })).await;
    assert!(!r.status.is_success(), "a code made by a removed device still signed someone in");
}
#[test]
fn a_restored_backup_does_not_bring_back_access_that_was_taken_away() {
    let f = std::env::temp_dir().join(format!("svalo-security-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&f);
    std::fs::create_dir_all(&f).unwrap();
    let live = Db::open(&f.join("live.db")).unwrap();
    account::plain_person(&live, "Eva").unwrap();
    file::backup(&f.join("live.db"), &f.join("copy.db")).unwrap();
    file::restore(&f.join("copy.db"), &f.join("back.db")).unwrap();
    let back = Db::open(&f.join("back.db")).unwrap();
    let left: i64 = back
        .now(|t| {
            Ok(t.query_row(
                "SELECT (SELECT count(*) FROM sessions) + (SELECT count(*) FROM ai_tokens) + (SELECT count(*) FROM invites)",
                [],
                |r| r.get(0),
            )?)
        })
        .unwrap();
    drop((live, back));
    remove(&f);
    assert_eq!(left, 0, "sign-ins, AI keys and invites from the backup work again");
}

// ---- one person never reaches another (W1)

#[tokio::test]
async fn nobody_reaches_another_persons_things_by_their_ids() {
    let s = server();
    let (eva, jana, eve) = (s.person("Eva"), s.person("Jana"), s.person("Eve"));
    let rev = eva.save("workout", "w", 0, workout("w", 1, "dip")).await;
    eva.save("template", "t", 0, template("t", "Legs", &["dip"])).await;
    let link = eva.coached_by(&jana, true).await;
    jana.send("PUT", &format!("/api/coach/clients/{link}/templates/n"), json!({ "base": 0, "body": template("n", "New", &["dip"]) }))
        .await
        .ok();
    let key = eva.key(true).await;
    s.tool(&key, "propose_workout", json!({ "name": "P", "reason": "r", "items": [{ "exercise": "dip", "sets": 3 }] })).await.unwrap();
    let id = |v: Value| v["id"].as_str().map_or_else(|| v["id"].to_string(), str::to_owned);
    let coach = id(eva.get("/api/coach").await.ok()["coaches"][0].clone());
    let ai = id(eva.get("/api/ai").await.ok()["connections"][0].clone());
    let proposal = id(eva.get("/api/proposals").await.ok()["proposals"][0].clone());
    let notice =
        id(eva.get("/api/notices").await.ok()["notices"].as_array().unwrap().iter().find(|n| n["kind"] == "coach_new").unwrap().clone());
    let device = id(eva.get("/api/me").await.ok()["devices"][0].clone());
    let before = stored(&s);
    let mut got = vec![];
    for (method, path, body) in [
        ("GET", "/api/records/workout/w/versions".to_owned(), Value::Null),
        ("POST", "/api/records/workout/w/restore".into(), json!({ "rev": rev })),
        ("GET", format!("/api/coach/clients/{link}/templates"), Value::Null),
        ("GET", format!("/api/coach/clients/{link}/workouts"), Value::Null),
        ("PUT", format!("/api/coach/clients/{link}/templates/t"), json!({ "base": 0, "body": template("t", "Mine", &["dip"]) })),
        ("DELETE", format!("/api/coach/clients/{link}"), Value::Null),
        ("PATCH", format!("/api/coach/coaches/{coach}"), json!({ "history": false })),
        ("DELETE", format!("/api/coach/coaches/{coach}"), Value::Null),
        ("PATCH", format!("/api/ai/{ai}"), json!({ "history": false })),
        ("DELETE", format!("/api/ai/{ai}"), Value::Null),
        ("POST", format!("/api/proposals/{proposal}/accept"), json!({})),
        ("POST", format!("/api/proposals/{proposal}/dismiss"), json!({})),
        ("POST", format!("/api/notices/{notice}/undo"), json!({})),
        ("DELETE", format!("/api/devices/{device}"), Value::Null),
    ] {
        let r = eve.send(method, &path, body).await;
        if r.status != 404 {
            got.push(format!("{method} {path}: {} {}", r.status, r.text));
        }
    }
    assert!(got.is_empty(), "answered to a stranger: {got:#?}");
    assert_eq!(stored(&s), before);
    let r = eve.sync(Value::Null, json!([])).await;
    assert_eq!(r["records"], json!([]));
    assert!(!eve.get("/api/export").await.text.contains("Legs"));
}
/// Every address under /api, so that a new one cannot be forgotten.
#[tokio::test]
async fn every_address_asks_who_is_there() {
    let s = server();
    let open = [
        "/api/health",
        "/api/join",
        "/api/signin",
        "/api/pair/finish",
        "/api/invites/look",
        "/api/ways",
        "/api/password/forgot",
        "/api/email/undo",
        "/api/google/",
        "/api/app/start",
        "/api/app/finish",
        "/api/rooms/room/phones", // by the pass of the room
        "/api/rules",             // the text only; saying yes is tried in gym_care.rs
    ];
    let mut found = vec![];
    for (folder, text) in [
        ("account", include_str!("../src/account/mod.rs")),
        ("sync", include_str!("../src/sync/mod.rs")),
        ("gym", include_str!("../src/gym/mod.rs")),
        ("coach", include_str!("../src/coach/mod.rs")),
        ("notices", include_str!("../src/notices/mod.rs")),
        ("ai", include_str!("../src/ai/mod.rs")),
        ("feedback", include_str!("../src/feedback/mod.rs")),
        ("friends", include_str!("../src/friends/mod.rs")),
        ("hevy", include_str!("../src/hevy/mod.rs")),
        ("together", include_str!("../src/together/mod.rs")),
    ] {
        let text = text.split("pub fn open_routes").next().unwrap();
        let paths: Vec<&str> = text.split(".route(\"").skip(1).map(|r| r.split('"').next().unwrap()).collect();
        assert!(!paths.is_empty(), "no routes found in {folder}");
        for p in paths {
            let path = format!("/api{}", p.replace("{kind}", "workout").replace(['{', '}'], ""));
            if open.iter().any(|o| path.starts_with(o)) {
                continue;
            }
            for method in ["GET", "POST", "PUT", "PATCH", "DELETE"] {
                let r = s.send("", method, &path, json!({})).await;
                if !matches!(r.status.as_u16(), 401 | 405) {
                    found.push(format!("{method} {path}: {}", r.status));
                }
            }
        }
    }
    assert!(found.is_empty(), "answered without a sign-in: {found:#?}");
}

// ---- nobody can stop or fill the server for the others (W5)

#[tokio::test]
async fn a_small_sync_cannot_ask_for_a_huge_answer() {
    let s = server();
    let eva = s.person("Eva");
    eva.save("note", "n", 0, heavy()).await;
    let same: Vec<Value> = (0..40).map(|_| json!({ "kind": "note", "id": "n", "base": 77, "body": { "text": "x" } })).collect();
    let r = eva.post("/api/sync", json!({ "v": 1, "cursor": null, "changes": same })).await;
    assert!(r.text.len() < 4 * MB, "40 small changes were answered with {} MB; 500 are allowed", r.text.len() / MB);
}
#[tokio::test]
async fn long_lists_of_large_things_are_cut() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let id = eva.coached_by(&jana, true).await;
    let mut body = template("t", "Legs", &["dip"]);
    body["extra"] = heavy()["a"].clone();
    eva.save("template", "t", 0, body).await;
    let mut rev = jana.number(&id, "t").await;
    for n in 0..20 {
        let r = jana
            .send(
                "PUT",
                &format!("/api/coach/clients/{id}/templates/t"),
                json!({ "base": rev, "body": template("t", &format!("L{n}"), &["dip"]) }),
            )
            .await;
        if !r.status.is_success() {
            break;
        }
        rev = r.json()["record"]["rev"].as_i64().unwrap();
        eva.post("/api/notices/read", json!({ "upTo": 1_000_000 })).await.ok();
    }
    let size = eva.get("/api/notices").await.text.len();
    assert!(size < 4 * MB, "the notices take {} MB", size / MB);
}
#[tokio::test]
async fn a_huge_history_is_cut() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let sets = vec![json!({ "n": 1, "kg": null }); 9000];
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64;
    for n in 0..40 {
        let w = json!({ "id": format!("w{n}"), "name": "W", "start": now - 1000 * n, "items": [{ "ex": "dip", "sets": sets }] });
        eva.save("workout", &format!("w{n}"), 0, w).await;
    }
    let id = eva.coached_by(&jana, true).await;
    let coach = jana.get(&format!("/api/coach/clients/{id}/workouts")).await.text.len();
    let ai = s.mcp(&eva.key(true).await, "tools/call", json!({ "name": "get_history", "arguments": { "limit": 100 } })).await.text.len();
    assert!(coach < 4 * MB && ai < 4 * MB, "history for a coach {} MB, for an AI {} MB", coach / MB, ai / MB);
}
#[tokio::test]
async fn the_storage_limit_holds_on_every_way_in() {
    let s = server();
    let eva = s.person("Eva");
    let text = "x".repeat(250 << 10);
    let mut revs = vec![];
    for n in 0..90 {
        let r = eva.sync(Value::Null, json!([{ "kind": "note", "id": format!("n{n}"), "base": 0, "body": { "text": text } }])).await;
        match r["results"][0]["rev"].as_i64() {
            Some(rev) if stored(&s) < 20 * MB as i64 => revs.push(rev),
            _ => break,
        }
    }
    for (n, rev) in revs.iter().enumerate() {
        eva.post(&format!("/api/records/note/n{n}/restore"), json!({ "rev": rev })).await;
    }
    assert!(stored(&s) < 22 * MB as i64, "restoring old versions grew one person to {} MB of 20", stored(&s) / MB as i64);
    // Whoever is full must still be able to make room, and to delete
    let r = eva
        .post("/api/sync", json!({ "v": 1, "cursor": null, "changes": [{ "kind": "note", "id": "n0", "base": 1_000, "body": null }] }))
        .await;
    assert!(r.status.is_success(), "a full person cannot even delete: {}", r.text);
}
#[tokio::test]
async fn proposals_count_as_storage() {
    let s = server();
    let eva = s.person("Eva");
    let key = eva.key(false).await;
    let mut kept = 0;
    for _ in 0..100 {
        if s.tool(&key, "propose_workout", long_plan("P")).await.is_err() {
            break;
        }
        let id = eva.get("/api/proposals").await.ok()["proposals"].as_array().unwrap().iter().find(|p| p["state"] == "open").unwrap()["id"]
            .clone();
        eva.post(&format!("/api/proposals/{}/dismiss", id.as_str().unwrap()), json!({})).await.ok();
        kept += 1;
    }
    let size = s.count("SELECT coalesce(sum(octet_length(items) + octet_length(reason)), 0) FROM proposals");
    assert!(size < 3 * MB as i64, "{kept} dismissed proposals still take {} MB, and nothing stops more", size / MB as i64);
}
#[tokio::test]
async fn a_coach_cannot_use_up_the_persons_storage() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let id = eva.coached_by(&jana, false).await;
    let items = vec![json!({ "ex": "dip", "sets": 3, "coach": "\u{1F4AA}".repeat(500) }); 30];
    'all: for t in 0..10 {
        let mut rev = 0;
        for n in 0..25 {
            let body = json!({ "id": format!("t{t}"), "name": format!("N{n}"), "items": items });
            let r = jana.send("PUT", &format!("/api/coach/clients/{id}/templates/t{t}"), json!({ "base": rev, "body": body })).await;
            if !r.status.is_success() {
                break 'all;
            }
            rev = r.json()["record"]["rev"].as_i64().unwrap();
        }
    }
    assert!(stored(&s) <= 10 * MB as i64, "a coach filled {} of the person's 20 MB", stored(&s) / MB as i64);
}
#[tokio::test]
async fn a_coach_cannot_push_out_the_persons_own_versions() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let own = eva.save("template", "t", 0, template("t", "My first", &["dip"])).await;
    eva.save("template", "t", own, template("t", "My second", &["dip"])).await;
    let id = eva.coached_by(&jana, false).await;
    let mut rev = jana.number(&id, "t").await;
    for n in 0..60 {
        let r = jana
            .send(
                "PUT",
                &format!("/api/coach/clients/{id}/templates/t"),
                json!({ "base": rev, "body": template("t", &format!("C{n}"), &["dip"]) }),
            )
            .await;
        if !r.status.is_success() {
            break;
        }
        rev = r.json()["record"]["rev"].as_i64().unwrap();
    }
    assert!(eva.get("/api/records/template/t/versions").await.text.contains("My first"), "a coach's saves removed Eva's own version");
}
#[tokio::test]
async fn one_person_cannot_take_every_shared_gym() {
    let s = server();
    let (eve, eva) = (s.person("Eve"), s.person("Eva"));
    for n in 0..210 {
        eve.post("/api/gyms", json!({ "gym": { "id": format!("g{n}"), "name": "Mine" } })).await;
    }
    eva.post("/api/gyms", json!({ "gym": { "id": "evas-gym", "name": "Eva's" } })).await.ok();
}
#[tokio::test]
async fn guessing_tokens_is_slowed_down() {
    let s = server();
    let mut stopped = false;
    for n in 0..1000 {
        stopped = s.send(&format!("svalo_s_wrong{n}"), "GET", "/api/me", Value::Null).await.status == 429;
        if stopped {
            break;
        }
    }
    assert!(stopped, "1000 wrong tokens from one address in a row, each one a database request");
}
#[tokio::test]
async fn twenty_passkeys_are_the_most_also_all_at_once() {
    let s = server();
    let eva = s.person("Eva");
    let mut waiting = vec![];
    for n in 1..=24 {
        let f = eva.post("/api/passkeys/start", json!({})).await.ok();
        let credential = Passkey::new(n).create(&f["options"], &Lies::default());
        waiting.push(json!({ "flow": f["flow"], "credential": credential, "name": "k" }));
    }
    for w in waiting {
        eva.post("/api/passkeys/finish", w).await;
    }
    assert!(s.count("SELECT count(*) FROM passkeys") <= 20);
}

/// Eve cannot put her passkey into Eva's account, nor Eva's other device finish what this one began.
#[tokio::test]
async fn a_passkey_is_added_only_where_it_was_begun() {
    let s = server();
    let (eva, eve) = (s.person("Eva"), s.person("Eve"));
    let code = eva.post("/api/pair", json!({})).await.ok()["code"].clone();
    let other = s.send("", "POST", "/api/pair/finish", json!({ "code": code, "device": "Second", "token": true })).await.ok();
    let second = Person { server: &s, id: eva.id.clone(), token: other["token"].as_str().unwrap().to_owned() };
    s.sql("UPDATE sessions SET passkey_at = (SELECT max(passkey_at) FROM sessions)");
    for (n, who) in [&eve, &second].into_iter().enumerate() {
        let f = eva.post("/api/passkeys/start", json!({})).await.ok();
        let credential = Passkey::new(n as u8 + 1).create(&f["options"], &Lies::default());
        who.post("/api/passkeys/finish", json!({ "flow": f["flow"], "credential": credential, "name": "k" })).await.fails("forbidden");
    }
    assert_eq!(s.count("SELECT count(*) FROM passkeys"), 0);
}

// ---- shared gyms

/// The app gives every person a private gym with the id "home". A shared one with that id would replace all of them.
#[tokio::test]
async fn a_shared_gym_cannot_take_the_place_of_private_ones() {
    let s = server();
    let r = s.person("Eve").post("/api/gyms", json!({ "gym": { "id": "home", "name": "Eve's" } })).await;
    assert!(!r.status.is_success() || r.json()["id"] != "home", "everyone's Home gym would be replaced");
}
#[tokio::test]
async fn an_undo_with_a_used_id_does_not_pretend() {
    let s = server();
    let eve = s.person("Eve");
    let edit = |id: &str, from: Value, to: Value| json!({ "edits": [{ "id": id, "field": "name", "from": from, "to": to }] });
    let name = eve.sync(Value::Null, json!([])).await["gyms"][0]["name"].clone();
    eve.post("/api/gyms/hall/edits", edit("one", name, json!("Two"))).await.ok();
    eve.post("/api/gyms/hall/edits", edit("two", json!("Two"), json!("Rude"))).await.ok();
    eve.post("/api/gyms/hall/edits/two/undo", json!({ "id": "one" })).await;
    let after = eve.post("/api/gyms/hall/edits/two/undo", json!({ "id": "real" })).await.ok();
    assert_eq!(after["name"], "Two", "the real undo did nothing");
}
#[tokio::test]
async fn one_person_cannot_push_out_the_list_of_changes() {
    let s = server();
    let (eva, eve) = (s.person("Eva"), s.person("Eve"));
    eva.post("/api/gyms/hall/edits", json!({ "edits": [{ "id": "evas", "field": "ratio", "key": "cable", "from": null, "to": 2 }] }))
        .await
        .ok();
    let mut now = eve.sync(Value::Null, json!([])).await["gyms"][0]["place"].clone();
    for round in 0..11 {
        let edits: Vec<Value> = (0..500)
            .map(|n| {
                let from = std::mem::replace(&mut now, json!(format!("P{}", n % 2)));
                json!({ "id": format!("e{round}-{n}"), "field": "place", "from": from, "to": now })
            })
            .collect();
        eve.post("/api/gyms/hall/edits", json!({ "edits": edits })).await;
    }
    assert_eq!(s.count("SELECT count(*) FROM gym_edits WHERE id = 'evas'"), 1, "Eva's change can no longer be found or undone");
}

// ---- broken and strange requests

#[tokio::test]
async fn broken_requests_get_a_plain_refusal() {
    let s = server();
    let eva = s.person("Eva");
    let bearer = format!("Bearer {}", eva.token);
    let h = [("content-type", "application/json"), ("x-svalo", "1"), ("authorization", bearer.as_str())];
    let deep = format!("{{\"v\":1,\"cursor\":null,\"changes\":[{}{}]}}", "[".repeat(100_000), "]".repeat(100_000));
    for body in ["", "{", "[]", "null", "{\"v\":1e999}", "\u{0}", &deep, &"x".repeat(600 << 10)] {
        for path in [
            "/api/sync",
            "/api/pair/finish",
            "/api/coach/accept",
            "/api/gyms",
            "/api/signin/finish",
            "/api/join/start",
            "/mcp",
            "/oauth/register",
            "/oauth/token",
        ] {
            let r = s.raw("POST", path, &h, body.to_owned()).await;
            assert!(!r.status.is_server_error(), "{path} {} for {:.20}", r.status, body);
        }
    }
    for path in [
        "/api/records/workout/%00/versions",
        "/api/records/users/x/versions",
        "/api/gyms/..%2f..%2fme/edits",
        "/api/coach/clients/%27%20OR%201=1--/templates",
    ] {
        assert!(eva.get(path).await.status.is_client_error(), "{path}");
    }
}
#[tokio::test]
async fn every_answer_carries_the_safety_headers() {
    let s = server();
    let eva = s.person("Eva");
    let mut all = vec![eva.get("/api/me").await, eva.get("/api/export").await, s.send("", "GET", "/api/me", Value::Null).await];
    all.push(s.raw("GET", "/api/nothing", &[], String::new()).await);
    all.push(s.raw("GET", "/oauth/authorize?client_id=x", &[], String::new()).await);
    for r in all {
        for (name, value) in [("cache-control", "no-store"), ("x-content-type-options", "nosniff"), ("referrer-policy", "no-referrer")] {
            assert_eq!(r.headers.get(name).map(|v| v.to_str().unwrap()), Some(value), "{name} at {}", r.status);
        }
    }
    let page = s.raw("GET", "/oauth/authorize?client_id=x", &[], String::new()).await;
    let policy = page.headers["content-security-policy"].to_str().unwrap().to_owned();
    for part in ["default-src 'none'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'"] {
        assert!(policy.contains(part), "{part} is missing in {policy}");
    }
    assert!(!policy.contains("unsafe"));
}
#[tokio::test]
async fn bringing_many_back_keeps_to_the_storage_limit() {
    let s = server();
    let eva = s.person("Eva");
    let text = "x".repeat(250 << 10);
    let mut ids = vec![];
    // saved and deleted again: the last content waits among the old versions
    for n in 0..75 {
        let id = format!("n{n}");
        let rev = eva.save("note", &id, 0, json!({ "text": text })).await;
        eva.sync(Value::Null, json!([{ "kind": "note", "id": id, "base": rev, "body": null }])).await;
        ids.push(json!({ "kind": "note", "id": id }));
    }
    let r = eva.post("/api/records/restore", json!({ "records": ids })).await;
    assert!(
        stored(&s) < 22 * MB as i64,
        "restoring everything at once ({}) grew one person to {} MB of 20",
        r.status,
        stored(&s) / MB as i64
    );
}
