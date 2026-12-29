//! Rooms where the phones of people who train together meet. Each phone leaves one locked message,
//! always its newest, which the others join with their own. The server cannot read them.
//! A room lives in memory only: after a restart the phones bring everything again. Whoever has its pass can do nothing else here.
use crate::{
    App, Asked, At, Body, done,
    shared::{
        auth::{self, Person, Visitor},
        fail::{Answer, Fail},
        refused::Kind,
        secret,
        time::{HOUR, now},
    },
};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, FromRequestParts, State},
    http::request::Parts,
    response::Response,
    routing::{get, put},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap},
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::Duration,
};
use tokio::{sync::watch, time::Instant};

type S = State<Arc<App>>;
const LIFE: i64 = 12 * HOUR;
const OF_ONE: usize = 3;
const OF_ALL: usize = 100;
const LONGEST: usize = 64_000;
/// More than people, because somebody may come back with another phone, and nobody leaves.
const PHONES: usize = 8;
/// Of all rooms together.
const ALL: usize = 32 << 20;
const WAIT: u64 = 25;
const WAITING: u64 = 8;
/// Open connections are few on a small machine, and everything else needs them too.
const WAITING_ALL: usize = 200;
const WAITING_ADDRESS: usize = 24;
/// Friends in one gym share an address.
const A_MINUTE: u32 = 300;

pub fn routes() -> Router<Arc<App>> {
    Router::new()
        .route("/rooms/{room}", put(open).delete(close))
        .route("/rooms/{room}/phones", get(read))
        .route("/rooms/{room}/phones/{phone}", put(tell))
        .layer(DefaultBodyLimit::max(80 << 10))
}

struct Room {
    person: String,
    session: String,
    pass: [u8; 32],
    /// New after every restart, so that phones notice that everything is gone.
    born: String,
    until: i64,
    /// Goes up with every message.
    v: u64,
    phones: BTreeMap<String, (u64, String)>,
    /// How many times somebody began to wait. Too many later ones send the first away.
    waits: u64,
    /// Rings at a new message, at a new wait, and when the room is gone.
    bell: watch::Sender<()>,
}
impl Room {
    fn size(&self) -> usize {
        self.phones.values().map(|(_, data)| data.len()).sum()
    }
    /// All phones, so that each can see if its own message is there, but only the messages that are new.
    fn since(&self, seen: u64) -> Value {
        let phones: Vec<Value> = self
            .phones
            .iter()
            .map(|(id, (v, data))| if *v > seen { json!({ "id": id, "v": v, "data": data }) } else { json!({ "id": id, "v": v }) })
            .collect();
        json!({ "born": self.born, "v": self.v, "phones": phones })
    }
}
#[derive(Default)]
pub struct Rooms {
    rooms: Mutex<HashMap<String, Room>>,
    /// How many wait, by address.
    waiting: Mutex<HashMap<String, usize>>,
}
/// Counts somebody who waits until they have their answer, or have hung up.
struct Seat<'a>(&'a Rooms, String);
impl Drop for Seat<'_> {
    fn drop(&mut self) {
        let mut waiting = self.0.waiting.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(n) = waiting.get_mut(&self.1) {
            *n -= 1;
        }
        waiting.retain(|_, n| *n > 0);
    }
}
impl Rooms {
    fn seat(&self, address: &str) -> Result<Seat<'_>, Fail> {
        let mut waiting = self.waiting.lock().unwrap_or_else(PoisonError::into_inner);
        if waiting.values().sum::<usize>() >= WAITING_ALL || waiting.get(address).is_some_and(|n| *n >= WAITING_ADDRESS) {
            return Err(Fail::too_many());
        }
        *waiting.entry(address.into()).or_default() += 1;
        Ok(Seat(self, address.into()))
    }
    fn all(&self) -> MutexGuard<'_, HashMap<String, Room>> {
        let mut all = self.rooms.lock().unwrap_or_else(PoisonError::into_inner);
        let at = now();
        all.retain(|_, r| r.until > at);
        all
    }
    pub fn tidy(&self) {
        drop(self.all());
    }
    /// The person deleted their account.
    pub fn forget(&self, person: &str) {
        self.all().retain(|_, r| r.person != person);
    }
    /// The device that opened it was signed out.
    pub fn signed_out(&self, session: &str) {
        self.all().retain(|_, r| r.session != session);
    }
    /// The sign-ins that opened one.
    pub fn sessions(&self) -> Vec<String> {
        self.all().values().map(|r| r.session.clone()).collect()
    }
    /// The program stops: whoever waits gets an answer now.
    pub fn end(&self) {
        self.all().clear();
    }
    /// The one place that opens a room to somebody who is not signed in. An unknown room and a wrong pass look the same.
    fn with<T>(&self, key: &Key, f: impl FnOnce(&mut Room, usize) -> Result<T, Fail>) -> Result<T, Fail> {
        let mut all = self.all();
        let size = all.values().map(Room::size).sum();
        match all.get_mut(&key.room).filter(|r| r.pass == key.pass) {
            Some(room) => f(room, size),
            None => Err(Fail::not_found()),
        }
    }
}

fn is_code(text: &str, long: std::ops::RangeInclusive<usize>) -> bool {
    long.contains(&text.len()) && text.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// A request with a pass. It never looks at a sign-in.
struct Key {
    room: String,
    pass: [u8; 32],
    from: Visitor,
}
impl FromRequestParts<Arc<App>> for Key {
    type Rejection = Fail;
    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self, Fail> {
        let from = Visitor::from_request_parts(parts, app).await?;
        from.limit(app, "rooms", A_MINUTE)?;
        from.may_try(app, Kind::Room)?;
        let At(way) = At::<Vec<(String, String)>>::from_request_parts(parts, app).await?;
        let room = way.into_iter().find(|(name, _)| name == "room").map(|(_, id)| id).ok_or_else(Fail::not_found)?;
        Ok(Key { room, pass: secret::hash(auth::bearer(&parts.headers).unwrap_or_default()), from })
    }
}
impl Key {
    fn enter<T>(&self, app: &App, f: impl FnOnce(&mut Room, usize) -> Result<T, Fail>) -> Result<T, Fail> {
        let answer = app.rooms.with(self, f);
        if answer.as_ref().is_err_and(|e| e.code == "not_found") {
            self.from.was_wrong(app, Kind::Room)?;
        }
        answer
    }
}

#[derive(Deserialize)]
struct Pass {
    pass: String,
}
async fn open(State(app): S, p: Person, At(id): At<String>, Body(b): Body<Pass>) -> Answer {
    if !is_code(&id, 16..=16) || !is_code(&b.pass, 43..=43) {
        return Err(Fail::invalid("A room has an id of 16 and a pass of 43 letters, digits, - or _"));
    }
    app.limits.count(format!("open room {}", p.id), 30)?;
    let (pass, born) = (secret::hash(&b.pass), secret::id()?);
    let mut all = app.rooms.all();
    if let Some(r) = all.get(&id) {
        return if r.person == p.id && r.pass == pass {
            Ok(Json(json!({ "born": r.born, "until": r.until })))
        } else {
            Err(Fail::conflict("There is another room with this id"))
        };
    }
    while all.values().filter(|r| r.person == p.id).count() >= OF_ONE {
        let oldest = all.iter().filter(|(_, r)| r.person == p.id).min_by_key(|(_, r)| r.until).map(|(id, _)| id.clone());
        oldest.map(|id| all.remove(&id));
    }
    if all.len() >= OF_ALL {
        return Err(Fail::too_many());
    }
    let until = now() + LIFE;
    let room = Room {
        person: p.id,
        session: p.session,
        pass,
        born: born.clone(),
        until,
        v: 0,
        phones: BTreeMap::new(),
        waits: 0,
        bell: watch::Sender::new(()),
    };
    all.insert(id, room);
    Ok(Json(json!({ "born": born, "until": until })))
}
#[derive(Deserialize)]
struct Message {
    data: String,
}
async fn tell(State(app): S, key: Key, At((_, phone)): At<(String, String)>, Body(b): Body<Message>) -> Answer {
    if !is_code(&phone, 16..=16) || !is_code(&b.data, 1..=LONGEST) {
        return Err(Fail::invalid(format!("A phone has an id of 16, and data 1 to {LONGEST} characters of base64url")));
    }
    key.enter(&app, |room, all| {
        let before = room.phones.get(&phone).map(|(_, data)| data.len());
        if before.is_none() && room.phones.len() >= PHONES || all - before.unwrap_or(0) + b.data.len() > ALL {
            return Err(Fail::invalid("There is no room for this").with(json!({ "full": true })));
        }
        room.v += 1;
        room.phones.insert(phone, (room.v, b.data));
        room.bell.send_replace(());
        Ok(Json(json!({ "born": room.born, "v": room.v })))
    })
}
#[derive(Deserialize)]
struct Since {
    #[serde(default)]
    seen: u64,
    born: Option<String>,
    #[serde(default)]
    wait: u64,
}
async fn read(State(app): S, key: Key, Asked(q): Asked<Since>) -> Answer {
    let until = Instant::now() + Duration::from_secs(q.wait.min(WAIT));
    let (mut bell, turn) = key.enter(&app, |room, _| {
        if q.wait > 0 {
            room.waits += 1;
            room.bell.send_replace(());
        }
        Ok((room.bell.subscribe(), room.waits))
    })?;
    let _seat = if q.wait > 0 { Some(app.rooms.seat(key.from.address())?) } else { None };
    let seen = |room: &Room| if q.born.as_deref() == Some(&room.born) && q.seen <= room.v { q.seen } else { 0 };
    loop {
        let ready = key.enter(&app, |room, _| {
            // A phone that knew another life of this room has to hear at once that its own message is gone
            let reborn = q.born.as_deref().is_some_and(|b| b != room.born);
            Ok(room.v > seen(room) || reborn || room.waits >= turn + WAITING || Instant::now() >= until)
        })?;
        if ready {
            // Answers that nobody takes must not pile up here either
            key.from.hold(app.turns.one_of(PHONES, &format!("room {}", key.room)).await?);
            return key.enter(&app, |room, _| Ok(Json(room.since(seen(room)))));
        }
        // An error means that this room is gone. The next look could find a new one under the same id, whose bell this is not
        if matches!(tokio::time::timeout_at(until, bell.changed()).await, Ok(Err(_))) {
            return Err(Fail::not_found());
        }
    }
}
/// Only for the person who opened it: somebody with the code could otherwise end the training of the others.
async fn close(State(app): S, p: Person, At(id): At<String>) -> Result<Response, Fail> {
    let mut all = app.rooms.all();
    if all.get(&id).is_none_or(|r| r.person != p.id) {
        return Err(Fail::not_found());
    }
    all.remove(&id);
    Ok(done())
}
