//! Hard sets per exercise and muscle. The app's src/workout/score.ts.
use super::{
    Marks,
    effort::{self, Judged},
    kind::{self, Kind},
};
use crate::{
    exercise::{
        own::Known,
        plan::{WorkSet, Workout},
    },
    gym::NONE,
    shared::time::DAY,
};
use std::{
    collections::{BTreeMap, HashMap},
    rc::Rc,
};

/// How far back earlier workouts help to judge a set.
pub const MEMORY: i64 = 90 * DAY;
/// Nobody has so many exercises, or trains so much. Only somebody who wants to use up the memory of the machine gets there, and what
/// comes after does not count.
const MOST_KINDS: usize = 5_000;
pub const MOST_TIMES: usize = 50_000;
const SECONDS_PER_REP: f64 = 4.0;

/// Every exercise that came up, so that each id is read only once.
pub struct Kinds<'a> {
    known: &'a Known<'a>,
    seen: HashMap<String, Rc<Kind>>,
}
impl<'a> Kinds<'a> {
    pub fn new(known: &'a Known<'a>) -> Self {
        Kinds { known, seen: HashMap::new() }
    }
    /// Nothing for one that never counts, or when there are too many already.
    pub fn get(&mut self, ex: &str) -> Option<Rc<Kind>> {
        if !self.seen.contains_key(ex) {
            if self.seen.len() >= MOST_KINDS {
                return None;
            }
            self.seen.insert(ex.to_owned(), Rc::new(Kind::of(self.known, ex)));
        }
        self.seen.get(ex).filter(|k| !k.light).cloned()
    }
}

impl Kind {
    fn reps(&self, s: &WorkSet) -> f64 {
        if self.timed { s.n / SECONDS_PER_REP } else { s.n }
    }
    /// A band has no known weight, also when it helps, so only the reps count.
    fn moved(&self, s: &WorkSet, body: f64) -> f64 {
        let kg = s.kg.unwrap_or(0.0);
        if self.load == "band" || self.aided {
            1.0
        } else if self.load == "body" {
            (body + if self.helped { -kg } else { kg }).max(1.0)
        } else if kg == 0.0 {
            1.0
        } else {
            kg
        }
    }
    /// False when a weight was moved but nobody wrote it down.
    pub fn weighed(&self, s: &WorkSet) -> bool {
        s.kg.is_some() || self.load == "body" || self.load == "band"
    }
    /// Helped by some band, and nobody said which.
    pub fn any_band(&self, s: &WorkSet) -> bool {
        self.banded && s.band.is_none()
    }
    /// Says something about strength. More can be lowered than lifted, so a negative does not.
    fn tells(&self, s: &WorkSet) -> bool {
        self.weighed(s) && !s.down && !self.any_band(s)
    }
    pub fn band<'s>(&self, s: &'s WorkSet) -> &'s str {
        s.band.as_ref().filter(|_| self.banded).map_or("", |b| &b.id)
    }
    /// The best single rep that a set points to, body weight included where it is lifted.
    pub fn one_rep_max(&self, s: &WorkSet, rir: f64, body: f64) -> f64 {
        effort::one_rep_max(self.moved(s, body), self.reps(s) + rir, self.table())
    }
    fn table(&self) -> &'static [(f64, f64); 15] {
        if self.base == "leg-press" { effort::LEG_PRESS } else { effort::USUAL }
    }
    /// A machine is compared only within one gym, and a set with a band only with the same band.
    fn key(&self, gym: Option<&str>, band: &str) -> (String, String, String) {
        let gym = if self.per_gym() { gym.unwrap_or(NONE) } else { "" };
        (self.record.clone(), gym.to_owned(), band.to_owned())
    }
}

/// What one exercise of a workout did.
pub struct Work {
    pub ex: String,
    /// Hard sets, each counted once.
    pub hard: f64,
    /// Hard sets per muscle and part of a muscle, 0 for a part it leaves out. One set can count for several.
    pub muscles: BTreeMap<String, f64>,
}
/// Takes workouts from oldest to newest, so that earlier ones help to judge later ones.
#[derive(Default)]
pub struct Score {
    best: HashMap<(String, String, String), Vec<(i64, f64)>>,
    kept: usize,
}
impl Score {
    fn best(&self, key: &(String, String, String), at: i64) -> Option<f64> {
        let all = self.best.get(key)?.iter().rev().take_while(|(then, _)| at - then < MEMORY);
        all.filter(|(then, _)| *then < at).map(|(_, max)| *max).reduce(f64::max)
    }
    pub fn add(&mut self, kinds: &mut Kinds, marks: &Marks, w: &Workout) -> Vec<Work> {
        let body = marks.body(w);
        let gym = w.gym.as_deref();
        let mut out = vec![];
        for i in &w.items {
            let Some(kind) = kinds.get(&i.ex) else { continue };
            let sets: Vec<&WorkSet> = i.sets.iter().filter(|s| s.done).collect();
            let hard = self.hard(&kind, &sets, gym, w.start, body);
            let mut muscles = BTreeMap::new();
            for (m, v) in kind.trains() {
                let part = effort::role(v);
                if part > 0.0 || kind::is_half(m) {
                    muscles.insert(m.to_owned(), hard * part);
                }
            }
            out.push(Work { ex: i.ex.clone(), hard, muscles });
        }
        for i in &w.items {
            let Some(kind) = kinds.get(&i.ex) else { continue };
            let mut most: HashMap<_, f64> = HashMap::new();
            for s in i.sets.iter().filter(|s| s.done && kind.tells(s)) {
                if let Some(rir) = s.rir {
                    let m = most.entry(kind.key(gym, kind.band(s))).or_default();
                    *m = m.max(kind.one_rep_max(s, rir, body));
                }
            }
            for (key, max) in most {
                if self.kept >= MOST_TIMES {
                    break;
                }
                self.kept += 1;
                self.best.entry(key).or_default().push((w.start, max));
            }
        }
        out
    }
    fn hard(&self, kind: &Kind, sets: &[&WorkSet], gym: Option<&str>, at: i64, body: f64) -> f64 {
        let mut sum = 0.0;
        let mut alike: BTreeMap<&str, Vec<Judged>> = BTreeMap::new();
        for s in sets {
            if kind.tells(s) {
                let rir = s.rir.or(s.drop.then_some(0.0));
                alike.entry(kind.band(s)).or_default().push(Judged { weight: kind.moved(s, body), reps: kind.reps(s), rir });
            } else {
                // Without a weight, as from a watch, and negatives: not judged by the others
                sum += effort::set_score(kind.reps(s), s.rir.unwrap_or(if s.drop { 0.0 } else { effort::DEFAULT_RIR }));
            }
        }
        for (band, sets) in alike {
            let left = effort::fill_rir(&sets, self.best(&kind.key(gym, band), at), kind.table());
            sum += sets.iter().zip(left).map(|(s, rir)| effort::set_score(s.reps, rir)).sum::<f64>();
        }
        sum
    }
}
