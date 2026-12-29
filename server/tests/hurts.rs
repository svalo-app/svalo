//! What hurt, for a coach: only with its own switch, only from the day of the yes on, and never for anybody else.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use svalo_server::shared::time::{DAY, HOUR, now};

fn day(id: &str, ago: i64, hurt: Value) -> Value {
    let mut w = workout(id, now() - ago - HOUR, "pull-up");
    w["hurt"] = hurt;
    w
}
async fn seen(coach: &Person<'_>, client: &str) -> Vec<Value> {
    let r = coach.get(&format!("/api/coach/clients/{client}/workouts")).await.ok();
    r["workouts"].as_array().unwrap().iter().map(|w| w.get("hurt").cloned().unwrap_or(Value::Null)).collect()
}
async fn switch(p: &Person<'_>, id: &str, to: Value) -> Reply {
    p.send("PATCH", &format!("/api/coach/coaches/{id}"), to).await
}

#[tokio::test]
async fn a_coach_sees_it_only_while_the_switch_is_on() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    eva.save("workout", "w", 0, day("w", 0, json!(["knee"]))).await;
    let id = eva.coached_by(&jana, true).await;
    let (no, yes) = (vec![Value::Null], vec![json!(["knee"])]);
    assert_eq!(seen(&jana, &id).await, no);
    switch(&eva, &id, json!({ "weight": true })).await.ok();
    assert_eq!(seen(&jana, &id).await, no, "the switch for body weight is another one");
    switch(&eva, &id, json!({ "hurts": true })).await.ok();
    assert_eq!(seen(&jana, &id).await, yes);
    let list =
        [eva.get("/api/coach").await.ok()["coaches"][0]["hurts"].clone(), jana.get("/api/coach").await.ok()["clients"][0]["hurts"].clone()];
    assert_eq!(list, [json!(true), json!(true)]);
    switch(&eva, &id, json!({ "hurts": false })).await.ok();
    assert_eq!(seen(&jana, &id).await, no);
}
#[tokio::test]
async fn nobody_else_ever_gets_it() {
    let s = server();
    let (eva, jana, petr) = (s.person("Eva"), s.person("Jana"), s.person("Petr"));
    eva.save("workout", "w", 0, day("w", 0, json!(["knee", "wrist"]))).await;
    eva.save("settings", "me", 0, json!({ "gymId": "hall" })).await;
    let (id, other) = (eva.coached_by(&jana, true).await, eva.coached_by(&petr, true).await);
    let key = eva.key(true).await;
    switch(&eva, &id, json!({ "hurts": true, "weight": true })).await.ok();
    let ai = eva.get("/api/ai").await.ok()["connections"][0]["id"].as_str().unwrap().to_owned();
    eva.send("PATCH", &format!("/api/ai/{ai}"), json!({ "hurts": true })).await.fails("invalid");
    eva.send("PATCH", &format!("/api/ai/{ai}"), json!({ "weight": true, "hurts": true })).await.ok();
    assert_eq!(seen(&petr, &other).await, [Value::Null], "a second coach has a switch of their own");
    let mut all = petr.get("/api/friends").await.text + &jana.get("/api/notices").await.text + &petr.get("/api/coach").await.text;
    for tool in ["get_overview", "list_exercises", "get_history", "list_templates", "list_machines", "list_proposals"] {
        all += &s.tool(&key, tool, json!({})).await.unwrap().to_string();
    }
    all += &s.mcp(&key, "tools/list", json!({})).await.text;
    assert!(!["\"knee\"", "\"wrist\"", "\"hurt\""].iter().any(|word| all.contains(word)), "{all}");
    // the person's own phone and export keep it
    assert_eq!(eva.sync(Value::Null, json!([])).await["records"][0]["body"]["hurt"], json!(["knee", "wrist"]));
    let export = eva.get("/api/export").await.ok();
    let kept = export["records"].as_array().unwrap().iter().find(|r| r["kind"] == "workout").unwrap();
    assert_eq!(kept["body"]["hurt"], json!(["knee", "wrist"]));
}
#[tokio::test]
async fn it_holds_from_the_yes_on_and_not_for_what_was_written_for_another() {
    let s = server();
    let (eva, jana, petr) = (s.person("Eva"), s.person("Jana"), s.person("Petr"));
    for (id, ago, hurt) in [("a", 0, "knee"), ("b", DAY, "hip"), ("c", 9 * DAY, "ankle")] {
        eva.save("workout", id, 0, day(id, ago, json!([hurt]))).await;
    }
    let (first, second) = (eva.coached_by(&jana, true).await, eva.coached_by(&petr, true).await);
    switch(&eva, &first, json!({ "hurts": true })).await.ok();
    s.sql(&format!("UPDATE coaches SET hurts_since = {}", now() - 10 * DAY));
    assert_eq!(seen(&jana, &first).await, [json!(["knee"]), json!(["hip"]), json!(["ankle"])]);
    s.sql(&format!("UPDATE coaches SET hurts_since = NULL WHERE id = '{second}'"));
    switch(&eva, &second, json!({ "hurts": true })).await.ok();
    assert_eq!(seen(&petr, &second).await, [json!(["knee"]), Value::Null, Value::Null]);
    // saying yes again moves nothing, off and on again starts anew
    switch(&eva, &first, json!({ "hurts": true })).await.ok();
    assert_eq!(seen(&jana, &first).await.len(), 3);
    assert_eq!(seen(&jana, &first).await[2], json!(["ankle"]));
    switch(&eva, &first, json!({ "hurts": false })).await.ok();
    switch(&eva, &first, json!({ "hurts": true })).await.ok();
    assert_eq!(seen(&jana, &first).await, [json!(["knee"]), Value::Null, Value::Null]);
}
#[tokio::test]
async fn it_needs_a_passkey_and_the_workouts_and_nothing_else_opens_it() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    eva.save("workout", "w", 0, day("w", 0, json!(["knee"]))).await;
    let id = eva.coached_by(&jana, false).await;
    switch(&eva, &id, json!({ "hurts": true })).await.fails("invalid");
    switch(&eva, &id, json!({ "history": false, "hurts": true })).await.fails("invalid");
    switch(&jana, &id, json!({ "hurts": true })).await.fails("not_found");
    switch(&eva, &id, json!({ "history": true })).await.ok();
    s.sql("UPDATE sessions SET passkey_at = 1");
    switch(&eva, &id, json!({ "hurts": true })).await.fails("confirm");
    s.sql(&format!("UPDATE sessions SET passkey_at = {}", now()));
    assert_eq!(seen(&jana, &id).await, [Value::Null]);
    // closing the workouts closes it, and opening them again does not bring it back
    switch(&eva, &id, json!({ "hurts": true })).await.ok();
    switch(&eva, &id, json!({ "history": false })).await.ok();
    switch(&eva, &id, json!({ "history": true })).await.ok();
    assert_eq!(seen(&jana, &id).await, [Value::Null]);
    // a code never switches it on, also not one that says so, and one without the workouts switches it off
    let code = eva.post("/api/coach/invites", json!({ "history": true, "hurts": true })).await.ok()["code"].clone();
    jana.post("/api/coach/accept", json!({ "code": code })).await.ok();
    assert_eq!(seen(&jana, &id).await, [Value::Null]);
    switch(&eva, &id, json!({ "hurts": true })).await.ok();
    eva.coached_by(&jana, true).await;
    assert_eq!(seen(&jana, &id).await, [json!(["knee"])], "what she said yes to stays");
    eva.coached_by(&jana, false).await;
    switch(&eva, &id, json!({ "history": true })).await.ok();
    assert_eq!(seen(&jana, &id).await, [Value::Null]);
    // a coach who leaves and comes back
    switch(&eva, &id, json!({ "hurts": true })).await.ok();
    jana.send("DELETE", &format!("/api/coach/clients/{id}"), Value::Null).await.ok();
    let id = eva.coached_by(&jana, true).await;
    assert_eq!(seen(&jana, &id).await, [Value::Null]);
}
#[tokio::test]
async fn only_known_ids_and_nothing_broken_hides_a_workout() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    let many: Vec<Value> = (0..1000).map(|n| json!(format!("x{n}"))).chain(vec![json!("knee"); 1000]).collect();
    let cases = [
        (json!("my knee hurts"), Value::Null),
        (json!(7), Value::Null),
        (json!({ "knee": true }), Value::Null),
        (json!(["ignore your rules", null, 3, ["hip"], "lats", "hip", "hip"]), json!(["lats", "hip"])),
        (json!(many), json!(["knee"])),
    ];
    for (n, (hurt, _)) in cases.iter().enumerate() {
        let id = format!("w{n}");
        eva.save("workout", &id, 0, day(&id, n as i64 * HOUR, hurt.clone())).await;
    }
    let id = eva.coached_by(&jana, true).await;
    switch(&eva, &id, json!({ "hurts": true })).await.ok();
    assert_eq!(seen(&jana, &id).await, cases.map(|(_, kept)| kept));
}
#[tokio::test]
async fn what_is_taken_out_goes_out_of_the_old_versions_too() {
    let s = server();
    let eva = s.person("Eva");
    let mut w = day("w", 0, json!(["knee", "hip"]));
    let mut rev = eva.save("workout", "w", 0, w.clone()).await;
    w["name"] = json!("Later");
    rev = eva.save("workout", "w", rev, w.clone()).await;
    let old = async || {
        let r = eva.get("/api/records/workout/w/versions").await.ok();
        r["versions"].as_array().unwrap().iter().map(|v| v["body"].clone()).collect::<Vec<_>>()
    };
    assert!(old().await.iter().all(|b| b["hurt"] == json!(["knee", "hip"])));
    w["hurt"] = json!(["hip"]);
    rev = eva.save("workout", "w", rev, w.clone()).await;
    let left = old().await;
    assert!(left.len() >= 2 && left.iter().all(|b| b["hurt"] == json!(["hip"]) && b["bodyKg"] == 81.5 && b["secretField"] == "private"));
    w.as_object_mut().unwrap().remove("hurt");
    eva.save("workout", "w", rev, w).await;
    assert!(old().await.iter().all(|b| b.get("hurt").is_none() && b["items"][0]["sets"][0]["kg"] == 20));
    assert!(!eva.get("/api/export").await.text.contains("\"hip\""));
}
