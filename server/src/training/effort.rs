//! How much of one full hard set a logged set was worth. The same as src/effort.js of the 3D body, which the app uses too.
const FREE_RIR: f64 = 2.0;
const LOSS_PER_RIR: f64 = 0.06;
const FULL_REPS: f64 = 7.0;
const LIGHT_FULL: f64 = 60.0;
const LIGHT_LOW: f64 = 90.0;
const LIGHT_LOW_VALUE: f64 = 0.2;
const LIGHT_ZERO: f64 = 120.0;
/// The button "4 or more" is stored as this.
const EASY_TAP: f64 = 5.0;
/// Used when nothing at all is known.
pub const DEFAULT_RIR: f64 = 2.0;
/// Hard sets in 7 days that give the full colour on the body map.
pub const WEEK_FULL: f64 = 15.0;

/// Share of the best single rep, and the reps possible with it.
type Table = [(f64, f64); 15];
pub const USUAL: &Table = &[
    (1.0, 1.0),
    (0.95, 3.3),
    (0.9, 4.9),
    (0.85, 7.2),
    (0.8, 9.8),
    (0.75, 12.4),
    (0.7, 14.8),
    (0.65, 17.1),
    (0.6, 19.5),
    (0.5, 26.0),
    (0.4, 35.8),
    (0.3, 50.5),
    (0.2, 72.8),
    (0.1, 105.0),
    (0.05, 126.0),
];
pub const LEG_PRESS: &Table = &[
    (1.0, 1.0),
    (0.95, 7.0),
    (0.9, 8.7),
    (0.85, 10.7),
    (0.8, 13.1),
    (0.75, 15.8),
    (0.7, 19.0),
    (0.65, 22.6),
    (0.6, 26.7),
    (0.5, 36.9),
    (0.4, 49.9),
    (0.3, 66.5),
    (0.2, 87.6),
    (0.1, 115.0),
    (0.05, 132.0),
];

fn closeness(rir: f64) -> f64 {
    (1.0 - LOSS_PER_RIR * (rir - FREE_RIR).max(0.0)).clamp(0.0, 1.0).powi(2)
}
fn lightness(most: f64) -> f64 {
    if most <= LIGHT_FULL {
        1.0
    } else if most <= LIGHT_LOW {
        1.0 - (1.0 - LIGHT_LOW_VALUE) * (most - LIGHT_FULL) / (LIGHT_LOW - LIGHT_FULL)
    } else {
        (LIGHT_LOW_VALUE * (LIGHT_ZERO - most) / (LIGHT_ZERO - LIGHT_LOW)).clamp(0.0, 1.0)
    }
}
/// Score of one set, 0 to 1. `rir`: reps in reserve.
pub fn set_score(reps: f64, rir: f64) -> f64 {
    if reps <= 0.0 {
        return 0.0;
    }
    let rir = rir.max(0.0);
    closeness(rir) * (reps / FULL_REPS).clamp(0.0, 1.0) * lightness(reps + rir)
}
/// Share of the set that a muscle gets, from the exercise's 0 to 1 value.
pub fn role(value: f64) -> f64 {
    if value >= 0.7 {
        1.0
    } else if value >= 0.3 {
        0.5
    } else {
        0.0
    }
}
fn between(x: f64, (x0, y0): (f64, f64), (x1, y1): (f64, f64)) -> f64 {
    y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
}
fn share_for(reps: f64, table: &Table) -> f64 {
    let swap = |(share, reps): (f64, f64)| (reps, share);
    let steps = table.iter().zip(table.iter().skip(1));
    if reps <= 1.0 {
        return 1.0;
    }
    steps.into_iter().find(|(_, b)| reps <= b.1).map_or(0.05, |(a, b)| between(reps, swap(*a), swap(*b)))
}
fn reps_for(share: f64, table: &Table) -> f64 {
    if share >= 1.0 {
        return 1.0;
    }
    let mut steps = table.iter().zip(table.iter().skip(1));
    steps.find(|(_, b)| share >= b.0).map_or_else(|| table.last().map_or(1.0, |l| l.1), |(a, b)| between(share, *a, *b))
}
pub fn one_rep_max(weight: f64, possible: f64, table: &Table) -> f64 {
    weight / share_for(possible, table)
}
pub fn possible_reps(weight: f64, max: f64, table: &Table) -> f64 {
    reps_for(weight / max, table)
}

#[derive(Clone, Copy)]
pub struct Judged {
    pub weight: f64,
    pub reps: f64,
    pub rir: Option<f64>,
}
/// Reps in reserve for every set of one exercise in one workout. `best`: the best single rep from earlier workouts.
/// Order of trust: rated, then worked back from the nearest rated set, or history if that shows more strength, then history, then a guess.
pub fn fill_rir(sets: &[Judged], best: Option<f64>, table: &Table) -> Vec<f64> {
    let best = best.filter(|b| *b != 0.0);
    // "4 or more" is a floor: history may say it was easier still
    let said = |s: &Judged, rir: f64| match best {
        Some(b) if rir >= EASY_TAP => rir.max(possible_reps(s.weight, b, table) - s.reps),
        _ => rir,
    };
    // The nearest rated set of each. Of two equally near the earlier one counts
    let rated: Vec<(usize, f64)> =
        sets.iter().enumerate().filter_map(|(at, s)| Some((at, one_rep_max(s.weight, s.reps + said(s, s.rir?), table)))).collect();
    let mut later = rated.iter().copied().peekable();
    let mut before: Option<(usize, f64)> = None;
    let top = sets.iter().map(|s| s.weight).fold(f64::NEG_INFINITY, f64::max);
    let most = sets.iter().filter(|s| s.weight == top).map(|s| s.reps).fold(f64::NEG_INFINITY, f64::max);
    sets.iter()
        .enumerate()
        .map(|(at, s)| {
            while let Some(r) = later.next_if(|(k, _)| *k <= at) {
                before = Some(r);
            }
            if let Some(rir) = s.rir {
                return said(s, rir);
            }
            let near = match (before, later.peek().copied()) {
                (Some(b), Some(l)) => Some(if l.0 - at < at - b.0 { l } else { b }),
                (b, l) => b.or(l),
            };
            let max = match (near, best) {
                // Earlier sets were done fresher than the rated one
                (Some((k, max)), Some(best)) if at < k => max.max(best),
                (Some((_, max)), _) => max,
                (None, Some(best)) => best,
                // Nothing known: judged against the heaviest weight of the day, so that warm-ups still drop out
                (None, None) => one_rep_max(top, most + DEFAULT_RIR, table),
            };
            (possible_reps(s.weight, max, table) - s.reps).max(0.0)
        })
        .collect()
}

/// Colour on the body map, 0 to 1, of one week.
fn colour(sets: f64) -> f64 {
    (sets.max(0.0) / WEEK_FULL).sqrt().min(1.0)
}
/// One colour for each 7 days, then the average of those.
pub fn period_colour(weeks: impl ExactSizeIterator<Item = f64>) -> f64 {
    let n = weeks.len().max(1) as f64;
    weeks.map(colour).sum::<f64>() / n
}
