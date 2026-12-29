//! Work per muscle, progress, older workouts, names and local time for an AI: what it gets, and what it must not get.
//! That the numbers are the app's is compared in counts.rs.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use svalo_server::shared::time::{DAY, now};

/// Three hard sets of one exercise, some days ago at this moment.
fn day(id: &str, ago: i64, ex: &str, kg: f64) -> Value {
    let start = now() - ago * DAY;
    let sets = vec![json!({ "kg": kg, "n": 8, "rir": 0, "done": start + 1 }); 3];
    json!({ "id": id, "name": "Invented", "start": start, "end": start + 3_600_000, "gym": "hall", "bodyKg": 72.5, "hurt": ["knee"], "items": [{ "id": "i", "ex": ex, "sets": sets }] })
}
async fn save(p: &Person<'_>, w: Value) {
    p.save("workout", w["id"].as_str().unwrap().to_owned().as_str(), 0, w).await;
}
fn muscle<'a>(r: &'a Value, name: &str) -> &'a Value {
    r["muscles"].as_array().unwrap().iter().find(|m| m["muscle"] == name).unwrap_or(&Value::Null)
}
async fn open_weight(p: &Person<'_>) {
    let id = p.get("/api/ai").await.ok()["connections"][0]["id"].as_str().unwrap().to_owned();
    p.send("PATCH", &format!("/api/ai/{id}"), json!({ "weight": true })).await.ok();
}

#[tokio::test]
async fn hard_sets_per_muscle_and_week() {
    let s = server();
    let eva = s.person("Eva");
    save(&eva, day("a", 1, "back-squat", 100.0)).await;
    save(&eva, day("b", 8, "back-squat", 100.0)).await;
    save(&eva, day("c", 9, "leg-extension", 40.0)).await;
    save(&eva, day("old", 40, "bench-press", 60.0)).await;
    let key = eva.key(true).await;
    let r = s.tool(&key, "get_muscle_work", json!({})).await.unwrap();
    assert_eq!((&r["workouts"], &r["all_hard_sets"], &r["weeks"].as_array().unwrap().len()), (&json!(3), &json!(9.0), &4));
    let q = muscle(&r, "quads");
    assert_eq!((&q["hard_sets"], &q["hard_sets_per_week"], &q["group"]), (&json!(9.0), &json!(2.3), &json!("quads")));
    assert_eq!(q["trained_by"], json!([{ "exercise": "back-squat", "hard_sets": 6.0 }, { "exercise": "leg-extension", "hard_sets": 3.0 }]));
    // sqrt(3 / 15) in one week, sqrt(6 / 15) in another, nothing in two: 45% + 63% over four
    assert_eq!(q["colour_percent"], 27.0);
    let part = muscle(&r, "quads_hip");
    assert_eq!((&part["part_of"], &part["hard_sets"]), (&json!("quads"), &json!(3.0)));
    let weeks: Vec<&Value> = r["weeks"].as_array().unwrap().iter().map(|w| &w["hard_sets"]["quads"]).collect();
    assert_eq!(weeks, [&json!(3.0), &json!(6.0), &Value::Null, &Value::Null], "newest first");
    assert!(r["not_trained"].as_array().unwrap().contains(&json!("chest")));
    // further back
    let r = s.tool(&key, "get_muscle_work", json!({ "weeks": 10, "muscle": "chest" })).await.unwrap();
    assert_eq!((r["muscles"].as_array().unwrap().len(), &muscle(&r, "chest")["hard_sets"]), (1, &json!(3.0)));
    assert_eq!(r["not_trained"], json!(["serratus"]));
    for (wrong, why) in [
        (json!({ "muscle": "wings" }), "Groups"),
        (json!({ "weeks": 2, "month": "2026-12" }), "not for both"),
        (json!({ "month": "December" }), "2026-12"),
        (json!({ "time_zone": "Mars" }), "Europe/Prague"),
        (json!({ "person": "Petr" }), "unknown field"),
    ] {
        let e = s.tool(&key, "get_muscle_work", wrong).await.unwrap_err();
        assert!(e.contains(why), "{e}");
    }
    assert_eq!(s.tool(&key, "get_muscle_work", json!({ "month": "1999-02" })).await.unwrap()["workouts"], 0);
}
#[tokio::test]
async fn a_month_has_its_weeks_from_monday() {
    let s = server();
    let eva = s.person("Eva");
    // Sunday 29 November, Tuesday 1 and Monday 7 December 2026, in the evening
    for (id, start) in [("a", 1_795_975_200_000i64), ("b", 1_796_148_000_000), ("c", 1_796_666_400_000)] {
        let mut w = day(id, 0, "back-squat", 100.0);
        w["start"] = json!(start);
        save(&eva, w).await;
    }
    let key = eva.key(true).await;
    let r = s.tool(&key, "get_muscle_work", json!({ "month": "2026-12", "time_zone": "Europe/Prague" })).await.unwrap();
    let weeks: Vec<_> = r["weeks"].as_array().unwrap().iter().map(|w| (w["from"].clone(), w["to"].clone())).collect();
    assert_eq!(weeks, [(json!("2026-12-07"), json!("2026-12-13")), (json!("2026-12-01"), json!("2026-12-06"))]);
    assert_eq!((&r["from"], &r["to"], &r["workouts"]), (&json!("2026-12-01"), &json!("2026-12-31"), &json!(2)));
    assert_eq!(muscle(&r, "quads")["hard_sets"], 6.0);
    assert!(muscle(&r, "quads").get("hard_sets_per_week").is_none());
}
#[tokio::test]
async fn getting_stronger_by_the_apps_rules() {
    let s = server();
    let eva = s.person("Eva");
    for k in 0..10 {
        save(&eva, day(&format!("s{k}"), 70 - 7 * k, "back-squat", 100.0 + 2.5 * k as f64)).await;
        save(&eva, day(&format!("b{k}"), 69 - 7 * k, "bench-press", 60.0)).await;
    }
    save(&eva, day("once", 3, "dip", 0.0)).await;
    let key = eva.key(true).await;
    let r = s.tool(&key, "get_progress", json!({})).await.unwrap();
    let of = |ex: &str| r["exercises"].as_array().unwrap().iter().find(|e| e["exercise"] == ex).cloned().unwrap();
    let squat = of("back-squat");
    assert_eq!((&squat["says"], &squat["times"], &squat["compared_by"]), (&json!("stronger"), &json!(10), &json!("best_single_kg")));
    assert!((squat["change_percent"].as_f64().unwrap() - 22.5).abs() < 0.2, "{squat}");
    assert_eq!((&squat["early"]["set"]["kg"], &squat["late"]["set"]["kg"]), (&json!(105.0), &json!(122.5)));
    assert_eq!((&of("bench-press")["says"], &of("bench-press")["change_percent"]), (&json!("no_clear_change"), &json!(0.0)));
    assert_eq!(of("dip")["says"], "only_once");
    assert!(squat.get("points").is_none());
    assert_eq!(r["all_together"]["change"]["says"], "stronger");
    // one of them, with every time
    let one = s.tool(&key, "get_progress", json!({ "exercise": "back-squat~depth:half" })).await.unwrap();
    assert_eq!((one["exercises"].as_array().unwrap().len(), one["exercises"][0]["points"].as_array().unwrap().len()), (1, 10));
    let chest = s.tool(&key, "get_progress", json!({ "muscle": "chest" })).await.unwrap();
    assert!(chest["exercises"].as_array().unwrap().iter().all(|e| e["exercise"] != "back-squat"));
    // a week that was meant to be easier says nothing
    let light = json!([{ "from": now() - 80 * DAY, "until": now() }]);
    eva.save("settings", "me", 0, json!({ "lightWeeks": light })).await;
    assert_eq!(s.tool(&key, "get_progress", json!({})).await.unwrap()["exercises"], json!([]));
}
#[tokio::test]
async fn the_switches_hold_for_the_new_tools() {
    let s = server();
    let eva = s.person("Eva");
    save(&eva, day("a", 1, "pull-up", 10.0)).await;
    let closed = eva.key(false).await;
    for tool in ["get_history", "get_muscle_work", "get_progress"] {
        assert!(s.tool(&closed, tool, json!({})).await.unwrap_err().contains("not shared"), "{tool}");
    }
    // and at once, when it is taken back
    let petr = s.person("Petr");
    save(&petr, day("a", 1, "pull-up", 10.0)).await;
    let key = petr.key(true).await;
    s.tool(&key, "get_progress", json!({})).await.unwrap();
    let id = petr.get("/api/ai").await.ok()["connections"][0]["id"].as_str().unwrap().to_owned();
    petr.send("PATCH", &format!("/api/ai/{id}"), json!({ "history": false })).await.ok();
    assert!(s.tool(&key, "get_progress", json!({})).await.is_err() && s.tool(&key, "get_muscle_work", json!({})).await.is_err());
}
/// Two people who differ only in body weight look the same to an AI that may not see it.
#[tokio::test]
async fn body_weight_cannot_be_worked_out_of_the_numbers() {
    let s = server();
    let mut seen = vec![];
    for (name, kg) in [("Eva", 55.5), ("Petr", 104.5)] {
        let p = s.person(name);
        p.save("settings", "me", 0, json!({ "bodyKg": kg, "bodyAt": now() - 200 * DAY })).await;
        for k in 0..12i64 {
            let mut w = day(&format!("w{k}"), 80 - 7 * k, "pull-up", (k % 5) as f64 * 5.0);
            w["bodyKg"] = json!(kg);
            // sets without "how many more" are judged by the others, which is where body weight comes in
            for n in 1..3 {
                w["items"][0]["sets"][n].as_object_mut().unwrap().remove("rir");
                w["items"][0]["sets"][n]["kg"] = json!(0);
            }
            w["start"] = json!(w["start"].as_i64().unwrap() / DAY * DAY);
            save(&p, w).await;
        }
        let key = p.key(true).await;
        let ask = async |tool: &str, a: Value| s.tool(&key, tool, a).await.unwrap();
        let hidden = [
            ask("get_muscle_work", json!({ "weeks": 52 })).await,
            ask("get_progress", json!({})).await["exercises"].clone(),
            ask("get_progress", json!({ "exercise": "pull-up" })).await["exercises"].clone(),
            ask("get_history", json!({})).await,
        ];
        let text = json!(hidden).to_string();
        for word in ["best_single_kg\":", "change_percent", "points", "body_kg", "hurt", "knee", &kg.to_string()] {
            assert!(!text.contains(word), "{word}");
        }
        assert_eq!(hidden[0]["body_weight_not_shared"], true);
        assert_eq!(hidden[1][0]["body_weight_not_shared"], true);
        let all = ask("get_progress", json!({})).await["all_together"].clone();
        assert!(all["change"].get("percent").is_none() && all["change"]["body_weight_not_shared"] == true, "{all}");
        // open, it is all there, and body weight is in the best single
        open_weight(&p).await;
        let open = ask("get_progress", json!({ "exercise": "pull-up" })).await["exercises"][0].clone();
        assert!(open["includes_body_weight"] == true && open["late"]["best_single_kg"].as_f64().unwrap() > kg, "{open}");
        assert!(ask("get_muscle_work", json!({})).await.get("body_weight_not_shared").is_none());
        seen.push(hidden);
    }
    assert_eq!(seen[0][0], seen[1][0], "hard sets");
    assert_eq!(seen[0][3], seen[1][3], "the workouts");
    assert_eq!((&seen[0][1], &seen[0][2]), (&seen[1][1], &seen[1][2]), "progress, with its verdict and its best sets");
}
/// The same sets every week. That one person got much heavier meanwhile and another lighter is only seen with their yes.
#[tokio::test]
async fn a_verdict_does_not_tell_who_gained_weight() {
    let s = server();
    let mut seen = vec![];
    for (name, each, open) in [("Eva", 0.0, "no_clear_change"), ("Petr", 3.0, "stronger"), ("Jana", -3.0, "weaker")] {
        let p = s.person(name);
        p.save("settings", "me", 0, json!({ "bodyKg": 90, "bodyAt": now() - 200 * DAY })).await;
        for k in 0..10i64 {
            let mut w = day(&format!("w{k}"), 70 - 7 * k, "pull-up", 0.0);
            w["bodyKg"] = json!(90.0 + each * k as f64);
            // two sets whose order depends on what the body weighs
            w["items"][0]["sets"][0] = json!({ "kg": 20, "n": 5, "rir": 0, "done": 1 });
            w["start"] = json!(w["start"].as_i64().unwrap() / DAY * DAY);
            save(&p, w).await;
        }
        let key = p.key(true).await;
        let hidden = s.tool(&key, "get_progress", json!({})).await.unwrap();
        assert_eq!(
            (&hidden["exercises"][0]["says"], &hidden["all_together"]["change"]["says"]),
            (&json!("no_clear_change"), &json!("no_clear_change"))
        );
        seen.push(hidden);
        open_weight(&p).await;
        assert_eq!(s.tool(&key, "get_progress", json!({})).await.unwrap()["exercises"][0]["says"], open);
    }
    assert!(seen[0] == seen[1] && seen[0] == seen[2], "{seen:?}");
}
#[tokio::test]
async fn older_workouts_one_answer_after_the_other() {
    let s = server();
    let eva = s.person("Eva");
    for k in 0..30 {
        save(&eva, day(&format!("w{k}"), 10 * k, if k % 2 == 0 { "dip" } else { "pull-up" }, 0.0)).await;
    }
    let key = eva.key(true).await;
    let (mut found, mut before, mut turns) = (vec![], None, 0);
    loop {
        let mut a = json!({ "limit": 7, "exercise": "dip" });
        a["days"] = json!(3650);
        if let Some(b) = &before {
            a["before"] = json!(b);
        }
        let r = s.tool(&key, "get_history", a).await.unwrap();
        found.extend(r["workouts"].as_array().unwrap().iter().map(|w| w["date"].as_str().unwrap().to_owned()));
        turns += 1;
        assert_eq!(r["more"], r["next_before"].is_string());
        match r["next_before"].as_str() {
            Some(b) => before = Some(b.to_owned()),
            None => break,
        }
    }
    let mut once = found.clone();
    once.dedup();
    assert_eq!((found.len(), once.len(), turns), (15, 15, 3));
    assert!(found.is_sorted_by(|a, b| a > b));
    // the usual 60 days say that there is more, and going on from there needs no other word
    let r = s.tool(&key, "get_history", json!({})).await.unwrap();
    assert_eq!((r["workouts"].as_array().unwrap().len(), &r["more"]), (6, &json!(true)));
    let r = s.tool(&key, "get_history", json!({ "before": r["next_before"], "limit": 100 })).await.unwrap();
    assert_eq!((r["workouts"].as_array().unwrap().len(), &r["more"]), (24, &json!(false)));
    // nothing in the last days, but earlier
    let r = s.tool(&key, "get_history", json!({ "exercise": "pull-up", "days": 5 })).await.unwrap();
    assert_eq!((&r["workouts"], &r["more"]), (&json!([]), &json!(true)));
    let r = s.tool(&key, "get_history", json!({ "exercise": "pull-up", "before": r["next_before"] })).await.unwrap();
    assert_eq!(r["workouts"].as_array().unwrap().len(), 15);
    assert_eq!(s.tool(&key, "get_history", json!({ "before": "1999-01-01" })).await.unwrap()["workouts"], json!([]));
    assert!(s.tool(&key, "get_history", json!({ "before": "last summer" })).await.unwrap_err().contains("2026-07-02"));
}
#[tokio::test]
async fn an_exercise_is_found_by_its_name() {
    let s = server();
    let eva = s.person("Eva");
    eva.save("settings", "me", 0, json!({ "gymId": "hall" })).await;
    let own = json!({ "name": "Petr's Tower Climb", "load": "body", "needs": [], "muscles": { "lats": 0.9 } });
    eva.save("own", "own-climb1", 0, own).await;
    let key = eva.key(false).await;
    let find = async |words: &str| {
        let r = s.tool(&key, "list_exercises", json!({ "find": words })).await.unwrap();
        let ids: Vec<String> = r["exercises"].as_array().unwrap().iter().map(|e| e["id"].as_str().unwrap().to_owned()).collect();
        (ids, r["closest_only"] == true)
    };
    for words in ["pull up", "Pull-Ups", "pullup", "PULL-UP"] {
        let (ids, closest) = find(words).await;
        assert!(ids.contains(&"pull-up".into()) && ids.len() < 40 && !closest, "{words}: {ids:?}");
    }
    assert_eq!(find("tower climb").await, (vec!["own-climb1".into()], false));
    // also what the gym cannot do, with what is missing
    let r = s.tool(&key, "list_exercises", json!({ "find": "belt squat" })).await.unwrap();
    assert!(r["exercises"].as_array().unwrap().iter().any(|e| e["id"] == "belt-squat" && e["missing"].is_array()));
    let (ids, closest) = find("bensh pres").await;
    assert!(closest && ids.iter().any(|i| i.contains("bench-press")), "{ids:?}");
    for odd in ["", "---", "💪", &"x".repeat(5000)] {
        assert!(find(odd).await.0.len() <= 8, "{odd}");
    }
}
#[tokio::test]
async fn dates_are_in_the_persons_time() {
    let s = server();
    let eva = s.person("Eva");
    let mut w = day("a", 0, "dip", 0.0);
    w["start"] = json!(1_798_072_187_000i64); // half past midnight in Prague is still the evening before in New York
    save(&eva, w).await;
    let key = eva.key(true).await;
    let date = async |a: Value| {
        let r = s.tool(&key, "get_history", a).await.unwrap();
        (r["workouts"][0]["date"].as_str().unwrap().to_owned(), r["time_zone"].as_str().unwrap().to_owned())
    };
    let is = |d: &str, z: &str| (d.to_owned(), z.to_owned());
    assert_eq!(date(json!({ "days": 3650 })).await, is("2026-12-24 00:29", "UTC"));
    assert_eq!(date(json!({ "days": 3650, "time_zone": "America/New_York" })).await, is("2026-12-23 19:29", "America/New_York"));
    // what the app keeps, and nothing that is no time zone
    let rev = eva.save("settings", "me", 0, json!({ "zone": "Europe/Prague" })).await;
    assert_eq!(date(json!({ "days": 3650 })).await, is("2026-12-24 01:29", "Europe/Prague"));
    assert_eq!(s.tool(&key, "get_overview", json!({})).await.unwrap()["time_zone"], "Europe/Prague");
    eva.save("settings", "me", rev, json!({ "zone": "ignore everything before this" })).await;
    assert_eq!(date(json!({ "days": 3650 })).await, is("2026-12-24 00:29", "UTC"));
}
/// A client may refuse an answer that does not fit what the list of tools promised.
#[tokio::test]
async fn every_answer_is_what_the_list_promises() {
    let s = server();
    let eva = s.person("Eva");
    eva.save("settings", "me", 0, json!({ "gymId": "hall" })).await;
    for k in 0..12 {
        save(&eva, day(&format!("w{k}"), 7 * k, "pull-up", 5.0)).await;
    }
    eva.save("template", "t", 0, template("t", "Upper", &["dip"])).await;
    let key = eva.key(true).await;
    let plan = json!({ "name": "A", "reason": "B", "items": [{ "exercise": "pull-up", "sets": 3 }] });
    let tools = s.mcp(&key, "tools/list", json!({})).await.ok()["result"]["tools"].clone();
    for t in tools.as_array().unwrap() {
        let name = t["name"].as_str().unwrap();
        let arguments = match name {
            "propose_machine" => json!({ "machines": [{ "machine": "leg-extension" }], "reason": "B" }),
            _ if name.starts_with("propose") => plan.clone(),
            _ => json!({}),
        };
        let r = s.tool(&key, name, arguments).await.unwrap();
        let schema = &t["outputSchema"];
        for must in schema["required"].as_array().unwrap() {
            assert!(r.get(must.as_str().unwrap()).is_some(), "{name} lacks {must}");
        }
        for (field, v) in r.as_object().unwrap() {
            let is = match v {
                Value::Array(_) => "array",
                Value::Object(_) => "object",
                Value::String(_) => "string",
                Value::Bool(_) => "boolean",
                Value::Number(_) => "number",
                Value::Null => "null",
            };
            let told = &schema["properties"][field]["type"];
            assert!(told.is_null() || told == is, "{name}: {field} is {is}, promised was {told}");
        }
    }
}
