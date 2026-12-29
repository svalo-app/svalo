//! What an AI may ask about training as a whole: work per muscle, and strength. The numbers are the ones that the app shows the person.
use super::tools::{asked_muscles, set, shared_history, zone};
use crate::{
    App,
    exercise::own::Known,
    shared::{
        auth::Ai,
        fail::Fail,
        time::{DAY, now},
    },
    sync::store::{self, Kind},
    training::{
        self, Marks, Order,
        calendar::{Blocks, WEEK, Zone},
        effort,
        kind::{self, HALVES},
        score::{Kinds, MEMORY, Score},
        strength::{Change, Lift, Says, Strength, Top, Unit, YEAR},
    },
};
use rusqlite::Transaction;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, BTreeSet, HashMap};

const MOST_WEEKS: i64 = 52;
/// Exercises named beside a muscle.
const NAMED: usize = 6;
/// Less than this shows as 0.
const HARDLY: f64 = 0.05;

fn round(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}
/// Without the person's yes the same body weight for everybody. Leaving its numbers out is not enough: the same sets judged stronger
/// or weaker would tell that somebody gained or lost weight.
fn marks(t: &Transaction, ai: &Ai) -> Result<Marks, Fail> {
    let settings = store::get(t, &ai.user, Kind::Settings, "me")?.and_then(|r| r.read_as::<Value>()).unwrap_or_default();
    let marks = Marks::of(&settings);
    Ok(if ai.share.weight { marks } else { marks.hidden() })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Range {
    weeks: Option<i64>,
    month: Option<String>,
    muscle: Option<String>,
    time_zone: Option<String>,
}
#[derive(Default)]
struct Week {
    from: i64,
    to: i64,
    workouts: usize,
    hard: f64,
    muscles: BTreeMap<String, f64>,
}
/// The time that was asked for, in weeks. A month has those from Monday to Sunday in which the person trained.
enum Span<'a> {
    Weeks(Blocks),
    Month { zone: &'a Zone, from: i64, to: i64 },
}
impl<'a> Span<'a> {
    fn of(r: &Range, zone: &'a Zone) -> Result<Self, Fail> {
        match (&r.month, r.weeks) {
            (Some(_), Some(_)) => Err(Fail::invalid("Ask for weeks or for a month, not for both")),
            (Some(m), None) => {
                let from = zone.first_moment(&format!("{m}-01")).ok_or_else(|| Fail::invalid("A month is written like 2026-12"))?;
                Ok(Span::Month { zone, from, to: zone.month(from, 1) })
            }
            (None, weeks) => Ok(Span::Weeks(Blocks::last(zone, weeks.unwrap_or(4).clamp(1, MOST_WEEKS) as usize))),
        }
    }
    fn ends(&self) -> (i64, i64) {
        match self {
            Span::Weeks(b) => (b.start(), b.end),
            Span::Month { from, to, .. } => (*from, *to),
        }
    }
    /// All weeks of it that are there without any training, by what they are found with.
    fn empty(&self) -> BTreeMap<i64, Week> {
        let Span::Weeks(b) = self else { return BTreeMap::new() };
        (0..b.weeks as i64)
            .map(|k| {
                let to = b.end - k * WEEK;
                (-k, Week { from: to - WEEK, to, ..Week::default() })
            })
            .collect()
    }
    fn week(&self, at: i64) -> Option<(i64, i64, i64)> {
        match self {
            Span::Weeks(b) => b.of(at).map(|k| (-(k as i64), 0, 0)),
            Span::Month { zone, from, to } => (*from..*to).contains(&at).then(|| {
                let monday = zone.monday(at);
                (monday, monday.max(*from), zone.monday(monday + WEEK + DAY).min(*to))
            }),
        }
    }
}

pub fn muscle_work(app: &App, t: &Transaction, ai: &Ai, r: &Range) -> Result<Value, Fail> {
    shared_history(ai)?;
    let wanted: Option<BTreeSet<&str>> = asked_muscles(app, r.muscle.as_deref())?;
    let zone = zone(t, &ai.user, r.time_zone.as_deref())?;
    let span = Span::of(r, &zone)?;
    let (from, to) = span.ends();
    let known = Known::of(&app.catalog, t, &ai.user)?;
    let marks = marks(t, ai)?;
    let (mut kinds, mut score) = (Kinds::new(&known), Score::default());
    let mut lifted = false;
    let mut weeks = span.empty();
    let mut by: HashMap<String, HashMap<String, f64>> = HashMap::new();
    training::finished(t, &ai.user, from.saturating_sub(MEMORY), Order::OldestFirst, |w| {
        let work = score.add(&mut kinds, &marks, &w);
        let Some((key, from, to)) = span.week(w.start) else { return true };
        let week = weeks.entry(key).or_insert_with(|| Week { from, to, ..Week::default() });
        week.workouts += 1;
        lifted |= w
            .items
            .iter()
            .any(|i| kinds.get(&i.ex).is_some_and(|k| k.load == "body") && i.sets.iter().any(|s| s.kg.is_some_and(|kg| kg != 0.0)));
        for x in work {
            week.hard += x.hard;
            for (m, v) in x.muscles {
                *week.muscles.entry(m.clone()).or_default() += v;
                if v >= HARDLY {
                    *by.entry(m).or_default().entry(x.ex.clone()).or_default() += v;
                }
            }
        }
        true
    })?;

    let shown = |m: &str| {
        let whole = HALVES.iter().find(|(half, _)| *half == m).map_or(m, |(_, of)| of);
        wanted.as_ref().is_none_or(|w| w.contains(whole))
    };
    let groups: HashMap<&str, &str> =
        app.catalog.regions().iter().flat_map(|r| r.muscles.iter().map(|m| (m.as_str(), r.id.as_str()))).collect();
    let mut names: BTreeSet<&str> = app.catalog.muscles();
    names.extend(weeks.values().flat_map(|w| w.muscles.keys()).map(String::as_str).filter(|m| kind::is_half(m)));
    let mut muscles = vec![];
    let mut none = vec![];
    for m in names.into_iter().filter(|m| shown(m)) {
        let each: Vec<f64> = weeks.values().map(|w| w.muscles.get(m).copied().unwrap_or(0.0)).collect();
        let sum: f64 = each.iter().sum();
        if sum < HARDLY && !kind::is_half(m) {
            none.push(m);
            continue;
        }
        let mut v =
            json!({ "muscle": m, "hard_sets": round(sum), "colour_percent": (effort::period_colour(each.into_iter()) * 100.0).round() });
        if let Some(o) = v.as_object_mut() {
            if matches!(span, Span::Weeks(_)) {
                o.insert("hard_sets_per_week".into(), json!(round(sum / weeks.len().max(1) as f64)));
            }
            if let Some((_, whole)) = HALVES.iter().find(|(half, _)| *half == m) {
                o.insert("part_of".into(), json!(whole));
            } else if let Some(g) = groups.get(m) {
                o.insert("group".into(), json!(g));
            }
            let mut from: Vec<(&String, &f64)> = by.get(m).into_iter().flatten().collect();
            from.sort_by(|a, b| b.1.total_cmp(a.1).then_with(|| a.0.cmp(b.0)));
            o.insert(
                "trained_by".into(),
                from.iter().take(NAMED).map(|(ex, v)| named(&known, ex, "hard_sets", json!(round(**v)))).collect(),
            );
        }
        muscles.push((sum, v));
    }
    muscles.sort_by(|a, b| b.0.total_cmp(&a.0));
    let week = |w: &Week| {
        let sets: Map<String, Value> =
            w.muscles.iter().filter(|(m, v)| shown(m) && **v >= HARDLY).map(|(m, v)| (m.clone(), json!(round(*v)))).collect();
        json!({ "from": zone.day(w.from), "to": zone.day(w.to - 1), "workouts": w.workouts, "all_hard_sets": round(w.hard), "hard_sets": sets })
    };
    let mut out = json!({
        "time_zone": zone.name(), "from": zone.day(from), "to": zone.day(to - 1),
        "workouts": weeks.values().map(|w| w.workouts).sum::<usize>(),
        "all_hard_sets": round(weeks.values().map(|w| w.hard).sum()),
        "muscles": muscles.into_iter().map(|(_, v)| v).collect::<Vec<_>>(), "not_trained": none,
        "weeks": weeks.values().rev().map(week).collect::<Vec<_>>(),
    });
    if let (true, Some(o)) = (lifted && !ai.share.weight, out.as_object_mut()) {
        o.insert("body_weight_not_shared".into(), json!(true));
    }
    Ok(out)
}
fn named(known: &Known, ex: &str, key: &str, value: Value) -> Value {
    let mut o = Map::from_iter([("exercise".to_owned(), json!(ex)), (key.to_owned(), value)]);
    known.explain(ex, &mut o);
    Value::Object(o)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Which {
    exercise: Option<String>,
    muscle: Option<String>,
    time_zone: Option<String>,
}
/// So many exercises in one answer, the most frequent first.
const MOST_LIFTS: usize = 100;

pub fn progress(app: &App, t: &Transaction, ai: &Ai, q: &Which) -> Result<Value, Fail> {
    shared_history(ai)?;
    let wanted = asked_muscles(app, q.muscle.as_deref())?;
    let zone = zone(t, &ai.user, q.time_zone.as_deref())?;
    let known = Known::of(&app.catalog, t, &ai.user)?;
    let only = q.exercise.as_deref().map(|e| known.version(e.split('~').next().unwrap_or(e)).map(|v| v.base.id.clone())).transpose()?;
    let marks = marks(t, ai)?;
    let at = now();
    let (mut kinds, mut strength) = (Kinds::new(&known), Strength::default());
    training::finished(t, &ai.user, at - YEAR + 1, Order::OldestFirst, |w| {
        if w.start > at {
            return false;
        }
        strength.add(&mut kinds, &marks, &w);
        true
    })?;
    let fits = |k: &kind::Kind| {
        only.as_ref().is_none_or(|o| *o == k.base)
            && wanted.as_ref().is_none_or(|w| k.muscles.iter().any(|(m, v)| w.contains(m.as_str()) && effort::role(*v) > 0.0))
    };
    let view = View { known: &known, zone: &zone, weight: ai.share.weight, points: only.is_some() };
    let mut page = store::Page::new(MOST_LIFTS);
    for l in strength.lifts(at, fits) {
        if !page.add(view.lift(&l)) {
            break;
        }
    }
    let (list, more) = page.end();
    let mut out = json!({ "time_zone": zone.name(), "exercises": list, "more": more });
    if only.is_none()
        && let (Some(all), Some(o)) = (strength.together(&zone, at, fits), out.as_object_mut())
    {
        let hidden = all.with_body && !ai.share.weight;
        let mut v = json!({ "exercises": all.exercises, "since": zone.day(all.from), "change": change(&all.long, hidden) });
        if let (Some(m), Some(v)) = (&all.month, v.as_object_mut()) {
            v.insert("this_month_against_the_last".into(), change(m, hidden));
        }
        o.insert("all_together".into(), v);
    }
    Ok(out)
}
fn verdict(s: Says) -> &'static str {
    match s {
        Says::Up => "stronger",
        Says::Same => "no_clear_change",
        Says::Down => "weaker",
        Says::Few => "too_few_times",
        Says::Once => "only_once",
    }
}
fn change(c: &Change, hidden: bool) -> Value {
    if hidden {
        json!({ "says": verdict(c.says), "body_weight_not_shared": true })
    } else {
        json!({ "says": verdict(c.says), "percent": round(c.percent), "give_or_take": round(c.give) })
    }
}
struct View<'a> {
    known: &'a Known<'a>,
    zone: &'a Zone,
    /// The person lets this AI see their body weight.
    weight: bool,
    points: bool,
}
impl View<'_> {
    fn lift(&self, l: &Lift) -> Value {
        let help = crate::exercise::plan::help(&l.ex) == crate::exercise::plan::Help::Machine;
        // The body is lifted, so its weight could be worked out of these numbers
        let hidden = l.body && !self.weight;
        let mut o = Map::new();
        let mut put = |k: &str, v: Value| {
            o.insert(k.into(), v);
        };
        put("exercise", json!(l.ex));
        put("says", json!(verdict(l.says)));
        put("times", json!(l.points.len()));
        if !l.gym.is_empty() {
            put("gym", json!(l.gym));
        }
        if let Some(b) = l.late.set.band.as_ref().filter(|_| !l.band.is_empty()) {
            put("band", json!(b.name));
        }
        if l.held != 0.0 {
            put(if help { "help_kg" } else { "held_kg" }, json!(l.held));
        }
        put(
            "compared_by",
            json!(match l.unit {
                Unit::Kg => "best_single_kg",
                Unit::Reps => "reps",
                Unit::Seconds => "seconds",
            }),
        );
        if l.body {
            put(if hidden { "body_weight_not_shared" } else { "includes_body_weight" }, json!(true));
        }
        if let Some(p) = l.percent.filter(|_| !hidden) {
            put("change_percent", json!(round(p)));
        }
        let top = |q: &Top| {
            let mut v = json!({ "date": self.zone.day(q.at), "set": set(&l.ex, &q.set) });
            if let Some(o) = v.as_object_mut().filter(|_| l.unit == Unit::Kg && !hidden) {
                o.insert("best_single_kg".into(), json!(round(q.v)));
            }
            v
        };
        put("early", top(&l.early));
        if l.points.len() > 1 {
            put("late", top(&l.late));
        }
        if self.points && !hidden {
            put("points", l.points.iter().map(|(at, v)| json!({ "date": self.zone.day(*at), "value": round(*v) })).collect());
        }
        self.known.explain(&l.ex, &mut o);
        Value::Object(o)
    }
}
