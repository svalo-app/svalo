//! What finished workouts add up to: hard sets per muscle, and whether somebody got stronger. The app shows the same numbers, so
//! these are its rules, line by line: src/workout/effort.js, score.ts, weight.ts and src/history/strength.ts there.
//! tests/counts.rs compares the two with answers of the app's own code (tools/counts.mjs).
pub mod calendar;
pub mod effort;
pub mod kind;
pub mod score;
pub mod strength;

use crate::{
    exercise::plan::Workout,
    shared::fail::Fail,
    sync::store::{self, Kind},
};
use rusqlite::Transaction;
use serde::Deserialize;
use serde_json::Value;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Order {
    NewestFirst,
    OldestFirst,
}
/// Finished workouts that began at `since` or later, as they were saved: with body weight and with what hurt. Only for adding up, and for
/// [`crate::coach::history`], which takes both out for whoever may not see them. Made-up ones never count.
/// One at a time, because all of them as objects take many times the memory. `f` says if it wants another one.
pub fn finished(t: &Transaction, person: &str, since: i64, order: Order, mut f: impl FnMut(Workout) -> bool) -> Result<(), Fail> {
    #[derive(Deserialize)]
    struct Start {
        start: i64,
        #[serde(default)]
        sample: bool,
    }
    let mut all: Vec<(i64, String)> = vec![];
    store::each(t, person, Kind::Workout, |r| {
        if let Some(w) = r.read_as::<Start>().filter(|w| !w.sample && w.start >= since) {
            all.push((w.start, r.id));
        }
    })?;
    match order {
        Order::NewestFirst => all.sort_by_key(|(start, _)| std::cmp::Reverse(*start)),
        Order::OldestFirst => all.sort_by_key(|(start, _)| *start),
    }
    for (_, id) in all {
        if let Some(w) = store::get(t, person, Kind::Workout, &id)?.and_then(|r| r.read_as::<Workout>())
            && !f(w)
        {
            break;
        }
    }
    Ok(())
}

/// The app saves this until the person types their own.
const GUESS: f64 = 80.0;
/// What the settings say about body weight and easier weeks.
#[derive(Clone, Debug)]
pub struct Marks {
    kg: f64,
    /// For workouts without a weight of their own.
    rest: f64,
    /// Exactly the guess, in a workout from before this moment, was not typed.
    guessed: i64,
    /// The person typed one. Otherwise nothing is said about the strength of a lifted body.
    pub known: bool,
    easier: Vec<(f64, f64)>,
    hidden: bool,
}
impl Marks {
    pub fn of(settings: &Value) -> Self {
        let number = |key: &str| settings.get(key).and_then(Value::as_f64);
        let kg = number("bodyKg").unwrap_or(GUESS);
        let span = |v: &Value| v.get("from")?.as_f64().zip(v.get("until")?.as_f64());
        Marks {
            kg,
            rest: number("restKg").unwrap_or(0.0),
            guessed: number("guessedKg").unwrap_or(0.0) as i64,
            known: number("bodyAt").unwrap_or(0.0) > 0.0 || kg != GUESS,
            easier: settings.get("lightWeeks").and_then(Value::as_array).into_iter().flatten().filter_map(span).collect(),
            hidden: false,
        }
    }
    /// For a reader who may not see body weight: the same guess for everybody, or it could be worked out of the hard sets of many weeks.
    /// They differ a little from the app then, where somebody lifts themselves with a weight on a belt.
    pub fn hidden(self) -> Self {
        Marks { hidden: true, ..self }
    }
    /// What the person weighed in this workout, as far as anybody knows.
    pub fn body(&self, w: &Workout) -> f64 {
        match w.body_kg {
            _ if self.hidden => GUESS,
            Some(kg) if kg != GUESS || w.start >= self.guessed => kg,
            _ if self.rest != 0.0 => self.rest,
            _ => self.kg,
        }
    }
    /// Lighter on purpose, so it says nothing about what somebody can lift.
    pub fn easier(&self, at: i64) -> bool {
        let at = at as f64;
        self.easier.iter().any(|(from, until)| at >= *from && at < *until)
    }
}
