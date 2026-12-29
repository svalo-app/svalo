//! Templates, plans and finished workouts as others may see or write them. The app's own types are in workout/types.ts.
//! A coach or an AI gets exactly these fields. Whatever else the app stores in a record stays with the person.
use super::own::Known;
use crate::{
    shared::{fail::Fail, text},
    sync::store::Record,
};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use std::collections::BTreeSet;

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
pub struct Target {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kg: Option<(f64, f64)>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub n: Option<(f64, f64)>,
}
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Planned {
    pub ex: String,
    pub sets: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ss: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<Target>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coach: Option<String>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Template {
    pub id: String,
    pub name: String,
    pub items: Vec<Planned>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct WorkSet {
    pub kg: Option<f64>,
    pub n: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bar: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rir: Option<f64>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub drop: bool,
    /// Only lowered, with the full weight: a negative.
    #[serde(default, deserialize_with = "down", skip_serializing_if = "std::ops::Not::not")]
    pub down: bool,
    #[serde(default, deserialize_with = "band", skip_serializing_if = "Option::is_none")]
    pub band: Option<Band>,
    /// Ticked by the person. A finished workout holds only such sets; the app leaves out any other when it adds up.
    #[serde(default, deserialize_with = "ticked", skip_serializing)]
    pub done: bool,
}
/// The person's own band that helped, as it was on that day.
#[derive(Clone, Debug, Serialize)]
pub struct Band {
    pub id: String,
    /// The person's own words.
    pub name: String,
    /// Its rough help.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kg: Option<f64>,
}
/// A damaged mark must not hide the whole workout, so these two read anything.
fn down<'de, D: Deserializer<'de>>(d: D) -> Result<bool, D::Error> {
    Ok(Value::deserialize(d)? == Value::Bool(true))
}
/// The app keeps the moment there.
fn ticked<'de, D: Deserializer<'de>>(d: D) -> Result<bool, D::Error> {
    Ok(match Value::deserialize(d)? {
        Value::Bool(yes) => yes,
        Value::Number(at) => at.as_f64().is_some_and(|at| at != 0.0),
        _ => false,
    })
}
fn band<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Band>, D::Error> {
    let v = Value::deserialize(d)?;
    let word = |key: &str| {
        let short: String = v.get(key)?.as_str()?.chars().take(200).collect();
        text::block("", &short, 200).ok().map(|w| w.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|w| !w.is_empty())
    };
    let kg = v.get("kg").and_then(Value::as_f64).filter(|kg| (0.0..=500.0).contains(kg));
    Ok(word("id").zip(word("name")).map(|(id, name)| Band { id, name: name.chars().take(60).collect(), kg }))
}
/// What helps with the person's own weight in this version. With a machine, kg is the help. A band's or a box's help has no kg of its own.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Help {
    None,
    Machine,
    Unmeasured,
}
pub fn help(ex: &str) -> Help {
    match ex.split('~').find_map(|w| w.strip_prefix("help:")) {
        Some("machine") => Help::Machine,
        Some("band") => Help::Unmeasured,
        // Raised feet make a row under a bar harder, not easier
        Some("feet on a box") if !ex.starts_with("inverted-row~") => Help::Unmeasured,
        _ => Help::None,
    }
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Item {
    pub ex: String,
    pub sets: Vec<WorkSet>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ss: Option<String>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Workout {
    pub id: String,
    pub name: String,
    pub start: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gym: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template: Option<String>,
    pub items: Vec<Item>,
    /// What the person weighed. Only [`crate::coach::history`] reads workouts for others, and it takes this out unless they opened it.
    #[serde(rename = "bodyKg", default, deserialize_with = "body_weight", skip_serializing_if = "Option::is_none")]
    pub body_kg: Option<f64>,
    /// What hurt that day, as ids of joints and muscles. The same holds for it, and an AI never gets it.
    #[serde(default, deserialize_with = "ids", skip_serializing_if = "Vec::is_empty")]
    pub hurt: Vec<String>,
    /// Made up by the app, to show what it can do.
    #[serde(default, skip_serializing)]
    pub sample: bool,
}

/// Anything that is no weight of a person counts as missing: it must not hide the workout.
fn body_weight<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<f64>, D::Error> {
    Ok(serde_json::Value::deserialize(d)?.as_f64().filter(|kg| (20.0..=500.0).contains(kg)))
}

/// Whatever is no list of texts counts as empty, for the same reason.
fn ids<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<String>, D::Error> {
    let all = serde_json::Value::deserialize(d)?;
    Ok(all.as_array().into_iter().flatten().filter_map(|v| v.as_str().map(str::to_owned)).collect())
}

/// Exercises that the person's template holds already. They may stay, also those of a newer app that this program does not know yet.
#[derive(Default)]
pub struct Held(BTreeSet<String>);
impl Held {
    pub fn by(template: Option<&Record>) -> Self {
        let t = template.and_then(Record::read_as::<Template>);
        Held(t.into_iter().flat_map(|t| t.items).map(|i| i.ex).filter(|ex| ex.len() <= 200).collect())
    }
    pub fn has(&self, ex: &str) -> bool {
        self.0.contains(ex)
    }
}

/// Checks what someone else planned, and puts it into the app's spelling. Refuses exercises that are neither ours nor the person's own,
/// except those that the template holds already.
pub fn check(known: &Known, held: &Held, items: &[Planned]) -> Result<Vec<Planned>, Fail> {
    if items.is_empty() || items.len() > 30 {
        return Err(Fail::invalid("A plan has 1 to 30 exercises"));
    }
    let range = |what: &str, r: Option<(f64, f64)>, least: f64, most: f64| match r {
        Some((a, b)) if !(least..=most).contains(&a) || !(least..=most).contains(&b) || a > b => {
            Err(Fail::invalid(format!("{what}: two numbers from {least} to {most}, the lower one first")))
        }
        r => Ok(r),
    };
    let mut out = items
        .iter()
        .map(|p| {
            let ex = match known.version(&p.ex) {
                Ok(v) => v.id,
                Err(_) if held.has(&p.ex) => p.ex.clone(),
                Err(e) => return Err(e),
            };
            if !(1..=20).contains(&p.sets) {
                return Err(Fail::invalid(format!("{ex}: 1 to 20 sets")));
            }
            let target = match &p.target {
                Some(t) => {
                    Some(Target { kg: range("Target weight", t.kg, 0.0, 1000.0)?, n: range("Target reps or seconds", t.n, 1.0, 3600.0)? })
                        .filter(|t| *t != Target::default())
                }
                None => None,
            };
            let coach = p.coach.as_deref().map(|c| text::block("The instruction", c, 500)).transpose()?.filter(|c| !c.is_empty());
            if let Some(ss) = &p.ss {
                text::id("Superset", ss)?;
            }
            Ok(Planned { ex, sets: p.sets, ss: p.ss.clone(), target, coach })
        })
        .collect::<Result<Vec<_>, Fail>>()?;
    // a superset of one is none, as in the app
    let groups: Vec<Option<String>> = out.iter().map(|p| p.ss.clone()).collect();
    for p in &mut out {
        if p.ss.is_some() && groups.iter().filter(|g| **g == p.ss).count() < 2 {
            p.ss = None;
        }
    }
    Ok(out)
}
