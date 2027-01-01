//! A stranger, the owner, a coach without the history, an AI key and nobody at all try every address
//! with every id that belongs to Anna. Nothing of hers may change, and nothing of hers may be read.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use std::collections::{BTreeMap, BTreeSet};
use svalo_server::shared::time::now;

const TABLES: &[(&str, &str)] = &[
    ("users", "id, name, owner, paused"),
    ("records", "kind, id, rev, body, by"),
    ("versions", "kind, id, rev, body"),
    ("sessions", "id, device, passkey_at, proof"),
    ("passkeys", "id, name"),
    ("spare_keys", "hash"),
    ("emails", "address, shut"),
    ("passwords", "hash"),
    ("invites", "kind, history, weight, stopped, n"),
    ("coaches", "id, history, weight, hurts_since"),
    ("ai_connections", "id, name, history, weight"),
    ("proposals", "id, state, name"),
    ("feedback", "id, text, done"),
    ("friends", "id"),
    ("hevy_keys", "sealed"),
    ("later", "id, what, arg"),
    ("notices", "id, kind, read, undone"),
    ("gym_hidden", "id, against"),
    ("gym_reports", "id, text, done"),
];
fn dump(s: &Server, anna: &str, skip: &[&str]) -> BTreeMap<String, Vec<String>> {
    s.app
        .db
        .now(|t| {
            let mut all = BTreeMap::new();
            for (table, cols) in TABLES.iter().filter(|(t, _)| !skip.contains(t)) {
                let who = match *table {
                    "users" => "id",
                    "coaches" => "person",
                    _ => "user",
                };
                let mut q = t.prepare(&format!("SELECT {cols} FROM {table} WHERE {who} = ?1"))?;
                let n = q.column_count();
                let mut rows: Vec<String> = q
                    .query_map([anna], |r| Ok((0..n).map(|i| format!("{:?}|", r.get_ref(i).unwrap())).collect::<String>()))?
                    .collect::<Result<_, _>>()?;
                rows.sort();
                all.insert((*table).to_owned(), rows);
            }
            Ok(all)
        })
        .unwrap()
}
const ROUTES: &str = include_str!("matrix_routes.txt");

struct World {
    ids: Vec<String>,
    anna: String,
    room_pass: String,
    access: String,
}
async fn world(s: &Server, coach: &Person<'_>) -> World {
    let anna = s.person("Anna");
    let t0 = now() - 3_600_000;
    s.sql(&format!("UPDATE sessions SET device = 'SECRET-device' WHERE user = '{}'", anna.id));
    let mut w = workout("wo-anna-1", t0, "bench-press");
    w["name"] = json!("SECRET-workout");
    w["hurt"] = json!(["knee"]);
    let mut tpl = template("tpl-anna-1", "SECRET-template", &["bench-press"]);
    anna.save("workout", "wo-anna-1", 0, w).await;
    let r = anna.save("template", "tpl-anna-1", 0, tpl.clone()).await;
    tpl["name"] = json!("SECRET-template-2");
    anna.save("template", "tpl-anna-1", r, tpl).await;
    anna.save("note", "note-anna-1", 0, json!({ "text": "SECRET-note" })).await;
    anna.save("gym", "gym-anna-1", 0, json!({ "id": "gym-anna-1", "name": "SECRET-home", "place": "SECRET-street 5", "answers": {} }))
        .await;
    anna.save("run", "run-anna-1", 0, json!({ "at": t0, "kind": "SECRET-run" })).await;
    let key = anna.post("/api/ai/keys", json!({ "name": "SECRET-ai", "history": true, "weight": true })).await.ok();
    let plan = json!({ "name": "SECRET-proposal", "items": [{ "exercise": "bench-press", "sets": 3 }], "reason": "SECRET-reason" });
    s.tool(key["key"].as_str().unwrap(), "propose_workout", plan).await.unwrap();
    anna.send("PUT", "/api/feedback/feedback-anna-1", json!({ "kind": "app", "about": "idea", "text": "SECRET-feedback" })).await.ok();
    let access = anna.coached_by(coach, false).await;
    // a second coach whose saved template gives a notice with undo
    let ben = s.person("Ben");
    let bens = anna.coached_by(&ben, true).await;
    let n = ben.number(&bens, "tpl-anna-1").await;
    ben.send(
        "PUT",
        &format!("/api/coach/clients/{bens}/templates/tpl-anna-1"),
        json!({ "base": n, "body": template("tpl-anna-1", "SECRET-coached", &["pull-up"]) }),
    )
    .await
    .ok();
    anna.post("/api/coach/invites", json!({ "history": true })).await.ok();
    let gym = json!({ "gym": { "id": "g-anna", "name": "Annas gym", "answers": { "rack": "here" } } });
    anna.post("/api/gyms", gym).await.ok();
    ben.post("/api/gyms", json!({ "gym": { "id": "g-ben", "name": "Bens gym", "answers": { "rack": "here" } } })).await.ok();
    anna.send("PUT", "/api/gym-reports/report-anna-1", json!({ "gym": "g-ben", "why": "other", "text": "SECRET-report" })).await.ok();
    let hidden = anna.post("/api/gym-hidden", json!({ "gym": "g-ben" })).await.ok();
    let (room, pass) = ("Room-anna_aaaaaa", "p".repeat(43));
    anna.send("PUT", &format!("/api/rooms/{room}"), json!({ "pass": pass })).await.ok();
    s.send(&pass, "PUT", &format!("/api/rooms/{room}/phones/Phone-anna_aaaaa"), json!({ "data": "SECRET-room" })).await.ok();
    let me = &anna.id;
    s.sql(&format!(
        "INSERT INTO passkeys (id, user, name, data, created) VALUES ('passkey-anna', '{me}', 'SECRET-passkey', '{{}}', 1);
         INSERT INTO spare_keys (hash, user, created) VALUES (x'{}', '{me}', 1);
         INSERT INTO emails (user, address, since) VALUES ('{me}', 'secret-mail@example.com', 1);
         INSERT INTO later (id, user, what, arg, device, at, due) VALUES ('later-anna', '{me}', 'spare', '', 'SECRET-device', 1, 99999999999999);
         INSERT INTO returns (id, user, how, device, at, until, state, seq) VALUES ('return-anna', '{me}', 'spare', 'SECRET-device', 1, 99999999999999, 'new', 0),
            ('refused-anna', '{me}', 'spare', 'SECRET-device', 1, 99999999999999, 'refused', 0);
         INSERT INTO friends (user, id, minutes, since) VALUES ('{me}', 'friend-anna', 0, 1);",
        "ab".repeat(32)
    ));
    let text = |sql: &str| -> Vec<String> {
        s.app
            .db
            .now(|t| Ok(t.prepare(sql)?.query_map([], |r| r.get::<_, rusqlite::types::Value>(0))?.collect::<Result<Vec<_>, _>>()?))
            .unwrap()
            .into_iter()
            .map(|v| match v {
                rusqlite::types::Value::Text(t) => t,
                rusqlite::types::Value::Integer(i) => i.to_string(),
                v => format!("{v:?}"),
            })
            .collect()
    };
    let mut ids: BTreeSet<String> = [
        "wo-anna-1",
        "tpl-anna-1",
        "note-anna-1",
        "gym-anna-1",
        "run-anna-1",
        "feedback-anna-1",
        "g-anna",
        "report-anna-1",
        room,
        "Phone-anna_aaaaa",
        "passkey-anna",
        "later-anna",
        "return-anna",
        "refused-anna",
        "friend-anna",
    ]
    .iter()
    .map(|s| (*s).to_owned())
    .collect();
    ids.insert(hidden["id"].as_str().unwrap().into());
    ids.insert(key["id"].as_str().unwrap().into());
    ids.insert(anna.id.clone());
    for sql in [
        "SELECT id FROM sessions",
        "SELECT id FROM coaches",
        "SELECT id FROM proposals",
        "SELECT id FROM notices",
        "SELECT n FROM feedback",
        "SELECT n FROM gym_reports",
        "SELECT id FROM gym_edits WHERE gym = 'g-anna'",
    ] {
        ids.extend(text(&format!(
            "{sql} {} ",
            if sql.contains("gym = ") {
                "".into()
            } else if sql.contains("coaches") {
                format!("WHERE person = '{me}'")
            } else {
                format!("WHERE user = '{me}'")
            }
        )));
    }
    World { ids: ids.into_iter().collect(), anna: anna.id.clone(), room_pass: pass, access }
}
fn body(method: &str, path: &str, id: &str) -> Value {
    if method == "GET" || method == "DELETE" {
        return Value::Null;
    }
    if path.ends_with("/feedback/{id}") {
        return json!({ "kind": "app", "about": "idea", "text": "x" });
    }
    if path == "/api/sync" {
        return json!({ "v": 1, "cursor": null, "gyms": [id], "changes": [{ "kind": "template", "id": id, "base": 1, "body": null }, { "kind": "workout", "id": id, "base": 1, "body": null }] });
    }
    if path == "/api/records/restore" {
        return json!({ "records": [{ "kind": "template", "id": id }, { "kind": "workout", "id": id }] });
    }
    if path.contains("/restore") {
        return json!({ "rev": 1 });
    }
    if path == "/api/gym-hidden" {
        return json!({ "gym": id });
    }
    if path.ends_with("/edits") {
        return json!({ "edits": [{ "id": id, "field": "part", "key": "rack", "from": "here", "to": "gone" }] });
    }
    if path == "/api/gym-reports/{id}" && method == "PUT" {
        return json!({ "gym": "g-anna", "edit": id, "why": "ad", "text": "x" });
    }
    if path == "/api/gyms" {
        return json!({ "gym": { "id": id, "name": "Mine", "answers": {} }, "anyway": true });
    }
    json!({ "id": id, "ids": [id], "code": id, "flow": id, "invite": id, "name": "Eve was here", "device": "Eve", "history": true, "weight": true, "hurts": true,
        "base": 1, "body": template("tpl-anna-1", "Eve", &["pull-up"]), "done": true, "again": true, "what": "remove", "pass": "q".repeat(43), "data": "AAAA", "edit": id,
        "up_to": 9_999_999, "upTo": 9_999_999, "last": 9_999_999, "before": 9_999_999, "to": "https://elsewhere.example.com", "delete": true, "value": "A".repeat(43),
        "address": "secret-mail@example.com", "password": "correct horse battery staple", "challenge": "c".repeat(43), "secret": id, "version": "1", "sharing": true, "offset": 0,
        "inviting": "everyone", "news": true, "allow": true, "key": "k".repeat(20), "workout": {}, "as": id })
}
#[derive(Clone, Copy, PartialEq, Debug)]
enum As {
    Stranger,
    Owner,
    Coach,
    Ai,
    Nobody,
    Pass,
}

async fn attack(who: As) {
    let s = server();
    let coach = s.person("Carl");
    let w = world(&s, &coach).await;
    // What the owner may do on purpose: read feedback and reports, and act on them
    let skip: &[&str] = match who {
        As::Owner => &["feedback", "gym_reports", "notices"],
        _ => &["notices"],
    };
    let before = dump(&s, &w.anna, skip);
    let notices = |s: &Server| {
        s.count(&format!("SELECT count(*) * 1000 + sum(read) * 10 + sum(undone) FROM notices WHERE user = '{}' AND kind IN ('coach_edit', 'coach_new', 'coach_joined', 'ai_joined')", w.anna))
    };
    let told = notices(&s);
    let ai = s.person("Aida").key(true).await;
    let mut limited = 0;
    let (mut tried, mut good) = (0, BTreeMap::<String, usize>::new());
    for line in ROUTES.lines() {
        let (method, path) = line.split_once(' ').unwrap();
        let holes = path.matches('{').count();
        let one: Vec<&String> = w.ids.iter().collect();
        let nothing = String::from("-");
        let two: Vec<&String> = if holes == 2 { one.clone() } else { vec![&nothing] };
        for a in &one {
            for b in &two {
                if who == As::Coach && path.starts_with("/api/coach/clients/{id}") && *a == &w.access && method != "GET" {
                    continue; // a coach writes templates and may step down
                }
                let mut parts = path.split('/').map(|p| p.to_owned()).collect::<Vec<_>>();
                let mut n = 0;
                for p in &mut parts {
                    if p.starts_with('{') {
                        *p = if n == 0 { a.to_string() } else { b.to_string() };
                        if p.is_empty() {
                            *p = "-".into()
                        }
                        n += 1;
                    }
                }
                let to = parts.join("/").replace("{kind}", "template");
                let eve = s.person("Eve");
                let token = match who {
                    As::Coach => eve.token.clone(),
                    As::Ai => ai.clone(),
                    As::Nobody => String::new(),
                    As::Pass => w.room_pass.clone(),
                    _ => eve.token.clone(),
                };
                if who == As::Owner {
                    s.sql(&format!("UPDATE users SET owner = 1 WHERE id = '{}'", eve.id));
                }
                if who == As::Coach && path == "/api/me" && method == "DELETE" {
                    continue; // the access goes with the coach, as it should
                }
                if who == As::Coach {
                    // a new account in the coach's place each time, or the limits per person would answer instead
                    s.sql(&format!("UPDATE coaches SET coach = '{}' WHERE id = '{}'", eve.id, w.access));
                }
                let bearer = format!("Bearer {token}");
                let from = format!("10.{}.{}.{}", tried >> 16 & 255, tried >> 8 & 255, tried & 255);
                let mut h = vec![("content-type", "application/json"), ("x-svalo", "1"), ("x-forwarded-for", from.as_str())];
                if !token.is_empty() {
                    h.push(("authorization", &bearer));
                }
                let b = body(method, path, a);
                let r = s.raw(method, &to, &h, if b.is_null() { String::new() } else { b.to_string() }).await;
                tried += 1;
                limited += usize::from(r.status == 429);
                if r.status.is_success() {
                    *good.entry(line.to_owned()).or_default() += 1;
                }
                assert!(!r.status.is_server_error(), "{who:?} {method} {to}: {} {}", r.status, r.text);
                let low = r.text.to_lowercase();
                let mut leak = low.contains("secret-");
                if leak && who == As::Owner && (path.starts_with("/api/feedback/all") || path == "/api/gym-reports") {
                    leak = low.replace("secret-feedback", "").replace("secret-report", "").contains("secret-");
                }
                if leak && who == As::Coach && path.ends_with("/templates") && *a == &w.access {
                    leak = [
                        "secret-workout",
                        "secret-home",
                        "secret-street",
                        "secret-note",
                        "secret-run",
                        "secret-ai",
                        "secret-pro",
                        "secret-rea",
                        "secret-feed",
                        "secret-dev",
                        "secret-mail",
                    ]
                    .iter()
                    .any(|m| low.contains(m));
                }
                if leak && who == As::Pass && path.contains("/rooms/") {
                    leak = low.replace("secret-room", "").contains("secret-");
                }
                assert!(!leak, "READ {who:?} {method} {to}: {}", r.text);
                if who == As::Owner {
                    s.sql(&format!("UPDATE users SET owner = 0 WHERE id = '{}'", eve.id));
                }
            }
        }
        let after = dump(&s, &w.anna, skip);
        assert_eq!(before, after, "CHANGED {who:?} {line}");
        assert_eq!(told, notices(&s), "NOTICES {who:?} {line}");
    }
    println!("{who:?}: {tried} requests, {limited} stopped by a limit, {} ids; answered with success: {good:?}", w.ids.len());
}
#[tokio::test]
async fn stranger() {
    attack(As::Stranger).await;
}
#[tokio::test]
async fn owner() {
    attack(As::Owner).await;
}
#[tokio::test]
async fn coach_without_history() {
    attack(As::Coach).await;
}
#[tokio::test]
async fn ai_key() {
    attack(As::Ai).await;
}
#[tokio::test]
async fn nobody() {
    attack(As::Nobody).await;
}
#[tokio::test]
async fn room_pass() {
    attack(As::Pass).await;
}
