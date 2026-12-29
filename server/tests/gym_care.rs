//! Rules, reports and hidden people for shared gyms. Half of it is written as somebody who wants to do harm.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use std::{fs, path::PathBuf};
use svalo_server::{
    gym::rules::Rules,
    shared::time::{DAY, now},
};

const NOT_FOUND: &str = r#"{"error":{"code":"not_found","message":"Not found"}}"#;

fn new_id() -> String {
    svalo_server::shared::secret::id().unwrap().replace('_', "-")
}
fn folder(files: &[(&str, &str)]) -> PathBuf {
    let f = std::env::temp_dir().join(format!("svalo-rules-{}", new_id()));
    fs::create_dir_all(&f).unwrap();
    for (name, text) in files {
        fs::write(f.join(name), text).unwrap();
    }
    f
}
/// A server with this version of rules, or with none.
fn ruled(version: Option<&str>, db: Db) -> Server {
    let f = folder(&[
        ("version", version.unwrap_or_default()),
        ("en.txt", "Be kind.\r\n\r\n- no ads"),
        ("cs.txt", "Slušně."),
        ("READ-ME.md", "x"),
        ("old.txt", "y"),
    ]);
    let mut c = config();
    c.rules = version.map(|_| f.clone());
    let s = server_with(c, db);
    remove(&f);
    s
}
fn owner(s: &Server) -> Person<'_> {
    let p = s.person("Olga");
    s.sql(&format!("UPDATE users SET owner = 1 WHERE id = '{}'", p.id));
    p
}
async fn gym(p: &Person<'_>, id: &str, more: Value) {
    let mut g = json!({ "id": id, "name": format!("Gym {id}"), "answers": { "rack": "here", "cable": "here" } });
    g.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    p.post("/api/gyms", json!({ "gym": g })).await.ok();
}
fn street(name: &str) -> Value {
    json!({ "street": name, "town": "Brno", "country": "cz" })
}
/// Gym g of Petr, added long ago, so that the usual rules count.
async fn old_gym(s: &Server) -> Person<'_> {
    let petr = s.person("Petr");
    gym(&petr, "g", json!({ "address": street("Long 1") })).await;
    s.sql(&format!("UPDATE gym_edits SET at = {}", now() - 100 * DAY));
    petr
}
async fn edit(p: &Person<'_>, gym: &str, field: &str, key: Value, from: Value, to: Value) -> String {
    let id = new_id();
    let e = json!({ "edits": [{ "id": id, "field": field, "key": key, "from": from, "to": to }] });
    let r = p.post(&format!("/api/gyms/{gym}/edits"), e).await.ok();
    assert_eq!(r["results"][0]["ok"], true, "{r}");
    id
}
async fn report(p: &Person<'_>, body: Value) -> Reply {
    p.send("PUT", &format!("/api/gym-reports/{}", new_id()), body).await
}
async fn reports(p: &Person<'_>) -> Vec<Value> {
    p.get("/api/gym-reports").await.ok()["reports"].as_array().unwrap().clone()
}
async fn act(p: &Person<'_>, n: &Value, what: &str) -> Reply {
    p.post(&format!("/api/gym-reports/{n}/act"), json!({ "what": what })).await
}
async fn edits(p: &Person<'_>, gym: &str) -> Vec<Value> {
    p.get(&format!("/api/gyms/{gym}/edits")).await.ok()["edits"].as_array().unwrap().clone()
}
async fn listed(p: &Person<'_>, country: &str) -> Vec<Value> {
    let r = p.get(&format!("/api/gym-list/{country}")).await;
    if r.status == 404 { vec![] } else { r.ok()["gyms"].as_array().unwrap().clone() }
}

// ---- rules

#[tokio::test]
async fn without_rules_nobody_is_asked() {
    let s = server();
    let eva = s.person("Eva");
    assert_eq!(eva.get("/api/me").await.ok()["gymCare"], json!({}));
    s.send("", "GET", "/api/rules", Value::Null).await.fails("not_found");
    eva.send("PUT", "/api/rules/accepted", json!({ "version": "1" })).await.fails("not_found");
}
#[tokio::test]
async fn rules_are_asked_once_and_again_when_they_change() {
    let s = ruled(Some("1\n"), Db::in_memory().unwrap());
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let asked = |v: &str, yes: bool| json!({ "rules": { "version": v, "accepted": yes } });
    let r = s.send("", "GET", "/api/rules", Value::Null).await.ok();
    assert_eq!(r, json!({ "version": "1", "texts": { "en": "Be kind.\n\n- no ads", "cs": "Slušně." } }));
    let yes = |v: &str| json!({ "version": v });
    s.send("", "PUT", "/api/rules/accepted", yes("1")).await.fails("signed_out");
    eva.send("PUT", "/api/rules/accepted", yes("0")).await.fails("conflict");
    assert_eq!(eva.get("/api/me").await.ok()["gymCare"], asked("1", false));
    // an app that knows nothing of the rules goes on as before
    gym(&eva, "g", json!({})).await;
    for _ in 0..2 {
        eva.send("PUT", "/api/rules/accepted", yes("1")).await.ok();
    }
    assert_eq!(eva.get("/api/me").await.ok()["gymCare"], asked("1", true));
    // the same in every other answer about the account
    assert_eq!(eva.send("PATCH", "/api/me", json!({ "name": "Eva N" })).await.ok()["gymCare"], asked("1", true));
    assert_eq!(petr.get("/api/me").await.ok()["gymCare"], asked("1", false));
    let kept = eva.get("/api/export").await.ok()["gymRules"].clone();
    assert_eq!(kept, json!([{ "version": "1", "day": now() - now().rem_euclid(DAY) }]));
    // a new version, and then none
    let db = s.app.db.clone();
    let look = async |s: &Server| s.send(&eva.token, "GET", "/api/me", Value::Null).await.ok()["gymCare"].clone();
    assert_eq!(look(&ruled(Some("2"), db.clone())).await, asked("2", false));
    assert_eq!(look(&ruled(None, db)).await, json!({}));
}
#[test]
fn rules_that_cannot_be_read_stop_the_start() {
    let long = "x".repeat(8001);
    for (files, why) in [
        (&[("en.txt", "a")][..], "version"),
        (&[("version", "1")], "en.txt"),
        (&[("version", "1"), ("english.txt", "a")], "en.txt"),
        (&[("version", "1"), ("en.txt", " \n")], "empty"),
        (&[("version", "1"), ("en.txt", &long)], "8000"),
        (&[("version", ""), ("en.txt", "a")], "version"),
        (&[("version", &long[..41]), ("en.txt", "a")], "40"),
    ] {
        let f = folder(files);
        let e = Rules::read(&f).unwrap_err();
        assert!(e.starts_with("SVALO_RULES") && e.contains(why), "{why}: {e}");
        remove(&f);
    }
    assert!(Rules::read(std::path::Path::new("/nowhere/at/all")).is_err());
}

// ---- reports

#[tokio::test]
async fn a_report_reaches_the_owner_and_nobody_learns_who_sent_it() {
    let mut c = config();
    c.hosted = true;
    let s = server_with(c, Db::in_memory().unwrap());
    let (olga, eva) = (owner(&s), s.person("Eva"));
    let petr = old_gym(&s).await;
    let e = edit(&petr, "g", "part", json!("box"), Value::Null, json!("here")).await;
    let id = format!("/api/gym-reports/{}", new_id());
    let body = json!({ "gym": "g", "edit": e, "why": "false", "text": " there is\u{202e} none " });
    for _ in 0..2 {
        assert_eq!(eva.send("PUT", &id, body.clone()).await.ok(), json!({}));
    }
    // the same thing once more under a new id is still one report
    report(&eva, body.clone()).await.ok();
    report(&eva, json!({ "gym": "g", "why": "ad" })).await.ok();
    let r = olga.get("/api/gym-reports").await;
    assert!(!r.text.contains("Eva") && !r.text.contains(&eva.id) && !r.text.contains(&petr.id), "{}", r.text);
    let r = r.ok();
    assert_eq!((&r["waiting"], &r["more"], r["reports"].as_array().unwrap().len()), (&json!(2), &json!(false), 2));
    let about = json!({ "id": "g", "name": "Gym g", "address": street("Long 1"), "removed": false, "mayRestore": false });
    assert_eq!((&r["reports"][0]["gym"], &r["reports"][0]["by"], r["reports"][0].get("edit")), (&about, &json!("Petr"), None));
    let one = &r["reports"][1];
    assert_eq!((&one["why"], &one["text"], &one["by"]), (&json!("false"), &json!("there is none"), &json!("Petr")));
    assert_eq!(
        (&one["edit"]["id"], &one["edit"]["key"], &one["edit"]["from"], &one["edit"]["to"]),
        (&json!(e), &json!("box"), &Value::Null, &json!("here"))
    );
    // one notice, as for feedback, without a name
    let n = olga.get("/api/notices").await.ok()["notices"].clone();
    assert_eq!((n.as_array().unwrap().len(), &n[0]["kind"], &n[0]["who"]), (1, &json!("feedback"), &json!("")));
    // it is no feedback, and the reported person hears nothing
    assert_eq!(olga.get("/api/feedback/all").await.ok()["waiting"], 0);
    assert_eq!(petr.get("/api/notices").await.ok()["notices"], json!([]));
    assert!(!petr.get("/api/export").await.text.contains("there is none"));
    assert_eq!(eva.get("/api/export").await.ok()["gymReports"][0]["text"], "there is none");
    // open ones first
    let n = one["n"].clone();
    olga.send("PATCH", &format!("/api/gym-reports/{}", r["reports"][0]["n"]), json!({ "done": true })).await.ok();
    let again = reports(&olga).await;
    assert_eq!((&again[0]["n"], &again[1]["done"]), (&n, &json!(true)));
    let next = olga.get(&format!("/api/gym-reports?before={n}")).await.ok();
    assert_eq!((next["reports"].as_array().unwrap().len(), &next["reports"][0]["n"]), (1, &again[1]["n"]));
    // everything goes with the account, as the privacy page says
    s.sql(&format!("DELETE FROM users WHERE id = '{}'", eva.id));
    assert_eq!(reports(&olga).await.len(), 0);
}
#[tokio::test]
async fn reports_are_only_for_the_owner() {
    let s = server();
    let (olga, eva) = (owner(&s), s.person("Eva"));
    let petr = old_gym(&s).await;
    report(&eva, json!({ "gym": "g", "why": "ad" })).await.ok();
    let n = reports(&olga).await[0]["n"].clone();
    for p in [&eva, &petr] {
        p.get("/api/gym-reports").await.fails("forbidden");
        p.send("PATCH", &format!("/api/gym-reports/{n}"), json!({ "done": true })).await.fails("forbidden");
        for what in ["undo", "remove", "restore"] {
            act(p, &n, what).await.fails("forbidden");
        }
    }
    // no key of an AI opens them, not even the owner's
    let key = olga.key(true).await;
    s.send(&key, "GET", "/api/gym-reports", Value::Null).await.fails("signed_out");
    act(&olga, &json!(999), "remove").await.fails("not_found");
    act(&olga, &n, "undo").await.fails("invalid");
    act(&olga, &n, "burn").await.fails("invalid");
    assert_eq!(petr.get("/api/gyms/g").await.ok()["removed"], false);
}
#[tokio::test]
async fn a_report_has_to_be_about_something_and_has_a_limit() {
    let s = server();
    let eva = s.person("Eva");
    let petr = old_gym(&s).await;
    gym(&petr, "h", json!({})).await;
    let e = edits(&petr, "h").await[0]["id"].clone();
    for (body, code) in [
        (json!({ "gym": "nowhere", "why": "ad" }), "not_found"),
        (json!({ "gym": "g", "edit": e, "why": "ad" }), "not_found"), // of another gym
        (json!({ "gym": "g", "why": "other" }), "invalid"),
        (json!({ "gym": "g", "why": "other", "text": "\u{200b} " }), "invalid"),
        (json!({ "gym": "g", "why": "boring" }), "invalid"),
        (json!({ "gym": "g", "why": "ad", "text": "x".repeat(501) }), "invalid"),
    ] {
        report(&eva, body).await.fails(code);
    }
    eva.send("PUT", "/api/gym-reports/short", json!({ "gym": "g", "why": "ad" })).await.fails("invalid");
    for k in 0..20 {
        s.sql(&format!("INSERT INTO gym_reports (user, id, at, gym, why, text) VALUES ('{}', 'x{k}', {}, 'h', 'ad', '')", eva.id, now()));
    }
    report(&eva, json!({ "gym": "g", "why": "ad" })).await.fails("invalid");
    s.sql(&format!("UPDATE gym_reports SET at = at - {}", 2 * DAY));
    report(&eva, json!({ "gym": "g", "why": "ad" })).await.ok();
}

/// The privacy page promises it: 30 days after it is done, and a year in any case.
#[tokio::test]
async fn a_report_goes_by_itself() {
    let s = server();
    let (olga, eva) = (owner(&s), s.person("Eva"));
    let petr = old_gym(&s).await;
    gym(&petr, "h", json!({})).await;
    for g in ["g", "h"] {
        report(&eva, json!({ "gym": g, "why": "ad" })).await.ok();
    }
    let done = reports(&olga).await[0]["n"].clone();
    let mark = async |yes: bool| olga.send("PATCH", &format!("/api/gym-reports/{done}"), json!({ "done": yes })).await.ok();
    mark(true).await;
    let later = async |days: i64| {
        s.sql(&format!("UPDATE gym_reports SET at = at - {0}, done_at = done_at - {0}", days * DAY));
        s.app.tidy().await;
        s.count("SELECT count(*) FROM gym_reports")
    };
    assert_eq!(later(29).await, 2);
    // marked once more it keeps its day
    mark(true).await;
    assert_eq!(later(2).await, 1);
    assert_eq!(later(333).await, 1);
    assert_eq!(later(2).await, 0);
    // a hundred that nobody ever read do not shut anybody out for good
    for k in 0..100 {
        s.sql(&format!(
            "INSERT INTO gym_reports (user, id, at, gym, why, text) VALUES ('{}', 'x{k}', {}, 'h', 'ad', '')",
            eva.id,
            now() - 2 * DAY
        ));
    }
    report(&eva, json!({ "gym": "g", "why": "ad" })).await.fails("invalid");
    assert_eq!(later(364).await, 0);
    report(&eva, json!({ "gym": "g", "why": "ad" })).await.ok();
}
#[tokio::test]
async fn an_ai_has_no_part_in_any_of_it_and_a_private_gym_is_none() {
    let s = ruled(Some("1"), Db::in_memory().unwrap());
    let olga = owner(&s);
    let petr = old_gym(&s).await;
    petr.save("gym", "cellar", 0, json!({ "id": "cellar", "name": "Cellar", "private": true, "answers": {}, "bars": [] })).await;
    let key = olga.key(true).await;
    for (method, path) in [
        ("PUT", "/api/rules/accepted"),
        ("PUT", "/api/gym-reports/12345678"),
        ("GET", "/api/gym-reports"),
        ("PATCH", "/api/gym-reports/1"),
        ("POST", "/api/gym-reports/1/act"),
        ("GET", "/api/gym-hidden"),
        ("POST", "/api/gym-hidden"),
        ("DELETE", "/api/gym-hidden/x"),
    ] {
        for who in ["", key.as_str()] {
            s.send(who, method, path, json!({ "gym": "g", "why": "ad", "version": "1", "what": "remove", "done": true }))
                .await
                .fails("signed_out");
        }
    }
    for gym in ["cellar", "nowhere"] {
        let r = report(&olga, json!({ "gym": gym, "why": "ad" })).await;
        let h = olga.post("/api/gym-hidden", json!({ "gym": gym })).await;
        assert_eq!((r.text, h.text), (NOT_FOUND.into(), NOT_FOUND.into()));
    }
}

// ---- what the owner does about it

#[tokio::test]
async fn the_owner_takes_a_bad_name_back_at_once_and_nobody_can_read_it_any_more() {
    let s = server();
    let (olga, eva, jan) = (owner(&s), s.person("Eva"), s.person("Jan"));
    let petr = old_gym(&s).await;
    // two accounts agree on it
    edit(&eva, "g", "name", Value::Null, json!("Gym g"), json!("Bad words")).await;
    let e = edit(&jan, "g", "name", Value::Null, json!("Gym g"), json!("Bad words")).await;
    assert_eq!(petr.get("/api/gyms/g").await.ok()["name"], "Bad words");
    report(&petr, json!({ "gym": "g", "edit": e, "why": "offensive" })).await.ok();
    report(&s.person("Iva"), json!({ "gym": "g", "edit": e, "why": "offensive" })).await.ok();
    let r = reports(&olga).await;
    assert_eq!(r[0]["edit"]["to"], "Bad words");
    act(&olga, &r[0]["n"], "undo").await.ok();
    assert_eq!(petr.get("/api/gyms/g").await.ok()["name"], "Gym g");
    assert!(!petr.get("/api/gyms/g/edits").await.text.contains("Bad words"));
    assert!(!petr.sync(Value::Null, json!([])).await.to_string().contains("Bad words"));
    // done for both who said so, and once more does no harm
    let r = reports(&olga).await;
    assert!(r.iter().all(|r| r["done"] == true && r["edit"]["undone"] == true), "{r:?}");
    act(&olga, &r[0]["n"], "undo").await.ok();
    assert_eq!(petr.get("/api/gyms/g").await.ok()["name"], "Gym g");
}
#[tokio::test]
async fn words_leave_the_list_also_when_something_else_stands_there_by_now() {
    let s = server();
    let olga = owner(&s);
    let petr = s.person("Petr");
    gym(&petr, "g", json!({})).await;
    let e = edit(&petr, "g", "name", Value::Null, json!("Gym g"), json!("Bad words")).await;
    edit(&petr, "g", "name", Value::Null, json!("Bad words"), json!("Iron")).await;
    report(&s.person("Eva"), json!({ "gym": "g", "edit": e, "why": "offensive" })).await.ok();
    act(&olga, &reports(&olga).await[0]["n"], "undo").await.ok();
    assert_eq!(petr.get("/api/gyms/g").await.ok()["name"], "Iron");
    assert!(!petr.get("/api/gyms/g/edits").await.text.contains("Bad words"));
}
#[tokio::test]
async fn somebodys_address_goes_with_its_pin_and_out_of_the_list() {
    let s = server();
    let (olga, eva) = (owner(&s), s.person("Eva"));
    let petr = s.person("Petr");
    gym(&petr, "g", json!({})).await;
    s.sql(&format!("UPDATE gym_edits SET at = {}", now() - 100 * DAY));
    let e = edit(&eva, "g", "address", Value::Null, Value::Null, street("Secret 5")).await;
    edit(&eva, "g", "at", Value::Null, Value::Null, json!([49.1234, 16.4321])).await;
    report(&petr, json!({ "gym": "g", "edit": e, "why": "private" })).await.ok();
    act(&olga, &reports(&olga).await[0]["n"], "undo").await.ok();
    let g = petr.get("/api/gyms/g").await.ok();
    assert_eq!((g.get("address"), g.get("at"), &g["place"]), (None, None, &Value::Null));
    for text in [petr.get("/api/gyms/g/edits").await.text, olga.get("/api/gym-reports").await.text, petr.get("/api/gym-list/zz").await.text]
    {
        assert!(!text.contains("Secret") && !text.contains("49.12"), "{text}");
    }
    assert_eq!(s.count("SELECT count(*) FROM gym_edits WHERE was || now LIKE '%Secret%' OR was || now LIKE '%49.12%'"), 0);
}
/// A proposed address that is dropped takes no older pin along that was right.
#[tokio::test]
async fn an_older_pin_stays_when_a_later_address_is_dropped() {
    let s = server();
    let (olga, eva) = (owner(&s), s.person("Eva"));
    let petr = old_gym(&s).await;
    edit(&eva, "g", "at", Value::Null, Value::Null, json!([49.1234, 16.4321])).await;
    s.sql(&format!("UPDATE gym_edits SET at = at - {DAY}"));
    let e = edit(&eva, "g", "address", Value::Null, street("Long 1"), street("Secret 5")).await;
    report(&petr, json!({ "gym": "g", "edit": e, "why": "private" })).await.ok();
    act(&olga, &reports(&olga).await[0]["n"], "undo").await.ok();
    let g = petr.get("/api/gyms/g").await;
    assert!(!g.text.contains("Secret"));
    assert_eq!((&g.ok()["address"], &g.ok()["at"]), (&street("Long 1"), &json!([49.1234, 16.4321])));
}
#[tokio::test]
async fn equipment_goes_back_at_once_and_a_doubt_is_dropped() {
    let s = server();
    let (olga, eva) = (owner(&s), s.person("Eva"));
    let petr = old_gym(&s).await;
    let box_ = edit(&eva, "g", "part", json!("box"), Value::Null, json!("here")).await;
    let gone = edit(&eva, "g", "part", json!("cable"), json!("here"), json!("gone")).await;
    for e in [&box_, &gone] {
        report(&petr, json!({ "gym": "g", "edit": e, "why": "false" })).await.ok();
    }
    for r in reports(&olga).await {
        act(&olga, &r["n"], "undo").await.ok();
    }
    let g = petr.get("/api/gyms/g").await.ok();
    assert_eq!((g["answers"].get("box"), &g["answers"]["cable"], g.get("doubts")), (None, &json!("here"), None));
    // changed again since: the owner has to look
    let e = edit(&eva, "g", "empty", json!("smith"), Value::Null, json!(10)).await;
    edit(&petr, "g", "empty", json!("smith"), json!(10), json!(15)).await;
    report(&petr, json!({ "gym": "g", "edit": e, "why": "false" })).await.ok();
    let r = reports(&olga).await;
    act(&olga, &r[0]["n"], "undo").await.fails("conflict");
    assert_eq!(reports(&olga).await[0]["done"], false);
}
#[tokio::test]
async fn a_gym_the_owner_took_away_is_gone_for_good_unless_they_bring_it_back() {
    let mut c = config();
    c.gym_list = true;
    let s = server_with(c, Db::in_memory().unwrap());
    let (olga, eva, jan) = (owner(&s), s.person("Eva"), s.person("Jan"));
    let petr = old_gym(&s).await;
    let doubt = edit(&eva, "g", "name", Value::Null, json!("Gym g"), json!("Other")).await;
    let cursor = eva.sync(Value::Null, json!([])).await["cursor"].clone();
    report(&eva, json!({ "gym": "g", "why": "private" })).await.ok();
    let n = reports(&olga).await[0]["n"].clone();
    act(&olga, &n, "restore").await.fails("invalid");
    act(&olga, &n, "remove").await.ok();
    act(&olga, &n, "remove").await.ok();
    // every phone hears that it is gone, and nothing else about it
    let stub = |g: &Value| (g["removed"].clone(), g["name"].clone(), g["answers"].clone(), g.get("address").is_none());
    let nothing = (json!(true), json!(""), json!({}), true);
    assert_eq!(stub(&eva.sync(cursor, json!([])).await["gyms"][0]), nothing);
    for p in [&petr, &eva, &olga] {
        assert_eq!(stub(&p.get("/api/gyms/g").await.ok()), nothing);
        assert_eq!(edits(p, "g").await, Vec::<Value>::new());
    }
    s.send("", "GET", "/api/gym-list/cz", Value::Null).await.fails("not_found");
    // nor by any other way that Petr has, who wrote it
    let key = petr.key(true).await;
    let ai = s.tool(&key, "get_overview", json!({})).await.unwrap().to_string();
    let export = petr.get("/api/export").await.text;
    let all = petr.sync(Value::Null, json!([])).await.to_string();
    for text in [ai, export, all, petr.get("/api/gym-list").await.text] {
        assert!(!text.contains("Long 1") && !text.contains("Gym g"), "{text}");
    }
    // two people are no way around it, nor is who added it
    let first = s
        .app
        .db
        .now(|t| Ok(t.query_row("SELECT id FROM gym_edits WHERE gym = 'g' ORDER BY n DESC LIMIT 1", [], |r| r.get::<_, String>(0))?))
        .unwrap();
    for p in [&petr, &eva, &jan] {
        let e = json!({ "edits": [{ "id": new_id(), "field": "removed", "from": true, "to": false }] });
        p.post("/api/gyms/g/edits", e).await.fails("not_found");
        p.post(&format!("/api/gyms/g/edits/{first}/undo"), json!({ "id": new_id() })).await.fails("not_found");
        p.post("/api/gyms/g/undo-all", json!({ "edit": first })).await.fails("not_found");
        p.post("/api/gyms", json!({ "gym": { "id": "g", "name": "Back" } })).await.fails("conflict");
        report(p, json!({ "gym": "g", "why": "ad" })).await.fails("not_found");
    }
    // the owner still sees what it was, and can bring it back
    let r = reports(&olga).await[0].clone();
    assert_eq!((&r["gym"]["name"], &r["gym"]["mayRestore"], &r["done"]), (&json!("Gym g"), &json!(true), &json!(true)));
    act(&olga, &n, "restore").await.ok();
    assert_eq!(reports(&olga).await[0]["done"], false);
    let g = petr.get("/api/gyms/g").await.ok();
    assert_eq!((&g["name"], &g["removed"], &g["address"], g.get("doubts")), (&json!("Gym g"), &json!(false), &street("Long 1"), None));
    assert!(edits(&petr, "g").await.iter().any(|e| e["id"] == doubt.as_str() && e["state"] == "dropped"));
    // after 30 days nothing of it is kept
    act(&olga, &n, "remove").await.ok();
    s.app.tidy().await;
    s.sql("UPDATE gym_reports SET done_at = done_at + 1000000000");
    assert_eq!(reports(&olga).await[0]["gym"]["name"], "Gym g");
    s.sql(&format!("UPDATE gyms SET body = json_set(body, '$.shut', {}) WHERE id = 'g'", now() - 31 * DAY));
    s.app.tidy().await;
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM gyms WHERE id = 'g' AND body LIKE '%Long%'"), 0);
    assert_eq!(s.count("SELECT count(*) FROM gym_edits WHERE gym = 'g' AND was || now LIKE '%Other%'"), 0);
    assert_eq!(
        stub(&eva.sync(Value::Null, json!([])).await["gyms"].as_array().unwrap().iter().find(|g| g["id"] == "g").unwrap().clone()),
        nothing
    );
    let r = reports(&olga).await[0].clone();
    assert_eq!((&r["gym"]["name"], &r["gym"]["mayRestore"], &r["by"]), (&json!(""), &json!(false), &json!("Petr")));
    act(&olga, &n, "restore").await.fails("invalid");
}
#[tokio::test]
async fn nobody_pushes_a_reported_change_out_of_the_list() {
    let s = server();
    let (olga, eva) = (owner(&s), s.person("Eva"));
    let petr = old_gym(&s).await;
    let e = edit(&eva, "g", "empty", json!("smith"), Value::Null, json!(1)).await;
    report(&petr, json!({ "gym": "g", "edit": e, "why": "false" })).await.ok();
    s.sql(&format!(
        "WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < 1100)
         INSERT INTO gym_edits (id, gym, user, at, field, key, was, now) SELECT 'k' || i, 'g', '{}', 1, 'empty', 'smith', '1', '2' FROM k",
        eva.id
    ));
    edit(&eva, "g", "empty", json!("leg-press"), Value::Null, json!(1)).await;
    assert_eq!(s.count(&format!("SELECT count(*) FROM gym_edits WHERE user = '{}'", eva.id)), 1001);
    assert_eq!(reports(&olga).await[0]["edit"]["id"], e.as_str());
}

// ---- hiding

#[tokio::test]
async fn a_hidden_persons_gyms_and_changes_are_no_longer_shown() {
    let mut c = config();
    c.hosted = true;
    let s = server_with(c, Db::in_memory().unwrap());
    let (eva, jan) = (s.person("Eva"), s.person("Jan"));
    let petr = old_gym(&s).await;
    gym(&jan, "j", json!({ "address": street("Short 2") })).await;
    let theirs = edit(&petr, "j", "part", json!("cable"), json!("here"), json!("gone")).await;
    let both = edit(&petr, "j", "part", json!("rack"), json!("here"), json!("gone")).await;
    let _ = both;
    let e = edit(&petr, "j", "part", json!("box"), Value::Null, json!("here")).await;
    let r = eva.post("/api/gym-hidden", json!({ "gym": "j", "edit": theirs })).await;
    assert!(!r.text.contains("Petr") && !r.text.contains(&petr.id));
    let id = r.ok()["id"].clone();
    // the same person by a gym they added gives the same id
    assert_eq!(eva.post("/api/gym-hidden", json!({ "gym": "g" })).await.ok()["id"], id);
    // no name on a public server
    let l = eva.get("/api/gym-hidden").await;
    assert_eq!(l.ok()["hidden"].as_array().unwrap().len(), 1);
    assert_eq!((&l.ok()["hidden"][0]["gym"], l.ok()["hidden"][0].get("by")), (&json!("Gym j"), None));
    // the list to find a gym, its numbers, and "there is one already"
    let ids = |l: Vec<Value>| l.iter().map(|g| g["id"].as_str().unwrap().to_owned()).collect::<Vec<_>>();
    assert_eq!(ids(listed(&eva, "cz").await), ["j"]);
    assert_eq!(ids(listed(&jan, "cz").await), ["g", "j"]);
    let index = eva.get("/api/gym-list").await.ok();
    assert_eq!(index["countries"]["cz"]["n"], 1);
    assert_eq!(index["countries"]["cz"]["bytes"], eva.get("/api/gym-list/cz").await.bytes.len());
    let second = |id: &str| json!({ "gym": { "id": id, "name": "Mine", "address": street("Long 1") } });
    jan.post("/api/gyms", second("j2")).await.fails("conflict");
    eva.post("/api/gyms", second("e2")).await.ok();
    // their changes and doubts, not what counts already
    let g = eva.get("/api/gyms/j").await.ok();
    assert_eq!((g.get("doubts"), &g["answers"]["box"]), (None, &json!("here")));
    assert_eq!(jan.get("/api/gyms/j").await.ok()["doubts"].as_array().unwrap().len(), 2);
    assert!(edits(&eva, "j").await.iter().all(|x| x["id"] != e.as_str()));
    assert!(edits(&jan, "j").await.iter().any(|x| x["id"] == e.as_str()));
    // a doubt that somebody else shares stays
    edit(&s.person("Iva"), "j", "bar", json!("b"), Value::Null, json!({ "part": "barbell", "kg": 20 })).await;
    s.sql(&format!("INSERT INTO gym_edits (id, gym, user, at, field, key, was, now, state) VALUES ('zz', 'j', (SELECT id FROM users WHERE name = 'Iva'), {}, 'part', 'cable', '\"here\"', '\"gone\"', 'waits')", now()));
    let d = eva.get("/api/gyms/j").await.ok()["doubts"].clone();
    assert_eq!((d.as_array().unwrap().len(), &d[0]["key"]), (1, &json!("cable")));
    // the hidden person notices nothing
    assert_eq!(petr.get("/api/notices").await.ok()["notices"], json!([]));
    assert_eq!(petr.get("/api/gym-hidden").await.ok()["hidden"], json!([]));
    assert!(!petr.get("/api/export").await.text.contains(id.as_str().unwrap()));
    let export = eva.get("/api/export").await;
    assert!(export.ok()["gymHidden"][0]["gym"] == "j" && !export.text.contains("Petr") && !export.text.contains(&petr.id));
    // and back, twice does no harm. Nobody takes back somebody else's
    petr.send("DELETE", &format!("/api/gym-hidden/{}", id.as_str().unwrap()), Value::Null).await.ok();
    assert_eq!(eva.get("/api/gym-hidden").await.ok()["hidden"].as_array().unwrap().len(), 1);
    for _ in 0..2 {
        eva.send("DELETE", &format!("/api/gym-hidden/{}", id.as_str().unwrap()), Value::Null).await.ok();
    }
    assert_eq!(ids(listed(&eva, "cz").await), ["e2", "g", "j"]);
}
#[tokio::test]
async fn where_somebody_trains_a_gym_stays_and_their_ai_sees_the_same() {
    let s = server();
    let eva = s.person("Eva");
    let petr = s.person("Petr");
    for id in ["now", "before", "never"] {
        gym(&petr, id, json!({})).await;
    }
    eva.save("settings", "me", 0, json!({ "gymId": "now" })).await;
    eva.save("workout", "w", 0, json!({ "id": "w", "name": "W", "start": 1, "end": 2, "gym": "before", "items": [] })).await;
    let key = eva.key(false).await;
    let seen = async || {
        let r = s.tool(&key, "get_overview", json!({})).await.unwrap();
        ["now", "before", "never"].map(|id| r["gyms"].as_array().unwrap().iter().any(|g| g["id"] == id))
    };
    assert_eq!(seen().await, [true, true, true]);
    eva.post("/api/gym-hidden", json!({ "gym": "never" })).await.ok();
    assert_eq!(seen().await, [true, true, false]);
    assert!(s.tool(&key, "list_machines", json!({ "gym": "never" })).await.is_err());
    s.tool(&key, "list_machines", json!({ "gym": "now" })).await.unwrap();
    // the phone names the gyms it follows
    let r = eva.post("/api/sync", json!({ "v": 1, "cursor": null, "changes": [], "gyms": ["now", "never"] })).await.ok();
    assert_eq!(r["gyms"].as_array().unwrap().len(), 2);
    // a new sign-in or a strange gym in the settings changes nothing for others
    assert_eq!(petr.get("/api/gyms/never").await.ok()["mine"], true);
}
#[tokio::test]
async fn hiding_has_its_limits() {
    let s = server();
    let eva = s.person("Eva");
    let petr = old_gym(&s).await;
    let hide = async |p: &Person<'_>, body: Value| p.post("/api/gym-hidden", body).await;
    hide(&petr, json!({ "gym": "g" })).await.fails("invalid");
    hide(&eva, json!({ "gym": "nowhere" })).await.fails("not_found");
    hide(&eva, json!({ "gym": "hall" })).await.fails("not_found"); // nobody added it
    hide(&eva, json!({ "gym": "g", "edit": "nothing" })).await.fails("not_found");
    s.sql(&format!(
        "WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < 200) INSERT INTO users (id, name, created) SELECT 'u' || i, 'U', 1 FROM k;
         INSERT INTO gym_hidden SELECT 'h' || id, '{}', id, 'g', 1 FROM users WHERE name = 'U'",
        eva.id
    ));
    hide(&eva, json!({ "gym": "g" })).await.fails("invalid");
    s.sql("DELETE FROM users WHERE id = 'u1'");
    assert_eq!(
        hide(&eva, json!({ "gym": "g" })).await.ok()["id"].as_str().unwrap().len(),
        eva.get("/api/gym-hidden").await.ok()["hidden"][0]["id"].as_str().unwrap().len()
    );
    // on a server among friends the name helps to find them again
    assert_eq!(eva.get("/api/gym-hidden").await.ok()["hidden"][0]["by"], "Petr");
    s.sql(&format!("DELETE FROM users WHERE id = '{}'", petr.id));
    assert_eq!(eva.get("/api/gym-hidden").await.ok()["hidden"].as_array().unwrap().len(), 199);
    hide(&eva, json!({ "gym": "g" })).await.fails("not_found");
}
#[tokio::test]
async fn who_added_a_gym_finds_the_mark_and_others_do_not() {
    let s = server();
    let (olga, eva) = (owner(&s), s.person("Eva"));
    let petr = old_gym(&s).await;
    for (p, mine) in [(&petr, true), (&eva, false), (&olga, false)] {
        let yes = |v: &Value| v.get("mine") == Some(&json!(true));
        assert_eq!(yes(&p.get("/api/gyms/g").await.ok()), mine);
        assert_eq!(yes(&listed(p, "cz").await[0]), mine);
    }
    // the owner of the server may hide any address, and still did not add it
    assert_eq!(olga.get("/api/gyms/g").await.ok()["mayHide"], true);
    // one person's list is no answer to another's question if it changed
    let tag = petr.get("/api/gym-list/cz").await.headers["etag"].to_str().unwrap().to_owned();
    let bearer = format!("Bearer {}", eva.token);
    let r = s.raw("GET", "/api/gym-list/cz", &[("authorization", &bearer), ("if-none-match", &tag)], String::new()).await;
    assert_eq!(r.status, 200);
}
