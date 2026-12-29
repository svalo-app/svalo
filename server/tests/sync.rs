//! Phones that log offline and connect late (code rule T1).
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use std::collections::BTreeMap;

async fn second_device<'a>(eva: &Person<'a>) -> Person<'a> {
    let code = eva.post("/api/pair", json!({})).await.ok()["code"].clone();
    let token =
        eva.server.send("", "POST", "/api/pair/finish", json!({ "code": code, "device": "Second", "token": true })).await.ok()["token"]
            .as_str()
            .unwrap()
            .to_owned();
    Person { server: eva.server, id: eva.id.clone(), token }
}

#[tokio::test]
async fn a_workout_reaches_the_other_phone_unchanged() {
    let s = server();
    let eva = s.person("Eva");
    let b = second_device(&eva).await;
    let w = workout("w1", 1_700_000_000_000, "pull-up~grip:shoulder width");
    let first = eva.sync(Value::Null, json!([{ "kind": "workout", "id": "w1", "base": 0, "body": w }])).await;
    assert_eq!(first["records"], json!([]), "its own change does not come back");
    let got = b.sync(Value::Null, json!([])).await;
    assert_eq!(got["records"][0]["body"], w); // unknown fields included
    assert_eq!(got["records"][0]["by"], "me");
    assert_eq!(b.sync(got["cursor"].clone(), json!([])).await["records"], json!([]));
}
#[tokio::test]
async fn an_outdated_change_is_refused_with_the_newer_version_beside_it() {
    let s = server();
    let eva = s.person("Eva");
    let b = second_device(&eva).await;
    let rev = eva.save("template", "t", 0, template("t", "First", &["dip"])).await;
    b.save("template", "t", rev, template("t", "From B", &["dip"])).await;
    let r = eva.sync(Value::Null, json!([{ "kind": "template", "id": "t", "base": rev, "body": template("t", "From A", &["dip"]) }])).await;
    assert_eq!(r["results"][0]["code"], "conflict");
    assert_eq!(r["results"][0]["current"]["body"]["name"], "From B");
    // the app's rule: the phone's version again, on top of the one it now knows
    eva.save("template", "t", r["results"][0]["current"]["rev"].as_i64().unwrap(), template("t", "From A", &["dip"])).await;
    let names: Vec<_> = eva.get("/api/records/template/t/versions").await.ok()["versions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v["body"]["name"].clone())
        .collect();
    assert_eq!(names, ["From A", "From B", "First"], "nothing is lost");
}
#[tokio::test]
async fn sending_again_after_a_lost_answer_is_harmless() {
    let s = server();
    let eva = s.person("Eva");
    let change = json!([{ "kind": "note", "id": "dip", "base": 0, "body": { "text": "a" } }]);
    let a = eva.sync(Value::Null, change.clone()).await;
    let b = eva.sync(Value::Null, change).await;
    assert_eq!(a["results"], b["results"]);
    // the answer was lost and the person went on writing, still on the old base
    let c = eva.sync(Value::Null, json!([{ "kind": "note", "id": "dip", "base": 0, "body": { "text": "ab" } }])).await;
    assert_eq!(c["results"][0]["ok"], true);
    // but from another device the same base is outdated
    let d = second_device(&eva).await.sync(Value::Null, json!([{ "kind": "note", "id": "dip", "base": 0, "body": { "text": "x" } }])).await;
    assert_eq!(d["results"][0]["code"], "conflict");
}
#[tokio::test]
async fn deleting_reaches_others_and_can_be_taken_back() {
    let s = server();
    let eva = s.person("Eva");
    let b = second_device(&eva).await;
    let rev = eva.save("workout", "w1", 0, workout("w1", 1, "dip")).await;
    let cursor = b.sync(Value::Null, json!([])).await["cursor"].clone();
    eva.save("workout", "w1", rev, Value::Null).await;
    let r = b.sync(cursor, json!([])).await;
    assert_eq!((&r["records"][0]["id"], &r["records"][0]["body"]), (&json!("w1"), &Value::Null));
    assert_eq!(
        second_device(&eva).await.sync(Value::Null, json!([])).await["records"],
        json!([]),
        "a new phone does not hear of deleted things"
    );
    let back = eva.post("/api/records/workout/w1/restore", json!({ "rev": rev })).await.ok();
    assert_eq!(back["body"]["id"], "w1");
    eva.post("/api/records/workout/w1/restore", json!({ "rev": 99 })).await.fails("not_found");
    // a favourite switched off and on again, by a phone that forgot the number
    let f = eva.save("favourite", "dip", 0, json!({})).await;
    eva.save("favourite", "dip", f, Value::Null).await;
    eva.save("favourite", "dip", 0, json!({})).await;
}
#[tokio::test]
async fn nobody_sees_or_reaches_someone_elses_records() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let rev = eva.save("note", "dip", 0, json!({ "text": "mine" })).await;
    assert_eq!(petr.sync(Value::Null, json!([])).await["records"], json!([]));
    petr.get("/api/records/note/dip/versions").await.fails("not_found");
    petr.post("/api/records/note/dip/restore", json!({ "rev": rev })).await.fails("not_found");
    petr.save("note", "dip", 0, json!({ "text": "his" })).await; // the same id is a different record
    assert_eq!(eva.sync(Value::Null, json!([])).await["records"][0]["body"]["text"], "mine");
    // Eva's place in her records tells Petr nothing
    let cursor = eva.sync(Value::Null, json!([])).await["cursor"].clone();
    assert!(!petr.sync(cursor, json!([])).await.to_string().contains("mine"));
}
#[tokio::test]
async fn one_bad_change_does_not_hold_up_the_others() {
    let s = server();
    let r = s.person("Eva").sync(Value::Null, json!([
        { "kind": "shoe", "id": "x", "base": 0, "body": {} }, { "kind": "note", "id": "", "base": 0, "body": {} }, { "kind": "note", "id": "x", "base": 0, "body": "text" },
        { "kind": "settings", "id": "other", "base": 0, "body": {} }, { "kind": "note", "id": "big", "base": 0, "body": { "text": "x".repeat(300_000) } }, { "kind": "note", "id": "good", "base": 0, "body": {} }])).await;
    let codes: Vec<_> = r["results"].as_array().unwrap().iter().map(|r| r["code"].as_str().unwrap_or("ok")).collect();
    assert_eq!(codes, ["invalid", "invalid", "invalid", "invalid", "invalid", "ok"]);
}
#[tokio::test]
async fn an_app_from_another_time_hears_who_is_too_old() {
    let s = server();
    let eva = s.person("Eva");
    let known = s.send("", "GET", "/api/health", Value::Null).await.ok()["sync"].clone();
    assert_eq!(known, json!([1, 1]));
    // all the rest of it may look different, also what has the same name
    let r =
        eva.post("/api/sync", json!({ "v": 2, "something": "new", "cursor": { "at": 1 }, "changes": "none" })).await.fails("update_server");
    assert_eq!(r["error"]["sync"], known);
    let r = eva.post("/api/sync", json!({ "v": 0 })).await.fails("update_app");
    assert_eq!(r["error"]["sync"], known);
    for odd in [json!({}), json!({ "v": "1" }), json!({ "v": -1 }), json!({ "v": 1, "cursor": 5 }), json!([])] {
        eva.post("/api/sync", odd).await.fails("invalid");
    }
    // an app that is out there
    let r = eva.post("/api/sync", json!({ "v": 1, "cursor": null, "changes": [] })).await.ok();
    assert_eq!(r["v"], 1);
}
#[tokio::test]
async fn after_a_backup_comes_back_phones_send_everything_again() {
    let s = server();
    let eva = s.person("Eva");
    eva.save("note", "dip", 0, json!({ "text": "a" })).await;
    let r = eva.sync(Value::Null, json!([])).await;
    assert_eq!(r["resend"], false);
    let ahead = r["cursor"].as_str().unwrap().replace(".1.", ".7.");
    assert_eq!(eva.sync(json!(ahead), json!([])).await["resend"], true, "the phone knows more than the server");
    s.sql("UPDATE meta SET value = 'other' WHERE key = 'epoch'");
    let r2 = eva.sync(r["cursor"].clone(), json!([])).await;
    assert_eq!((&r2["resend"], r2["records"].as_array().unwrap().len()), (&json!(true), 1));
    // a number from the lost time, for a record the server no longer has
    eva.save("note", "row", 41, json!({ "text": "still here" })).await;
}
#[tokio::test]
async fn long_histories_come_in_parts() {
    let s = server();
    let eva = s.person("Eva");
    for part in 0..3 {
        eva.sync(
            Value::Null,
            json!(
                (0..400)
                    .map(|n| json!({ "kind": "workout", "id": format!("w{part}-{n}"), "base": 0, "body": workout("w", n, "dip") }))
                    .collect::<Vec<_>>()
            ),
        )
        .await;
    }
    let b = second_device(&eva).await;
    let (mut cursor, mut got, mut calls) = (Value::Null, 0, 0);
    loop {
        let r = b.sync(cursor, json!([])).await;
        got += r["records"].as_array().unwrap().len();
        cursor = r["cursor"].clone();
        calls += 1;
        if r["more"] == false {
            break;
        }
    }
    assert_eq!((got, calls), (1200, 3));
}
#[tokio::test]
async fn old_versions_are_forgotten_after_30_days() {
    let s = server();
    let eva = s.person("Eva");
    let rev = eva.save("note", "dip", 0, json!({ "text": "a" })).await;
    eva.save("note", "dip", rev, json!({ "text": "b" })).await;
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM versions"), 1);
    s.sql("UPDATE versions SET replaced = replaced - 29 * 86400000");
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM versions"), 1, "a day before the end it is still there");
    s.sql("UPDATE versions SET replaced = replaced - 2 * 86400000");
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM versions"), 0);
}

/// A phone that follows the rules in docs/api.md and nothing more.
#[derive(Default)]
struct Phone {
    cursor: Value,
    records: BTreeMap<String, (i64, Value, bool)>,
}
impl Phone {
    fn edit(&mut self, id: &str, body: Value) {
        let base = self.records.get(id).map_or(0, |r| r.0);
        self.records.insert(id.into(), (base, body, true));
    }
    async fn sync(&mut self, p: &Person<'_>, lose_answer: bool) {
        for _ in 0..6 {
            let sent: Vec<(String, (i64, Value, bool))> =
                self.records.iter().filter(|(_, r)| r.2).map(|(k, r)| (k.clone(), r.clone())).collect();
            let changes: Vec<Value> = sent.iter().map(|(id, r)| json!({ "kind": "note", "id": id, "base": r.0, "body": r.1 })).collect();
            let a = p.sync(self.cursor.clone(), json!(changes)).await;
            if lose_answer {
                return;
            }
            for ((id, r), result) in sent.iter().zip(a["results"].as_array().unwrap()) {
                if result["ok"] == true {
                    self.records.insert(id.clone(), (result["rev"].as_i64().unwrap(), r.1.clone(), false));
                } else {
                    self.take(&result["current"]);
                }
            }
            for r in a["records"].as_array().unwrap() {
                self.take(r);
            }
            self.cursor = a["cursor"].clone();
            if a["more"] == false && !self.records.values().any(|r| r.2) {
                return;
            }
        }
        panic!("the phone does not come to rest");
    }
    fn take(&mut self, r: &Value) {
        let (id, rev) = (r["id"].as_str().unwrap().to_owned(), r["rev"].as_i64().unwrap());
        match self.records.get_mut(&id) {
            Some(mine) if mine.2 && !(mine.1.is_null() && !r["body"].is_null()) => mine.0 = rev,
            _ => {
                self.records.insert(id, (rev, r["body"].clone(), false));
            }
        }
    }
    fn shown(&self) -> BTreeMap<&String, &Value> {
        self.records.iter().filter(|(_, r)| !r.1.is_null()).map(|(k, r)| (k, &r.1)).collect()
    }
}
/// Three phones, random edits, deletions, lost answers. In the end all show the same, whatever happened.
#[tokio::test]
async fn phones_always_agree_in_the_end() {
    for seed in 1..=40u64 {
        let s = server();
        let eva = s.person("Eva");
        let people = [second_device(&eva).await, second_device(&eva).await, second_device(&eva).await];
        let mut phones = [Phone::default(), Phone::default(), Phone::default()];
        let mut x = seed * 7919;
        let mut dice = |n: u64| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            (x % n) as usize
        };
        for step in 0..60 {
            let k = dice(3);
            match dice(5) {
                0 | 1 => phones[k].edit(&format!("n{}", dice(4)), json!({ "text": step })),
                2 => {
                    let id = format!("n{}", dice(4));
                    if phones[k].records.contains_key(&id) {
                        phones[k].edit(&id, Value::Null);
                    }
                }
                d => phones[k].sync(&people[k], d == 3 && dice(2) == 0).await,
            }
        }
        for _ in 0..3 {
            for k in 0..3 {
                phones[k].sync(&people[k], false).await;
            }
        }
        assert_eq!(phones[0].shown(), phones[1].shown(), "seed {seed}");
        assert_eq!(phones[1].shown(), phones[2].shown(), "seed {seed}");
    }
}
#[tokio::test]
async fn nobody_can_fill_the_disk() {
    let s = server();
    let eva = s.person("Eva");
    let rev = eva.save("note", "a", 0, json!({ "text": "x" })).await;
    s.sql("UPDATE records SET body = json_object('text', printf('%.*c', 105000000, 'x'))");
    let r =
        eva.post("/api/sync", json!({ "v": 1, "cursor": null, "changes": [{ "kind": "note", "id": "b", "base": 0, "body": {} }] })).await;
    r.fails("invalid");
    assert!(rev > 0);
}
async fn raw_sync(p: &Person<'_>, body: String) -> Reply {
    let bearer = format!("Bearer {}", p.token);
    p.server.raw("POST", "/api/sync", &[("content-type", "application/json"), ("x-svalo", "1"), ("authorization", &bearer)], body).await
}
/// Half an emoji, as a cut-off text can hold, or something nested without end, is one bad change and not a phone that never syncs again.
#[tokio::test]
async fn unreadable_text_in_one_change_does_not_stop_the_rest() {
    let s = server();
    let eva = s.person("Eva");
    let deep = format!("{}{}", "[".repeat(50_000), "]".repeat(50_000));
    let body = format!(
        r#"{{"v":1,"cursor":null,"changes":[{{"kind":"note","id":"a","base":0,"body":{{"text":"\ud83d"}}}},{{"kind":"note","id":"b","base":0,"body":{{"x":{deep}}}}},{{"kind":"note","id":"c","base":0,"body":{{"text":"ok"}}}}]}}"#
    );
    let r = raw_sync(&eva, body).await.ok();
    let codes: Vec<_> = r["results"].as_array().unwrap().iter().map(|r| r["code"].as_str().unwrap_or("ok")).collect();
    assert_eq!(codes, ["invalid", "invalid", "ok"]);
}
#[tokio::test]
async fn numbers_come_back_exactly() {
    let s = server();
    let eva = s.person("Eva");
    let b = second_device(&eva).await;
    let mut x = 88_172_645_463_325_252u64;
    let mut texts = vec![];
    for n in 0..400 {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        texts.push((n, format!("{:?}", (x >> 11) as f64 / (1u64 << 53) as f64 * 300.0)));
    }
    let changes: Vec<String> = texts.iter().map(|(n, t)| format!(r#"{{"kind":"note","id":"{n}","base":0,"body":{{"kg":{t}}}}}"#)).collect();
    raw_sync(&eva, format!(r#"{{"v":1,"cursor":null,"changes":[{}]}}"#, changes.join(","))).await.ok();
    let back = raw_sync(&b, r#"{"v":1,"cursor":null,"changes":[]}"#.into()).await;
    for (_, t) in texts {
        assert!(back.text.contains(&format!("\"kg\":{t}}}")), "{t}");
    }
}
/// The database was put back, and the numbers after it were given out again to other changes.
#[tokio::test]
async fn numbers_from_a_lost_timeline_do_not_hide_a_conflict() {
    let s = server();
    let eva = s.person("Eva");
    let b = second_device(&eva).await;
    let rev = eva.save("note", "dip", 0, json!({ "text": "written after the backup came back" })).await;
    let lost = json!([{ "kind": "note", "id": "dip", "base": rev, "body": { "text": "from the lost time" } }]);
    for cursor in ["other.9.1", "other.0.0"] {
        let r = b.sync(json!(cursor), lost.clone()).await;
        assert_eq!((&r["resend"], &r["results"][0]["code"]), (&json!(true), &json!("conflict")));
    }
}
#[tokio::test]
async fn a_place_beyond_the_end_is_noticed_even_when_the_same_request_moves_the_end() {
    let s = server();
    let eva = s.person("Eva");
    let cursor = eva.sync(Value::Null, json!([])).await["cursor"].as_str().unwrap().replace(".0.", ".3.");
    let changes: Vec<Value> = (0..5).map(|n| json!({ "kind": "note", "id": format!("n{n}"), "base": 0, "body": {} })).collect();
    assert_eq!(eva.sync(json!(cursor), json!(changes)).await["resend"], true);
}
/// Many records at once, as when made-up workouts are cleared out: gone on every device, and all back from any of them.
#[tokio::test]
async fn a_large_removal_reaches_all_devices_and_can_be_undone() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let ids: Vec<String> = (0..140).map(|n| format!("sample-{n}")).collect();
    let put: Vec<Value> = ids.iter().map(|i| json!({ "kind": "workout", "id": i, "base": 0, "body": workout(i, 1000, "dip") })).collect();
    let first = eva.sync(Value::Null, json!(put)).await;
    eva.save("workout", "real", 0, workout("real", 5000, "dip")).await;
    let phone = eva.sync(Value::Null, json!([])).await; // the other device has them all
    let gone: Vec<Value> = ids
        .iter()
        .zip(first["results"].as_array().unwrap())
        .map(|(i, r)| json!({ "kind": "workout", "id": i, "base": r["rev"], "body": null }))
        .collect();
    eva.sync(phone["cursor"].clone(), json!(gone)).await;
    let there = eva.sync(phone["cursor"].clone(), json!([])).await;
    assert_eq!(there["records"].as_array().unwrap().iter().filter(|r| r["body"].is_null()).count(), 140);
    // any device can list and bring back
    let list = eva.get("/api/records/deleted?kind=workout").await.ok();
    assert_eq!((list["deleted"].as_array().unwrap().len(), &list["more"]), (140, &json!(false)));
    assert_eq!(list["deleted"][0]["body"]["items"][0]["ex"], "dip");
    assert_eq!(eva.get("/api/records/deleted?kind=note").await.ok()["deleted"], json!([]));
    assert_eq!(petr.get("/api/records/deleted").await.ok()["deleted"], json!([]));
    let mut ask: Vec<Value> = ids.iter().map(|i| json!({ "kind": "workout", "id": i })).collect();
    ask.push(json!({ "kind": "workout", "id": "never" }));
    let other = petr.post("/api/records/restore", json!({ "records": ask })).await.ok();
    assert!(other["results"].as_array().unwrap().iter().all(|r| r["code"] == "not_found"), "someone else's are not found");
    let back = eva.post("/api/records/restore", json!({ "records": ask })).await.ok()["results"].clone();
    assert_eq!(back.as_array().unwrap().iter().filter(|r| r["ok"] == true).count(), 140);
    let again = eva.sync(there["cursor"].clone(), json!([])).await;
    assert_eq!(again["records"].as_array().unwrap().iter().filter(|r| r["body"]["start"] == 1000).count(), 140);
    // a repeat, or one that was changed since, stays as it is
    let rev = eva.save("workout", "sample-0", back[0]["rev"].as_i64().unwrap(), workout("sample-0", 7000, "dip")).await;
    let twice = eva.post("/api/records/restore", json!({ "records": [ask[0]] })).await.ok();
    assert_eq!(twice["results"][0]["rev"], rev);
    assert_eq!(eva.get("/api/records/workout/sample-0/versions").await.ok()["versions"][0]["body"]["start"], 7000);
}
/// Many large conflicts at once come in parts. A phone that simply goes on gets through all of them.
#[tokio::test]
async fn a_cut_answer_loses_nothing() {
    let s = server();
    let eva = s.person("Eva");
    let text = "x".repeat(200 << 10);
    for n in 0..20 {
        eva.save("note", &format!("n{n}"), 0, json!({ "text": text })).await;
    }
    let mut waiting: Vec<Value> =
        (0..20).map(|n| json!({ "kind": "note", "id": format!("n{n}"), "base": 999, "body": { "text": format!("mine {n}") } })).collect();
    let (mut cursor, mut rounds) = (Value::Null, 0);
    while !waiting.is_empty() {
        let r = eva.post("/api/sync", json!({ "v": 1, "cursor": cursor, "changes": waiting })).await;
        assert!(r.text.len() < 3 << 20);
        let a = r.ok();
        let results = a["results"].as_array().unwrap();
        assert!(!results.is_empty() && (results.len() == waiting.len() || a["more"] == true));
        for (k, r) in results.iter().enumerate().rev() {
            if r["ok"] == true {
                waiting.remove(k);
            } else {
                waiting[k]["base"] = r["current"]["rev"].clone();
            }
        }
        cursor = a["cursor"].clone();
        rounds += 1;
        assert!(rounds < 30);
    }
    assert_eq!(s.count("SELECT count(*) FROM records WHERE body LIKE '{\"text\":\"mine%'"), 20);
}
/// Old versions make room for new workouts. Only when what exists now is too much is anything refused, and deleting always works.
#[tokio::test]
async fn a_full_person_keeps_training_and_can_delete() {
    let s = server();
    let eva = s.person("Eva");
    let text = "x".repeat(250 << 10);
    let first = eva.save("note", "old", 0, json!({ "text": "the oldest" })).await;
    let mut rev = eva.save("note", "old", first, json!({ "text": "newer" })).await;
    // 25 MB of changes to a few records: the oldest versions went, nothing was refused
    for n in 0..100 {
        let id = format!("n{}", n % 4);
        let base = eva.sync(Value::Null, json!([])).await["records"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["id"] == id.as_str())
            .map_or(0, |r| r["rev"].as_i64().unwrap());
        rev = rev.max(eva.save("note", &id, base, json!({ "text": format!("{n}{text}") })).await);
    }
    assert_eq!(eva.get("/api/records/note/old/versions").await.ok()["versions"].as_array().unwrap().len(), 1);
    // now 22 MB that all exist
    let mut full = false;
    for n in 0..90 {
        let r = eva.post("/api/sync", json!({ "v": 1, "cursor": null, "changes": [{ "kind": "note", "id": format!("m{n}"), "base": 0, "body": { "text": text } }] })).await;
        full = !r.status.is_success();
        if full {
            r.fails("invalid");
            break;
        }
    }
    assert!(full);
    // together with something new the deletions still count, and after them there is room again
    let mut both: Vec<Value> = (0..10).map(|n| json!({ "kind": "note", "id": format!("m{n}"), "base": 0, "body": null })).collect();
    let all = s
        .app
        .db
        .now(|t| {
            Ok(t.prepare("SELECT id, rev FROM records WHERE id LIKE 'm%'")?
                .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?
                .collect::<Result<std::collections::HashMap<_, _>, _>>()?)
        })
        .unwrap();
    for c in &mut both {
        c["base"] = json!(all[c["id"].as_str().unwrap()]);
    }
    both.insert(0, json!({ "kind": "workout", "id": "w", "base": 0, "body": workout("w", 1, "dip") }));
    let send = json!({ "v": 1, "cursor": null, "changes": both });
    eva.post("/api/sync", send.clone()).await.fails("invalid");
    let r = eva.post("/api/sync", send).await.ok();
    assert!(r["results"].as_array().unwrap().iter().all(|r| r["ok"] == true), "{}", r["results"]);
}
/// The website can be newer than the server.
#[tokio::test]
async fn exercises_the_server_does_not_know_yet_are_kept_and_shown() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let phone = second_device(&eva).await;
    let at = svalo_server::shared::time::now() - 3_600_000;
    let new = "exercise-of-tomorrow";
    let (w, t) = (workout("w", at, new), template("t", "New", &["dip", new]));
    let rev = eva.save("workout", "w", 0, w.clone()).await;
    eva.save("template", "t", 0, t.clone()).await;
    eva.save("favourite", new, 0, json!({})).await;
    // the other phone gets the same, and can change it
    let got = phone.sync(Value::Null, json!([])).await;
    let body = |kind: &str| got["records"].as_array().unwrap().iter().find(|r| r["kind"] == kind).unwrap()["body"].clone();
    assert_eq!((body("workout"), body("template")), (w.clone(), t));
    let mut later = w;
    later["name"] = json!("Later");
    phone.save("workout", "w", rev, later).await;
    // a part of a gym nobody here knows
    let edit = json!({ "edits": [{ "id": "e1", "field": "part", "key": "part-of-tomorrow", "from": null, "to": "here" }] });
    let gym = eva.post("/api/gyms/hall/edits", edit).await.ok();
    assert_eq!(gym["gym"]["answers"]["part-of-tomorrow"], "here", "{gym}");
    // friends, coach and AI see the workout
    for p in [&eva, &jana] {
        p.send("PATCH", "/api/friends", json!({ "sharing": true, "offset": 0 })).await.ok();
    }
    assert_eq!(jana.get("/api/friends").await.ok()["friends"][0]["days"].as_array().unwrap().len(), 1);
    let id = eva.coached_by(&jana, true).await;
    let seen = jana.get(&format!("/api/coach/clients/{id}/workouts")).await.ok();
    assert_eq!(seen["workouts"][0]["items"][0]["ex"], new, "{seen}");
    let key = eva.key(true).await;
    let seen = s.tool(&key, "get_history", json!({})).await.unwrap();
    assert_eq!(seen["workouts"][0]["exercises"][0]["exercise"], new);
    s.tool(&key, "get_overview", json!({})).await.unwrap();
    s.tool(&key, "list_exercises", json!({})).await.unwrap();
    // only planning it anew for someone else needs the list
    let plan = jana.number(&id, "t").await;
    let edited = |ex: &str| json!({ "base": plan, "body": template("t", "New", &["dip", ex]) });
    let path = format!("/api/coach/clients/{id}/templates/t");
    jana.send("PUT", &path, edited("another-of-tomorrow")).await.fails("invalid");
    jana.send("PUT", &path, edited(new)).await.ok();
}
