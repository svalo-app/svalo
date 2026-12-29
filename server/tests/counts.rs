//! Hard sets per muscle and the word "stronger" have to be the same here and in the app. The people are invented, and the answers come
//! from the app's own code, see tools/counts.mjs.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
use serde_json::{Value, json};
use std::collections::BTreeMap;
use svalo_server::{
    exercise::{catalog::Catalog, own::Known, plan::Workout},
    training::{
        Marks,
        calendar::{Blocks, Zone},
        effort,
        kind::Kind,
        score::{Kinds, Score},
        strength::{Change, Lift, Says, Strength, Unit, YEAR},
    },
};

type Sums = BTreeMap<String, f64>;
fn all() -> Value {
    serde_json::from_str(include_str!("counts-cases.json")).unwrap()
}
fn known<'a>(catalog: &'a Catalog, all: &Value) -> Known<'a> {
    Known::with(catalog, all["own"].as_array().unwrap().iter().map(|o| (o["id"].as_str().unwrap().to_owned(), o.clone())))
}
fn near(a: f64, b: f64, why: &str) {
    assert!((a - b).abs() <= 1e-6 * (1.0 + b.abs()), "{why}: {a} here, {b} in the app");
}
/// A muscle that is missing on one side was not trained on the other.
fn same(ours: &Sums, app: &Value, why: &str) {
    let app: Sums = serde_json::from_value(app.clone()).unwrap();
    for m in ours.keys().chain(app.keys()) {
        near(ours.get(m).copied().unwrap_or(0.0), app.get(m).copied().unwrap_or(0.0), &format!("{why} {m}"));
    }
}
fn add(to: &mut Sums, more: &Sums) {
    for (m, v) in more {
        *to.entry(m.clone()).or_default() += v;
    }
}

#[test]
fn every_version_counts_as_in_the_app() {
    let (catalog, all) = (Catalog::load(None).unwrap(), all());
    let known = known(&catalog, &all);
    let facts = all["facts"].as_array().unwrap();
    assert!(facts.len() > 1000);
    for f in facts {
        let id = f[0].as_str().unwrap();
        let k = Kind::of(&known, id);
        let marks =
            [(k.timed, "timed"), (k.lifts, "lifts"), (k.helped, "helped"), (k.aided, "aided"), (k.banded, "banded"), (k.light, "light")];
        let marks: Vec<&str> = marks.into_iter().filter(|(is, _)| *is).map(|(_, m)| m).collect();
        assert_eq!(json!([id, k.load, marks.join(" "), k.record]), json!([f[0], f[1], f[2], f[3]]));
        let base = &catalog.base(id.split('~').next().unwrap()).unwrap().muscles;
        let app: Sums = if f[4].is_null() { base.clone() } else { serde_json::from_value(f[4].clone()).unwrap() };
        assert_eq!(k.muscles, app, "{id}");
    }
}

fn says(s: Says) -> &'static str {
    match s {
        Says::Up => "up",
        Says::Same => "same",
        Says::Down => "down",
        Says::Few => "few",
        Says::Once => "once",
    }
}
fn change(ours: &Change, app: &Value, why: &str) {
    near(ours.percent, app["percent"].as_f64().unwrap(), why);
    near(ours.give, app["give"].as_f64().unwrap(), why);
    assert_eq!(says(ours.says), app["says"], "{why}");
}
fn lift(ours: &Lift, app: &Value, why: &str) {
    let unit = match ours.unit {
        Unit::Kg => "kg",
        Unit::Reps => "reps",
        Unit::Seconds => "seconds",
    };
    assert_eq!(
        json!([ours.ex, ours.band, ours.gym, unit, says(ours.says)]),
        json!([app["ex"], app["band"], app["gym"], app["unit"], app["says"]]),
        "{why}"
    );
    near(ours.held, app["held"].as_f64().unwrap(), why);
    assert_eq!(ours.percent.is_some(), app["percent"].is_number(), "{why}");
    if let Some(p) = ours.percent {
        near(p, app["percent"].as_f64().unwrap(), why);
    }
    let points = app["points"].as_array().unwrap();
    assert_eq!(ours.points.len(), points.len(), "{why}");
    for (a, b) in ours.points.iter().zip(points) {
        assert_eq!(a.0, b[0].as_i64().unwrap(), "{why}");
        near(a.1, b[1].as_f64().unwrap(), why);
    }
    for (ours, app) in [(&ours.early, &app["early"]), (&ours.late, &app["late"])] {
        assert_eq!((ours.at, ours.set.n, ours.set.kg), (app[0].as_i64().unwrap(), app[1].as_f64().unwrap(), app[2].as_f64()), "{why}");
    }
}

#[test]
fn the_same_hard_sets_and_verdicts_as_the_app() {
    let (catalog, all) = (Catalog::load(None).unwrap(), all());
    let known = known(&catalog, &all);
    let mut verdicts: BTreeMap<&str, usize> = BTreeMap::new();
    for (who, case) in all["cases"].as_array().unwrap().iter().enumerate() {
        let (now, app) = (case["now"].as_i64().unwrap(), &case["app"]);
        let zone = Zone::asked(case["zone"].as_str().unwrap()).unwrap();
        let marks = Marks::of(&case["settings"]);
        let mut workouts: Vec<Workout> = serde_json::from_value(case["workouts"].clone()).unwrap();
        workouts.sort_by_key(|w| w.start);

        let mut kinds = Kinds::new(&known);
        let (mut score, mut strength) = (Score::default(), Strength::default());
        let year = Blocks { end: zone.midnight(now), weeks: 52 };
        let mut weeks = vec![Sums::new(); 52];
        let mut quads: BTreeMap<String, f64> = BTreeMap::new();
        let mut months = [0, -1].map(|m| (zone.month(now, m), zone.month(now, m + 1), Sums::new(), BTreeMap::<i64, Sums>::new(), 0.0, 0));
        for w in &workouts {
            let work = score.add(&mut kinds, &marks, w);
            let theirs = app["work"][&w.id].as_array().unwrap();
            assert_eq!(work.len(), theirs.len(), "{who} {}", w.id);
            for (a, b) in work.iter().zip(theirs) {
                assert_eq!(a.ex, b[0]);
                near(a.hard, b[1].as_f64().unwrap(), &format!("{who} {} {}", w.id, a.ex));
            }
            for x in &work {
                if let Some(k) = year.of(w.start) {
                    add(&mut weeks[k], &x.muscles);
                    // the app's list leaves out less than a twentieth of a set in one workout
                    if let Some(v) = x.muscles.get("quads").filter(|v| **v >= 0.05) {
                        *quads.entry(x.ex.clone()).or_default() += v;
                    }
                }
                for (from, to, sum, by_week, hard, _) in &mut months {
                    if (*from..*to).contains(&w.start) {
                        add(sum, &x.muscles);
                        add(by_week.entry(zone.monday(w.start)).or_default(), &x.muscles);
                        *hard += x.hard;
                    }
                }
            }
            for (from, to, _, by_week, _, n) in &mut months {
                if (*from..*to).contains(&w.start) {
                    by_week.entry(zone.monday(w.start)).or_default();
                    *n += 1;
                }
            }
            if w.start > now - YEAR && w.start <= now {
                strength.add(&mut kinds, &marks, w);
            }
        }
        let colours = |weeks: &[&Sums]| -> Sums {
            let muscles: std::collections::BTreeSet<&String> = weeks.iter().flat_map(|w| w.keys()).collect();
            muscles
                .into_iter()
                .map(|m| (m.clone(), effort::period_colour(weeks.iter().map(|w| w.get(m).copied().unwrap_or(0.0)))))
                .collect()
        };
        same(&weeks[0], &app["week"]["sets"], &format!("{who} week"));
        same(&colours(&[&weeks[0]]), &app["week"]["colours"], &format!("{who} colours of the week"));
        let mut mean = Sums::new();
        weeks.iter().for_each(|w| add(&mut mean, w));
        mean.values_mut().for_each(|v| *v /= 52.0);
        same(&mean, &app["year"]["sets"], &format!("{who} year"));
        same(&colours(&weeks.iter().collect::<Vec<_>>()), &app["year"]["colours"], &format!("{who} colours of the year"));
        let theirs: BTreeMap<String, f64> = serde_json::from_value(app["year"]["quads"].clone()).unwrap();
        assert_eq!(quads.keys().collect::<Vec<_>>(), theirs.keys().collect::<Vec<_>>(), "{who}");
        quads.iter().for_each(|(ex, v)| near(*v, theirs[ex], &format!("{who} quads by {ex}")));
        for ((from, _, sum, by_week, hard, n), theirs) in months.iter().zip(app["months"].as_array().unwrap()) {
            assert_eq!((*from, *n), (theirs["from"].as_i64().unwrap(), theirs["workouts"].as_i64().unwrap()), "{who}");
            near(*hard, theirs["hard"].as_f64().unwrap(), &format!("{who} month"));
            same(sum, &theirs["sets"], &format!("{who} month"));
            same(&colours(&by_week.values().collect::<Vec<_>>()), &theirs["colours"], &format!("{who} colours of the month"));
        }

        let lifts = strength.lifts(now, |_| true);
        let theirs = app["lifts"].as_array().unwrap();
        assert_eq!(lifts.len(), theirs.len(), "{who}");
        for (a, b) in lifts.iter().zip(theirs) {
            lift(a, b, &format!("{who} {}", a.ex));
            *verdicts.entry(says(a.says)).or_default() += 1;
        }
        let ours = strength.together(&zone, now, |_| true);
        assert_eq!(ours.is_some(), app["together"].is_object(), "{who}");
        if let Some(t) = ours {
            let theirs = &app["together"];
            assert_eq!((t.exercises as i64, t.from), (theirs["exercises"].as_i64().unwrap(), theirs["from"].as_i64().unwrap()), "{who}");
            change(&t.long, &theirs["long"], &format!("{who} together"));
            assert_eq!(t.month.is_some(), theirs["month"].is_object(), "{who}");
            if let Some(m) = &t.month {
                change(m, &theirs["month"], &format!("{who} month together"));
            }
        }
    }
    assert!(["up", "same", "down", "few", "once"].iter().all(|v| verdicts.contains_key(v)), "every verdict was tried: {verdicts:?}");
}
