//! An exercise as it counts: what is moved, in which unit, and which muscles do it. The app's versions.ts, halves.ts and score.ts.
use crate::exercise::{catalog::Exercise, own::Known};
use std::collections::BTreeMap;

pub struct Kind {
    /// Versions with the same one are compared with each other.
    pub record: String,
    /// Without the version. Ours, if one of the person's own was joined to it.
    pub base: String,
    pub load: String,
    pub timed: bool,
    pub lifts: bool,
    /// A machine takes over part of the body weight.
    pub helped: bool,
    /// A band or a box takes off a part that nobody knows.
    pub aided: bool,
    /// One of the person's own bands helps, and each set can say which.
    pub banded: bool,
    /// Trains no muscle hard, so it never counts.
    pub light: bool,
    pub muscles: BTreeMap<String, f64>,
}

/// Muscles of which some exercises train only one part: the part, then its muscle.
/// The part is counted beside the muscle, never added to it.
pub const HALVES: [(&str, &str); 3] = [("quads_hip", "quads"), ("calves_upper", "calves"), ("calves_deep", "calves")];
pub fn is_half(id: &str) -> bool {
    HALVES.iter().any(|(half, _)| *half == id)
}
fn works(half: &str, base: &str) -> bool {
    match half {
        "quads_hip" => matches!(base, "leg-extension" | "single-leg-extension" | "reverse-nordic-curl"),
        "calves_deep" => !matches!(base, "seated-leg-curl" | "lying-leg-curl" | "nordic-curl"),
        _ => base != "seated-calf-raise",
    }
}

impl Kind {
    /// Also for an id that this program does not know, from a newer app: then only the sets are known, and no muscle.
    pub fn of(known: &Known, id: &str) -> Kind {
        let mut words = id.split('~');
        let name = words.next().unwrap_or_default();
        // As in the app: the last one of a kind counts, at the place of the first
        let mut picks: Vec<(&str, &str)> = vec![];
        for (group, value) in words.filter_map(|w| w.split_once(':')) {
            match picks.iter_mut().find(|(g, _)| *g == group) {
                Some(p) => p.1 = value,
                None => picks.push((group, value)),
            }
        }
        let Some(base) = known.counted(name) else {
            return Kind {
                record: name.into(),
                base: name.into(),
                load: "single".into(),
                timed: false,
                lifts: false,
                helped: false,
                aided: false,
                banded: false,
                light: false,
                muscles: BTreeMap::new(),
            };
        };
        let base = base.as_ref();
        let pick = |group: &str| picks.iter().find(|(g, _)| *g == group).map(|(_, v)| *v).filter(|v| !v.is_empty());
        let strong = |m: &str| base.muscles.get(m).is_some_and(|v| *v >= 0.7);
        let legs = ["quads", "hamstrings", "glutes"].into_iter().any(strong);
        let mut load = base.load.as_str();
        if load == "pair" {
            load = match (pick("load"), pick("sides")) {
                (Some("on the back"), _) => "barbell",
                (Some(place), _) if place != "at the sides" => "single",
                (_, Some("one side")) if !legs => "single",
                _ => load,
            };
        }
        let help = pick("help");
        let body = base.load == "body";
        // Feet on a box make a row under a bar harder, not easier
        let aided = body && (help == Some("band") || help == Some("feet on a box") && base.id != "inverted-row");
        let muscles = picks.iter().find_map(|(g, v)| base.varied.get(&format!("{g}:{v}"))).unwrap_or(&base.muscles);
        Kind {
            record: record(base, &picks),
            base: base.id.clone(),
            load: load.into(),
            timed: pick("rep").map_or(base.timed, |how| how == "hold still"),
            lifts: base.lifts,
            helped: help == Some("machine"),
            aided,
            banded: aided && help == Some("band"),
            light: base.light,
            muscles: muscles.clone(),
        }
    }
    /// 50 kg on one machine is not 50 kg on another.
    pub fn per_gym(&self) -> bool {
        matches!(self.load.as_str(), "stack" | "plates")
    }
    /// Muscles with their values, then the parts, with 0 for one that this leaves out.
    pub fn trains(&self) -> impl Iterator<Item = (&str, f64)> {
        let halves = HALVES.iter().filter_map(|(half, of)| {
            let v = self.muscles.get(*of).copied().filter(|v| *v != 0.0)?;
            Some((*half, if works(half, &self.base) { v } else { 0.0 }))
        });
        self.muscles.iter().map(|(m, v)| (m.as_str(), *v)).chain(halves)
    }
}
/// How a rep is done does not make a record of its own, except holds, which count in seconds.
fn record(base: &Exercise, picks: &[(&str, &str)]) -> String {
    let same = |g: &str, v: &str| g == "rep" && base.timed == (v == "hold still");
    let ours = base.choices.iter().fold(base.id.clone(), |id, c| {
        let pick = picks.iter().find(|(g, v)| *g == c.group && !v.is_empty() && c.values.first().is_none_or(|f| f != v) && !same(g, v));
        pick.map_or(id.clone(), |(g, v)| format!("{id}~{g}:{v}"))
    });
    // A choice from a newer app. Whether it is comparable with the usual way is not known here, so it stands alone
    let newer = picks.iter().filter(|(g, v)| *g != "rep" && !v.is_empty() && base.choices.iter().all(|c| c.group != *g));
    newer.fold(ours, |id, (g, v)| format!("{id}~{g}:{v}"))
}
