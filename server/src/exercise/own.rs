//! Exercises a person added themselves. They are records like all others; this reads them for a coach or an AI
//! of that person, who may plan with them but never create one. Names can come from a stranger's template link.
use super::{
    catalog::{Catalog, Exercise, Version},
    movement,
};
use crate::{
    gym::Gym,
    shared::{fail::Fail, text},
    sync::store::{self, Kind},
};
use rusqlite::Transaction;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::{
    borrow::Cow,
    collections::{BTreeMap, HashMap},
};

const START: &str = "own-";
/// Without the movement, which has a limit of its own.
const LARGEST: usize = 4 << 10;
/// Of one person, removed ones included.
pub const MOST: usize = 500;

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Load {
    Body,
    Barbell,
    Plates,
    Stack,
    Pair,
    Single,
    Band,
}
impl Load {
    fn name(&self) -> &'static str {
        match self {
            Load::Body => "body",
            Load::Barbell => "barbell",
            Load::Plates => "plates",
            Load::Stack => "stack",
            Load::Pair => "pair",
            Load::Single => "single",
            Load::Band => "band",
        }
    }
}
/// Equipment we do not list: the person's word for it, and which gyms have it.
#[derive(Clone, Deserialize)]
struct Other {
    name: String,
    gyms: Vec<String>,
}
/// What the server has to understand of it. The movement (`move`) and fields that a newer app adds are kept in the record and shown to nobody.
#[derive(Deserialize)]
struct Own {
    name: String,
    load: Load,
    #[serde(default)]
    timed: bool,
    #[serde(default)]
    sides: bool,
    #[serde(default)]
    lifts: bool,
    like: Option<String>,
    needs: Vec<Vec<String>>,
    muscles: BTreeMap<String, f64>,
    other: Option<Other>,
    /// The exercise of ours that took over, once there was one.
    now: Option<String>,
    note: Option<String>,
    from: Option<String>,
    asked: Option<String>,
    #[serde(default)]
    old: bool,
}

/// Letters, digits and `more`, beginning with a letter or digit, so that `__proto__` is no key.
fn word(w: &str, most: usize, more: &str) -> bool {
    w.len() <= most
        && w.starts_with(|c: char| c.is_ascii_alphanumeric())
        && w.chars().all(|c| c.is_ascii_alphanumeric() || more.contains(c))
}
/// Our own names of parts and muscles have no capitals, which also keeps out most words that mean something to JavaScript.
fn small(w: &str, more: &str) -> bool {
    word(w, 40, more) && !w.contains(|c: char| c.is_ascii_uppercase())
}
pub fn is_id(id: &str) -> bool {
    id.strip_prefix(START)
        .is_some_and(|rest| (6..=40).contains(&rest.len()) && rest.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()))
}
/// Before one is saved. What is wrong is refused and not repaired: the phone would hold something else than the server.
pub fn check(id: &str, body: &Value) -> Result<(), Fail> {
    let wrong = |why: &str| Err(Fail::invalid(format!("An own exercise: {why}")));
    if !is_id(id) {
        return wrong("the id is own- with 6 to 40 small letters or digits");
    }
    let mut rest = body.clone();
    if let Some(m) = rest.as_object_mut().and_then(|b| b.remove("move")) {
        movement::check(&m)?;
    }
    if rest.to_string().len() > LARGEST {
        return wrong("larger than 4 KB");
    }
    if body.as_object().is_some_and(|b| !b.keys().all(|k| word(k, 30, "_"))) {
        return wrong("a field has an unusable name");
    }
    let own: Own = serde_json::from_value(rest).map_err(|e| Fail::invalid(format!("An own exercise: {e}")))?;
    if text::line("The name", &own.name, 60)? != own.name {
        return wrong("the name has spaces that are not needed");
    }
    if own.note.as_deref().is_some_and(|n| n.chars().count() > 500 || text::visible(n) != n) {
        return wrong("the note is longer than 500 characters or has invisible ones");
    }
    if let Some(o) = &own.other {
        if text::line("The equipment", &o.name, 60)? != o.name {
            return wrong("the equipment's name has spaces that are not needed");
        }
        if o.gyms.len() > 50 || o.gyms.iter().any(|g| text::id("The gym", g).is_err()) {
            return wrong("other: at most 50 gyms");
        }
    }
    if own.needs.len() > 6 || own.needs.iter().any(|n| !(1..=12).contains(&n.len()) || !n.iter().all(|p| small(p, "-"))) {
        return wrong("needs: at most 6 groups of 1 to 12 parts");
    }
    if own.muscles.len() > 30 || !own.muscles.iter().all(|(m, v)| small(m, "_") && *v > 0.0 && *v <= 1.0) {
        return wrong("muscles: at most 30, each above 0 and up to 1");
    }
    if ![&own.like, &own.now].into_iter().flatten().all(|l| word(l, 200, "-~: "))
        || !own.from.as_deref().is_none_or(|f| f == "link")
        || !own.asked.as_deref().is_none_or(|a| word(a, 64, "-"))
    {
        return wrong("like, now, from or asked is not usable");
    }
    Ok(())
}

/// If this program knows it. Anything else there could be a stranger's words.
fn ours<'a>(catalog: &'a Catalog, id: Option<&String>) -> Option<Version<'a>> {
    let id = id?;
    // Asked first: the answer for an unknown one looks for the closest, which takes long
    catalog.knows(id).then(|| catalog.version(id).ok())?
}
/// The list from the app, and what one person added to it.
pub struct Known<'a> {
    pub catalog: &'a Catalog,
    own: Vec<Mine<'a>>,
    /// Where each of them stands there. A history asks for them hundreds of thousands of times.
    by_id: HashMap<String, usize>,
}
struct Mine<'a> {
    e: Exercise,
    o: Own,
    /// Ours that took over, if this program knows it. Worked out once.
    now: Option<Version<'a>>,
}
impl<'a> Known<'a> {
    pub fn of(catalog: &'a Catalog, t: &Transaction, person: &str) -> Result<Self, Fail> {
        let all = store::all(t, person, Kind::Own)?;
        Ok(Self::with(catalog, all.iter().take(MOST).filter_map(|r| Some((r.id.clone(), r.read_as::<Value>()?)))))
    }
    pub fn with(catalog: &'a Catalog, own: impl IntoIterator<Item = (String, Value)>) -> Self {
        let own: Vec<Mine> = own
            .into_iter()
            .filter_map(|(id, body)| {
                let o: Own = serde_json::from_value(body).ok()?;
                let e = Exercise {
                    id,
                    name: o.name.clone(),
                    load: o.load.name().into(),
                    needs: o.needs.clone(),
                    muscles: o.muscles.clone(),
                    timed: o.timed,
                    sides: o.sides,
                    lifts: o.lifts,
                    negatives: false,
                    retired: o.old,
                    rare: false,
                    light: false,
                    varied: BTreeMap::new(),
                    choices: vec![],
                };
                Some(Mine { e, now: ours(catalog, o.now.as_ref()), o })
            })
            .collect();
        let by_id = own.iter().enumerate().map(|(n, m)| (m.e.id.clone(), n)).collect();
        Known { catalog, own, by_id }
    }
    /// How this exercise counts on the body map: ours for one that was joined to it, and of an own one only muscles that exist.
    /// `id` without a version. Nothing for one that this program does not know.
    pub fn counted(&self, id: &str) -> Option<Cow<'_, Exercise>> {
        let Some(Mine { e, o, .. }) = self.own(id) else { return self.catalog.base(id).map(Cow::Borrowed) };
        // Only a plain one takes over there, as in the app
        if let Some(ours) = o.now.as_ref().and_then(|now| self.catalog.base(now)) {
            return Some(Cow::Borrowed(ours));
        }
        let mut e = e.clone();
        e.muscles.retain(|m, _| self.catalog.is_muscle(m));
        e.light = e.muscles.is_empty();
        e.lifts &= e.load == "body";
        Some(Cow::Owned(e))
    }
    /// As in the catalog. An own exercise has no versions, and one of somebody else does not exist.
    /// One that was joined to ours counts as ours.
    pub fn version(&self, id: &str) -> Result<Version<'_>, Fail> {
        if !id.starts_with(START) {
            return self.catalog.version(id);
        }
        let mine = self.own(id).ok_or_else(|| {
            Fail::invalid(format!("The person has no exercise of their own \"{}\"", id.chars().take(60).collect::<String>()))
        })?;
        Ok(mine.now.clone().unwrap_or_else(|| Version::usual(&mine.e)))
    }
    fn own(&self, id: &str) -> Option<&Mine<'a>> {
        self.by_id.get(id).and_then(|n| self.own.get(*n))
    }
    /// Without the version, and ours for one that was joined to it.
    pub fn plain<'b>(&'b self, id: &'b str) -> &'b str {
        let joined = self.own(id).and_then(|m| m.now.as_ref());
        joined.map_or_else(|| id.split('~').next().unwrap_or(id), |v| &v.base.id)
    }
    /// Names of what this gym lacks for it. Empty means it can be done.
    pub fn missing(&self, v: &Version, gym: &Gym) -> Vec<String> {
        let mut names = self.catalog.part_names(&self.catalog.missing(v, &gym.equipment()));
        if let Some(o) = self.own(&v.id).and_then(|m| m.o.other.as_ref()).filter(|o| !o.gyms.contains(&gym.id)) {
            names.push(o.name.clone());
        }
        names
    }
    /// Ours, then theirs, without those that nobody should start with any more.
    pub fn offered(&self) -> impl Iterator<Item = &Exercise> {
        self.catalog.offered().chain(self.own.iter().filter(|m| !m.e.retired && m.now.is_none()).map(|m| &m.e))
    }
    /// For a reader who sees only the id and cannot guess from it what is meant.
    pub fn explain(&self, id: &str, to: &mut Map<String, Value>) {
        if let Some(Mine { e, now, .. }) = self.own(id) {
            to.insert("own_name".into(), json!(e.name));
            if e.retired {
                to.insert("removed_by_the_person".into(), json!(true));
            }
            if let Some(v) = now {
                to.insert("use_instead".into(), json!(v.id));
            }
        }
    }
    /// The exercise of ours that it was copied from.
    pub fn like(&self, id: &str) -> Option<String> {
        ours(self.catalog, self.own(id)?.o.like.as_ref()).map(|v| v.id)
    }
    /// For the coach's app, which draws and checks them like its own. The note stays with the person,
    /// and of the gyms only the one that the coach sees is named.
    pub fn for_coach(&self, gym: &Gym) -> Vec<Value> {
        let one = |Mine { e, o, now }: &Mine| {
            let other =
                o.other.as_ref().map(|x| json!({ "name": x.name, "gyms": x.gyms.iter().filter(|g| **g == gym.id).collect::<Vec<_>>() }));
            json!({ "id": e.id, "name": e.name, "load": e.load, "timed": e.timed, "sides": e.sides, "lifts": e.lifts, "like": self.like(&e.id), "needs": e.needs, "other": other, "now": now.as_ref().map(|v| &v.id), "muscles": e.muscles, "old": e.retired })
        };
        self.own.iter().map(one).collect()
    }
}
