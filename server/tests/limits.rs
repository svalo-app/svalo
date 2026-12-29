//! What is forgotten and when, and every number that nobody may exceed: exactly at the edge, and one past it.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use svalo_server::shared::time::now;

const DAY: i64 = 86_400_000;

fn notes(from: usize, to: usize) -> Vec<Value> {
    (from..to).map(|n| json!({ "kind": "note", "id": format!("n{n}"), "base": 0, "body": { "text": "x" } })).collect()
}
fn message(r: &Reply) -> String {
    r.fails("invalid")["error"]["message"].as_str().unwrap().to_owned()
}

// ---- forgotten by the hourly clean-up

/// Moves a time in the table so many days into the past, cleans up, and says how many rows are left.
async fn left(s: &Server, table: &str, column: &str, days: i64) -> i64 {
    s.sql(&format!("UPDATE {table} SET {column} = {}", now() - days * DAY));
    s.app.tidy().await;
    s.count(&format!("SELECT count(*) FROM {table}"))
}
#[tokio::test]
async fn sign_ins_end_after_180_days_without_use() {
    let s = server();
    s.person("Eva");
    assert_eq!(left(&s, "sessions", "used", 179).await, 1);
    assert_eq!(left(&s, "sessions", "used", 181).await, 0);
    assert_eq!(s.count("SELECT count(*) FROM users"), 1, "the person stays");
}
#[tokio::test]
async fn notices_are_kept_for_180_days() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let id = eva.coached_by(&jana, false).await;
    s.sql("DELETE FROM notices");
    let body = template("t", "Upper", &["dip"]);
    jana.send("PUT", &format!("/api/coach/clients/{id}/templates/t"), json!({ "base": 0, "body": body })).await.ok();
    assert_eq!(left(&s, "notices", "at", 179).await, 1);
    assert_eq!(left(&s, "notices", "at", 181).await, 0);
}
#[tokio::test]
async fn unused_invites_end_and_the_others_stay() {
    let s = server();
    s.invite("join", None, false);
    let left = s.count("SELECT expires FROM invites") - now();
    assert!((7 * DAY - 60_000..=7 * DAY).contains(&left), "a link lasts a week: {left}");
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM invites"), 1);
    s.sql(&format!("UPDATE invites SET expires = {}", now() - 1));
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM invites"), 0);
}
#[tokio::test]
async fn proposals_are_kept_for_30_days_after_the_decision() {
    let s = server();
    let eva = s.person("Eva");
    let key = eva.key(false).await;
    let ask = json!({ "name": "Upper", "reason": "why", "items": [{ "exercise": "dip", "sets": 3 }] });
    let made = s.tool(&key, "propose_template", ask).await;
    assert!(made.is_ok(), "{made:?}");
    // decided yesterday, though it was made long ago
    s.sql(&format!("UPDATE proposals SET state = 'dismissed', decided = {}, at = {}", now() - DAY, now() - 90 * DAY));
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM proposals"), 1);
    assert_eq!(left(&s, "proposals", "decided", 31).await, 0);
}
/// An app connects through the browser, a key is made by hand. Only the first ends by itself.
#[tokio::test]
async fn an_ai_app_that_never_came_back_is_forgotten_and_a_key_is_not() {
    let s = server();
    let eva = s.person("Eva");
    let key = eva.key(false).await;
    let old = now() - 31 * DAY;
    s.sql(&format!(
        "INSERT INTO ai_clients VALUES ('used', 'A', '[]', {old}), ('never', 'B', '[]', {old}), ('new', 'C', '[]', {});
         INSERT INTO ai_connections VALUES ('app', '{}', 'A', 'app', 'used', 0, {old}, NULL, 0);
         INSERT INTO ai_tokens VALUES (x'01', 'app', 'access', {}, NULL), (x'02', 'app', 'refresh', {}, NULL);",
        now() - 29 * DAY,
        eva.id,
        now() - 1000,
        now() + DAY
    ));
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM ai_tokens WHERE connection = 'app'"), 1, "it can still renew itself");
    assert_eq!(s.count("SELECT count(*) FROM ai_connections"), 2);
    assert_eq!(s.count("SELECT count(*) FROM ai_clients WHERE id IN ('used', 'new')"), 2);
    assert_eq!(s.count("SELECT count(*) FROM ai_clients"), 2, "nobody ever finished connecting with this one");
    s.sql(&format!("UPDATE ai_tokens SET expires = {} WHERE kind = 'refresh'", now() - 1000));
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM ai_connections WHERE kind = 'app'"), 0);
    s.tool(&key, "get_overview", json!({})).await.unwrap();
}
/// What the app added about the moment goes, the words stay.
#[tokio::test]
async fn details_of_a_message_are_kept_for_180_days() {
    let s = server();
    let eva = s.person("Eva");
    let body = json!({ "kind": "app", "text": "Nice", "app": {}, "seen": { "facts": { "screen": "home" } } });
    eva.send("PUT", "/api/feedback/aaaa-1111", body).await.ok();
    assert_eq!(left(&s, "feedback", "at", 179).await, 1);
    assert_eq!(s.count("SELECT count(*) FROM feedback WHERE seen IS NOT NULL"), 1);
    assert_eq!(left(&s, "feedback", "at", 181).await, 1);
    assert_eq!(s.count("SELECT count(*) FROM feedback WHERE seen IS NOT NULL"), 0);
}
/// For steps that let somebody in for good. Older than that, the passkey is asked for again.
#[tokio::test]
async fn a_used_passkey_counts_for_ten_minutes() {
    let s = server();
    let eva = s.person("Eva");
    let after = async |minutes: i64| {
        s.sql(&format!("UPDATE sessions SET passkey_at = {}", now() - minutes * 60_000));
        eva.post("/api/pair", json!({})).await
    };
    after(9).await.ok();
    after(11).await.fails("confirm");
    s.sql("UPDATE sessions SET passkey_at = NULL");
    eva.post("/api/pair", json!({})).await.fails("confirm");
}
#[tokio::test]
async fn a_pairing_code_says_that_it_lasts_five_minutes() {
    let s = server();
    let r = s.person("Eva").post("/api/pair", json!({})).await.ok();
    let left = r["expires"].as_i64().unwrap() - now();
    assert!((4 * 60_000..=5 * 60_000).contains(&left), "{left}");
}

/// After a hundred wrong keys in a minute nothing from that address is looked up any more, not even a right one.
#[tokio::test]
async fn a_hundred_wrong_keys_close_the_door_for_a_minute() {
    let s = server();
    let eva = s.person("Eva");
    let mut closed = false;
    // the count begins anew with every minute of the clock, which can happen in the middle: then once more
    for _ in 0..3 {
        let mut wrong = 0;
        while s.send("svalo_s_wrong", "GET", "/api/me", Value::Null).await.status == 401 {
            wrong += 1;
            assert!(wrong <= 200, "never closed");
        }
        closed = closed || eva.get("/api/me").await.status == 429;
    }
    assert!(closed);
    // whoever comes from elsewhere is not disturbed
    let bearer = format!("Bearer {}", eva.token);
    s.raw("GET", "/api/me", &[("authorization", &bearer), ("x-forwarded-for", "10.1.1.1")], String::new()).await.ok();
}

// ---- how much at once

#[tokio::test]
async fn five_hundred_changes_at_once_and_no_more() {
    let s = server();
    let eva = s.person("Eva");
    let sync = async |changes: Vec<Value>| eva.post("/api/sync", json!({ "v": 1, "cursor": null, "changes": changes })).await;
    assert!(message(&sync(notes(0, 501)).await).contains("500"));
    assert_eq!(s.count("SELECT count(*) FROM records"), 0, "nothing of a request that is refused");
    let r = sync(notes(0, 500)).await.ok();
    assert!(r["results"].as_array().unwrap().iter().all(|r| r["ok"] == true));
    assert_eq!(s.count("SELECT count(*) FROM records"), 500);
}
/// The deleted ones come in parts of 500, the latest first, and as many can be brought back at once.
#[tokio::test]
async fn deleted_ones_come_in_parts_and_go_back_in_parts() {
    let s = server();
    let eva = s.person("Eva");
    for from in [0, 500] {
        eva.sync(Value::Null, json!(notes(from, from + 500))).await;
    }
    eva.save("template", "t", 0, template("t", "Upper", &["dip"])).await;
    s.sql(
        "INSERT INTO versions SELECT user, kind, id, rev, body, by, at, at FROM records;
         UPDATE users SET seq = seq + 2000;
         UPDATE records SET body = NULL, rev = rev + 2000;",
    );
    let list = async |more: String| eva.get(&format!("/api/records/deleted?{more}")).await.ok();
    let (mut ids, mut before) = (vec![], String::new());
    for last in [false, false, true] {
        let part = list(before).await;
        let rows = part["deleted"].as_array().unwrap().clone();
        assert_eq!(part["more"], !last, "{} rows", rows.len());
        before = format!("before={}", rows.last().unwrap()["rev"]);
        ids.extend(rows.into_iter().map(|r| (r["rev"].as_i64().unwrap(), r["kind"].clone(), r["id"].clone())));
    }
    assert_eq!(ids.len(), 1001, "each once");
    assert!(ids.windows(2).all(|w| w[0].0 > w[1].0), "the latest first");
    assert_eq!(list("kind=template".into()).await["deleted"].as_array().unwrap().len(), 1);
    let back = |n: usize| json!({ "records": ids[..n].iter().map(|(_, kind, id)| json!({ "kind": kind, "id": id })).collect::<Vec<_>>() });
    message(&eva.post("/api/records/restore", back(501)).await);
    eva.post("/api/records/restore", back(500)).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM records WHERE body IS NOT NULL"), 500);
}
#[tokio::test]
async fn fifty_old_versions_of_a_record_are_kept() {
    let s = server();
    let eva = s.person("Eva");
    let mut rev = 0;
    for n in 0..53 {
        rev = eva.save("note", "dip", rev, json!({ "text": format!("{n}") })).await;
    }
    let all = eva.get("/api/records/note/dip/versions").await.ok()["versions"].clone();
    let texts: Vec<i64> = all.as_array().unwrap().iter().map(|v| v["body"]["text"].as_str().unwrap().parse().unwrap()).collect();
    assert_eq!(texts, (2..53).rev().collect::<Vec<i64>>(), "the one that counts and the 50 before it");
}
/// Large ones come in parts of about 1 MB.
#[tokio::test]
async fn large_deleted_ones_come_in_parts_as_well() {
    let s = server();
    let eva = s.person("Eva");
    s.sql(&format!(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 15)
         INSERT INTO versions SELECT '{0}', 'note', 'n' || i, i, json_object('text', printf('%.*c', 100000, 'x')), 'me', i, i FROM n;
         INSERT INTO records (user, kind, id, rev, base, body, by, at) SELECT '{0}', 'note', id, rev + 100, 0, NULL, 'me', at FROM versions;",
        eva.id
    ));
    let first = eva.get("/api/records/deleted").await.ok();
    assert_eq!((first["deleted"].as_array().unwrap().len(), &first["more"]), (10, &json!(true)));
    let rest = eva.get(&format!("/api/records/deleted?before={}", first["deleted"][9]["rev"])).await.ok();
    assert_eq!((rest["deleted"].as_array().unwrap().len(), &rest["more"]), (5, &json!(false)));
}
/// Of a record with many large versions the newest 4 MB are shown.
#[tokio::test]
async fn a_long_list_of_large_versions_is_cut() {
    let s = server();
    let eva = s.person("Eva");
    eva.save("note", "dip", 0, json!({ "text": "x" })).await;
    s.sql(&format!(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 40)
         INSERT INTO versions SELECT '{}', 'note', 'dip', -i, json_object('text', printf('%.*c', 200000, 'x')), 'me', i, i FROM n;",
        eva.id
    ));
    let list = eva.get("/api/records/note/dip/versions").await.ok()["versions"].as_array().unwrap().clone();
    assert_eq!((list.len(), &list[20]["rev"]), (21, &json!(-20)));
}
/// When there is no more room, the oldest versions go, about 1 MB more than needed, and not a year of them.
#[tokio::test]
async fn only_as_much_as_needed_is_pushed_out() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let id = eva.coached_by(&jana, false).await;
    let fill = |by: &str, rows: i64, rev: i64| {
        s.sql(&format!(
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < {rows})
             INSERT INTO versions SELECT '{}', 'template', '{by}' || i, {rev} + i, json_object('pad', printf('%.*c', 99980, 'x')), '{by}', i, i FROM n;
             UPDATE users SET seq = 10000;",
            eva.id
        ));
    };
    let kept = |by: &str| {
        (
            s.count(&format!("SELECT count(*) FROM versions WHERE by = '{by}'")),
            s.count(&format!("SELECT min(at) FROM versions WHERE by = '{by}'")),
        )
    };
    // a coach: 4 MB, which 42 of these fill
    fill("coach", 44, 1000);
    let body = template("t", "Upper", &["dip"]);
    jana.send("PUT", &format!("/api/coach/clients/{id}/templates/t"), json!({ "base": 0, "body": body })).await.ok();
    let (rows, oldest) = kept("coach");
    // 44 * 0.1 = 4.4 MB, down to 4.19 - 1.05 = 3.15 MB
    assert_eq!((rows, oldest), (31, 14), "the oldest 13 make room");
    // the person: 20 MB together
    fill("me", 190, 2000);
    eva.save("note", "dip", 0, json!({ "text": "x" })).await;
    let (theirs, own) = (kept("coach").0, kept("me").0);
    // (190 + 31) * 0.1 = 22.1 MB, down to 20.97 - 1.05 = 19.9 MB
    assert_eq!(theirs + own, 199, "{theirs} of the coach, {own} own");
}

/// Templates that count now are never pushed out, so there a coach who has used up 4 MB is refused.
#[tokio::test]
async fn a_coach_with_four_megabytes_of_templates_is_refused() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let id = eva.coached_by(&jana, false).await;
    s.sql(&format!(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 21)
         INSERT INTO records (user, kind, id, rev, base, body, by, at) SELECT '{}', 'template', 'c' || i, i, 0, json_object('pad', printf('%.*c', 200000, 'x')), 'coach', i FROM n;
         UPDATE users SET seq = 100;",
        eva.id
    ));
    let body = template("t", "Upper", &["dip"]);
    let r = jana.send("PUT", &format!("/api/coach/clients/{id}/templates/t"), json!({ "base": 0, "body": body })).await;
    assert!(message(&r).contains("by coaches"));
    eva.save("template", "mine", 0, template("mine", "Lower", &["dip"])).await;
    assert_eq!(s.count("SELECT count(*) FROM records"), 22);
}

/// Everything was deleted by mistake, and nearly all the room is in use: bringing it back must not push out what is still to come.
#[tokio::test]
async fn twenty_megabytes_come_back_in_one_step() {
    let s = server();
    let eva = s.person("Eva");
    s.sql(&format!(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 103)
         INSERT INTO versions SELECT '{0}', 'workout', 'w' || i, i, json_object('text', printf('%.*c', 200000, 'x')), 'me', i, i FROM n;
         INSERT INTO records (user, kind, id, rev, base, body, by, at) SELECT '{0}', 'workout', id, rev + 100, 0, NULL, 'me', at FROM versions;
         UPDATE users SET seq = 1000;",
        eva.id
    ));
    let all: Vec<Value> = (1..=103).map(|n| json!({ "kind": "workout", "id": format!("w{n}") })).collect();
    let r = eva.post("/api/records/restore", json!({ "records": all })).await.ok();
    assert!(r["results"].as_array().unwrap().iter().all(|r| r["ok"] == true), "{r}");
    assert_eq!(s.count("SELECT count(*) FROM records WHERE octet_length(body) > 200000"), 103);
}
#[tokio::test]
async fn an_id_has_200_characters_at_most() {
    let s = server();
    let eva = s.person("Eva");
    let put = |id: String| json!({ "kind": "note", "id": id, "base": 0, "body": { "text": "x" } });
    let r = eva.sync(Value::Null, json!([put("a".repeat(200)), put("a".repeat(201)), put("a".repeat(300)), put(String::new())])).await;
    let ok: Vec<bool> = r["results"].as_array().unwrap().iter().map(|r| r["ok"] == true).collect();
    assert_eq!(ok, [true, false, false, false]);
}

// ---- shared gyms

#[tokio::test]
async fn a_gym_has_room_for_500_parts_and_50_bars() {
    let s = server();
    let eva = s.person("Eva");
    let share = async |id: &str, parts: usize, bars: usize| {
        let numbers = |n: usize| (0..n).map(|i| (format!("p{i}"), json!(1))).collect::<serde_json::Map<String, Value>>();
        let answers: serde_json::Map<String, Value> = (0..parts).map(|i| (format!("p{i}"), json!("here"))).collect();
        let bars: Vec<Value> = (0..bars).map(|i| json!({ "id": format!("b{i}"), "part": "barbell", "kg": 20 })).collect();
        let gym = json!({ "id": id, "name": "Mine", "answers": answers, "bars": bars, "empty": numbers(parts), "ratio": numbers(parts) });
        eva.post("/api/gyms", json!({ "gym": gym })).await
    };
    share("full", 500, 50).await.ok();
    assert!(message(&share("parts", 501, 0).await).contains("too many"));
    assert!(message(&share("bars", 0, 51).await).contains("too many"));
    // one more of each by an edit is refused alone, the others count
    let edit = |id: &str, field: &str, to: Value| json!({ "id": id, "field": field, "key": "more", "from": null, "to": to });
    let edits = [
        edit("e1", "part", json!("here")),
        edit("e2", "bar", json!({ "part": "barbell", "kg": 20 })),
        edit("e3", "empty", json!(1)),
        edit("e4", "ratio", json!(1)),
        json!({ "id": "e5", "field": "name", "from": "Mine", "to": "Ours" }),
    ];
    let r = eva.post("/api/gyms/full/edits", json!({ "edits": edits })).await.ok();
    let ok: Vec<bool> = r["results"].as_array().unwrap().iter().map(|r| r["ok"] == true).collect();
    assert_eq!(ok, [false, false, false, false, true]);
    assert_eq!(r["gym"]["name"], "Ours");
}
#[tokio::test]
async fn five_hundred_edits_at_once_and_no_more() {
    let s = server();
    let eva = s.person("Eva");
    let edits = |n: usize| {
        let all = (0..n).map(|i| json!({ "id": format!("e{i}"), "field": "ratio", "key": format!("p{i}"), "from": null, "to": 2 }));
        json!({ "edits": all.collect::<Vec<_>>() })
    };
    message(&eva.post("/api/gyms/hall/edits", edits(501)).await);
    assert_eq!(s.count("SELECT count(*) FROM gym_edits"), 0);
    let r = eva.post("/api/gyms/hall/edits", edits(500)).await.ok();
    assert_eq!(r["results"].as_array().unwrap().len(), 500);
}
/// Of one person the last thousand are kept, and the very first, which says who added the gym.
#[tokio::test]
async fn a_thousand_edits_of_one_person_are_kept() {
    let s = server();
    let eva = s.person("Eva");
    eva.post("/api/gyms", json!({ "gym": { "id": "evas", "name": "N" } })).await.ok();
    s.sql(&format!(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1100)
         INSERT INTO gym_edits (id, gym, user, at, field, was, now) SELECT 'e' || i, 'evas', '{}', i, 'place', 'null', 'null' FROM n",
        eva.id
    ));
    eva.post("/api/gyms/evas/edits", json!({ "edits": [{ "id": "last", "field": "name", "from": "N", "to": "M" }] })).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM gym_edits WHERE field = 'removed'"), 1);
    assert_eq!(s.count("SELECT count(*) FROM gym_edits"), 1001);
    assert_eq!(s.count("SELECT count(*) FROM gym_edits WHERE id IN ('last', 'e1100', 'e102')"), 3);
}
#[tokio::test]
async fn twenty_new_gyms_of_one_person_in_90_days_and_200_together() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let share = async |p: &Person<'_>, id: String| p.post("/api/gyms", json!({ "gym": { "id": id, "name": "N" } })).await;
    for n in 0..20 {
        share(&eva, format!("e{n}")).await.ok();
    }
    assert!(message(&share(&eva, "e20".into()).await).contains("lately"));
    s.sql(&format!("UPDATE gym_edits SET at = {}", now() - 89 * DAY));
    message(&share(&eva, "e20".into()).await);
    s.sql(&format!("UPDATE gym_edits SET at = {}", now() - 91 * DAY));
    share(&eva, "e20".into()).await.ok();
    // with the gym of all tests these are 22
    s.sql(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 177)
         INSERT INTO gyms SELECT 'x' || i, 1000 + i, json_object('id', 'x' || i, 'name', 'N', 'removed', json('false')) FROM n",
    );
    share(&petr, "p1".into()).await.ok();
    assert!(message(&share(&petr, "p2".into()).await).contains("too many"));
    // one that was taken away gives its place back
    let undo = json!({ "edits": [{ "id": "gone", "field": "removed", "from": false, "to": true }] });
    petr.post("/api/gyms/x1/edits", undo.clone()).await.ok();
    assert!(message(&share(&petr, "p2".into()).await).contains("too many"), "one voice only waits");
    let undo = json!({ "edits": [{ "id": "gone too", "field": "removed", "from": false, "to": true }] });
    eva.post("/api/gyms/x1/edits", undo).await.ok();
    share(&petr, "p2".into()).await.ok();
}
/// The people of one AI service all come from its addresses. One of them with wrong keys must not close it for the others.
#[tokio::test]
async fn wrong_ai_keys_close_nothing_for_a_good_one() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let (good, paused) = (eva.key(false).await, petr.key(false).await);
    s.sql(&format!("UPDATE users SET paused = 1 WHERE id = '{}'", petr.id));
    let ask = async |key: &str| s.mcp(key, "ping", json!({})).await.status.as_u16();
    // more than enough for two minutes of the clock, in case one ends in the middle
    let stops = async |key: &str, times: usize| {
        let mut stopped = false;
        for _ in 0..times {
            stopped |= ask(key).await == 429;
        }
        stopped
    };
    assert!(stops("svalo_wrong", 250).await && stops("", 700).await, "wrong ones are still stopped");
    // a good one has a limit of its own, and so has one of a paused account
    assert_eq!((ask(&good).await, ask(&paused).await), (200, 403));
    assert!(stops(&good, 260).await && stops(&paused, 260).await);
}
