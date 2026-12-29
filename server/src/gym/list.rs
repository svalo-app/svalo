//! The list for finding a gym: one plain text per country. It holds no person, no doubt and no date of an edit, and is the
//! same for everybody but those who added a gym or hide somebody. The equipment is in it on purpose, so that nobody has to ask for one gym and we never learn which.
use super::{Gym, S, edits, hidden, seq, shared};
use crate::{
    App, At,
    shared::{
        auth::{self, Person, Visitor},
        fail::{Answer, Fail},
        secret, text,
        time::now,
    },
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use flate2::{Compression, write::GzEncoder};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    io::Write,
    sync::{Arc, Mutex, PoisonError},
};

/// Stands for the country of gyms without an address. Nobody uses these letters. Only people of this server get it.
pub const NOWHERE: &str = "zz";
/// Whole lists for one visitor in a minute. Asking if one changed does not count.
const WHOLE: u32 = 10;
/// Kept by the browser for so long, and by nobody between.
const KEEP: &str = "private, max-age=300";
/// Closer than this, two entries could be one gym. In metres.
const NEAR: f64 = 100.0;

/// The gyms that `new` could be a second entry of, at most five.
pub fn like(new: &Gym, all: &[Gym]) -> Vec<Value> {
    let street = |g: &Gym| g.address.as_ref().map(|a| (a.country.clone(), text::plain(&a.town), text::plain(&a.street)));
    let here = street(new);
    let near = |g: &Gym| new.pin().zip(g.pin()).is_some_and(|(a, b)| metres(a, b) <= NEAR);
    all.iter()
        .filter(|g| g.open() && g.id != new.id && ((here.is_some() && street(g) == here) || near(g)))
        .take(5)
        .map(|g| json!({ "id": g.id, "name": g.name, "address": g.address }))
        .collect()
}
/// Good enough for a few hundred metres.
fn metres(a: [f64; 2], b: [f64; 2]) -> f64 {
    let ([lat_a, lon_a], [lat_b, lon_b]) = (a, b);
    let round = (lon_a - lon_b).abs();
    let x = round.min(360.0 - round) * ((lat_a + lat_b) / 2.0).to_radians().cos();
    x.hypot(lat_a - lat_b) * 111_195.0
}

/// One country's text, also packed, with the tag that says if it changed.
#[derive(Clone)]
struct Listed {
    text: Arc<str>,
    packed: Arc<[u8]>,
    tag: String,
    /// Which gyms are in it, so that a list for one person is made only when it would be another one.
    ids: Arc<[String]>,
    at: i64,
}
impl Listed {
    fn new(country: &str, gyms: &[Value], at: i64) -> Result<Self, Fail> {
        let text: Arc<str> = json!({ "v": 1, "country": country, "at": at, "gyms": gyms }).to_string().into();
        let ids = gyms.iter().filter_map(|g| g.get("id")?.as_str().map(str::to_owned)).collect();
        Ok(Listed { packed: pack(&text)?.into(), text, tag: tag(gyms), ids, at })
    }
}
/// Weak, because the packed text has the same one.
fn tag(gyms: &[Value]) -> String {
    format!("W/\"{}\"", secret::challenge(&json!(gyms).to_string()))
}
/// Made anew when a gym changed, and at once: what leaves the list may be somebody's home.
struct Made {
    seq: i64,
    countries: BTreeMap<String, Listed>,
}
#[derive(Default)]
pub struct Lists(Mutex<Option<Made>>);

fn entry(g: &Gym, rev: i64) -> Value {
    let of = |what: &str| g.answers.iter().filter(|(_, a)| *a == what).map(|(k, _)| k.as_str()).collect::<Vec<_>>();
    let all = [
        ("at", json!(g.pin())),
        ("home", json!(g.home.then_some(true))),
        ("here", json!(of("here"))),
        ("gone", json!(of("gone"))),
        ("bars", json!(g.bars)),
        ("empty", json!(g.empty)),
        ("ratio", json!(g.ratio)),
    ];
    let mut v = json!({ "id": g.id, "rev": rev, "name": g.name, "address": g.address });
    if let Some(o) = v.as_object_mut() {
        let nothing =
            |v: &Value| v.is_null() || v.as_array().is_some_and(Vec::is_empty) || v.as_object().is_some_and(serde_json::Map::is_empty);
        o.extend(all.into_iter().filter(|(_, v)| !nothing(v)).map(|(k, v)| (k.to_owned(), v)));
    }
    v
}
async fn lists(app: &App) -> Result<BTreeMap<String, Listed>, Fail> {
    let before = app.gyms.0.lock().unwrap_or_else(PoisonError::into_inner).as_ref().map(|m| (m.seq, m.countries.clone()));
    let had = before.as_ref().map(|b| b.0);
    let before = before.map(|b| b.1).unwrap_or_default();
    let changed = app
        .db
        .run(move |t| {
            let seq = seq(t)?;
            if had == Some(seq) {
                return Ok(None);
            }
            let revs: BTreeMap<String, i64> =
                t.prepare("SELECT id, rev FROM gyms")?.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?;
            let all = shared(t)?.into_iter().map(|g| (revs.get(&g.id).copied().unwrap_or(0), g)).collect::<Vec<_>>();
            Ok(Some((seq, all, edits::perhaps_homes(t)?)))
        })
        .await?;
    let Some((seq, all, homes)) = changed else { return Ok(before) };
    let mut by: BTreeMap<String, Vec<Value>> = BTreeMap::new();
    for (rev, g) in &all {
        if g.open() {
            let country = g.address.as_ref().filter(|_| !homes.contains(&g.id)).map_or(NOWHERE, |a| &a.country);
            by.entry(country.to_owned()).or_default().push(entry(g, *rev));
        }
    }
    let at = now();
    let mut countries = BTreeMap::new();
    for (c, gyms) in by {
        // A change in one country is no reason to load another one again
        let listed = match before.get(&c).filter(|b| b.tag == tag(&gyms)) {
            Some(same) => same.clone(),
            None => Listed::new(&c, &gyms, at)?,
        };
        countries.insert(c, listed);
    }
    let mut made = app.gyms.0.lock().unwrap_or_else(PoisonError::into_inner);
    // Somebody else may have made a newer one meanwhile
    if made.as_ref().is_none_or(|m| m.seq < seq) {
        *made = Some(Made { seq, countries: countries.clone() });
    }
    Ok(countries)
}
fn pack(text: &str) -> Result<Vec<u8>, Fail> {
    let mut to = GzEncoder::new(vec![], Compression::default());
    to.write_all(text.as_bytes()).and_then(|()| to.finish()).map_err(Fail::server)
}

/// The lists for this visitor, and who they are. Unless the server opened them, only its own people get any: their gyms were
/// shared with them and not with the world.
async fn may(app: &App, visitor: &Visitor, headers: &HeaderMap) -> Result<(BTreeMap<String, Listed>, Option<Person>), Fail> {
    visitor.limit(app, "gym list", 120)?;
    let person = auth::person(app, headers, visitor).await?;
    if person.is_none() && !app.config.gym_list {
        return Err(Fail::signed_out());
    }
    if person.as_ref().is_some_and(|p| p.paused) {
        return Err(Fail::paused());
    }
    let mut all = lists(app).await?;
    match &person {
        Some(p) => for_one(app, &p.id, &mut all).await?,
        None => {
            all.remove(NOWHERE);
        }
    }
    Ok((all, person))
}
/// Without the gyms of people whom this person hides, and with a mark on those they added. For nearly everybody nothing changes.
async fn for_one(app: &App, user: &str, all: &mut BTreeMap<String, Listed>) -> Result<(), Fail> {
    let user = user.to_owned();
    let (hidden, mine) = app.db.run(move |t| Ok((hidden::gyms(t, &user)?, hidden::mine(t, &user)?))).await?;
    if hidden.is_empty() && mine.is_empty() {
        return Ok(());
    }
    for (country, l) in all.iter_mut().filter(|(_, l)| l.ids.iter().any(|id| hidden.contains(id) || mine.contains(id))) {
        let whole: Value = serde_json::from_str(&l.text)?;
        let gyms = whole.get("gyms").and_then(Value::as_array).cloned().unwrap_or_default();
        *l = Listed::new(country, &hidden::as_they_see(gyms, &hidden, &mine), l.at)?;
    }
    all.retain(|_, l| !l.ids.is_empty());
    Ok(())
}
/// Is one of these words in a header that lists several?
fn lists_one(headers: &HeaderMap, name: header::HeaderName, good: impl Fn(&str) -> bool) -> bool {
    headers.get_all(name).iter().filter_map(|v| v.to_str().ok()).flat_map(|v| v.split(',')).any(|v| good(v.trim()))
}
pub async fn index(State(app): S, visitor: Visitor, headers: HeaderMap) -> Answer {
    let all: BTreeMap<String, Value> = may(&app, &visitor, &headers)
        .await?
        .0
        .into_iter()
        .map(|(c, l)| (c, json!({ "n": l.ids.len(), "bytes": l.text.len(), "packed": l.packed.len(), "at": l.at })))
        .collect();
    Ok(Json(json!({ "v": 1, "open": app.config.gym_list, "countries": all })))
}
pub async fn country(State(app): S, visitor: Visitor, headers: HeaderMap, At(country): At<String>) -> Result<Response, Fail> {
    let (mut all, person) = may(&app, &visitor, &headers).await?;
    let l = all.remove(&country).ok_or_else(Fail::not_found)?;
    let keep = if country == NOWHERE { "no-store" } else { KEEP };
    let about = [
        (header::ETAG, HeaderValue::from_str(&l.tag).map_err(Fail::server)?),
        (header::CACHE_CONTROL, HeaderValue::from_static(keep)),
        (header::VARY, HeaderValue::from_static("accept-encoding")),
    ];
    if lists_one(&headers, header::IF_NONE_MATCH, |t| t.trim_start_matches("W/") == l.tag.trim_start_matches("W/")) {
        return Ok((StatusCode::NOT_MODIFIED, about).into_response());
    }
    // People behind one address, as in a gym, do not take it from each other once they are signed in
    match person {
        Some(p) => app.limits.count(format!("whole gym list {}", p.id), WHOLE)?,
        None => visitor.limit(&app, "whole gym list", WHOLE)?,
    }
    let json = [(header::CONTENT_TYPE, HeaderValue::from_static("application/json"))];
    // "gzip;q=0" would mean no, and nobody sends it
    if lists_one(&headers, header::ACCEPT_ENCODING, |e| e.split(';').next() == Some("gzip")) {
        return Ok((about, json, [(header::CONTENT_ENCODING, HeaderValue::from_static("gzip"))], l.packed.to_vec()).into_response());
    }
    Ok((about, json, l.text.to_string()).into_response())
}
