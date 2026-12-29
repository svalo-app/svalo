//! Shared gyms: small edits by several people, conflicts, undo.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;

fn edit(id: &str, field: &str, key: &str, from: Value, to: Value) -> Value {
    json!({ "id": id, "field": field, "key": key, "from": from, "to": to })
}
async fn send(p: &Person<'_>, edits: Value) -> Value {
    p.post("/api/gyms/hall/edits", json!({ "edits": edits })).await.ok()
}

#[tokio::test]
async fn the_first_gym_is_there_and_everyone_sees_edits() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let start = petr.sync(Value::Null, json!([])).await;
    assert_eq!(start["gyms"][0]["id"], "hall");
    assert_eq!(start["gyms"][0]["bars"][0]["kg"], 20.0);
    send(
        &eva,
        json!([
            edit("e1", "part", "rope", Value::Null, json!("here")),
            edit("e2", "ratio", "cable", Value::Null, json!(2)),
            edit("e3", "empty", "hack-squat", Value::Null, json!(45.5)),
            edit("e4", "bar", "safety", Value::Null, json!({ "part": "barbell", "kg": 30 }))
        ]),
    )
    .await;
    let now = petr.sync(start["cursor"].clone(), json!([])).await;
    let g = &now["gyms"][0];
    assert_eq!(
        (&g["answers"]["rope"], &g["ratio"]["cable"], &g["empty"]["hack-squat"], &g["bars"][3]["kg"]),
        (&json!("here"), &json!(2.0), &json!(45.5), &json!(30.0))
    );
    assert_eq!(petr.sync(now["cursor"].clone(), json!([])).await["gyms"], json!([]));
}
#[tokio::test]
async fn offline_edits_of_two_people_do_not_collide_unless_they_disagree() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    send(&eva, json!([edit("a", "part", "rope", Value::Null, json!("here"))])).await;
    let r = send(
        &petr,
        json!([
            edit("b", "part", "v-bar", Value::Null, json!("here")),
            edit("c", "part", "rope", Value::Null, json!("gone")),
            edit("d", "part", "rope", Value::Null, json!("here"))
        ]),
    )
    .await;
    assert_eq!(r["results"], json!([{ "ok": true }, { "ok": false, "code": "conflict", "now": "here" }, { "ok": true }]));
    // sent again after a lost answer
    let again = send(&petr, json!([edit("b", "part", "v-bar", Value::Null, json!("here"))])).await;
    assert_eq!(again["results"][0]["ok"], true);
    assert_eq!(petr.get("/api/gyms/hall/edits").await.ok()["edits"].as_array().unwrap().len(), 2);
}
#[tokio::test]
async fn an_edit_repeated_late_does_not_undo_newer_ones() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let first = edit("a", "part", "rope", Value::Null, json!("here"));
    send(&eva, json!([first])).await;
    send(&petr, json!([edit("b", "part", "rope", json!("here"), json!("gone"))])).await;
    send(&eva, json!([edit("c", "part", "rope", json!("here"), json!("gone"))])).await;
    let r = send(&eva, json!([first])).await;
    assert_eq!((&r["results"][0]["ok"], &r["gym"]["answers"]["rope"]), (&json!(true), &json!("gone")));
    send(&petr, json!([edit("a", "part", "box", Value::Null, json!("gone"))])).await["results"][0]["code"]
        .as_str()
        .filter(|c| *c == "invalid")
        .expect("someone else's edit id");
}
#[tokio::test]
async fn undo_brings_the_old_value_back_and_names_who_did_what() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    send(&eva, json!([edit("a", "bar", "barbell", json!({ "part": "barbell", "kg": 20 }), json!({ "part": "barbell", "kg": 15 }))])).await;
    let list = petr.get("/api/gyms/hall/edits").await.ok();
    assert_eq!(
        (&list["edits"][0]["by"], &list["edits"][0]["from"]["kg"], &list["edits"][0]["to"]["kg"]),
        (&json!("Eva"), &json!(20.0), &json!(15.0))
    );
    let undo = async |new: &str| petr.post("/api/gyms/hall/edits/a/undo", json!({ "id": new })).await;
    assert_eq!(undo("u").await.ok()["bars"][0]["kg"], 20.0);
    undo("u2").await.ok(); // already undone: nothing happens
    assert_eq!(petr.get("/api/gyms/hall/edits").await.ok()["edits"].as_array().unwrap().len(), 2);
    for (n, kg) in [("n", 18), ("m", 19)] {
        send(
            &eva,
            json!([edit(
                n,
                "bar",
                "barbell",
                json!({ "part": "barbell", "kg": if n == "n" { 20 } else { 18 } }),
                json!({ "part": "barbell", "kg": kg })
            )]),
        )
        .await;
    }
    let r = petr.post("/api/gyms/hall/edits/n/undo", json!({ "id": "z" })).await.fails("conflict");
    assert_eq!(r["error"]["now"]["kg"], 19.0);
}
#[tokio::test]
async fn sharing_ones_own_gym_and_taking_it_away_again() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let gym = json!({ "id": "g1", "name": "Garage", "private": true, "answers": { "rack": "here" }, "bars": [{ "id": "b", "part": "barbell", "kg": 20 }], "empty": {}, "ratio": { "cable": 2 }, "extra": "x" });
    let g = eva.post("/api/gyms", json!({ "gym": gym })).await.ok();
    assert_eq!(g["place"], Value::Null);
    for (id, place, kept) in [("g2", json!(" By  the river "), json!("By the river")), ("g3", json!("  "), Value::Null)] {
        let r = eva.post("/api/gyms", json!({ "gym": { "id": id, "name": "Garage", "place": place } })).await.ok();
        assert_eq!(r["place"], kept);
    }
    assert!(g.get("extra").is_none() && g.get("private").is_none());
    petr.post("/api/gyms", json!({ "gym": gym })).await.fails("conflict");
    let first = petr.get("/api/gyms/g1/edits").await.ok()["edits"][0]["id"].as_str().unwrap().to_owned();
    let undo = format!("/api/gyms/g1/edits/{first}/undo");
    assert_eq!(petr.post(&undo, json!({ "id": "p" })).await.ok()["removed"], false, "one other person cannot take it away");
    assert_eq!(eva.post(&undo, json!({ "id": "u" })).await.ok()["removed"], true);
}
#[tokio::test]
async fn nonsense_is_refused() {
    let s = server();
    let eva = s.person("Eva");
    let bad = [
        edit("1", "part", "rope", Value::Null, json!("maybe")),
        edit("2", "part", "a b<script>", Value::Null, json!("here")),
        edit("3", "bar", "x", Value::Null, json!({ "part": "barbell", "kg": -5 })),
        edit("4", "ratio", "cable", Value::Null, json!(0)),
        edit("5", "name", "", json!("Iron Hall"), json!("")),
        edit("6", "colour", "", Value::Null, json!(1)),
        json!({ "id": "7", "field": "part", "from": null, "to": "here" }),
        edit("8", "part", "rope", Value::Null, json!(5)),
        edit("9", "removed", "", json!(false), json!("yes")),
        edit("", "ratio", "cable", Value::Null, json!(2)),
    ];
    let r = send(&eva, json!(bad)).await;
    assert!(r["results"].as_array().unwrap().iter().all(|r| r["code"] == "invalid"), "{r}");
    eva.post("/api/gyms/nowhere/edits", json!({ "edits": [] })).await.fails("not_found");
}
#[tokio::test]
async fn a_private_gym_stays_private() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    eva.save("gym", "home", 0, json!({ "id": "home", "name": "Evas flat", "private": true, "answers": {}, "bars": [], "empty": {} })).await;
    assert!(!petr.sync(Value::Null, json!([])).await.to_string().contains("Evas flat"));
    petr.get("/api/gyms/home/edits").await.fails("not_found");
}
/// Equipment nobody ticked is not there.
#[tokio::test]
async fn a_new_shared_gym_starts_empty() {
    let s = server();
    let eva = s.person("Eva");
    eva.post("/api/gyms", json!({ "gym": { "id": "g1", "name": "Park", "private": true, "answers": { "pull-up-bar": "here" } } }))
        .await
        .ok();
    eva.save("settings", "me", 0, json!({ "gymId": "g1" })).await;
    let key = eva.key(false).await;
    let o = s.tool(&key, "get_overview", json!({})).await.unwrap();
    let park = o["gyms"].as_array().unwrap().iter().find(|g| g["id"] == "g1").unwrap();
    assert_eq!((&park["equipment"], &park["in_use"]), (&json!(["Pull-up bar"]), &json!(true)));
}
#[tokio::test]
async fn many_large_gyms_come_in_parts() {
    let s = server();
    let answers: serde_json::Map<String, Value> = (0..500).map(|n| (format!("{n:-<60}"), json!("here"))).collect();
    for who in 0..3 {
        let p = s.person(&format!("P{who}"));
        for n in 0..15 {
            p.post("/api/gyms", json!({ "gym": { "id": format!("gym-{who}-{n}"), "name": "G", "answers": answers } })).await.ok();
        }
    }
    let eva = s.person("Eva");
    let (mut cursor, mut seen, mut rounds) = (Value::Null, 0, 0);
    loop {
        let r = eva.post("/api/sync", json!({ "v": 1, "cursor": cursor, "changes": [] })).await;
        assert!(r.text.len() < 2 << 20);
        let a = r.ok();
        seen += a["gyms"].as_array().unwrap().len();
        cursor = a["cursor"].clone();
        rounds += 1;
        if a["more"] == false {
            break;
        }
    }
    assert_eq!((seen, rounds > 1), (46, true));
}
#[tokio::test]
async fn a_gym_with_the_id_of_someones_private_one_is_refused() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    eva.save("gym", "cellar", 0, json!({ "id": "cellar", "name": "Cellar" })).await;
    petr.post("/api/gyms", json!({ "gym": { "id": "cellar", "name": "X" } })).await.fails("invalid");
    eva.post("/api/gyms", json!({ "gym": { "id": "cellar", "name": "Cellar" } })).await.ok(); // she may share her own
}
#[tokio::test]
async fn an_answer_can_be_taken_back_to_unknown() {
    let s = server();
    let eva = s.person("Eva");
    let bar = json!({ "part": "barbell", "kg": 15 });
    let there = [
        ("part", "rope", json!("gone")),
        ("ratio", "cable", json!(2)),
        ("empty", "smith", json!(12)),
        ("bar", "light", bar),
        ("place", "", json!("By the river")),
    ];
    let was = eva.sync(Value::Null, json!([])).await["gyms"][0].clone();
    let from = |field: &str| if field == "place" { was["place"].clone() } else { Value::Null };
    let put: Vec<Value> = there.iter().enumerate().map(|(n, (f, k, v))| edit(&format!("a{n}"), f, k, from(f), v.clone())).collect();
    let with = send(&eva, json!(put)).await["gym"].clone();
    assert_eq!((&with["answers"]["rope"], &with["place"]), (&json!("gone"), &json!("By the river")));
    let back: Vec<Value> = there.iter().enumerate().map(|(n, (f, k, v))| edit(&format!("b{n}"), f, k, v.clone(), Value::Null)).collect();
    let r = send(&eva, json!(back)).await;
    assert!(r["results"].as_array().unwrap().iter().all(|r| r["ok"] == true), "{r}");
    for field in ["answers", "ratio", "empty", "bars"] {
        assert_eq!(r["gym"][field], was[field], "{field}");
    }
    assert_eq!(r["gym"]["place"], Value::Null);
}
/// Something wrong with the server is told as that. Named a wrong edit, the phone would throw it away.
#[tokio::test]
async fn a_broken_server_does_not_blame_the_edit() {
    let s = server();
    let eva = s.person("Eva");
    s.sql("ALTER TABLE gym_edits RENAME TO broken");
    let edits = json!({ "edits": [edit("e1", "ratio", "cable", Value::Null, json!(2))] });
    eva.post("/api/gyms/hall/edits", edits).await.fails("server");
}
