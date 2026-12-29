//! An app that is newer than this server: its exercises and versions are kept, and a coach or an AI can work around them.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use svalo_server::shared::time::{DAY, now};

/// A choice, a value and a whole exercise that nobody has yet, and one of the person's own that is gone.
const NEW: [&str; 4] = ["dip~tempo:invented", "pull-up~grip:invented", "from-a-newer-app~load:x", "own-gone1234"];

#[tokio::test]
async fn a_coach_keeps_what_the_template_holds_and_adds_nothing_unknown() {
    let s = server();
    let (eva, jana) = (s.person("Eva"), s.person("Jana"));
    eva.save("template", "t", 0, template("t", "Legs", &NEW)).await;
    eva.save("template", "other", 0, template("other", "Other", &["dip~tempo:other"])).await;
    let id = eva.coached_by(&jana, false).await;
    let mut rev = jana.number(&id, "t").await;
    let save = async |to: &str, rev: i64, list: &[&str]| {
        let body = json!({ "base": rev, "body": template(to, "Renamed", list) });
        jana.send("PUT", &format!("/api/coach/clients/{id}/templates/{to}"), body).await
    };
    let all: Vec<&str> = NEW.into_iter().chain(["back-squat"]).collect();
    let r = save("t", rev, &all).await.ok();
    let kept: Vec<&str> = r["record"]["body"]["items"].as_array().unwrap().iter().map(|i| i["ex"].as_str().unwrap()).collect();
    assert_eq!(kept, all);
    rev = r["record"]["rev"].as_i64().unwrap();
    for wrong in ["dip~tempo:other", "dip~tempo:invented ", "from-a-newer-app", "own-gone12345"] {
        save("t", rev, &[wrong]).await.fails("invalid");
    }
    save("fresh", 0, &NEW[..1]).await.fails("invalid");
    // Left out once, it does not come back through the coach
    rev = save("t", rev, &["dip"]).await.ok()["record"]["rev"].as_i64().unwrap();
    save("t", rev, &NEW[..1]).await.fails("invalid");
}
#[tokio::test]
async fn an_ai_keeps_it_only_in_the_same_template() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    eva.save("template", "t", 0, template("t", "Legs", &NEW)).await;
    petr.save("template", "p", 0, template("p", "Petr", &["dip~tempo:petr"])).await;
    let key = eva.key(false).await;
    let ask = |ex: &str, to: Option<&str>| {
        let mut a = json!({ "name": "Legs", "reason": "Less", "items": [{ "exercise": ex, "sets": 2 }] });
        if let Some(to) = to {
            a["template"] = json!(to);
        }
        a
    };
    for ex in NEW {
        let r = s.tool(&key, "propose_template", ask(ex, Some("t"))).await.unwrap();
        assert_eq!(r["state"], "open", "{ex}");
        s.tool(&key, "propose_template", ask(ex, None)).await.unwrap_err();
        s.tool(&key, "propose_workout", ask(ex, None)).await.unwrap_err();
    }
    s.tool(&key, "propose_template", ask("dip~tempo:petr", Some("t"))).await.unwrap_err();
    s.tool(&key, "propose_template", ask("dip~tempo:petr", Some("p"))).await.unwrap_err();
}
/// Own weight and a held weight must not become one line that says "weaker".
#[tokio::test]
async fn progress_does_not_mix_an_unknown_version_with_the_usual_way() {
    let s = server();
    let eva = s.person("Eva");
    for (k, ex, more) in [(0, "dip", 1), (1, "dip~tempo:invented", 0), (2, "dip~rep:invented", 1)] {
        for n in 0..7i64 {
            let start = now() - (n * 7 + 1) * DAY - k * 3_600_000;
            let id = format!("w{k}-{n}");
            let set = json!({ "kg": 0, "n": 12 - n * more, "rir": 0, "done": start + 1 });
            eva.save("workout", &id, 0, json!({ "id": id, "name": "X", "start": start, "end": start + 60_000, "gym": "hall", "items": [{ "id": "i", "ex": ex, "sets": [set] }] })).await;
        }
    }
    let r = s.tool(&eva.key(true).await, "get_progress", json!({})).await.unwrap();
    let mut seen: Vec<(&str, i64, &str)> = r["exercises"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| (e["exercise"].as_str().unwrap(), e["times"].as_i64().unwrap(), e["says"].as_str().unwrap()))
        .collect();
    seen.sort_unstable();
    // How the reps are done never made a line of its own
    assert_eq!(seen, [("dip", 14, "stronger"), ("dip~tempo:invented", 7, "no_clear_change")]);
}
