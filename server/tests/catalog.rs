//! The server and the app must agree on what a gym allows. The cases come from the app's own code, see tools/catalog.mjs.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
use serde_json::Value;
use std::collections::BTreeMap;
use svalo_server::exercise::catalog::{Catalog, Equipment};

#[test]
fn the_same_answers_as_the_app() {
    let catalog = Catalog::load(None).unwrap();
    let all: Value = serde_json::from_str(include_str!("catalog-cases.json")).unwrap();
    let mut checked = 0;
    for case in all["cases"].as_array().unwrap() {
        let answers: BTreeMap<String, String> = serde_json::from_value(case["gym"]["answers"].clone()).unwrap();
        let gym = Equipment { answers: &answers };
        for id in all["ids"].as_array().unwrap() {
            let id = id.as_str().unwrap();
            let v = catalog.version(id).unwrap_or_else(|e| panic!("{id}: {}", e.message));
            let app: Vec<String> = case["missing"].get(id).map(|m| serde_json::from_value(m.clone()).unwrap()).unwrap_or_default();
            // the usual choice changes nothing for the server; the app builds such ids only when asked to
            if v.id == id {
                assert_eq!(catalog.missing(&v, &gym), app, "{id}");
                checked += 1;
            }
        }
    }
    assert!(checked > 1000, "{checked}");
}
#[test]
fn unknown_exercises_and_versions_are_refused_with_help() {
    let catalog = Catalog::load(None).unwrap();
    let why = |id: &str| catalog.version(id).err().unwrap().message;
    assert!(why("pullups").contains("pull-up"));
    assert!(why("Barbell Back Squat").contains("back-squat"));
    assert!(why("pull-up~grip:upside down").contains("grip:wide"));
    assert!(why("pull-up~grip:wide~grip:close").contains("no version"));
    assert!(why("pull-up~grip").contains("no version"));
}
#[test]
fn versions_get_the_apps_spelling() {
    let catalog = Catalog::load(None).unwrap();
    assert_eq!(catalog.version("pull-up~help:band~grip:wide").unwrap().id, "pull-up~grip:wide~help:band");
    assert_eq!(catalog.version("pull-up~sides:both sides").unwrap().id, "pull-up");
    // squat depths
    assert_eq!(catalog.version("back-squat~rep:pause~depth:half").unwrap().id, "back-squat~depth:half~rep:pause");
    assert_eq!(catalog.version("back-squat~depth:full").unwrap().id, "back-squat");
    assert!(catalog.version("goblet-squat~depth:half").is_err());
}
/// The one without weight is the same exercise with 0 kg.
#[test]
fn a_retired_exercise_stays_known_but_is_not_offered() {
    let catalog = Catalog::load(None).unwrap();
    let old = "bodyweight-patrick-step-up";
    assert_eq!(catalog.version(old).unwrap().id, old, "old workouts and templates still name it");
    assert!(catalog.offered().any(|e| e.id == "patrick-step-up"));
    assert!(catalog.offered().all(|e| e.id != old));
    let none = BTreeMap::new();
    let gym = Equipment { answers: &none };
    assert!(catalog.possible(&gym).all(|e| e != old));
    for e in catalog.offered() {
        assert!(catalog.substitutes(e, &gym).iter().all(|s| s.id != old), "{}", e.id);
    }
    assert!(!catalog.version("bodyweight patrick").err().unwrap().message.contains(old));
    // on the floor it needs no box
    let floor = catalog.version("patrick-step-up~body:on the floor").unwrap();
    assert!(catalog.missing(&floor, &Equipment { answers: &none }).is_empty());
}
/// What the server offers in the place of something else: it can be done there, and it trains the same.
#[test]
fn a_substitute_trains_the_same_and_can_be_done_here() {
    let catalog = Catalog::load(None).unwrap();
    let answers: BTreeMap<String, String> = [("dumbbells", "here"), ("bench", "here")].map(|(k, v)| (k.into(), v.into())).into();
    let gym = Equipment { answers: &answers };
    let mut found = 0;
    for e in catalog.offered() {
        let Some((main, _)) = e.muscles.iter().max_by(|a, b| a.1.total_cmp(b.1)) else { continue };
        let list = catalog.substitutes(e, &gym);
        // the angle between what the two train, for as many muscles as there are
        let alike = |o: &BTreeMap<String, f64>| {
            let long = |m: &BTreeMap<String, f64>| m.values().map(|v| v * v).sum::<f64>().sqrt();
            e.muscles.iter().map(|(m, v)| v * o.get(m).unwrap_or(&0.0)).sum::<f64>() / long(&e.muscles) / long(o)
        };
        // a less common one stands 0.05 further back, as in the app
        let order: Vec<f64> = list.iter().map(|s| alike(&s.muscles) - if s.rare { 0.05 } else { 0. }).collect();
        assert!(order.windows(2).all(|w| w[0] >= w[1] - 1e-9), "not the most alike first for {}: {order:?}", e.id);
        for s in list {
            found += 1;
            assert_ne!(s.id, e.id);
            assert!(s.muscles.get(main).is_some_and(|v| *v >= 0.3), "{} for {} does nothing for {main}", s.id, e.id);
            assert!(catalog.missing(&catalog.version(&s.id).unwrap(), &gym).is_empty(), "{} cannot be done here", s.id);
        }
    }
    assert!(found > 1000, "{found}");
    // the most alike first, by all muscles and not only by the main one
    let first =
        |id: &str| catalog.substitutes(catalog.version(id).unwrap().base, &gym).iter().take(3).map(|e| e.id.clone()).collect::<Vec<_>>();
    assert_eq!(first("bench-press"), ["dumbbell-bench-press", "dumbbell-floor-press", "incline-dumbbell-press"]);
}
/// From app 1.2.19: these are done with own weight, and a weight is one of the choices.
#[test]
fn own_weight_needs_nothing_and_a_held_weight_does() {
    let catalog = Catalog::load(None).unwrap();
    let missing = |id: &str, has: &[&str]| {
        let answers: BTreeMap<String, String> = has.iter().map(|p| ((*p).into(), "here".into())).collect();
        catalog.missing(&catalog.version(id).unwrap(), &Equipment { answers: &answers })
    };
    assert_eq!(catalog.version("lateral-step-up~load:own weight").unwrap().id, "lateral-step-up");
    assert!(missing("lateral-step-up", &["box"]).is_empty());
    for way in ["held in front of the chest", "at the sides"] {
        let id = format!("lateral-step-up~load:{way}");
        assert_eq!(missing(&id, &["box"]), ["dumbbells"]);
        assert!(missing(&id, &["box", "kettlebells"]).is_empty());
    }
    for id in ["forward-lunge", "reverse-lunge", "floor-split-squat", "sumo-squat"] {
        assert!(missing(id, &[]).is_empty(), "{id}");
    }
    for old in ["bodyweight-forward-lunge", "bodyweight-step-up"] {
        assert_eq!(catalog.version(old).unwrap().id, old, "old workouts and templates still name it");
        assert!(catalog.offered().all(|e| e.id != old));
    }
}
