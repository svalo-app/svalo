//! Gyms. Shared ones are edited by everyone, one small change at a time, and every change can be undone.
//! Private ones are ordinary records of a person; this file only reads them.
//! `edits` holds the rules for changing a shared one, `list` the public list for finding one, `rules` what the owner asks of
//! people first, `reports` what they tell the owner, and `hidden` whom they do not want to see.
pub mod edits;
pub mod hidden;
pub mod list;
pub mod reports;
pub mod rules;

use crate::{
    App, At, Body,
    exercise::catalog::{Catalog, Equipment},
    shared::{
        auth::Person,
        fail::{Answer, Fail},
        text,
        time::{DAY, now},
    },
    sync::store::{self, Kind},
};
use axum::{
    Json, Router,
    extract::State,
    routing::{delete, get, patch, post, put},
};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::{collections::BTreeMap, sync::Arc};

type S = State<Arc<App>>;

pub fn routes() -> Router<Arc<App>> {
    Router::new()
        .route("/gyms", post(share))
        .route("/gyms/{id}", get(one))
        .route("/gyms/{id}/edits", get(edits::list).post(edits::edit))
        .route("/gyms/{id}/edits/{edit}/undo", post(edits::undo))
        .route("/gyms/{id}/undo-all", post(edits::undo_all))
        .route("/gym-homes", get(edits::homes))
        .route("/gym-list", get(list::index))
        .route("/gym-list/{country}", get(list::country))
        .route("/rules", get(rules::show))
        .route("/rules/accepted", put(rules::accept))
        .route("/gym-reports", get(reports::all))
        // One path for two numbers: the phone's id for sending, the server's number for the owner
        .route("/gym-reports/{id}", put(reports::send).merge(patch(reports::mark)))
        .route("/gym-reports/{id}/act", post(reports::act))
        .route("/gym-hidden", get(hidden::list).post(hidden::hide))
        .route("/gym-hidden/{id}", delete(hidden::show_again))
}

/// Stands for "no gym chosen", as in the app. Workouts that name no gym count as done here.
pub const NONE: &str = "other";
const MOST_GYMS: i64 = 200;
/// New ones of one person in `NEW`.
const MOST_NEW: i64 = 20;
const NEW: i64 = 90 * DAY;
/// Every app gives its first private gym this id. A shared one with it would replace all of them.
const EVERYONES: &str = "home";

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Bar {
    id: String,
    part: String,
    kg: f64,
}
fn yes<'de, D: serde::Deserializer<'de>>(d: D) -> Result<bool, D::Error> {
    Ok(Value::deserialize(d)? == true)
}
/// Where a gym is. The country is two small letters, ISO 3166-1.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Address {
    street: String,
    town: String,
    country: String,
}
/// What does not fit counts as missing. In a private gym it must not hide the rest.
fn lenient<'de, D: serde::Deserializer<'de>, T: serde::de::DeserializeOwned>(d: D) -> Result<Option<T>, D::Error> {
    Ok(serde_json::from_value(Value::deserialize(d)?).ok())
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Gym {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<String>,
    #[serde(default)]
    pub private: bool,
    #[serde(default)]
    pub answers: BTreeMap<String, String>,
    #[serde(default)]
    pub bars: Vec<Bar>,
    #[serde(default)]
    pub empty: BTreeMap<String, f64>,
    #[serde(default)]
    pub ratio: BTreeMap<String, f64>,
    #[serde(default)]
    pub removed: bool,
    #[serde(default, deserialize_with = "lenient", skip_serializing_if = "Option::is_none")]
    address: Option<Address>,
    /// Latitude and longitude, set by hand. Read it through `pin`: it goes only where an address goes.
    #[serde(default, deserialize_with = "lenient", skip_serializing_if = "Option::is_none")]
    at: Option<[f64; 2]>,
    /// When it was agreed that it closed.
    #[serde(default, deserialize_with = "lenient", skip_serializing_if = "Option::is_none")]
    closed: Option<i64>,
    /// The same gym was entered twice, and that one goes on.
    #[serde(default, deserialize_with = "lenient", skip_serializing_if = "Option::is_none")]
    same: Option<String>,
    /// At somebody's home: it has no address, and only who added it or the owner of the server can give it one.
    #[serde(default, deserialize_with = "yes", skip_serializing_if = "std::ops::Not::not")]
    home: bool,
    /// When the owner of the server took it away. Two people cannot bring it back, and nobody gets to read it.
    #[serde(default, deserialize_with = "lenient", skip_serializing_if = "Option::is_none")]
    shut: Option<i64>,
}
impl Gym {
    /// While somebody has chosen no gym, everything is offered, as in the app.
    fn none(catalog: &Catalog) -> Self {
        Gym {
            id: NONE.into(),
            name: String::new(),
            place: None,
            private: true,
            answers: catalog.parts().iter().map(|p| (p.id.clone(), "here".into())).collect(),
            bars: vec![],
            empty: BTreeMap::new(),
            ratio: BTreeMap::new(),
            removed: false,
            address: None,
            at: None,
            closed: None,
            same: None,
            home: false,
            shut: None,
        }
    }
    pub fn is_none(&self) -> bool {
        self.private && self.id == NONE
    }
    /// Without everything that says where it is: at home that is an address.
    pub fn without_place(self) -> Self {
        Gym { place: None, address: None, at: None, home: false, ..self }
    }
    /// Where it stands on a map. Never without an address, whatever the record says.
    fn pin(&self) -> Option<[f64; 2]> {
        self.at.filter(|_| self.address.is_some()).map(coarse)
    }
    /// One line for apps that do not know the address yet.
    fn place_line(&self) -> Option<String> {
        self.address.as_ref().map(|a| format!("{}, {}", a.street, a.town)).or_else(|| self.place.clone())
    }
    pub fn equipment(&self) -> Equipment<'_> {
        Equipment { answers: &self.answers }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Field {
    Name,
    Place,
    Part,
    Bar,
    Empty,
    Ratio,
    Removed,
    Address,
    At,
    Closed,
    Same,
    Home,
}
impl Field {
    /// Says where the gym is.
    fn is_where(self) -> bool {
        matches!(self, Field::Place | Field::Address | Field::At)
    }
}

fn part_id(id: &str) -> Result<&str, Fail> {
    if (1..=60).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        Ok(id)
    } else {
        Err(Fail::invalid("Not a usable part id"))
    }
}
fn number(v: &Value, least: f64, most: f64) -> Result<f64, Fail> {
    v.as_f64().filter(|n| (least..=most).contains(n)).ok_or_else(|| Fail::invalid(format!("A number from {least} to {most} is needed")))
}

impl Gym {
    fn value(&self, field: Field, key: &str) -> Value {
        match field {
            Field::Name => json!(self.name),
            Field::Place => json!(self.place),
            Field::Removed => json!(self.removed),
            Field::Address => json!(self.address),
            Field::At => json!(self.pin()),
            Field::Closed => json!(self.closed.is_some()),
            Field::Same => json!(self.same),
            Field::Home => json!(self.home),
            Field::Part => json!(self.answers.get(key)),
            Field::Empty => json!(self.empty.get(key)),
            Field::Ratio => json!(self.ratio.get(key)),
            Field::Bar => self.bars.iter().find(|b| b.id == key).map_or(Value::Null, |b| json!({ "part": b.part, "kg": b.kg })),
        }
    }
    fn set(&mut self, field: Field, key: &str, to: &Value) -> Result<(), Fail> {
        fn numbers(map: &mut BTreeMap<String, f64>, key: &str, to: &Value, least: f64, most: f64) -> Result<(), Fail> {
            if to.is_null() {
                map.remove(key);
            } else {
                map.insert(part_id(key)?.into(), number(to, least, most)?);
            }
            Ok(())
        }
        let words = |to: &Value| to.as_str().map(str::to_owned).ok_or_else(|| Fail::invalid("Text is needed"));
        match field {
            Field::Name => self.name = text::line("The name", &words(to)?, 80)?,
            Field::Place => self.place = if to.is_null() { None } else { Some(text::line("The place", &words(to)?, 120)?) },
            Field::Removed => self.removed = to.as_bool().ok_or_else(|| Fail::invalid("true or false is needed"))?,
            Field::Address if to.is_null() => (self.address, self.at) = (None, None),
            Field::Address => {
                let a: Address = serde_json::from_value(to.clone()).map_err(|_| Fail::invalid("street, town and country are needed"))?;
                if a.country.len() != 2 || !a.country.bytes().all(|b| b.is_ascii_lowercase()) || a.country == list::NOWHERE {
                    return Err(Fail::invalid("The country is two small letters, like \"cz\""));
                }
                self.address = Some(Address {
                    street: text::line("The street", &a.street, 120)?,
                    town: text::line("The town", &a.town, 80)?,
                    country: a.country,
                });
            }
            Field::At if to.is_null() => self.at = None,
            Field::At => {
                let at: [f64; 2] = serde_json::from_value(to.clone()).map_err(|_| Fail::invalid("Latitude and longitude are needed"))?;
                if !(-90.0..=90.0).contains(&at[0]) || !(-180.0..=180.0).contains(&at[1]) {
                    return Err(Fail::invalid("This is no place on Earth"));
                }
                if self.address.is_none() {
                    return Err(Fail::invalid("A pin needs an address. Send the address first"));
                }
                self.at = Some(coarse(at));
            }
            Field::Closed => {
                let to = to.as_bool().ok_or_else(|| Fail::invalid("true or false is needed"))?;
                self.closed = to.then(|| self.closed.unwrap_or_else(now));
            }
            Field::Home => {
                self.home = to.as_bool().ok_or_else(|| Fail::invalid("true or false is needed"))?;
                if self.home {
                    (self.place, self.address, self.at) = (None, None, None);
                }
            }
            Field::Same if to.is_null() => self.same = None,
            Field::Same => {
                let id = words(to)?;
                text::id("The other gym", &id)?;
                self.same = Some(id);
            }
            Field::Part => match to.as_str() {
                Some(a @ ("here" | "gone")) => {
                    self.answers.insert(part_id(key)?.into(), a.into());
                }
                None if to.is_null() => {
                    self.answers.remove(key);
                }
                _ => return Err(Fail::invalid("\"here\", \"gone\" or null is needed")),
            },
            Field::Empty => numbers(&mut self.empty, key, to, 0.0, 500.0)?,
            Field::Ratio => numbers(&mut self.ratio, key, to, 0.1, 20.0)?,
            Field::Bar => {
                let at = self.bars.iter().position(|b| b.id == key);
                if to.is_null() {
                    if let Some(at) = at {
                        self.bars.remove(at);
                    }
                    return Ok(());
                }
                let bar = Bar {
                    id: part_id(key)?.into(),
                    part: part_id(to.get("part").and_then(Value::as_str).unwrap_or_default())?.into(),
                    kg: number(to.get("kg").unwrap_or(&Value::Null), 0.0, 100.0)?,
                };
                match at.and_then(|at| self.bars.get_mut(at)) {
                    Some(b) => *b = bar,
                    None => self.bars.push(bar),
                }
            }
        }
        if self.answers.len() > 500 || self.bars.len() > 50 || self.empty.len() > 500 || self.ratio.len() > 500 {
            return Err(Fail::invalid("The gym has too many entries"));
        }
        Ok(())
    }
    fn json(&self, rev: i64) -> Value {
        if self.shut.is_some() {
            return json!({ "id": self.id, "rev": rev, "name": "", "place": null, "removed": true, "answers": {}, "bars": [], "empty": {}, "ratio": {} });
        }
        let mut v = json!({ "id": self.id, "rev": rev, "name": self.name, "place": self.place_line(), "removed": self.removed, "answers": self.answers, "bars": self.bars, "empty": self.empty, "ratio": self.ratio });
        if let Some(o) = v.as_object_mut() {
            let more = [
                ("address", json!(self.address)),
                ("at", json!(self.pin())),
                ("closed", json!(self.closed)),
                ("same", json!(self.same)),
                ("home", json!(self.home.then_some(true))),
            ];
            o.extend(more.into_iter().filter(|(_, v)| !v.is_null()).map(|(k, v)| (k.to_owned(), v)));
        }
        v
    }
    /// What is left of one that the owner took away long ago.
    fn emptied(self) -> Self {
        Gym {
            name: String::new(),
            place: None,
            answers: BTreeMap::new(),
            bars: vec![],
            empty: BTreeMap::new(),
            ratio: BTreeMap::new(),
            address: None,
            at: None,
            closed: None,
            same: None,
            home: false,
            ..self
        }
    }
    /// A gym that a new entry could be a second one of.
    fn open(&self) -> bool {
        !self.removed && self.closed.is_none() && self.same.is_none()
    }
}
/// Four decimals, about 11 metres: enough to find the door, and all that is kept of a pin.
fn coarse(at: [f64; 2]) -> [f64; 2] {
    at.map(|n| (n * 1e4).round() / 1e4)
}
/// 20 and 20.0 are the same weight.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
        (Value::Object(a), Value::Object(b)) => {
            let get = |m: &Map<String, Value>, k: &str| m.get(k).cloned().unwrap_or(Value::Null);
            a.keys().chain(b.keys()).all(|k| same(&get(a, k), &get(b, k)))
        }
        (Value::Array(a), Value::Array(b)) => a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b)),
        _ => a == b,
    }
}

pub fn seq(t: &Transaction) -> Result<i64, Fail> {
    Ok(t.prepare_cached("SELECT coalesce(max(rev), 0) FROM gyms")?.query_row([], |r| r.get(0))?)
}
fn find(t: &Transaction, id: &str) -> Result<Option<(Gym, i64)>, Fail> {
    let found: Option<(String, i64)> =
        t.query_row("SELECT body, rev FROM gyms WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
    found.map(|(body, rev)| Ok((serde_json::from_str(&body)?, rev))).transpose()
}
fn save(t: &Transaction, gym: &Gym) -> Result<i64, Fail> {
    let rev = seq(t)? + 1;
    t.execute(
        "INSERT INTO gyms VALUES (?1, ?2, ?3) ON CONFLICT DO UPDATE SET rev = ?2, body = ?3",
        params![gym.id, rev, serde_json::to_string(gym)?],
    )?;
    Ok(rev)
}
pub fn shared(t: &Transaction) -> Result<Vec<Gym>, Fail> {
    let bodies: Vec<String> = t.prepare("SELECT body FROM gyms ORDER BY id")?.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
    Ok(bodies.iter().map(|b| serde_json::from_str::<Gym>(b)).collect::<Result<Vec<_>, _>>()?.into_iter().filter(|g| !g.removed).collect())
}
/// What changed after `rev`, how far that reaches, and whether there is more. `only`: the gyms this phone wants.
/// The others count as passed, so that it can ask for one of them by itself.
pub fn since(t: &Transaction, user: &str, rev: i64, only: Option<&[String]>) -> Result<(Vec<Value>, i64, bool), Fail> {
    let mut q = t.prepare_cached("SELECT body, rev FROM gyms WHERE rev > ?1 ORDER BY rev")?;
    let mut rows = q.query([rev])?;
    let (mut out, mut size, mut reached) = (vec![], 0, rev);
    while let Some(row) = rows.next()? {
        let (body, rev): (String, i64) = (row.get(0)?, row.get(1)?);
        let gym = serde_json::from_str::<Gym>(&body)?;
        if only.is_none_or(|o| o.contains(&gym.id)) {
            let shown = edits::shown(t, user, &gym, rev)?;
            size += shown.to_string().len();
            if size > store::ANSWER && !out.is_empty() {
                return Ok((out, reached, true));
            }
            out.push(shown);
        }
        reached = rev;
    }
    Ok((out, reached, false))
}
/// All gyms a person can pick: their private ones and the shared ones.
pub fn of(t: &Transaction, user: &str) -> Result<Vec<Gym>, Fail> {
    let mut own: Vec<Gym> = store::all(t, user, Kind::Gym)?
        .iter()
        .filter_map(|r| {
            r.read_as::<Gym>().map(|g| Gym {
                id: r.id.clone(),
                private: true,
                removed: false,
                name: g.name.chars().take(80).collect(),
                ..g
            })
        })
        .collect();
    let mut shared: Vec<Gym> = hidden::without(t, user, shared(t)?)?.into_iter().map(|g| Gym { private: false, ..g }).collect();
    edits::as_they_see(t, user, &mut shared)?;
    own.extend(shared);
    Ok(own)
}
/// The gym with this id, or the one the person trains in now. Never one that they did not choose: a new person has none.
pub fn pick(t: &Transaction, catalog: &Catalog, user: &str, id: Option<&str>) -> Result<Gym, Fail> {
    let mut all = of(t, user)?;
    let now = match id {
        Some(id) => Some(id.to_owned()),
        None => store::get(t, user, Kind::Settings, "me")?
            .and_then(|r| r.read_as::<Value>())
            .and_then(|s| s.get("gymId").and_then(Value::as_str).map(str::to_owned)),
    };
    if let Some(at) = now.as_deref().and_then(|id| all.iter().position(|g| g.id == id)) {
        return Ok(all.swap_remove(at));
    }
    if let Some(id) = id.filter(|id| *id != NONE) {
        return Err(Fail::invalid(format!(
            "There is no gym \"{}\". There are: {}",
            id.chars().take(60).collect::<String>(),
            all.iter().take(50).map(|g| g.id.as_str()).collect::<Vec<_>>().join(", ")
        )));
    }
    Ok(Gym::none(catalog))
}

async fn one(State(app): S, p: Person, At(id): At<String>) -> Answer {
    app.db
        .run(move |t| {
            let (gym, rev) = find(t, &id)?.ok_or_else(Fail::not_found)?;
            edits::shown(t, &p.id, &gym, rev)
        })
        .await
        .map(Json)
}

#[derive(Deserialize)]
struct Share {
    gym: Value,
    /// The person has seen the gyms that could be the same one.
    #[serde(default)]
    anyway: bool,
}
async fn share(State(app): S, p: Person, Body(b): Body<Share>) -> Answer {
    app.db
        .run(move |t| {
            // Read twice: a wrong address in it has to be refused, not left out
            let (address, at) = (b.gym.get("address").cloned(), b.gym.get("at").cloned());
            let g: Gym = serde_json::from_value(b.gym).map_err(|e| Fail::invalid(e.to_string()))?;
            text::id("The gym", &g.id)?;
            if find(t, &g.id)?.is_some() {
                return Err(Fail::conflict("There is a shared gym with this id already"));
            }
            let someones = "SELECT EXISTS (SELECT 1 FROM records WHERE kind = 'gym' AND id = ?1 AND user <> ?2 AND body IS NOT NULL)";
            if g.id == EVERYONES || g.id == NONE || t.query_row(someones, [&g.id, &p.id], |r| r.get(0))? {
                return Err(Fail::invalid("This id belongs to private gyms. Copy the gym under a new id and share that one"));
            }
            let new = "SELECT count(DISTINCT gym) FROM gym_edits WHERE user = ?1 AND field = 'removed' AND was = 'true' AND at > ?2";
            if t.query_row(new, params![p.id, now() - NEW], |r| r.get::<_, i64>(0))? >= MOST_NEW {
                return Err(Fail::invalid("You have added many gyms lately. Try again later"));
            }
            if t.query_row("SELECT count(*) FROM gyms WHERE NOT json_extract(body, '$.removed')", [], |r| r.get::<_, i64>(0))? >= MOST_GYMS
            {
                return Err(Fail::invalid("There are too many shared gyms"));
            }
            // Built up from nothing by the same checks as edits
            let mut new = Gym {
                id: g.id.clone(),
                name: String::new(),
                place: None,
                private: false,
                answers: BTreeMap::new(),
                bars: vec![],
                empty: BTreeMap::new(),
                ratio: BTreeMap::new(),
                removed: false,
                address: None,
                at: None,
                closed: None,
                same: None,
                home: g.home,
                shut: None,
            };
            new.set(Field::Name, "", &json!(g.name))?;
            if !g.home && g.place.as_ref().is_some_and(|p| !p.trim().is_empty()) {
                new.set(Field::Place, "", &json!(g.place))?;
            }
            for (field, v) in [(Field::Address, address), (Field::At, at)] {
                if let Some(v) = v.filter(|_| !g.home) {
                    new.set(field, "", &v)?;
                }
            }
            if !b.anyway {
                let like = list::like(&new, &hidden::without(t, &p.id, shared(t)?)?);
                if !like.is_empty() {
                    return Err(Fail::conflict("There is a gym at this place already").with(json!({ "now": { "same": like } })));
                }
            }
            for (k, v) in &g.answers {
                new.set(Field::Part, k, &json!(v))?;
            }
            for (k, v) in &g.empty {
                new.set(Field::Empty, k, &json!(v))?;
            }
            for (k, v) in &g.ratio {
                new.set(Field::Ratio, k, &json!(v))?;
            }
            for b in &g.bars {
                new.set(Field::Bar, &b.id, &json!({ "part": b.part, "kg": b.kg }))?;
            }
            let rev = save(t, &new)?;
            // So that the list of edits begins with who added it, and undo takes it away again
            edits::added(t, &p.id, &new.id)?;
            edits::shown(t, &p.id, &new, rev)
        })
        .await
        .map(Json)
}
