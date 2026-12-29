//! Friends see the days on which someone trained, and nothing else.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use svalo_server::shared::time::{DAY, now, utc};

fn day(at: i64) -> String {
    utc(at)[..10].to_owned()
}
#[tokio::test]
async fn only_people_who_show_their_days_see_those_of_others() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let at = now();
    petr.save("workout", "w", 0, workout("w", at - DAY, "back-squat")).await;
    let off = json!({ "available": true, "sharing": false, "friends": [] });
    assert_eq!((eva.get("/api/friends").await.ok(), petr.get("/api/friends").await.ok()), (off.clone(), off.clone()));
    // one alone sees nobody, and nobody sees them
    let on = eva.send("PATCH", "/api/friends", json!({ "sharing": true, "offset": 0 })).await.ok();
    assert_eq!(on, json!({ "available": true, "sharing": true, "friends": [] }));
    assert_eq!(petr.get("/api/friends").await.ok(), off);
    petr.send("PATCH", "/api/friends", json!({ "sharing": true, "offset": 0 })).await.ok();
    let r = eva.get("/api/friends").await;
    let f = r.ok()["friends"][0].clone();
    assert_eq!((&f["name"], &f["days"]), (&json!("Petr"), &json!([day(at - DAY)])));
    assert_eq!(f.as_object().unwrap().len(), 3, "id, name and days, nothing else");
    assert!(!["squat", "hall", "Upper", "81.5", &petr.id].iter().any(|w| r.text.contains(w)));
    // the id stays when only the offset changes, and is a new one after switching off and on
    petr.send("PATCH", "/api/friends", json!({ "sharing": true, "offset": 60 })).await.ok();
    assert_eq!(eva.get("/api/friends").await.ok()["friends"][0]["id"], f["id"]);
    assert_eq!(petr.send("PATCH", "/api/friends", json!({ "sharing": false })).await.ok(), off);
    assert_eq!(eva.get("/api/friends").await.ok()["friends"], json!([]));
    petr.send("PATCH", "/api/friends", json!({ "sharing": true })).await.ok();
    assert_ne!(eva.get("/api/friends").await.ok()["friends"][0]["id"], f["id"]);
    // gone with the account
    petr.send("DELETE", "/api/me", Value::Null).await.ok();
    assert_eq!(eva.get("/api/friends").await.ok()["friends"], json!([]));
}
#[tokio::test]
async fn days_are_the_persons_own_and_only_of_real_workouts() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let midnight = now().div_euclid(DAY) * DAY;
    let mut fake = workout("sample-1", midnight - 3 * DAY, "dip");
    fake["sample"] = json!(true);
    petr.save("workout", "sample-1", 0, fake).await;
    petr.save("workout", "late", 0, workout("late", midnight - 5 * DAY - 1_800_000, "dip")).await; // 23:30 UTC
    petr.save("workout", "again", 0, workout("again", midnight - 5 * DAY - 7_200_000, "dip")).await; // 22:00, the same day
    petr.save("workout", "old", 0, workout("old", midnight - 28 * DAY, "dip")).await;
    petr.save("workout", "future", 0, workout("future", midnight + 3 * DAY, "dip")).await;
    petr.save("workout", "odd", 0, json!({ "id": "odd", "start": "yesterday" })).await;
    let gone = petr.save("workout", "gone", 0, workout("gone", midnight - 2 * DAY, "dip")).await;
    petr.sync(Value::Null, json!([{ "kind": "workout", "id": "gone", "base": gone, "body": null }])).await;
    eva.send("PATCH", "/api/friends", json!({ "sharing": true })).await.ok();
    for (offset, expected) in [(0, vec![day(midnight - 6 * DAY)]), (60, vec![day(midnight - 5 * DAY), day(midnight - 6 * DAY)])] {
        petr.send("PATCH", "/api/friends", json!({ "sharing": true, "offset": offset })).await.ok();
        assert_eq!(eva.get("/api/friends").await.ok()["friends"][0]["days"], json!(expected), "{offset}");
    }
    for bad in [-721, 841] {
        petr.send("PATCH", "/api/friends", json!({ "sharing": true, "offset": bad })).await.fails("invalid");
    }
}
#[tokio::test]
async fn an_offset_alone_never_switches_the_days_on() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let midnight = now().div_euclid(DAY) * DAY;
    petr.save("workout", "late", 0, workout("late", midnight - 5 * DAY - 1_800_000, "dip")).await; // 23:30 UTC
    eva.send("PATCH", "/api/friends", json!({ "sharing": true })).await.ok();
    // never switched on
    assert_eq!(petr.send("PATCH", "/api/friends", json!({ "offset": 60 })).await.ok()["sharing"], json!(false));
    assert_eq!(eva.get("/api/friends").await.ok()["friends"], json!([]));
    // on: only the offset changes, only for this person
    petr.send("PATCH", "/api/friends", json!({ "sharing": true, "offset": 0 })).await.ok();
    let before = eva.get("/api/friends").await.ok()["friends"][0].clone();
    eva.send("PATCH", "/api/friends", json!({ "offset": 120 })).await.ok();
    assert_eq!(eva.get("/api/friends").await.ok()["friends"][0], before);
    assert_eq!(petr.send("PATCH", "/api/friends", json!({ "offset": 60 })).await.ok()["sharing"], json!(true));
    let after = eva.get("/api/friends").await.ok()["friends"][0].clone();
    assert_eq!((&before["days"], &after["days"]), (&json!([day(midnight - 6 * DAY)]), &json!([day(midnight - 5 * DAY)])));
    assert_eq!(before["id"], after["id"]);
    // switched off on another device: the late offset changes nothing
    petr.send("PATCH", "/api/friends", json!({ "sharing": false })).await.ok();
    assert_eq!(petr.send("PATCH", "/api/friends", json!({ "offset": 0 })).await.ok()["sharing"], json!(false));
    assert_eq!(eva.get("/api/friends").await.ok()["friends"], json!([]));
    petr.send("PATCH", "/api/friends", json!({})).await.fails("invalid");
    petr.send("PATCH", "/api/friends", json!({ "offset": 841 })).await.fails("invalid");
}
#[tokio::test]
async fn on_a_hosted_server_there_are_no_friends() {
    let mut c = config();
    c.hosted = true;
    let s = server_with(c, Db::in_memory().unwrap());
    let eva = s.person("Eva");
    assert_eq!(eva.get("/api/friends").await.ok(), json!({ "available": false, "sharing": false, "friends": [] }));
    eva.send("PATCH", "/api/friends", json!({ "sharing": true })).await.fails("not_found");
}
#[tokio::test]
async fn an_impossible_date_breaks_nothing() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    eva.send("PATCH", "/api/friends", json!({ "sharing": true, "offset": 60 })).await.ok();
    petr.send("PATCH", "/api/friends", json!({ "sharing": true })).await.ok();
    for (n, start) in [json!(1e300), json!(-1e300), json!(i64::MAX), json!(i64::MIN)].into_iter().enumerate() {
        let mut w = workout(&format!("w{n}"), 1, "dip");
        w["start"] = start;
        eva.sync(Value::Null, json!([{ "kind": "workout", "id": format!("w{n}"), "base": 0, "body": w }])).await;
        let r = petr.get("/api/friends").await;
        assert!(r.status.is_success(), "{} {}", w["start"], r.text);
        assert_eq!(r.json()["friends"][0]["days"], json!([]));
    }
}
