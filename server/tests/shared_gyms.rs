//! The rules for shared gyms: adding counts at once, taking away waits for a second person or 30 quiet days.
//! Half of these tests are written as somebody who wants to do harm.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use svalo_server::shared::time::{DAY, now};

/// One edit under a new id. Returns its result and the gym as this person gets it.
async fn say(p: &Person<'_>, gym: &str, field: &str, key: &str, from: Value, to: Value) -> (Value, Value) {
    let id = svalo_server::shared::secret::id().unwrap();
    let r = p
        .post(&format!("/api/gyms/{gym}/edits"), json!({ "edits": [{ "id": id, "field": field, "key": key, "from": from, "to": to }] }))
        .await
        .ok();
    (r["results"][0].clone(), r["gym"].clone())
}
async fn part(p: &Person<'_>, key: &str, from: &str, to: &str) -> (Value, Value) {
    let of = |s: &str| if s.is_empty() { Value::Null } else { json!(s) };
    say(p, "g", "part", key, of(from), of(to)).await
}
async fn see(p: &Person<'_>) -> Value {
    p.get("/api/gyms/g").await.ok()
}
fn waits() -> Value {
    json!({ "ok": true, "state": "waits" })
}
fn done() -> Value {
    json!({ "ok": true })
}
async fn gym(p: &Person<'_>, id: &str, more: Value) {
    let mut g = json!({ "id": id, "name": "Iron", "answers": { "rack": "here", "cable": "here" } });
    g.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    p.post("/api/gyms", json!({ "gym": g })).await.ok();
}
/// A gym that somebody else added long ago.
async fn old_gym(s: &Server) {
    gym(&s.person("Founder"), "g", json!({})).await;
    s.sql(&format!("UPDATE gym_edits SET at = {}", now() - 100 * DAY));
}
fn later(s: &Server, days: i64) {
    s.sql(&format!("UPDATE gym_edits SET at = at - {0}; UPDATE gym_undone SET at = at - {0}, shut = max(0, shut - {0})", days * DAY));
}

#[tokio::test]
async fn adding_counts_at_once_and_is_marked_until_a_second_person_says_so() {
    let s = server();
    old_gym(&s).await;
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let (r, g) = part(&eva, "box", "", "here").await;
    assert_eq!((r, &g["answers"]["box"], &g["fresh"]), (done(), &json!("here"), &json!(["box"])));
    // her own second phone is no second person
    part(&eva, "box", "here", "here").await;
    assert_eq!(see(&petr).await["fresh"], json!(["box"]));
    assert_eq!(part(&petr, "box", "here", "here").await.1.get("fresh"), None);
}
#[tokio::test]
async fn gone_waits_for_a_second_person() {
    let s = server();
    old_gym(&s).await;
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let cursor = petr.sync(Value::Null, json!([])).await["cursor"].clone();
    let (r, g) = part(&eva, "cable", "here", "gone").await;
    assert_eq!((r, &g["answers"]["cable"], &g["doubts"][0]["mine"]), (waits(), &json!("here"), &json!(true)));
    // everybody hears of the doubt, and nobody learns whose it is
    let r = petr.sync(cursor, json!([])).await;
    let d = r["gyms"][0]["doubts"][0].clone();
    let today = now() - now().rem_euclid(DAY);
    assert_eq!(d, json!({ "field": "part", "key": "cable", "to": "gone", "since": today, "mine": false }));
    assert!(!r["gyms"].to_string().contains("Eva") && !r["gyms"].to_string().contains(&eva.id));
    // one person is one voice, however often they say it
    for _ in 0..3 {
        assert_eq!(part(&eva, "cable", "here", "gone").await.0, waits());
    }
    let (r, g) = part(&petr, "cable", "here", "gone").await;
    assert_eq!((r, &g["answers"]["cable"], g.get("doubts")), (done(), &json!("gone"), None));
}
#[tokio::test]
async fn gone_passes_after_thirty_quiet_days_and_not_before() {
    let s = server();
    old_gym(&s).await;
    let eva = s.person("Eva");
    part(&eva, "cable", "here", "gone").await;
    later(&s, 29);
    s.app.tidy().await;
    assert_eq!(see(&eva).await["answers"]["cable"], "here");
    let cursor = eva.sync(Value::Null, json!([])).await["cursor"].clone();
    later(&s, 2);
    s.app.tidy().await;
    let g = eva.sync(cursor, json!([])).await["gyms"][0].clone();
    assert_eq!((&g["answers"]["cable"], g.get("doubts")), (&json!("gone"), None), "it comes with sync by itself");
}
#[tokio::test]
async fn still_here_ends_a_doubt() {
    let s = server();
    old_gym(&s).await;
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    part(&eva, "cable", "here", "gone").await;
    assert_eq!(part(&petr, "cable", "here", "here").await.1.get("doubts"), None);
    later(&s, 40);
    s.app.tidy().await;
    assert_eq!(see(&eva).await["answers"]["cable"], "here");
}
#[tokio::test]
async fn taking_back_ones_own_word_is_not_a_word_about_the_others() {
    let s = server();
    old_gym(&s).await;
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    // both doubt, on a public server neither is known yet, so both wait
    part(&eva, "cable", "here", "gone").await;
    s.sql(&format!("INSERT INTO gym_edits (id, gym, user, at, field, key, was, now, state, how) VALUES ('p', 'g', '{}', {}, 'part', 'cable', '\"here\"', '\"gone\"', 'waits', 'slow')", petr.id, now()));
    // Eva's phone shows her "gone", so that is where she goes back from
    let (r, g) = part(&eva, "cable", "gone", "here").await;
    assert_eq!((r, g["doubts"].as_array().unwrap().len(), &g["doubts"][0]["mine"]), (done(), 1, &json!(false)));
    // and by undo
    part(&eva, "rack", "here", "gone").await;
    let id = eva.get("/api/gyms/g/edits").await.ok()["edits"][0].clone();
    assert_eq!((&id["state"], &id["mine"]), (&json!("waits"), &json!(true)));
    let g = eva.post(&format!("/api/gyms/g/edits/{}/undo", id["id"].as_str().unwrap()), json!({ "id": "u" })).await.ok();
    assert_eq!(g["doubts"].as_array().unwrap().len(), 1);
}
#[tokio::test]
async fn saying_the_same_again_keeps_ones_word_and_its_day() {
    let s = server();
    old_gym(&s).await;
    let eva = s.person("Eva");
    s.person("Petr");
    part(&eva, "cable", "here", "gone").await;
    later(&s, 29);
    for to in ["gone", ""] {
        let (r, g) = part(&eva, "cable", "gone", to).await;
        assert_eq!((r, g["doubts"].as_array().map(Vec::len), &g["doubts"][0]["mine"]), (waits(), Some(1), &json!(true)));
    }
    later(&s, 2);
    s.app.tidy().await;
    assert_eq!(see(&eva).await["answers"]["cable"], "gone", "30 days from the first time");
}
#[tokio::test]
async fn clearing_a_part_in_an_older_app_is_no_way_around() {
    let s = server();
    old_gym(&s).await;
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let (r, g) = part(&eva, "cable", "here", "").await;
    assert_eq!((r, &g["answers"]["cable"], &g["doubts"][0]["to"]), (waits(), &json!("here"), &json!("gone")));
    assert_eq!(part(&petr, "cable", "here", "gone").await.0, done(), "both words mean the same");
    let (r, _) = say(&eva, "hall", "part", "cable", json!("here"), json!("gone")).await;
    assert_eq!(r, waits());
}
#[tokio::test]
async fn a_name_an_address_or_the_end_of_a_gym_needs_two() {
    let s = server();
    old_gym(&s).await;
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let there = json!({ "street": "Dlouhá 1", "town": "Brno", "country": "cz" });
    // the first address counts, as adding does. The next does not
    let (r, g) = say(&eva, "g", "address", "", Value::Null, there.clone()).await;
    assert_eq!((r, &g["address"], &g["place"]), (done(), &there, &json!("Dlouhá 1, Brno")));
    let away = json!({ "street": "Krátká 2", "town": "Praha", "country": "cz" });
    for (field, from, to) in [
        ("address", there, away),
        ("name", json!("Iron"), json!("Rust")),
        ("closed", json!(false), json!(true)),
        ("removed", json!(false), json!(true)),
    ] {
        let before = see(&petr).await;
        let (r, g) = say(&petr, "g", field, "", from.clone(), to.clone()).await;
        assert_eq!((r, g.get(field)), (waits(), before.get(field)), "{field}");
        assert_eq!(say(&eva, "g", field, "", from, to).await.0, done(), "{field}");
    }
    let g = see(&petr).await;
    assert!(g["closed"].as_i64().unwrap() > now() - DAY && g["name"] == "Rust" && g["removed"] == true);
}
#[tokio::test]
async fn of_two_different_names_neither_passes_by_time() {
    let s = server();
    old_gym(&s).await;
    let (eva, petr, jana) = (s.person("Eva"), s.person("Petr"), s.person("Jana"));
    say(&eva, "g", "name", "", json!("Iron"), json!("Rust")).await;
    say(&petr, "g", "name", "", json!("Iron"), json!("Steel")).await;
    later(&s, 60);
    s.app.tidy().await;
    let g = see(&jana).await;
    assert_eq!((&g["name"], g["doubts"].as_array().unwrap().len()), (&json!("Iron"), 2));
    let (r, g) = say(&jana, "g", "name", "", json!("Iron"), json!("Steel")).await;
    assert_eq!((r, &g["name"], g.get("doubts")), (done(), &json!("Steel"), None));
}
#[tokio::test]
async fn numbers_count_at_once_as_before() {
    let s = server();
    old_gym(&s).await;
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    for (n, p) in [&eva, &petr].into_iter().enumerate() {
        for i in 0..8 {
            let from = see(p).await["ratio"].get("cable").cloned().unwrap_or(Value::Null);
            assert_eq!(say(p, "g", "ratio", "cable", from, json!(1 + n * 8 + i)).await.0, done());
        }
    }
}
#[tokio::test]
async fn the_only_person_on_a_server_waits_for_nobody() {
    let s = server();
    let eva = s.person("Eva");
    for (n, key) in ["cable", "rack", "box", "rope", "v-bar", "dip-stand", "smith"].into_iter().enumerate() {
        let from = if ["rope", "v-bar", "box", "smith"].contains(&key) { Value::Null } else { json!("here") };
        let (r, g) = say(&eva, "hall", "part", key, from, json!("gone")).await;
        assert_eq!((r, &g["answers"][key]), (done(), &json!("gone")), "{n}");
    }
    let (r, g) = say(&eva, "hall", "name", "", json!("Iron Hall"), json!("Hall")).await;
    assert_eq!((r, &g["name"], g.get("fresh")), (done(), &json!("Hall"), None));
}
#[tokio::test]
async fn who_adds_a_gym_sets_it_up_alone_for_a_week() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    gym(&eva, "g", json!({})).await;
    for n in 0..12 {
        assert_eq!(part(&eva, &format!("part-{n}"), "", "here").await.0, done());
    }
    assert_eq!(part(&eva, "cable", "here", "gone").await.0, done());
    assert_eq!(part(&petr, "rack", "here", "gone").await.0, waits(), "only who added it");
    assert_eq!(part(&eva, "part-1", "here", "gone").await.0, done(), "a doubt of somebody else ends nothing");
    // somebody else has changed it: now it is everybody's
    assert_eq!(part(&petr, "box", "", "here").await.0, done());
    assert_eq!(part(&eva, "part-2", "here", "gone").await.0, waits());
    gym(&eva, "h", json!({})).await;
    later(&s, 8);
    assert_eq!(say(&eva, "h", "name", "", json!("Iron"), json!("Mine")).await.0, waits());
}

// ---- somebody who wants to do harm

#[tokio::test]
async fn one_person_cannot_empty_a_gym_or_fill_it_with_machines() {
    let s = server();
    old_gym(&s).await;
    let (mal, eva) = (s.person("Mal"), s.person("Eva"));
    let edits: Vec<Value> = (0..150)
        .map(|n| json!({ "id": format!("m{n}"), "field": "part", "key": format!("fake-{n}"), "from": null, "to": "here" }))
        .collect();
    let r = mal.post("/api/gyms/g/edits", json!({ "edits": edits })).await.ok();
    let count = |state: Value| r["results"].as_array().unwrap().iter().filter(|x| **x == state).count();
    assert_eq!((count(done()), count(waits())), (5, 100), "five alone, a hundred wait, and the rest is refused");
    // what is over the limit never passes by time
    later(&s, 60);
    s.app.tidy().await;
    assert_eq!(see(&eva).await["answers"].as_object().unwrap().len(), 7);
    for key in ["cable", "rack"] {
        part(&mal, key, "here", "gone").await;
    }
    let g = see(&eva).await;
    assert_eq!((&g["answers"]["cable"], &g["answers"]["rack"]), (&json!("here"), &json!("here")));
}
#[tokio::test]
async fn undo_is_no_way_around_the_second_person() {
    let s = server();
    old_gym(&s).await;
    let (mal, eva, petr) = (s.person("Mal"), s.person("Eva"), s.person("Petr"));
    part(&eva, "box", "", "here").await;
    part(&petr, "box", "here", "here").await;
    let id = mal.get("/api/gyms/g/edits").await.ok()["edits"][0]["id"].as_str().unwrap().to_owned();
    let g = mal.post(&format!("/api/gyms/g/edits/{id}/undo"), json!({ "id": "x" })).await.ok();
    assert_eq!((&g["answers"]["box"], &g["doubts"][0]["to"]), (&json!("here"), &json!("gone")));
    // nor can Eva take back alone what Petr has confirmed. What only she said, she can
    let g = eva.post(&format!("/api/gyms/g/edits/{id}/undo"), json!({ "id": "y" })).await.ok();
    assert_eq!(g["answers"]["box"], "gone", "she and Mal are two");
    part(&eva, "rope", "", "here").await;
    let id = eva.get("/api/gyms/g/edits").await.ok()["edits"][0]["id"].as_str().unwrap().to_owned();
    let g = eva.post(&format!("/api/gyms/g/edits/{id}/undo"), json!({ "id": "z" })).await.ok();
    assert_eq!((g["answers"].get("rope"), g.get("fresh")), (None, None));
}
#[tokio::test]
async fn undoing_everything_by_a_person_spares_what_others_confirmed() {
    let s = server();
    old_gym(&s).await;
    let (mal, eva) = (s.person("Mal"), s.person("Eva"));
    for key in ["fake-1", "fake-2", "box"] {
        part(&mal, key, "", "here").await;
    }
    part(&mal, "cable", "here", "gone").await;
    part(&s.person("Petr"), "box", "here", "here").await;
    let id = eva.get("/api/gyms/g/edits").await.ok()["edits"][0]["id"].clone();
    let g = eva.post("/api/gyms/g/undo-all", json!({ "edit": id })).await.ok();
    assert_eq!(g["answers"], json!({ "rack": "here", "cable": "here", "box": "here" }));
    assert_eq!((g["doubts"].as_array().unwrap().len(), &g["doubts"][0]["key"]), (1, &json!("box")));
    later(&s, 60);
    s.app.tidy().await;
    assert_eq!(see(&eva).await["answers"]["box"], "here", "one person's sweep never passes by time");
}
#[tokio::test]
async fn three_known_people_shut_somebody_out_and_three_new_accounts_do_not() {
    let s = server();
    old_gym(&s).await;
    let mal = s.person("Mal");
    part(&mal, "fake", "", "here").await;
    let id = mal.get("/api/gyms/g/edits").await.ok()["edits"][0]["id"].clone();
    let sweep = async |name: &str| s.person(name).post("/api/gyms/g/undo-all", json!({ "edit": id })).await.ok();
    for name in ["A", "B", "C"] {
        sweep(name).await;
    }
    assert_eq!(part(&mal, "box", "", "here").await.0, done(), "accounts of today do not count");
    s.sql(&format!("UPDATE users SET created = {}", now() - 30 * DAY));
    for name in ["D", "E", "F"] {
        let p = s.person(name);
        s.sql(&format!("UPDATE users SET created = {} WHERE id = '{}'", now() - 30 * DAY, p.id));
        p.post("/api/gyms/g/undo-all", json!({ "edit": id })).await.ok();
    }
    let edit = json!({ "edits": [{ "id": "q", "field": "part", "key": "rope", "from": null, "to": "here" }] });
    mal.post("/api/gyms/g/edits", edit.clone()).await.fails("forbidden");
    mal.post("/api/gyms/g/undo-all", json!({ "edit": id })).await.fails("forbidden");
    assert_eq!(say(&mal, "hall", "ratio", "cable", Value::Null, json!(2)).await.0, done(), "only this gym");
    later(&s, 91);
    mal.post("/api/gyms/g/edits", edit).await.ok();
}
#[tokio::test]
async fn on_a_public_server_a_new_account_is_no_second_person_and_names_stay_out() {
    let s = server_with(svalo_server::config::Config { hosted: true, ..config() }, svalo_server::shared::db::Db::in_memory().unwrap());
    old_gym(&s).await;
    let (mal, twin) = (s.person("Mal"), s.person("Twin"));
    part(&mal, "cable", "here", "gone").await;
    assert_eq!(part(&twin, "cable", "here", "gone").await.0, waits());
    let list = twin.get("/api/gyms/g/edits").await;
    assert!(list.ok()["edits"][0].get("by").is_none() && !list.text.contains("Mal"));
    s.sql(&format!("UPDATE users SET created = {}", now() - 8 * DAY));
    assert_eq!(part(&s.person("Eva"), "cable", "here", "gone").await.0, waits());
    let old = s.person("Old");
    s.sql(&format!("UPDATE users SET created = {} WHERE id = '{}'", now() - 8 * DAY, old.id));
    assert_eq!(part(&old, "cable", "here", "gone").await.0, done());
}
#[tokio::test]
async fn two_entries_of_one_gym_point_one_step_and_never_in_a_circle() {
    let s = server();
    let eva = s.person("Eva");
    for id in ["a", "b", "c"] {
        gym(&eva, id, json!({})).await;
    }
    let point = async |from: &str, to: &str| say(&eva, from, "same", "", Value::Null, json!(to)).await.0;
    assert_eq!(point("a", "a").await["code"], "invalid");
    assert_eq!(point("a", "nowhere").await["code"], "invalid");
    assert_eq!(point("a", "b").await, done());
    assert_eq!(point("b", "a").await["code"], "invalid");
    // what points to b follows it, so nobody can keep two entries apart by pointing one of their own at them
    assert_eq!(point("b", "c").await, done());
    for id in ["a", "b"] {
        assert_eq!(eva.get(&format!("/api/gyms/{id}")).await.ok()["same"], "c");
        assert_eq!(point("c", id).await["code"], "invalid", "that one goes on to c");
    }
    let came = eva.sync(Value::Null, json!([])).await["gyms"].as_array().unwrap().iter().filter(|g| g["same"] == "c").count();
    assert_eq!(came, 2, "phones hear of both");
}

// ---- address, adding one twice, and the list

#[tokio::test]
async fn the_same_gym_is_not_added_twice_by_accident() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let at = |street: &str, town: &str, country: &str| json!({ "address": { "street": street, "town": town, "country": country } });
    gym(&eva, "g", at("Dlouhá 12/3", "Brno", "cz")).await;
    let add = async |id: &str, mut g: Value, anyway: bool| {
        g["id"] = json!(id);
        g["name"] = json!("Other");
        petr.post("/api/gyms", json!({ "gym": g, "anyway": anyway })).await
    };
    let r = add("h", at("DLOUHA 12 3", " brno", "cz"), false).await.fails("conflict");
    let same = &r["error"]["now"]["same"];
    assert_eq!(
        (same.as_array().unwrap().len(), &same[0]["id"], &same[0]["name"], &same[0]["address"]["town"]),
        (1, &json!("g"), &json!("Iron"), &json!("Brno"))
    );
    add("h", at("Dlouhá 12/3", "Brno", "cz"), true).await.ok();
    add("i", at("Dlouhá 12/3", "Brno", "sk"), false).await.ok();
    add("j", at("Dlouhá 1", "Brno", "cz"), false).await.ok();
    add("k", json!({}), false).await.ok(); // an app that asks for no address
    // by position: 100 metres are about 0.0009 degrees of latitude
    let pinned = |street: &str, lat: f64| {
        let mut g = at(street, "Praha", "cz");
        g["at"] = json!([lat, 16.6]);
        g
    };
    add("p", pinned("Nová 1", 49.2), false).await.ok();
    add("q", pinned("Nová 2", 49.2008), false).await.fails("conflict");
    add("r", pinned("Nová 3", 49.2012), false).await.ok();
    for bad in [
        json!({ "address": "Dlouhá 1, Brno" }),
        at("Dlouhá 1", "Brno", "CZ"),
        at("Dlouhá 1", "Brno", "zz"),
        at("", "Brno", "cz"),
        at("Dlouhá\u{202e} 1", "Brno", "cz"),
        pinned("Nová 4", 91.0),
        json!({ "at": [1] }),
        json!({ "at": [10, 10] }), // a pin without an address
    ] {
        add("x", bad.clone(), false).await.fails("invalid");
    }
}
#[tokio::test]
async fn a_pin_goes_only_where_the_address_goes() {
    let s = open_server();
    let founder = s.person("Founder");
    let home = json!({ "street": "Dlouhá 1", "town": "Brno", "country": "cz" });
    let other = json!({ "street": "Dlouhá 2", "town": "Brno", "country": "cz" });
    gym(&founder, "g", json!({ "address": home, "at": [49.123_456, 16.654_321] })).await;
    let pin = json!([49.1235, 16.6543]); // about 11 metres
    assert_eq!(see(&founder).await["at"], pin);
    assert!(stranger(&s, "/api/gym-list/cz").await.text.contains("[49.1235,16.6543]"));
    s.sql(&format!("UPDATE gym_edits SET at = {}", now() - 100 * DAY));
    let (petr, jana) = (s.person("Petr"), s.person("Jana"));
    // a phone that knows it more exactly means the same place
    assert_eq!(say(&petr, "g", "at", "", json!([49.123_46, 16.654_32]), json!([49.123_49, 16.654_31])).await.0, done());
    assert_eq!(say(&petr, "g", "at", "", json!([49.123_46, 16.654_32]), json!([49.2, 16.7])).await.0, waits());
    // another address keeps it, no address does not, and what was said about it ends too
    for p in [&petr, &jana] {
        say(p, "g", "address", "", home.clone(), other.clone()).await;
    }
    let g = see(&petr).await;
    assert_eq!((&g["address"], &g["at"], g["doubts"].as_array().unwrap().len()), (&other, &pin, 1));
    assert_eq!(say(&petr, "g", "address", "", other.clone(), Value::Null).await.0, waits());
    assert_eq!(see(&jana).await["at"], pin, "as long as the address stands there");
    let (r, g) = say(&jana, "g", "address", "", other.clone(), Value::Null).await;
    assert_eq!((r, g.get("address"), g.get("at"), g.get("doubts")), (done(), None, None, None));
    assert_eq!(s.count("SELECT count(*) FROM gyms WHERE body LIKE '%49.%'"), 0);
    assert!(!petr.get("/api/gym-list/zz").await.text.contains("49."));
    // alone it can't come back, also not by undoing
    assert_eq!(say(&jana, "g", "at", "", Value::Null, pin.clone()).await.0["code"], "invalid");
    let edits = petr.get("/api/gyms/g/edits").await.ok();
    let moved = edits["edits"].as_array().unwrap().iter().find(|e| e["field"] == "at").unwrap()["id"].as_str().unwrap().to_owned();
    petr.post(&format!("/api/gyms/g/edits/{moved}/undo"), json!({ "id": "u" })).await.ok();
    assert_eq!(see(&jana).await.get("at"), None);
    // with the address, in one request
    let both = json!({ "edits": [{ "id": "one", "field": "address", "from": null, "to": home }, { "id": "two", "field": "at", "from": null, "to": pin }] });
    let r = jana.post("/api/gyms/g/edits", both).await.ok();
    assert_eq!((&r["results"], &r["gym"]["at"]), (&json!([done(), done()]), &pin));
    // a record from before this rule, with a pin alone, does not show it
    s.sql("UPDATE gyms SET body = json_remove(body, '$.address') WHERE id = 'g'");
    assert_eq!(see(&jana).await.get("at"), None);
    assert!(!petr.get("/api/gym-list/zz").await.text.contains("49."));
}
/// Nobody said anything for 30 days: the address goes, and the pin with it.
#[tokio::test]
async fn an_address_that_goes_by_time_takes_its_pin_along() {
    let s = open_server();
    let founder = s.person("Founder");
    long_ago(&s, &founder, "Dlouhá 1").await;
    let petr = s.person("Petr");
    let home = json!({ "street": "Dlouhá 1", "town": "Brno", "country": "cz" });
    assert_eq!(say(&petr, "g", "at", "", json!([49.2, 16.6]), json!([49.3, 16.6])).await.0, waits());
    later(&s, 1);
    assert_eq!(say(&petr, "g", "address", "", home, Value::Null).await.0, waits());
    later(&s, 31);
    s.app.tidy().await;
    let g = see(&petr).await;
    assert_eq!((g.get("address"), g.get("at"), g.get("doubts")), (None, None, None));
}
#[tokio::test]
async fn an_older_app_sees_the_address_as_the_place_and_cannot_break_it() {
    let s = server();
    let eva = s.person("Eva");
    gym(&eva, "g", json!({ "address": { "street": "Dlouhá 1", "town": "Brno", "country": "cz" } })).await;
    let (r, g) = say(&eva, "g", "place", "", json!("Dlouhá 1, Brno"), json!("Nowhere")).await;
    assert_eq!((&r["code"], &r["now"], &g["address"]["street"]), (&json!("conflict"), &json!("Dlouhá 1, Brno"), &json!("Dlouhá 1")));
}
#[tokio::test]
async fn a_phone_gets_only_the_gyms_it_asks_for() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    gym(&eva, "g", json!({})).await;
    gym(&eva, "h", json!({ "address": { "street": "Dlouhá 1", "town": "Brno", "country": "cz" } })).await;
    let sync =
        async |cursor: Value, gyms: Value| petr.post("/api/sync", json!({ "v": 1, "cursor": cursor, "changes": [], "gyms": gyms })).await;
    let ids = |v: &Value| v["gyms"].as_array().unwrap().iter().map(|g| g["id"].as_str().unwrap().to_owned()).collect::<Vec<_>>();
    assert_eq!(ids(&petr.sync(Value::Null, json!([])).await), ["hall", "g", "h"], "an older app gets all");
    assert!(ids(&sync(Value::Null, json!([])).await.ok()).is_empty(), "somebody without a gym gets none");
    let first = sync(Value::Null, json!(["g"])).await.ok();
    assert_eq!((ids(&first), &first["more"]), (vec!["g".to_owned()], &json!(false)));
    say(&eva, "h", "name", "", json!("Iron"), json!("New")).await;
    assert!(ids(&sync(first["cursor"].clone(), json!([])).await.ok()).is_empty());
    assert_eq!(petr.get("/api/gyms/h").await.ok()["name"], "New");
    petr.get("/api/gyms/none").await.fails("not_found");
    sync(Value::Null, json!(vec!["x"; 101])).await.fails("invalid");
}
#[tokio::test]
async fn the_list_for_finding_a_gym_holds_no_person_and_is_closed_at_first() {
    for open in [false, true] {
        let s =
            server_with(svalo_server::config::Config { gym_list: open, ..config() }, svalo_server::shared::db::Db::in_memory().unwrap());
        let (eva, petr) = (s.person("Eva"), s.person("Petr"));
        let at = |n: u8| json!({ "address": { "street": format!("Dlouhá {n}"), "town": "Brno", "country": "cz" } });
        for (n, id) in [(1, "g"), (2, "closed"), (3, "removed")] {
            gym(&eva, id, at(n)).await;
        }
        for field in ["closed", "removed"] {
            say(&eva, field, field, "", json!(false), json!(true)).await;
        }
        say(&petr, "g", "part", "cable", json!("here"), json!("gone")).await;
        let ours = petr.get("/api/gym-list").await.ok();
        assert_eq!((&ours["countries"]["cz"]["n"], &ours["countries"]["zz"]["n"]), (&json!(1), &json!(1)));
        assert_eq!(petr.get("/api/gym-list/zz").await.ok()["gyms"][0]["id"], "hall", "without an address only here");
        let cz = petr.get("/api/gym-list/cz").await;
        assert_eq!(cz.text.len() as i64, ours["countries"]["cz"]["bytes"].as_i64().unwrap());
        let g = &cz.json()["gyms"][0];
        assert_eq!((&g["id"], &g["here"], g.get("doubts"), g.get("gone")), (&json!("g"), &json!(["cable", "rack"]), None, None));
        assert!(!cz.text.contains("Eva") && !cz.text.contains(&eva.id));
        petr.get("/api/gym-list/sk").await.fails("not_found");
        // the same text is not sent twice
        let tag = cz.headers["etag"].to_str().unwrap().to_owned();
        let stranger = async |path: &str, more: &[(&str, &str)]| s.raw("GET", path, more, String::new()).await;
        let r = stranger("/api/gym-list/cz", &[("if-none-match", &tag)]).await;
        if open {
            assert_eq!((r.status.as_u16(), r.text.as_str()), (304, ""));
            assert!(stranger("/api/gym-list", &[]).await.ok()["countries"].get("zz").is_none());
            assert_eq!(stranger("/api/gym-list/zz", &[]).await.status, 404);
        } else {
            assert_eq!((r.status.as_u16(), stranger("/api/gym-list", &[]).await.status.as_u16()), (401, 401));
        }
    }
}
/// The list is open to everybody, and `founder` added a gym at an address long ago.
async fn long_ago(s: &Server, founder: &Person<'_>, street: &str) {
    let more = json!({ "address": { "street": street, "town": "Brno", "country": "cz" }, "at": [49.2, 16.6] });
    gym(founder, "g", more).await;
    s.sql(&format!("UPDATE gym_edits SET at = {}", now() - 100 * DAY));
}
fn open_server() -> Server {
    server_with(svalo_server::config::Config { gym_list: true, ..config() }, svalo_server::shared::db::Db::in_memory().unwrap())
}
async fn stranger(s: &Server, path: &str) -> Reply {
    s.raw("GET", path, &[], String::new()).await
}
#[tokio::test]
async fn who_added_a_home_takes_its_address_off_at_once_and_for_good() {
    let s = open_server();
    let founder = s.person("Founder");
    long_ago(&s, &founder, "Tajná 5").await;
    let (petr, jana) = (s.person("Petr"), s.person("Jana"));
    // others have worked on it since, also on the address, and one claim still waits
    let old = json!({ "street": "Tajná 5", "town": "Brno", "country": "cz" });
    let new = json!({ "street": "Tajná 7", "town": "Brno", "country": "cz" });
    for p in [&petr, &jana] {
        say(p, "g", "address", "", old.clone(), new.clone()).await;
    }
    assert_eq!(say(&petr, "g", "address", "", new.clone(), old.clone()).await.0, waits());
    assert!(stranger(&s, "/api/gym-list/cz").await.text.contains("Tajná 7"));
    let (r, g) = say(&founder, "g", "home", "", json!(false), json!(true)).await;
    assert_eq!((r, &g["home"], &g["mayHide"]), (done(), &json!(true), &json!(true)));
    assert_eq!(stranger(&s, "/api/gym-list/cz").await.status, 404, "at once, not after a minute");
    assert_eq!(see(&petr).await.get("mayHide"), None);
    // it is nowhere any more, also not in what is on the disk
    for p in [&founder, &petr] {
        for path in ["/api/gyms/g", "/api/gyms/g/edits", "/api/gym-list/zz", "/api/export"] {
            assert!(!p.get(path).await.ok().to_string().contains("Tajn"), "{path}");
        }
        assert!(!p.sync(Value::Null, json!([])).await["gyms"].to_string().contains("Tajn"));
    }
    let left = s.count(
        "SELECT (SELECT count(*) FROM gym_edits WHERE was || now LIKE '%Tajn%') + (SELECT count(*) FROM gyms WHERE body LIKE '%Tajn%')",
    );
    assert_eq!(left, 0);
    // nobody else can put it back, in no way
    for (field, to) in [("home", json!(false)), ("address", old.clone()), ("place", json!("Tajná 5")), ("at", json!([49.2, 16.6]))] {
        let from = if field == "home" { json!(true) } else { Value::Null };
        assert_eq!(say(&petr, "g", field, "", from, to).await.0["code"], "forbidden", "{field}");
    }
    let edit = petr.get("/api/gyms/g/edits").await.ok()["edits"][0].clone();
    assert_eq!(edit["field"], "home");
    petr.post(&format!("/api/gyms/g/edits/{}/undo", edit["id"].as_str().unwrap()), json!({ "id": "u" })).await.fails("forbidden");
    petr.post("/api/gyms/g/undo-all", json!({ "edit": edit["id"] })).await.ok();
    assert_eq!(see(&petr).await["home"], true);
    // who added it can, in one go, but not by accident
    assert_eq!(say(&founder, "g", "address", "", Value::Null, old.clone()).await.0["code"], "invalid");
    let two = json!({ "edits": [{ "id": "one", "field": "home", "from": true, "to": false }, { "id": "two", "field": "address", "from": null, "to": old }] });
    let r = founder.post("/api/gyms/g/edits", two).await.ok();
    assert_eq!((&r["results"], &r["gym"]["address"]["street"]), (&json!([done(), done()]), &json!("Tajná 5")));
}
#[tokio::test]
async fn anybody_can_say_that_it_is_a_home_and_strangers_do_not_get_it_meanwhile() {
    let s = open_server();
    let founder = s.person("Founder");
    long_ago(&s, &founder, "Tajná 5").await;
    let (petr, jana) = (s.person("Petr"), s.person("Jana"));
    assert_eq!(say(&petr, "g", "home", "", json!(false), json!(true)).await.0, waits());
    assert_eq!(stranger(&s, "/api/gym-list/cz").await.status, 404);
    assert!(petr.get("/api/gym-list/zz").await.text.contains("Tajná 5"), "people with an account still find it");
    // "that's wrong"
    assert_eq!(say(&jana, "g", "home", "", json!(false), json!(false)).await.0, done());
    assert!(stranger(&s, "/api/gym-list/cz").await.text.contains("Tajná 5"));
    // a second person says so too
    say(&petr, "g", "home", "", json!(false), json!(true)).await;
    assert_eq!(say(&jana, "g", "home", "", json!(false), json!(true)).await.0, done());
    assert!(!jana.get("/api/gyms/g").await.text.contains("Tajn") && !jana.get("/api/gyms/g/edits").await.text.contains("Tajn"));
    // but it never passes by time alone, because the address would be gone for good
    let s = open_server();
    let founder = s.person("Founder");
    long_ago(&s, &founder, "Tajná 5").await;
    let petr = s.person("Petr");
    say(&petr, "g", "home", "", json!(false), json!(true)).await;
    later(&s, 400);
    s.app.tidy().await;
    let g = see(&petr).await;
    assert_eq!((g.get("home"), &g["address"]["street"], &g["doubts"][0]["field"]), (None, &json!("Tajná 5"), &json!("home")));
    assert_eq!(stranger(&s, "/api/gym-list/cz").await.status, 404, "strangers still do not get it");
    // the owner of the server sees what waits, and nobody else does
    petr.get("/api/gym-homes").await.fails("forbidden");
    s.sql("UPDATE users SET owner = name = 'Founder'");
    let homes = founder.get("/api/gym-homes").await.ok()["homes"].clone();
    assert_eq!((homes.as_array().unwrap().len(), &homes[0]["id"], &homes[0]["address"]["town"]), (1, &json!("g"), &json!("Brno")));
    assert_eq!(say(&founder, "g", "home", "", json!(false), json!(false)).await.0, done());
    assert_eq!(founder.get("/api/gym-homes").await.ok()["homes"], json!([]));
}
#[tokio::test]
async fn one_person_cannot_hide_many_gyms_by_calling_them_homes() {
    for hosted in [false, true] {
        let config = svalo_server::config::Config { gym_list: true, hosted, ..config() };
        let s = server_with(config, svalo_server::shared::db::Db::in_memory().unwrap());
        let (founder, petr) = (s.person("Founder"), s.person("Petr"));
        for n in 1..=5 {
            gym(&founder, &format!("g{n}"), json!({ "address": { "street": format!("Dlouhá {n}"), "town": "Brno", "country": "cz" } }))
                .await;
        }
        let home = async |n: u8, to: bool| say(&petr, &format!("g{n}"), "home", "", json!(!to), json!(to)).await.0;
        if hosted {
            assert_eq!(home(1, true).await["code"], "forbidden", "an account made today");
            s.sql(&format!("UPDATE users SET created = {}", now() - 8 * DAY));
        }
        for n in 1..=3 {
            assert_eq!(home(n, true).await, waits());
        }
        assert_eq!(home(4, true).await["code"], "invalid");
        assert_eq!(stranger(&s, "/api/gym-list").await.ok()["countries"]["cz"]["n"], 2);
        assert_eq!(home(1, false).await, done(), "taken back, so there is room for another");
        assert_eq!(home(5, true).await, waits());
    }
}
#[tokio::test]
async fn the_owner_of_the_server_can_hide_any_gym() {
    let s = open_server();
    let founder = s.person("Founder");
    long_ago(&s, &founder, "Tajná 5").await;
    s.sql("DELETE FROM users WHERE name = 'Founder'");
    let eva = s.person("Eva");
    s.sql("UPDATE users SET owner = name = 'Eva'");
    assert_eq!(see(&eva).await["mayHide"], true);
    // also after three undo-alls against them, and with no change left today
    s.sql(&format!("INSERT INTO gym_undone (gym, against, by, at, shut) VALUES ('g', '{0}', '{0}', {1}, {2})", eva.id, now(), now() + DAY));
    assert_eq!(say(&eva, "g", "home", "", json!(false), json!(true)).await.0, done());
    assert_eq!(stranger(&s, "/api/gym-list/cz").await.status, 404);
}
#[tokio::test]
async fn a_garage_is_shared_without_an_address() {
    let s = open_server();
    let founder = s.person("Founder");
    long_ago(&s, &founder, "Dlouhá 1").await;
    let petr = s.person("Petr");
    let more = json!({ "home": true, "place": "Tajná 5", "address": { "street": "Tajná 5", "town": "Brno", "country": "cz" }, "at": [49.2, 16.6] });
    gym(&petr, "garage", more).await; // no conflict with the gym at the same place, and nothing of it is taken
    let all = petr.get("/api/gym-list/zz").await;
    let g = all.json()["gyms"].as_array().unwrap().iter().find(|g| g["id"] == "garage").unwrap().clone();
    assert_eq!((&g["home"], &g["address"], g.get("at")), (&json!(true), &Value::Null, None));
    assert!(!all.text.contains("Tajn") && !petr.get("/api/gyms/garage").await.text.contains("Tajn"));
    assert_eq!(petr.get("/api/gym-list").await.ok()["open"], true);
}
#[tokio::test]
async fn the_list_is_light() {
    let s = open_server();
    let founder = s.person("Founder");
    long_ago(&s, &founder, "Dlouhá 1").await;
    let path = "/api/gym-list/cz";
    let whole = stranger(&s, path).await;
    let head = |r: &Reply, name: &str| r.headers.get(name).map(|v| v.to_str().unwrap().to_owned()).unwrap_or_default();
    assert_eq!((head(&whole, "cache-control"), head(&whole, "content-encoding")), ("private, max-age=300".into(), String::new()));
    assert!(
        whole.headers.get_all("vary").iter().any(|v| v == "accept-encoding") && whole.headers.get_all("vary").iter().any(|v| v == "origin")
    );
    let packed = s.raw("GET", path, &[("accept-encoding", "br, gzip;q=0.8")], String::new()).await;
    assert_eq!((head(&packed, "content-encoding"), head(&packed, "etag")), ("gzip".into(), head(&whole, "etag")));
    let mut same = String::new();
    std::io::Read::read_to_string(&mut flate2::read::GzDecoder::new(&packed.bytes[..]), &mut same).unwrap();
    assert_eq!(same, whole.text);
    assert_eq!(packed.bytes.len().to_string(), stranger(&s, "/api/gym-list").await.ok()["countries"]["cz"]["packed"].to_string());
    let eva = s.person("Eva");
    assert_eq!(head(&eva.get("/api/gym-list/zz").await, "cache-control"), "no-store");
    // ten whole ones a minute, and asking if it changed is free
    let tag = head(&whole, "etag");
    let mut whole = 2;
    while stranger(&s, path).await.status == 200 {
        whole += 1;
    }
    assert!((10..=20).contains(&whole), "{whole}"); // up to 20 if a new minute began meanwhile
    assert_eq!(s.raw("GET", path, &[("if-none-match", &format!("\"x\", {tag}"))], String::new()).await.status, 304);
    assert_eq!(eva.get(path).await.status, 200, "a person has their own ten");
}
#[tokio::test]
async fn a_coach_and_an_ai_see_the_persons_own_word_and_never_the_address() {
    let s = server();
    let (eva, jana, petr) = (s.person("Eva"), s.person("Jana"), s.person("Petr"));
    let secret =
        json!({ "place": "Tajná 5", "address": { "street": "Tajná 5", "town": "Skrytov", "country": "cz" }, "at": [49.12345, 16.54321] });
    gym(&petr, "g", secret.clone()).await;
    part(&jana, "box", "", "here").await; // from now on it is everybody's gym
    assert_eq!(part(&eva, "cable", "here", "gone").await.0, waits());
    let mut home = secret;
    home["id"] = json!("home");
    home["name"] = json!("Home");
    home["private"] = json!(true);
    home["answers"] = json!({ "rack": "here" });
    let rev = eva.save("gym", "home", 0, home).await;
    assert!(rev > 0);
    let id = eva.coached_by(&jana, true).await;
    let (key, petrs) = (eva.key(true).await, petr.key(true).await);
    let mut rev = 0;
    for gym in ["g", "home"] {
        rev = eva.save("settings", "me", rev, json!({ "gymId": gym })).await;
        let coach = jana.get(&format!("/api/coach/clients/{id}/templates")).await;
        assert_eq!(coach.ok()["gym"]["id"], gym);
        let mut seen = coach.text;
        for tool in ["get_overview", "list_exercises", "list_machines"] {
            seen += &s.tool(&key, tool, json!({})).await.unwrap().to_string();
        }
        for word in ["Tajn", "Skrytov", "49.12", "16.54"] {
            assert!(!seen.contains(word), "{word} of {gym}");
        }
    }
    let has = async |key: &str| {
        let o = s.tool(key, "get_overview", json!({})).await.unwrap();
        o["gyms"].as_array().unwrap().iter().find(|g| g["id"] == "g").unwrap()["equipment"].as_array().unwrap().len()
    };
    assert_eq!(has(&key).await + 1, has(&petrs).await, "without the cable only for her");
}
#[tokio::test]
async fn an_account_that_ends_takes_no_gym_with_it_and_leaves_no_name() {
    let s = server();
    old_gym(&s).await;
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    part(&eva, "box", "", "here").await;
    part(&eva, "cable", "here", "gone").await;
    let export = eva.get("/api/export").await.ok();
    assert_eq!(export["gymEdits"][1]["state"], "waits");
    eva.send("DELETE", "/api/me", Value::Null).await.ok();
    let g = see(&petr).await;
    assert_eq!((&g["fresh"], g["doubts"].as_array().unwrap().len()), (&json!(["box"]), 1));
    assert_eq!(part(&petr, "cable", "here", "gone").await.0, done());
    let id = petr.get("/api/gyms/g/edits").await.ok()["edits"].as_array().unwrap().last().unwrap()["id"].clone();
    assert!(!petr.get("/api/gyms/g/edits").await.text.contains("Eva"));
    petr.post("/api/gyms/g/undo-all", json!({ "edit": id })).await.ok(); // Founder is still there
}
/// It deletes the address for good, so it is not for somebody who came in with a found spare key a moment ago.
#[tokio::test]
async fn a_new_sign_in_cannot_call_a_gym_a_home() {
    let s = server();
    let founder = s.person("Founder");
    long_ago(&s, &founder, "Tajná 5").await;
    s.sql(&format!(
        "INSERT INTO returns (id, user, how, device, at, until, seq) VALUES ('r', '{}', 'spare', 'x', {}, {}, 0); UPDATE sessions SET back = 'r'",
        founder.id,
        now(),
        now() + DAY
    ));
    let edit = json!({ "edits": [{ "id": "h", "field": "home", "from": false, "to": true }] });
    founder.post("/api/gyms/g/edits", edit.clone()).await.fails("new_sign_in");
    assert_eq!(see(&founder).await["address"]["street"], "Tajná 5");
    s.sql("UPDATE returns SET state = 'settled'");
    founder.post("/api/gyms/g/edits", edit).await.ok();
    assert_eq!(see(&founder).await["home"], true);
}
/// 1000 edits of one person in one gym are the most, also with undo of undo.
#[tokio::test]
async fn undo_of_undo_does_not_grow_the_list_of_edits() {
    let s = server();
    let (eva, _) = (s.person("Eva"), s.person("Jana"));
    let id = |n: usize| format!("{n:0>200}");
    let bar = |kg: f64| json!({ "part": "p".repeat(60), "kg": kg });
    let edits = |from: usize| -> Value {
        json!((from..from + 500).map(|n| json!({ "id": id(n), "field": "bar", "key": "b", "from": if n == 0 { Value::Null } else { bar((n % 2) as f64) }, "to": bar(((n + 1) % 2) as f64) })).collect::<Vec<_>>())
    };
    for from in [0, 500] {
        eva.post("/api/gyms/hall/edits", json!({ "edits": edits(from) })).await.ok();
    }
    let rows = || s.count("SELECT count(*) FROM gym_edits");
    assert_eq!(rows(), 1000);
    let mut last = id(999);
    for n in 1000..1250 {
        eva.post(&format!("/api/gyms/hall/edits/{last}/undo"), json!({ "id": id(n) })).await.ok();
        last = id(n);
    }
    assert_eq!(rows(), 1001, "the first entry stays, as it says who added the gym");
}
/// "other" means "no gym chosen", in the app and for a coach and an AI. A real one with this id would take its place for everybody.
#[tokio::test]
async fn no_shared_gym_takes_the_place_of_none() {
    let s = server();
    let eva = s.person("Eva");
    let gym = json!({ "id": "other", "name": "Trap", "private": false, "answers": { "band": "here" }, "bars": [] });
    assert_eq!(eva.post("/api/gyms", json!({ "gym": gym })).await.status, 422);
    assert_eq!(s.count("SELECT count(*) FROM gyms WHERE id = 'other'"), 0);
}
