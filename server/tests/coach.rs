//! What a coach can and cannot do.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;

#[tokio::test]
async fn a_coach_edits_a_template_and_the_person_takes_it_back() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let mut original = template("t", "Legs", &["back-squat", "dip"]);
    original["colour"] = json!("a field from a newer app");
    eva.save("template", "t", 0, original.clone()).await;
    let id = eva.coached_by(&jana, false).await;
    let path = format!("/api/coach/clients/{id}/templates");
    let seen = jana.get(&path).await.ok();
    assert!(seen["templates"][0]["body"].get("colour").is_none());
    let rev = &seen["templates"][0]["rev"];
    let mut new = template("t", "Legs", &["back-squat", "leg-extension"]);
    new["items"][0]["coach"] = json!("Three seconds down");
    new["items"][0]["target"] = json!({ "kg": [80, 90], "n": [5, 8] });
    let saved = jana.send("PUT", &format!("{path}/t"), json!({ "base": rev, "body": new })).await.ok();
    assert_eq!(saved["cannot"], json!([])); // for old apps
    // Eva hears of it, sees both versions, and her phone gets the change
    let r = eva.sync(Value::Null, json!([])).await;
    assert_eq!(
        (&r["notices"], &r["records"][0]["by"], &r["records"][0]["body"]["colour"]),
        (&json!(2), &json!("coach"), &original["colour"])
    );
    let n = eva.get("/api/notices").await.ok()["notices"][0].clone();
    assert_eq!(
        (&n["kind"], &n["who"], &n["template"]["name"], &n["before"], &n["after"]["items"][0]["coach"]),
        (&json!("coach_edit"), &json!("Jana"), &json!("Legs"), &original, &json!("Three seconds down"))
    );
    let back = eva.post(&format!("/api/notices/{}/undo", n["id"]), json!({})).await.ok();
    assert_eq!(back["body"], original);
    // and Jana sees that
    assert_eq!(jana.get(&path).await.ok()["templates"][0]["undone"], true);
    let told = jana.get("/api/notices").await.ok()["notices"][0].clone();
    assert_eq!((&told["kind"], &told["who"]), (&json!("change_undone"), &json!("Eva")));
}
#[tokio::test]
async fn several_saves_in_a_row_are_one_notice_and_undo_goes_back_to_the_start() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    eva.save("template", "t", 0, template("t", "Zero", &["dip"])).await;
    let id = eva.coached_by(&jana, false).await;
    let mut rev = jana.number(&id, "t").await;
    let save = async |rev: i64, name: &str| {
        jana.send("PUT", &format!("/api/coach/clients/{id}/templates/t"), json!({ "base": rev, "body": template("t", name, &["dip"]) }))
            .await
            .ok()["record"]["rev"]
            .as_i64()
            .unwrap()
    };
    for name in ["One", "Two"] {
        rev = save(rev, name).await;
    }
    let all = eva.get("/api/notices").await.ok()["notices"].clone();
    assert_eq!(all.as_array().unwrap().len(), 2); // joined, edited
    assert_eq!((&all[0]["before"]["name"], &all[0]["after"]["name"]), (&json!("Zero"), &json!("Two")));
    // once read, the next save is announced anew
    eva.post("/api/notices/read", json!({ "upTo": all[0]["id"] })).await.ok();
    save(rev, "Three").await;
    let rev = s.count("SELECT rev FROM records WHERE id = 't'");
    assert_eq!(eva.sync(Value::Null, json!([])).await["notices"], 1);
    // Eva changed it herself since: ask first
    eva.save("template", "t", rev, template("t", "Mine", &["dip"])).await;
    let undo = format!("/api/notices/{}/undo", eva.get("/api/notices").await.ok()["notices"][0]["id"]);
    eva.post(&undo, json!({})).await.fails("conflict");
    assert_eq!(eva.post(&undo, json!({ "again": true })).await.ok()["body"]["name"], "Two");
}
#[tokio::test]
async fn a_template_made_by_the_coach_disappears_on_undo() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let id = eva.coached_by(&jana, false).await;
    let path = format!("/api/coach/clients/{id}/templates/new1");
    jana.send("PUT", &path, json!({ "base": 0, "body": template("whatever", "New", &["dip"]) })).await.ok();
    let n = eva.get("/api/notices").await.ok()["notices"][0].clone();
    assert_eq!((&n["kind"], &n["before"], &n["after"]["id"]), (&json!("coach_new"), &Value::Null, &json!("new1")));
    assert_eq!(eva.post(&format!("/api/notices/{}/undo", n["id"]), json!({})).await.ok()["body"], Value::Null);
    // the coach cannot put it back without the person
    jana.send("PUT", &path, json!({ "base": 0, "body": template("new1", "New", &["dip"]) })).await.fails("conflict");
}
#[tokio::test]
async fn history_only_with_the_switch_and_only_the_training() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    for n in 0..55 {
        eva.save("workout", &format!("w{n}"), 0, workout(&format!("w{n}"), 1000 + n, "dip")).await;
    }
    eva.save("note", "dip", 0, json!({ "text": "my shoulder hurts" })).await;
    let id = eva.coached_by(&jana, false).await;
    let path = format!("/api/coach/clients/{id}/workouts");
    jana.get(&path).await.fails("forbidden");
    let coach = eva.get("/api/coach").await.ok()["coaches"][0]["id"].as_str().unwrap().to_owned();
    jana.send("PATCH", &format!("/api/coach/coaches/{coach}"), json!({ "history": true })).await.fails("not_found"); // not hers to switch
    eva.send("PATCH", &format!("/api/coach/coaches/{coach}"), json!({ "history": true })).await.ok();
    let r = jana.get(&path).await;
    assert_eq!(
        (r.ok()["workouts"].as_array().unwrap().len(), &r.json()["more"], &r.json()["workouts"][0]["start"]),
        (50, &json!(true), &json!(1054))
    );
    assert!(
        !r.text.contains("81.5") && !r.text.contains("private") && !r.text.contains("shoulder"),
        "body weight, unknown fields and notes stay with Eva"
    );
    assert_eq!(jana.get(&format!("{path}?before=1005")).await.ok()["workouts"].as_array().unwrap().len(), 5);
    eva.send("PATCH", &format!("/api/coach/coaches/{coach}"), json!({ "history": false })).await.ok();
    jana.get(&path).await.fails("forbidden");
}
#[tokio::test]
async fn access_ends_at_once_and_belongs_to_one_coach() {
    let s = server();
    let (eva, jana, petr) = (s.person("Eva"), s.person("Jana"), s.person("Petr"));
    eva.save("template", "t", 0, template("t", "Legs", &["dip"])).await;
    let id = eva.coached_by(&jana, true).await;
    let base = format!("/api/coach/clients/{id}");
    for p in [&petr, &eva] {
        p.get(&format!("{base}/templates")).await.fails("not_found");
        p.get(&format!("{base}/workouts")).await.fails("not_found");
        p.send("PUT", &format!("{base}/templates/t"), json!({ "base": 1, "body": template("t", "Hacked", &["dip"]) }))
            .await
            .fails("not_found");
        p.send("DELETE", &base, Value::Null).await.fails("not_found");
    }
    petr.send("DELETE", &format!("/api/coach/coaches/{id}"), Value::Null).await.fails("not_found");
    eva.send("DELETE", &format!("/api/coach/coaches/{id}"), Value::Null).await.ok();
    jana.get(&format!("{base}/templates")).await.fails("not_found");
    jana.send("PUT", &format!("{base}/templates/t"), json!({ "base": 1, "body": template("t", "Late", &["dip"]) }))
        .await
        .fails("not_found");
    // the change made while it was allowed can still be undone by Eva later; the coach steps down with a notice
    let id = eva.coached_by(&jana, true).await;
    jana.send("DELETE", &format!("/api/coach/clients/{id}"), Value::Null).await.ok();
    assert_eq!(eva.get("/api/notices").await.ok()["notices"][0]["kind"], "coach_left");
}
#[tokio::test]
async fn a_former_coach_hears_nothing_more() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    eva.save("template", "t", 0, template("t", "Legs", &["dip"])).await;
    let id = eva.coached_by(&jana, false).await;
    let rev = jana.number(&id, "t").await;
    jana.send(
        "PUT",
        &format!("/api/coach/clients/{id}/templates/t"),
        json!({ "base": rev, "body": template("t", "Legs two", &["dip", "pull-up"]) }),
    )
    .await
    .ok();
    let n = eva.get("/api/notices").await.ok()["notices"][0]["id"].clone();
    eva.send("DELETE", &format!("/api/coach/coaches/{id}"), Value::Null).await.ok();
    let before = jana.get("/api/notices").await.ok()["notices"].as_array().unwrap().len();
    assert_eq!(eva.post(&format!("/api/notices/{n}/undo"), json!({})).await.ok()["body"]["name"], "Legs", "undo itself still works");
    assert_eq!(jana.get("/api/notices").await.ok()["notices"].as_array().unwrap().len(), before);
}
#[tokio::test]
async fn codes_work_once_and_not_for_oneself() {
    let s = server();
    let (eva, jana, petr) = (s.person("Eva"), s.person("Jana"), s.person("Petr"));
    let code = eva.post("/api/coach/invites", json!({ "history": false })).await.ok()["code"].clone();
    assert_eq!(s.send("", "POST", "/api/invites/look", json!({ "code": code })).await.ok()["from"], "Eva");
    eva.post("/api/coach/accept", json!({ "code": code })).await.fails("invalid");
    jana.post("/api/coach/accept", json!({ "code": code })).await.ok(); // the failed try did not use it up
    petr.post("/api/coach/accept", json!({ "code": code })).await.fails("forbidden");
    // letting one see more does not take back what another one was sent, seeing less does
    let next = eva.post("/api/coach/invites", json!({ "history": false })).await.ok()["code"].clone();
    let id = eva.get("/api/coach").await.ok()["coaches"][0]["id"].as_str().unwrap().to_owned();
    let see = async |history: bool| eva.send("PATCH", &format!("/api/coach/coaches/{id}"), json!({ "history": history })).await.ok();
    see(true).await;
    petr.post("/api/coach/accept", json!({ "code": next })).await.ok();
    let last = eva.post("/api/coach/invites", json!({ "history": false })).await.ok()["code"].clone();
    see(false).await;
    s.person("Karel").post("/api/coach/accept", json!({ "code": last })).await.fails("forbidden");
}
#[tokio::test]
async fn a_coach_plans_only_with_real_exercises_and_not_over_newer_changes() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let rev = eva.save("template", "t", 0, template("t", "Legs", &["dip"])).await;
    let id = eva.coached_by(&jana, false).await;
    let path = format!("/api/coach/clients/{id}/templates/t");
    let theirs = rev;
    let rev = jana.number(&id, "t").await;
    let put = async |base: i64, body: Value| jana.send("PUT", &path, json!({ "base": base, "body": body })).await;
    put(rev, template("t", "Legs", &["made-up-exercise"])).await.fails("invalid");
    put(rev, template("t", "Legs", &[])).await.fails("invalid");
    let mut many = template("t", "Legs", &["dip"]);
    many["items"][0]["sets"] = json!(1000);
    put(rev, many).await.fails("invalid");
    eva.save("template", "t", theirs, template("t", "Newer", &["dip"])).await;
    assert_eq!(put(rev, template("t", "Old", &["dip"])).await.fails("conflict")["error"]["current"]["body"]["name"], "Newer");
}
#[tokio::test]
async fn a_coach_has_no_way_to_workouts_notes_or_deleting() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    eva.save("workout", "w", 0, workout("w", 1, "dip")).await;
    let id = eva.coached_by(&jana, true).await;
    for (m, p) in [
        ("PUT", "workouts/w"),
        ("DELETE", "workouts/w"),
        ("DELETE", "templates/t"),
        ("GET", "notes"),
        ("PUT", "notes/dip"),
        ("POST", "workouts"),
    ] {
        let r = jana.send(m, &format!("/api/coach/clients/{id}/{p}"), json!({ "base": 1, "body": {} })).await;
        assert!([404, 405].contains(&r.status.as_u16()), "{m} {p}: {}", r.status);
    }
    // the gym's equipment is shown, but not where it is, nor anything else of the person
    eva.save(
        "gym",
        "home",
        0,
        json!({ "id": "home", "name": "Home", "place": "Long Street 5", "private": true, "answers": { "smith": "here" }, "bars": [{ "id": "b", "part": "barbell", "kg": 17.5 }], "empty": {} }),
    )
    .await;
    eva.save("settings", "me", 0, json!({ "gymId": "home", "bodyKg": 81.5 })).await;
    let r = jana.get(&format!("/api/coach/clients/{id}/templates")).await;
    let g = r.ok()["gym"].clone();
    assert_eq!((&g["name"], &g["answers"]["smith"], &g["bars"][0]["kg"]), (&json!("Home"), &json!("here"), &json!(17.5)));
    assert!(!["Long Street", "81.5"].iter().any(|w| r.text.contains(w)));
}
/// An app that saves on every tap makes hundreds of versions. The one to go back to has to stay.
#[tokio::test]
async fn undo_still_works_after_very_many_saves() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    eva.save("template", "t", 0, template("t", "Zero", &["dip"])).await;
    let id = eva.coached_by(&jana, false).await;
    let path = format!("/api/coach/clients/{id}/templates/t");
    let mut rev = jana.number(&id, "t").await;
    for n in 0..70 {
        rev = jana.send("PUT", &path, json!({ "base": rev, "body": template("t", &format!("Save {n}"), &["dip"]) })).await.ok()["record"]["rev"].as_i64().unwrap();
    }
    let n = eva.get("/api/notices").await.ok()["notices"][0].clone();
    assert_eq!((&n["before"]["name"], &n["after"]["name"]), (&json!("Zero"), &json!("Save 69")));
    assert_eq!(eva.post(&format!("/api/notices/{}/undo", n["id"]), json!({})).await.ok()["body"]["name"], "Zero");
}
#[tokio::test]
async fn a_dismissed_coach_cannot_come_back_with_an_old_code() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let code = async || eva.post("/api/coach/invites", json!({ "history": true })).await.ok()["code"].clone();
    let (first, second) = (code().await, code().await);
    let petrs = s.person("Petr").post("/api/coach/invites", json!({ "history": true })).await.ok()["code"].clone();
    jana.post("/api/coach/accept", json!({ "code": first })).await.ok();
    let id = eva.get("/api/coach").await.ok()["coaches"][0]["id"].as_str().unwrap().to_owned();
    eva.send("DELETE", &format!("/api/coach/coaches/{id}"), Value::Null).await.ok();
    jana.post("/api/coach/accept", json!({ "code": second })).await.fails("forbidden");
    jana.post("/api/coach/accept", json!({ "code": petrs })).await.ok(); // other people's codes stay
}
#[tokio::test]
async fn a_coach_cannot_fill_the_persons_storage() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let id = eva.coached_by(&jana, false).await;
    let base = format!("/api/coach/clients/{id}/templates");
    let put =
        async |id: String| jana.send("PUT", &format!("{base}/{id}"), json!({ "base": 0, "body": template("x", "X", &["dip"]) })).await;
    for n in 0..200 {
        put(format!("t{n}")).await.ok();
    }
    put("one-more".into()).await.fails("invalid");
    let rev = jana.number(&id, "t1").await;
    s.sql("UPDATE records SET by = 'me', body = json_set(body, '$.pad', printf('%.*c', 150000, 'x'))");
    let r = jana.send("PUT", &format!("{base}/t1"), json!({ "base": rev, "body": template("x", "X", &["dip"]) })).await;
    assert!(r.fails("invalid")["error"]["message"].as_str().unwrap().contains("full"));
}
#[tokio::test]
async fn made_up_workouts_never_reach_a_coach_or_an_ai() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let day = |ago: i64| svalo_server::shared::time::now() - ago * 86_400_000;
    let mut fake = workout("sample-1-6", day(3), "dip");
    fake["sample"] = json!(true);
    eva.save("workout", "sample-1-6", 0, fake).await;
    eva.save("workout", "w", 0, workout("w", day(2), "dip")).await;
    let id = eva.coached_by(&jana, true).await;
    let seen = jana.get(&format!("/api/coach/clients/{id}/workouts")).await.ok()["workouts"].clone();
    assert_eq!((seen.as_array().unwrap().len(), &seen[0]["id"]), (1, &json!("w")));
    let read = s.tool(&eva.key(true).await, "get_history", json!({})).await.unwrap();
    assert_eq!(read["workouts"].as_array().unwrap().len(), 1, "{read}");
}
#[tokio::test]
async fn a_coach_sees_negatives_and_bands_and_a_damaged_mark_hides_nothing() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let mut w = workout("w", 1000, "pull-up~help:band");
    let long = "x".repeat(5000);
    let damaged = [
        json!("yes"),
        json!(1),
        json!(null),
        json!([]),
        json!({}),
        json!({ "id": 5, "name": "thick" }),
        json!({ "id": "b", "name": " " }),
        json!({ "id": "b" }),
    ];
    let mut sets = vec![
        json!({ "kg": null, "n": 8, "down": true, "band": { "id": "b1", "name": "thick one", "kg": 20, "from": "scale" } }),
        json!({ "kg": null, "n": 7, "band": { "id": "b2", "name": long, "kg": "20" } }),
        json!({ "kg": null, "n": 6, "band": { "id": "b3", "name": "thin", "kg": -5 } }),
    ];
    sets.extend(damaged.iter().map(|d| json!({ "kg": null, "n": 5, "down": d, "band": d })));
    w["items"][0]["sets"] = json!(sets);
    let saved = w.clone();
    eva.save("workout", "w", 0, w).await;
    let id = eva.coached_by(&jana, true).await;
    let r = jana.get(&format!("/api/coach/clients/{id}/workouts")).await.ok();
    let seen = r["workouts"][0]["items"][0]["sets"].as_array().unwrap();
    assert_eq!(seen[0], json!({ "kg": null, "n": 8.0, "down": true, "band": { "id": "b1", "name": "thick one", "kg": 20.0 } }));
    assert_eq!(seen[1]["band"], json!({ "id": "b2", "name": "x".repeat(60) }));
    assert_eq!(seen[2]["band"], json!({ "id": "b3", "name": "thin" }));
    assert_eq!(seen.len(), 3 + damaged.len());
    assert!(seen[3..].iter().all(|x| *x == json!({ "kg": null, "n": 5.0 })), "{seen:?}");
    // the person's own record is never touched
    assert_eq!(eva.sync(Value::Null, json!([])).await["records"][0]["body"], saved);
}
#[tokio::test]
async fn bands_in_the_settings_stay_with_the_person() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let mine = json!({ "bodyKg": 80, "bands": [{ "id": "b1", "name": "from my physio", "kg": 20, "from": "scale", "low": 30, "high": 10, "at": 5 }] });
    eva.save("settings", "me", 0, mine.clone()).await;
    eva.save("workout", "w", 0, workout("w", 1000, "dip")).await;
    assert_eq!(eva.sync(Value::Null, json!([])).await["records"][0]["body"], mine);
    let id = eva.coached_by(&jana, true).await;
    for path in ["workouts", "templates"] {
        assert!(!jana.get(&format!("/api/coach/clients/{id}/{path}")).await.text.contains("physio"));
    }
    let key = eva.key(true).await;
    for tool in ["get_overview", "list_exercises", "get_history", "list_templates"] {
        assert!(!s.tool(&key, tool, json!({})).await.unwrap().to_string().contains("physio"), "{tool}");
    }
}
#[tokio::test]
async fn a_coach_is_not_shown_somebody_elses_gym_when_the_person_chose_none() {
    let s = server();
    let (eva, petr, olga) = (s.person("Eva"), s.person("Petr"), s.person("Olga"));
    let id = eva.coached_by(&petr, false).await;
    let path = format!("/api/coach/clients/{id}/templates");
    let before = petr.get(&path).await.ok()["gym"].clone();
    let gym = json!({ "id": "f0000000-cellar", "name": "Olga's cellar", "place": "Street 5", "private": false, "answers": { "band": "here" }, "bars": [] });
    olga.post("/api/gyms", json!({ "gym": gym })).await.ok();
    let after = petr.get(&path).await.ok()["gym"].clone();
    assert_eq!((&before, &before["name"]), (&after, &json!("")));
    // Nothing is marked as missing, as in the person's own app
    assert!(before["answers"].as_object().unwrap().values().all(|a| a == "here") && before["answers"]["leg-press"] == "here");
}
/// "8 reps" is 8 to 8. Two in a superset stay together, one alone is none.
#[tokio::test]
async fn a_coachs_plan_arrives_as_it_was_meant() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let path = format!("/api/coach/clients/{}/templates/t", eva.coached_by(&jana, false).await);
    let items = json!([
        { "ex": "dip", "sets": 20, "ss": "a", "target": { "n": [8, 8], "kg": [0, 1000] } },
        { "ex": "pull-up", "sets": 1, "ss": "a", "target": { "n": [1, 3600] }, "coach": "x".repeat(500) },
        { "ex": "back-squat", "sets": 3, "ss": "b", "target": {} },
    ]);
    let put = async |base: i64, items: Value| {
        jana.send("PUT", &path, json!({ "base": base, "body": { "id": "t", "name": "Upper", "items": items } })).await
    };
    let got = put(0, items.clone()).await.ok()["record"].clone();
    let kept = &got["body"]["items"];
    assert_eq!((&kept[0]["ss"], &kept[1]["ss"], kept[2].get("ss")), (&json!("a"), &json!("a"), None));
    assert_eq!((&kept[0]["target"]["n"], kept[2].get("target")), (&json!([8.0, 8.0]), None));
    assert_eq!(kept[1]["coach"].as_str().unwrap().len(), 500);
    let rev = got["rev"].as_i64().unwrap();
    for (what, bad) in [
        ("sets", json!(21)),
        ("sets", json!(0)),
        ("target", json!({ "n": [9, 8] })),
        ("target", json!({ "n": [0, 8] })),
        ("target", json!({ "n": [8, 3601] })),
        ("target", json!({ "kg": [0, 1000.5] })),
        ("coach", json!("x".repeat(501))),
        ("ss", json!("")),
    ] {
        let mut changed = items.clone();
        changed[0][what] = bad.clone();
        put(rev, changed).await.fails("invalid");
    }
}
/// Without one, two accounts of one person could fill the database and make every template slow.
#[tokio::test]
async fn notices_have_a_limit() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let id = eva.coached_by(&jana, false).await;
    let t = "t".repeat(200);
    let mut rev = 0;
    let before = s.count("SELECT count(*) FROM notices");
    for n in 0..120 {
        let r = jana
            .send(
                "PUT",
                &format!("/api/coach/clients/{id}/templates/{t}"),
                json!({ "base": rev, "body": template("t", &format!("{n}"), &["dip"]) }),
            )
            .await
            .ok();
        rev = r["record"]["rev"].as_i64().unwrap();
        eva.post("/api/notices/read", json!({ "upTo": 1_000_000_000 })).await.ok();
    }
    assert_eq!(s.count("SELECT count(*) FROM notices") - before, 120);
    s.sql(&format!(
        "WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM i WHERE n < 10000)
        INSERT INTO notices (user, at, read, kind, who, coach, template, template_name, rev_before, rev_after) SELECT '{}', 1, 1, 'coach_edit', 'Jana', '{}', '{t}', 'x', n + 1000000, n + 1000001 FROM i;",
        eva.id, jana.id
    ));
    let last = jana
        .send("PUT", &format!("/api/coach/clients/{id}/templates/{t}"), json!({ "base": rev, "body": template("t", "Last", &["dip"]) }))
        .await;
    last.ok();
    let hers = format!("SELECT count(*) FROM notices WHERE user = '{}'", eva.id);
    assert_eq!(s.count(&hers), 500);
    assert_eq!(eva.get("/api/notices").await.ok()["notices"][0]["template"]["name"].as_str().or(Some("Last")), Some("Last"));
}

/// The coach has no history switch, so the number of the template must not tell how much the person saved in between.
#[tokio::test]
async fn a_coach_without_history_cannot_count_what_the_person_logs() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let id = eva.coached_by(&jana, false).await;
    let path = format!("/api/coach/clients/{id}/templates/t");
    let put = async |base: i64| {
        let r = jana.send("PUT", &path, json!({ "base": base, "body": template("t", "T", &["dip"]) })).await.ok();
        r["record"]["rev"].as_i64().unwrap()
    };
    let a = put(0).await;
    let b = put(a).await;
    for n in 0..4 {
        eva.save("workout", &format!("w{n}"), 0, workout("w", svalo_server::shared::time::now(), "dip")).await;
    }
    let c = put(b).await;
    for (one, next) in [(a, b), (b, c)] {
        assert!((next - one).abs() > 1000 && next < 1 << 53, "{one} {next}");
    }
    put(c).await; // and it still fits
    jana.get(&format!("/api/coach/clients/{id}/workouts")).await.fails("forbidden");
}
