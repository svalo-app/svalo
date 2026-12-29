//! What can be said about strength: one exercise against itself, and all together. The app's src/history/strength.ts.
use super::{
    Marks,
    calendar::Zone,
    kind::Kind,
    score::{Kinds, MOST_TIMES},
};
use crate::{
    exercise::plan::{WorkSet, Workout},
    gym::NONE,
    shared::time::DAY,
};
use std::{
    collections::{BTreeMap, HashMap},
    rc::Rc,
};

const QUARTER: i64 = 91 * DAY;
pub const YEAR: i64 = 365 * DAY;
/// With fewer times in three months it looks back up to a year.
const USUAL: usize = 8;
/// Fewer times than this allow no verdict on one exercise.
const NEEDED: usize = 6;
/// Workouts needed in each of two months before they are compared.
const MONTH_NEEDS: usize = 3;
/// Simulated people whose strength stood still were called stronger too often without it.
const SAFETY: f64 = 1.25;
/// Student's t, one-sided 95%, for 1, 2, 3 ... degrees of freedom. The last one is used for all above.
const T95: [f64; 30] = [
    6.31, 2.92, 2.35, 2.13, 2.02, 1.94, 1.89, 1.86, 1.83, 1.81, 1.8, 1.78, 1.77, 1.76, 1.75, 1.75, 1.74, 1.73, 1.73, 1.72, 1.72, 1.72,
    1.71, 1.71, 1.71, 1.71, 1.7, 1.7, 1.7, 1.7,
];
fn t95(free: usize) -> f64 {
    T95.get(free.saturating_sub(1)).copied().unwrap_or(1.7)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Says {
    Up,
    /// No clear change, not that nothing happened.
    Same,
    Down,
    /// 2 to 5 times.
    Few,
    Once,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Unit {
    /// The best single rep that the sets point to.
    Kg,
    Reps,
    Seconds,
}
#[derive(Clone)]
pub struct Top {
    pub at: i64,
    pub v: f64,
    pub set: WorkSet,
}
pub struct Lift {
    pub ex: String,
    pub band: String,
    /// Machines are compared only within one gym.
    pub gym: String,
    /// Held with this weight: seconds are compared only between equal ones.
    pub held: f64,
    pub unit: Unit,
    /// The body is lifted, and its weight is in every number here.
    pub body: bool,
    pub says: Says,
    /// Change along the line from the first to the last point.
    pub percent: Option<f64>,
    /// The best sets early and late, or the first and the latest one where there are few.
    pub early: Top,
    pub late: Top,
    /// The best of each workout, oldest first.
    pub points: Vec<(i64, f64)>,
}
pub struct Change {
    pub percent: f64,
    /// Half of the range, one-sided 95%, in percentage points.
    pub give: f64,
    pub says: Says,
}
pub struct Together {
    /// Done at least twice, the only ones that count.
    pub exercises: usize,
    pub from: i64,
    pub long: Change,
    /// This month against the one before. Nothing when one of them has too few workouts.
    pub month: Option<Change>,
    /// Body weight is part of some of it.
    pub with_body: bool,
}

struct Time {
    at: i64,
    /// The best set by its reps in reserve, if any was rated.
    rated: Option<Top>,
    /// The best set as if nothing had been left in any.
    plain: Top,
}
struct Series {
    kind: Rc<Kind>,
    ex: String,
    band: String,
    gym: String,
    held: f64,
    unit: Unit,
    times: Vec<Time>,
}
fn better(a: Option<Top>, b: Top) -> Top {
    match a {
        Some(a) if a.v >= b.v => a,
        _ => b,
    }
}
impl Series {
    /// Reps in reserve count only when every time has them. Starting to rate sets halfway would look like getting stronger.
    fn tops(times: &[&Time]) -> Vec<Top> {
        let rated: Option<Vec<Top>> = times.iter().map(|q| q.rated.clone()).collect();
        rated.unwrap_or_else(|| times.iter().map(|q| q.plain.clone()).collect())
    }
    fn between(&self, from: i64, to: i64) -> Vec<Top> {
        Self::tops(&self.times.iter().filter(|q| q.at >= from && q.at < to).collect::<Vec<_>>())
    }
    fn body(&self) -> bool {
        self.unit == Unit::Kg && self.kind.load == "body"
    }
}
/// Every exercise of the last year as a row of times that can be compared with each other. Takes workouts from oldest to newest.
#[derive(Default)]
pub struct Strength {
    rows: Vec<Series>,
    by_key: HashMap<String, usize>,
    /// When the person trained, easier weeks too.
    days: Vec<i64>,
    kept: usize,
}
impl Strength {
    pub fn add(&mut self, kinds: &mut Kinds, marks: &Marks, w: &Workout) {
        self.days.push(w.start);
        // Lighter on purpose would look like getting weaker
        if marks.easier(w.start) {
            return;
        }
        for i in &w.items {
            let Some(kind) = kinds.get(&i.ex) else { continue };
            for s in &i.sets {
                self.set(&kind, marks, w, &i.ex, s);
            }
        }
    }
    fn set(&mut self, kind: &Rc<Kind>, marks: &Marks, w: &Workout, ex: &str, s: &WorkSet) {
        let unit = if kind.timed {
            Unit::Seconds
        } else if kind.load == "band" || kind.aided || kind.load == "body" && !(kind.lifts && marks.known) {
            Unit::Reps
        } else {
            Unit::Kg
        };
        if self.kept >= MOST_TIMES || !s.done || s.down || s.drop || kind.any_band(s) || unit == Unit::Kg && !kind.weighed(s) {
            return;
        }
        let v = |rir: f64| if unit == Unit::Kg { kind.one_rep_max(s, rir, marks.body(w)) } else { s.n };
        let top = |v: f64| Top { at: w.start, v, set: s.clone() };
        let plain = top(v(0.0));
        if !plain.v.is_finite() || plain.v <= 0.0 {
            return;
        }
        let band = kind.band(s);
        let gym = if kind.per_gym() { w.gym.as_deref().unwrap_or(NONE) } else { "" };
        let held = if unit == Unit::Seconds && kind.load != "band" { s.kg.unwrap_or(0.0) } else { 0.0 };
        let key = [&kind.record, gym, band, &held.to_string()].join("|");
        let at = *self.by_key.entry(key).or_insert(self.rows.len());
        if at == self.rows.len() {
            self.rows.push(Series { kind: kind.clone(), ex: String::new(), band: band.into(), gym: gym.into(), held, unit, times: vec![] });
        }
        let Some(row) = self.rows.get_mut(at) else { return };
        ex.clone_into(&mut row.ex);
        if row.times.last().is_none_or(|q| q.at != w.start) {
            self.kept += 1;
            row.times.push(Time { at: w.start, rated: None, plain: plain.clone() });
        }
        let Some(time) = row.times.last_mut() else { return };
        time.plain = better(Some(time.plain.clone()), plain);
        // Where only reps or seconds count, the most in one set counts, rated or not
        if let Some(rir) = s.rir.filter(|_| unit == Unit::Kg) {
            time.rated = Some(better(time.rated.take(), top(v(rir))));
        }
    }

    /// Every exercise of the last three months, or of its last 8 times within a year, the most frequent first.
    pub fn lifts(&self, now: i64, wanted: impl Fn(&Kind) -> bool) -> Vec<Lift> {
        let mut out: Vec<Lift> = self
            .rows
            .iter()
            .filter(|s| wanted(&s.kind))
            .filter_map(|s| {
                let recent: Vec<&Time> = s.times.iter().filter(|q| q.at > now - QUARTER).collect();
                let times = if recent.len() >= USUAL { recent } else { s.times.iter().rev().take(USUAL).rev().collect() };
                let p = Series::tops(&times);
                let line = (p.len() >= NEEDED).then(|| line(&p));
                let third = if line.is_some() { (p.len() / 3).max(1) } else { 1 };
                let top = |a: &[Top]| a.iter().cloned().fold(None, |m, q| Some(better(m, q)));
                Some(Lift {
                    ex: s.ex.clone(),
                    band: s.band.clone(),
                    gym: s.gym.clone(),
                    held: s.held,
                    unit: s.unit,
                    body: s.body(),
                    says: line.as_ref().map_or(if p.len() == 1 { Says::Once } else { Says::Few }, |l| l.0),
                    percent: line.map(|l| l.1),
                    early: top(p.get(..third)?)?,
                    late: top(p.get(p.len() - third..)?)?,
                    points: p.iter().map(|q| (q.at, q.v)).collect(),
                })
            })
            .collect();
        out.sort_by_key(|l| std::cmp::Reverse((l.points.len(), l.late.at)));
        out
    }
    /// All lifted weights read together, or only the exercises that are wanted.
    pub fn together(&self, zone: &Zone, now: i64, wanted: impl Fn(&Kind) -> bool) -> Option<Together> {
        let year = self.days.iter().filter(|at| **at > now - QUARTER).count() < USUAL;
        let from = if year { self.days.iter().copied().fold(now, i64::min) } else { now - QUARTER };
        let rows: Vec<&Series> = self.rows.iter().filter(|s| s.unit == Unit::Kg && wanted(&s.kind)).collect();
        let points = |from: i64, to: i64, x: &dyn Fn(i64) -> f64| -> Vec<Row> {
            let one = |(key, s): (usize, &&Series)| {
                let row = move |q: Top| Row { key, at: q.at, x: x(q.at), y: 100.0 * q.v.ln() };
                s.between(from, to).into_iter().map(row).collect::<Vec<_>>()
            };
            rows.iter().enumerate().flat_map(one).collect()
        };
        let all = points(from, now + 1, &|at| (at - from) as f64 / DAY as f64);
        let long = common(&all)?;

        let [before, start, end] = [-1, 0, 1].map(|k| zone.month(now, k));
        let two = points(before, end, &|at| if at >= start { 1.0 } else { 0.0 });
        let sides = two.iter().fold(HashMap::<usize, [bool; 2]>::new(), |mut a, q| {
            let [old, new] = a.entry(q.key).or_default();
            *(if q.x == 0.0 { old } else { new }) = true;
            a
        });
        let both: Vec<Row> = two.into_iter().filter(|q| sides.get(&q.key) == Some(&[true, true])).collect();
        let workouts = |x: f64| both.iter().filter(|q| q.x == x).map(|q| q.at).collect::<std::collections::HashSet<_>>().len();
        let month = (workouts(0.0) >= MONTH_NEEDS && workouts(1.0) >= MONTH_NEEDS).then(|| common(&both)).flatten();

        let times = all.iter().fold(HashMap::<usize, usize>::new(), |mut a, q| {
            *a.entry(q.key).or_default() += 1;
            a
        });
        let twice: Vec<&Series> = times.iter().filter(|(_, n)| **n > 1).filter_map(|(k, _)| rows.get(*k).copied()).collect();
        Some(Together {
            exercises: twice.len(),
            from,
            long: long.over((now - from) as f64 / DAY as f64),
            month: month.map(|m| m.over(1.0)),
            with_body: twice.iter().any(|s| s.body()),
        })
    }
}
/// A straight line through the points, and whether it clearly rises or falls.
fn line(p: &[Top]) -> (Says, f64) {
    let x = |q: &Top| q.at as f64 / DAY as f64;
    let n = p.len() as f64;
    let mx = p.iter().map(x).sum::<f64>() / n;
    let my = p.iter().map(|q| q.v).sum::<f64>() / n;
    let xx = p.iter().map(|q| (x(q) - mx).powi(2)).sum::<f64>();
    let slope = p.iter().map(|q| (x(q) - mx) * (q.v - my)).sum::<f64>() / xx;
    let off = p.iter().map(|q| (q.v - my - slope * (x(q) - mx)).powi(2)).sum::<f64>();
    let free = p.len().saturating_sub(2);
    let sure = t95(free) * (off / free as f64 / xx).sqrt();
    let (first, last) = (p.first().map_or(0.0, x), p.last().map_or(0.0, x));
    let says = if slope > sure {
        Says::Up
    } else if slope < -sure {
        Says::Down
    } else {
        Says::Same
    };
    (says, 100.0 * slope * (last - first) / (my + slope * (first - mx)))
}

/// `x`: how far along, `y`: 100 times the natural logarithm of the best single, so that every exercise counts in percent.
struct Row {
    key: usize,
    at: i64,
    x: f64,
    y: f64,
}
struct Slope {
    slope: f64,
    give: f64,
}
impl Slope {
    fn over(&self, times: f64) -> Change {
        let says = if self.slope > self.give {
            Says::Up
        } else if self.slope < -self.give {
            Says::Down
        } else {
            Says::Same
        };
        Change { percent: 100.0 * ((self.slope * times / 100.0).exp() - 1.0), give: self.give * times, says }
    }
}
/// One slope for all exercises, each measured from its own average. A bad day pulls all its lifts down, so days are counted, not lifts.
fn common(rows: &[Row]) -> Option<Slope> {
    let mut own: BTreeMap<usize, (f64, f64, f64)> = BTreeMap::new();
    for q in rows {
        let (n, x, y) = own.entry(q.key).or_default();
        (*n, *x, *y) = (*n + 1.0, *x + q.x, *y + q.y);
    }
    let from_mean = |q: &Row| {
        let (n, x, y) = own.get(&q.key).filter(|(n, ..)| *n >= 2.0)?;
        Some((q.at, q.x - x / n, q.y - y / n))
    };
    let used: Vec<(i64, f64, f64)> = rows.iter().filter_map(from_mean).collect();
    let xx = used.iter().map(|(_, x, _)| x * x).sum::<f64>();
    if xx == 0.0 {
        return None;
    }
    let slope = used.iter().map(|(_, x, y)| x * y).sum::<f64>() / xx;
    let mut days: BTreeMap<i64, f64> = BTreeMap::new();
    for (at, x, y) in used {
        *days.entry(at).or_default() += x * (y - slope * x);
    }
    let n = days.len();
    if n < 5 {
        return None;
    }
    let spread = days.values().map(|v| v * v).sum::<f64>();
    Some(Slope { slope, give: SAFETY * t95(n - 2) * (spread * n as f64 / (n - 2) as f64).sqrt() / xx })
}
