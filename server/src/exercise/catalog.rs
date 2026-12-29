//! The exercise list, taken from the app by tools/catalog.mjs, and the rule for what a gym allows.
//! The same rule is in the app's gym/gym.ts and exercises/versions.ts; tests/catalog.rs compares the two.
use crate::shared::fail::Fail;
use serde::Deserialize;
use std::{
    borrow::Cow,
    collections::{BTreeMap, BTreeSet, HashMap},
    path::Path,
};

#[derive(Deserialize)]
pub struct Part {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub group: String,
    /// What makers print for it without plates in kg, lightest and heaviest.
    pub empty: Option<(f64, f64)>,
}
/// How a machine is loaded, which decides what is worth knowing about it.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Loaded {
    /// With plates: what does it weigh without them?
    Plates,
    /// A stack over a pulley: what of it reaches the hand?
    Stack,
}
#[derive(Deserialize)]
pub struct Region {
    pub id: String,
    pub name: String,
    pub muscles: Vec<String>,
}
/// The choices of one kind, for example grips. The first is the usual one; empty text means "nothing special".
#[derive(Clone, Deserialize)]
pub struct Choice {
    pub group: String,
    pub values: Vec<String>,
}
#[derive(Clone, Deserialize)]
pub struct Exercise {
    pub id: String,
    pub name: String,
    pub load: String,
    /// Every group must be met by one of its parts.
    pub needs: Vec<Vec<String>>,
    pub muscles: BTreeMap<String, f64>,
    #[serde(default)]
    pub timed: bool,
    #[serde(default)]
    pub sides: bool,
    /// The body goes up with the weight, so body weight counts as well.
    #[serde(default)]
    pub lifts: bool,
    /// Doing only the way down makes sense here.
    #[serde(default)]
    pub negatives: bool,
    /// Replaced by another one. Old workouts and templates keep it, but nobody is offered it any more.
    #[serde(default)]
    pub retired: bool,
    /// Less common: it stands after the others where both fit about as well.
    #[serde(default)]
    pub rare: bool,
    /// Moves the body but trains no muscle hard, like jumping jacks. It never counts on the body map.
    #[serde(default)]
    pub light: bool,
    /// Muscle values of versions that have their own, by choice, such as `grip:wide`.
    #[serde(default)]
    pub varied: BTreeMap<String, BTreeMap<String, f64>>,
    pub choices: Vec<Choice>,
}
#[derive(Deserialize)]
struct Data {
    v: u32,
    parts: Vec<Part>,
    regions: Vec<Region>,
    needs: HashMap<String, Vec<String>>,
    exercises: Vec<Exercise>,
}

pub struct Catalog {
    data: Data,
    by_id: HashMap<String, usize>,
    parts: HashMap<String, usize>,
    /// One for each exercise, in the same order. Made once: an AI asks for 30 names in one call.
    spelled: Vec<Spelled>,
}
struct Spelled {
    name: String,
    id: String,
    pairs: Vec<[char; 2]>,
}

/// An exercise in one of its versions, such as `pull-up~grip:wide`.
#[derive(Clone)]
pub struct Version<'a> {
    pub base: &'a Exercise,
    /** in the app's spelling, usual choices left out */
    pub id: String,
    pub name: String,
    picks: Vec<(&'a str, &'a str)>,
}

impl<'a> Version<'a> {
    /// Without any choice made.
    pub fn usual(base: &'a Exercise) -> Self {
        Version { base, id: base.id.clone(), name: base.name.clone(), picks: vec![] }
    }
}

/// What a gym has: only what was switched on.
pub struct Equipment<'a> {
    pub answers: &'a BTreeMap<String, String>,
}

/// Small letters and digits only: "pull ups", "Pull-up" and "pullup" are meant to be the same.
pub fn plain(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}
/// Each two letters beside each other, of the first 60.
fn pairs(s: &str) -> Vec<[char; 2]> {
    let s: Vec<char> = s.chars().flat_map(char::to_lowercase).filter(|c| c.is_alphanumeric()).take(60).collect();
    s.iter().zip(s.iter().skip(1)).map(|(a, b)| [*a, *b]).collect()
}
impl Catalog {
    pub fn load(file: Option<&Path>) -> Result<Self, String> {
        let text = match file {
            Some(f) => Cow::Owned(std::fs::read_to_string(f).map_err(|e| format!("{}: {e}", f.display()))?),
            None => Cow::Borrowed(include_str!("../../catalog.json")),
        };
        let data: Data = serde_json::from_str(&text).map_err(|e| format!("the exercise list does not parse: {e}"))?;
        if data.v != 1 {
            return Err(format!("the exercise list has version {}, this program reads version 1", data.v));
        }
        let by_id = data.exercises.iter().enumerate().map(|(n, e)| (e.id.clone(), n)).collect();
        let parts: HashMap<_, _> = data.parts.iter().enumerate().map(|(n, p)| (p.id.clone(), n)).collect();
        if let Some(id) = data
            .exercises
            .iter()
            .flat_map(|e| e.needs.iter().flatten())
            .chain(data.needs.values().flatten())
            .find(|p| !parts.contains_key(*p))
        {
            return Err(format!("the exercise list needs an unknown part: {id}"));
        }
        let spelled = data.exercises.iter().map(|e| Spelled { name: plain(&e.name), id: plain(&e.id), pairs: pairs(&e.name) }).collect();
        Ok(Catalog { data, by_id, parts, spelled })
    }
    pub fn offered(&self) -> impl Iterator<Item = &Exercise> {
        self.data.exercises.iter().filter(|e| !e.retired)
    }
    fn spelled(&self) -> impl Iterator<Item = (&Exercise, &Spelled)> {
        self.data.exercises.iter().zip(&self.spelled).filter(|(e, _)| !e.retired)
    }
    pub fn parts(&self) -> &[Part] {
        &self.data.parts
    }
    /// By the exercises where this part carries the load, as in the app's gym/gym.ts (plateMachines, pulleys).
    pub fn loaded(&self, part: &str) -> Option<Loaded> {
        let first = |e: &&Exercise| e.needs.first().and_then(|n| n.first()).is_some_and(|p| p == part);
        self.data.exercises.iter().filter(first).find_map(|e| match e.load.as_str() {
            "plates" => Some(Loaded::Plates),
            "stack" => Some(Loaded::Stack),
            _ => None,
        })
    }
    /// Exercises that this gym allows, without their versions.
    pub fn possible(&self, gym: &Equipment) -> impl Iterator<Item = &str> {
        self.offered().filter(|e| e.needs.iter().all(|n| n.iter().any(|p| self.has(p, gym)))).map(|e| e.id.as_str())
    }
    pub fn regions(&self) -> &[Region] {
        &self.data.regions
    }

    pub fn base(&self, id: &str) -> Option<&Exercise> {
        self.by_id.get(id).and_then(|n| self.data.exercises.get(*n))
    }
    pub fn knows(&self, id: &str) -> bool {
        id.split('~').next().is_some_and(|name| self.base(name).is_some())
    }
    pub fn part(&self, id: &str) -> Option<&Part> {
        self.parts.get(id).and_then(|n| self.data.parts.get(*n))
    }

    /// Reads an exercise id. Unknown exercises and choices that do not belong to it are refused, with the closest real ones.
    pub fn version(&self, id: &str) -> Result<Version<'_>, Fail> {
        let mut words = id.split('~');
        let name = words.next().unwrap_or_default();
        let base = self.base(name).ok_or_else(|| {
            Fail::invalid(format!(
                "There is no exercise \"{}\". Closest: {}",
                name.chars().take(60).collect::<String>(),
                self.closest(name, 3).join(", ")
            ))
        })?;
        let mut asked: Vec<(&str, &str)> = vec![];
        for word in words {
            let wrong = || {
                Fail::invalid(format!(
                    "{} has no version \"{}\". It has: {}",
                    base.id,
                    word.chars().take(60).collect::<String>(),
                    base.choices
                        .iter()
                        .flat_map(|c| c.values.iter().filter(|v| !v.is_empty()).map(move |v| format!("{}:{v}", c.group)))
                        .collect::<Vec<_>>()
                        .join(", ")
                ))
            };
            let (group, value) = word.split_once(':').ok_or_else(wrong)?;
            let choice = base.choices.iter().find(|c| c.group == group).ok_or_else(wrong)?;
            let value = choice.values.iter().find(|v| *v == value && !v.is_empty()).ok_or_else(wrong)?;
            if asked.iter().any(|(g, _)| *g == group) {
                return Err(wrong());
            }
            asked.push((&choice.group, value));
        }
        let picks: Vec<_> = base
            .choices
            .iter()
            .filter_map(|c| asked.iter().find(|(g, v)| *g == c.group && Some(*v) != c.values.first().map(String::as_str)))
            .copied()
            .collect();
        let id = picks.iter().fold(base.id.clone(), |id, (g, v)| format!("{id}~{g}:{v}"));
        let name = if picks.is_empty() {
            base.name.clone()
        } else {
            format!(
                "{}, {}",
                base.name,
                picks
                    .iter()
                    .map(|(g, v)| if *g == "grip" && !v.contains("grip") { format!("{v} grip") } else { (*v).to_owned() })
                    .collect::<Vec<_>>()
                    .join(", ")
            )
        };
        Ok(Version { base, id, name, picks })
    }
    /// The id of the one exercise with exactly this name, written "Bench press", "bench-press" or "bench press". Nothing when two share it.
    pub fn named(&self, name: &str) -> Option<&str> {
        let want = plain(name);
        let mut all = self.spelled().filter(|(_, s)| s.name == want || s.id == want);
        all.next().filter(|_| all.next().is_none()).map(|(e, _)| e.id.as_str())
    }
    /// Names that share the most pairs of letters with it.
    pub fn closest(&self, wrong: &str, most: usize) -> Vec<&str> {
        let want = pairs(wrong);
        let mut all: Vec<_> = self
            .spelled()
            .map(|(e, s)| {
                let same = want.iter().filter(|p| s.pairs.contains(p)).count();
                (2.0 * same as f64 / (want.len() + s.pairs.len()).max(1) as f64, &e.id)
            })
            .collect();
        all.sort_by(|a, b| b.0.total_cmp(&a.0));
        all.into_iter().take(most).map(|(_, id)| id.as_str()).collect()
    }
    pub fn has(&self, part: &str, gym: &Equipment) -> bool {
        gym.answers.get(part).is_some_and(|a| a == "here")
    }
    /// Names of the parts this gym lacks for an exercise. Empty means it can be done.
    pub fn missing(&self, v: &Version, gym: &Equipment) -> Vec<String> {
        let mut needs: Vec<&[String]> = v.base.needs.iter().map(Vec::as_slice).collect();
        // The machine that helps has its own bar and handles
        if v.picks.contains(&("help", "machine")) {
            needs.retain(|n| !n.iter().any(|p| p == "pull-up-bar" || p == "dip-stand"));
        }
        // The same movement without its step
        if v.picks.contains(&("body", "on the floor")) {
            needs.retain(|n| !n.iter().any(|p| p == "box"));
        }
        for (group, value) in &v.picks {
            if let Some(more) = self.data.needs.get(&format!("{group}:{value}"))
                && !needs.iter().any(|n| more.iter().any(|p| n.contains(p)))
            {
                needs.push(more);
            }
        }
        // Where own weight comes first, the other ways hold something
        let held = [String::from("dumbbells"), "kettlebells".into()];
        let free = |c: &&Choice| c.group == "load" && c.values.first().is_some_and(|v| v == "own weight");
        if v.base.choices.iter().find(free).is_some_and(|c| v.picks.iter().any(|(g, _)| *g == c.group)) {
            needs.push(&held);
        }
        // On the back, a pair of dumbbells becomes a barbell from a rack
        let bar = ["barbell".to_owned()];
        let rack = ["rack".to_owned()];
        if v.base.load == "pair" && v.picks.contains(&("load", "on the back")) {
            needs.retain(|n| !n.iter().any(|p| p == "dumbbells"));
            needs.splice(0..0, [bar.as_slice(), rack.as_slice()]);
        }
        needs.into_iter().filter(|n| !n.iter().any(|p| self.has(p, gym))).filter_map(|n| n.first().cloned()).collect()
    }
    /// Part names, for readers that do not have the app's list. An own exercise can name a part of a newer app.
    pub fn part_names(&self, ids: &[String]) -> Vec<String> {
        ids.iter().map(|id| self.part(id).map_or("equipment that this server does not know", |p| &p.name).to_owned()).collect()
    }
    /// Exercises for the same main muscle that this gym allows, most alike first.
    pub fn substitutes(&self, e: &Exercise, gym: &Equipment) -> Vec<&Exercise> {
        let Some((main, _)) = e.muscles.iter().max_by(|a, b| a.1.total_cmp(b.1)) else { return vec![] };
        let works = |least: f64| {
            let mut found: Vec<_> = self
                .offered()
                .filter(|o| {
                    o.id != e.id && o.muscles.get(main).is_some_and(|v| *v >= least) && self.missing(&Version::usual(o), gym).is_empty()
                })
                .collect();
            found.sort_by(|a, b| nearness(e, b).total_cmp(&nearness(e, a)));
            found
        };
        let main = works(0.7);
        if main.is_empty() { works(0.3) } else { main }
    }
    pub fn muscles(&self) -> BTreeSet<&str> {
        self.data.exercises.iter().flat_map(|e| e.muscles.keys()).map(String::as_str).collect()
    }
    pub fn is_muscle(&self, muscle: &str) -> bool {
        self.data.exercises.iter().any(|e| e.muscles.contains_key(muscle))
    }
    pub fn trains(&self, e: &Exercise, muscle: &str) -> bool {
        let strong = |m: &str| e.muscles.get(m).is_some_and(|v| *v >= 0.7);
        strong(muscle) || self.data.regions.iter().any(|r| r.id == muscle && r.muscles.iter().any(|m| strong(m)))
    }
}
/// So much more alike a less common exercise has to be to stand before a usual one. The same number as in the app, src/gym/gym.ts.
const RARE: f64 = 0.05;
fn nearness(a: &Exercise, b: &Exercise) -> f64 {
    likeness(a, b) - if b.rare { RARE } else { 0. }
}
/// How alike two exercises are by muscles, 0 to 1 (cosine).
fn likeness(a: &Exercise, b: &Exercise) -> f64 {
    let length = |e: &Exercise| e.muscles.values().map(|v| v * v).sum::<f64>().sqrt();
    a.muscles.iter().filter_map(|(m, v)| b.muscles.get(m).map(|w| v * w)).sum::<f64>() / (length(a) * length(b))
}
