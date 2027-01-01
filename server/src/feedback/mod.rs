//! Messages to the owner of the server: a mistake in an exercise, or anything about the app. The sender can take theirs back.
pub mod outside;
pub mod redraw;
mod seen;

use crate::{
    App, Asked, At, Body, done,
    exercise::movement,
    shared::{
        auth::{EvenEnded, Person},
        fail::{Answer, Fail},
        notice, text,
        time::{DAY, now},
    },
    sync::store,
};
use axum::{
    Json, Router,
    extract::State,
    response::Response,
    routing::{get, patch, put},
};
use rusqlite::{OptionalExtension, Row, Transaction, params};
use seen::Seen;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::Arc;

type S = State<Arc<App>>;
const A_DAY: i64 = 20;
/// Kept of one person. After that, the oldest that the owner is done with make room.
const KEPT: i64 = 100;
const LONGEST: usize = 2000;
const COLUMNS: &str = "f.n, f.id, f.at, f.done, f.kind, f.about, f.exercise, f.moment, f.text, f.app, f.seen, EXISTS (SELECT 1 FROM feedback_pictures p WHERE p.n = f.n), f.movement, f.nameless";

pub fn routes() -> Router<Arc<App>> {
    Router::new()
        .route("/feedback", get(own))
        .route("/feedback/{id}", put(send).delete(withdraw))
        .route("/feedback/all", get(all))
        .route("/feedback/all/{n}", patch(mark).delete(remove))
        .route("/feedback/all/{n}/picture", get(picture))
}

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Exercise,
    App,
}
impl Kind {
    fn name(self) -> &'static str {
        match self {
            Kind::Exercise => "exercise",
            Kind::App => "app",
        }
    }
    fn topics(self) -> &'static [&'static str] {
        match self {
            Kind::Exercise => &["movement", "muscles", "equipment", "text", "missing", "other"],
            Kind::App => &["broken", "idea", "other"],
        }
    }
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Message {
    kind: Kind,
    about: Option<String>,
    exercise: Option<String>,
    moment: Option<f64>,
    #[serde(default)]
    text: String,
    movement: Option<Value>,
    #[serde(default)]
    app: Technical,
    seen: Option<Seen>,
    /// The owner does not see who sent it.
    #[serde(default)]
    nameless: bool,
}
/// Everything the app may add by itself. Nothing else is taken, so it cannot quietly start sending more.
#[derive(Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Technical {
    #[serde(skip_serializing_if = "Option::is_none")]
    version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    platform: Option<Platform>,
    #[serde(skip_serializing_if = "Option::is_none")]
    system: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    language: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    screen: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    height: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pixel_ratio: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    fps: Option<f64>,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Platform {
    Web,
    Android,
    Ios,
}
impl Message {
    fn checked(mut self) -> Result<Self, Fail> {
        if self.movement.is_some() && (self.kind != Kind::Exercise || self.about.as_deref() != Some("missing")) {
            return Err(Fail::invalid("A movement comes only with about: missing"));
        }
        self.text = text::block("The text", &self.text, LONGEST)?;
        if self.about.as_deref().is_some_and(|a| !self.kind.topics().contains(&a)) {
            return Err(Fail::invalid(format!("about: one of {}", self.kind.topics().join(", "))));
        }
        match (self.kind, &self.exercise) {
            (Kind::Exercise, Some(id)) => text::id("The exercise", id)?,
            // They ask for one we do not have. Without one of their own to name, the words or the movement have to say which
            (Kind::Exercise, None) if self.about.as_deref() == Some("missing") && (!self.text.is_empty() || self.movement.is_some()) => {}
            (Kind::Exercise, None) => return Err(Fail::invalid("The exercise is missing")),
            (Kind::App, Some(_)) => return Err(Fail::invalid("Only feedback about an exercise names one")),
            (Kind::App, None) => {}
        }
        if self.moment.is_some_and(|m| self.kind == Kind::App || !(0.0..=1.0).contains(&m)) {
            return Err(Fail::invalid("moment: 0 to 1, for an exercise"));
        }
        if self.text.is_empty() && (self.kind == Kind::App || self.about.is_none()) {
            return Err(Fail::invalid("The text is empty"));
        }
        let a = &mut self.app;
        for (what, value) in
            [("version", &mut a.version), ("system", &mut a.system), ("language", &mut a.language), ("screen", &mut a.screen)]
        {
            if let Some(v) = value {
                *v = text::line(what, v, 60)?;
            }
        }
        if [a.width, a.height, a.pixel_ratio, a.fps].into_iter().flatten().any(|n| !(0.0..=100_000.0).contains(&n)) {
            return Err(Fail::invalid("app: a number is out of range"));
        }
        Ok(self)
    }
}

fn read(r: &Row) -> rusqlite::Result<Value> {
    let app: String = r.get(9)?;
    let mut seen: Option<Value> = r.get::<_, Option<String>>(10)?.and_then(|s| serde_json::from_str(&s).ok());
    if let Some(s) = seen.as_mut().and_then(Value::as_object_mut) {
        s.insert("picture".into(), json!(r.get::<_, bool>(11)?));
    }
    let movement: Option<Value> = r.get::<_, Option<String>>(12)?.and_then(|s| serde_json::from_str(&s).ok());
    let mut v = json!({ "id": r.get::<_, String>(1)?, "at": r.get::<_, i64>(2)?, "done": r.get::<_, bool>(3)?, "kind": r.get::<_, String>(4)?,
        "about": r.get::<_, Option<String>>(5)?, "exercise": r.get::<_, Option<String>>(6)?, "moment": r.get::<_, Option<f64>>(7)?,
        "text": r.get::<_, String>(8)?, "app": serde_json::from_str::<Value>(&app).unwrap_or_default(), "seen": seen, "nameless": r.get::<_, bool>(13)? });
    if let (Some(m), Some(v)) = (movement, v.as_object_mut()) {
        v.insert("movement".into(), m);
    }
    Ok(v)
}
async fn own(State(app): S, p: Person) -> Answer {
    app.db
        .run(move |t| {
            let list: Vec<Value> = t
                .prepare(&format!("SELECT {COLUMNS} FROM feedback f WHERE f.user = ?1 ORDER BY f.n DESC"))?
                .query_map([&p.id], read)?
                .collect::<Result<_, _>>()?;
            let (list, more) = store::cut(list);
            // mayBeNameless: older servers refuse the field, so the app asks this first
            Ok(json!({ "feedback": list, "more": more, "mayBeNameless": true }))
        })
        .await
        .map(Json)
}
/// The phone chooses the id, so a message whose answer was lost can be sent again without becoming two.
async fn send(State(app): S, EvenEnded(p): EvenEnded, At(id): At<String>, Body(b): Body<Message>) -> Answer {
    if !(8..=64).contains(&id.len()) || !id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') {
        return Err(Fail::invalid("The id: 8 to 64 letters, digits or -"));
    }
    let mut m = b.checked()?;
    let picture = m.seen.as_mut().map(Seen::checked).transpose()?.flatten();
    // Withdrawing makes room again, so a day's limit alone would not stop a loop
    app.limits.count(format!("feedback {}", p.id), 30)?;
    let movement = m.movement.take().map(|v| movement::check(&v)).transpose()?;
    app.db.run(move |t| save(t, &p, &id, &m, movement.as_deref(), picture.as_deref())).await.map(Json)
}
fn find(t: &Transaction, user: &str, id: &str) -> Result<Option<Value>, Fail> {
    Ok(t.query_row(&format!("SELECT {COLUMNS} FROM feedback f WHERE f.user = ?1 AND f.id = ?2"), [user, id], read).optional()?)
}
fn save(t: &Transaction, p: &Person, id: &str, m: &Message, movement: Option<&str>, picture: Option<&[u8]>) -> Result<Value, Fail> {
    if let Some(sent) = find(t, &p.id, id)? {
        return Ok(sent);
    }
    if kept_since(t, Some(&p.id), now() - DAY)? >= A_DAY {
        return Err(Fail::invalid(format!("{A_DAY} messages were sent today already")));
    }
    if kept_since(t, Some(&p.id), 0)? >= KEPT
        && t.execute("DELETE FROM feedback WHERE n = (SELECT min(n) FROM feedback WHERE user = ?1 AND done = 1)", [&p.id])? == 0
    {
        return Err(Fail::invalid(format!("{KEPT} messages are waiting to be read")));
    }
    insert(t, Some(&p.id), id, m, movement)?;
    if let Some(jpeg) = picture {
        seen::keep(t, t.last_insert_rowid(), Some(&p.id), jpeg)?;
    }
    notice::feedback(t, &p.id, if m.nameless { "" } else { &p.name })?;
    find(t, &p.id, id)?.ok_or_else(Fail::not_found)
}
/// user: nobody for a report from outside.
fn kept_since(t: &Transaction, user: Option<&str>, since: i64) -> Result<i64, Fail> {
    Ok(t.query_row("SELECT count(*) FROM feedback WHERE user IS ?1 AND at > ?2", params![user, since], |r| r.get(0))?)
}
fn insert(t: &Transaction, user: Option<&str>, id: &str, m: &Message, movement: Option<&str>) -> Result<(), Fail> {
    t.execute(
        "INSERT INTO feedback (user, id, at, kind, about, exercise, moment, text, app, seen, movement, nameless) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![user, id, now(), m.kind.name(), m.about, m.exercise, m.moment, m.text, serde_json::to_string(&m.app)?, m.seen.as_ref().map(serde_json::to_string).transpose()?, movement, m.nameless],
    )?;
    Ok(())
}
async fn withdraw(State(app): S, p: Person, At(id): At<String>) -> Result<Response, Fail> {
    app.db.run(move |t| Ok(t.execute("DELETE FROM feedback WHERE user = ?1 AND id = ?2", [p.id, id])?)).await?;
    Ok(done())
}

#[derive(Deserialize)]
struct Which {
    before: Option<i64>,
    #[serde(default)]
    open: bool,
}
async fn all(State(app): S, p: Person, Asked(q): Asked<Which>) -> Answer {
    p.owner_only()?;
    app.db
        .run(move |t| {
            let waiting: i64 = t.query_row("SELECT count(*) FROM feedback WHERE done = 0", [], |r| r.get(0))?;
            let mut list: Vec<Value> = t
                .prepare(&format!(
                    "SELECT {COLUMNS}, u.name, f.user IS NULL FROM feedback f LEFT JOIN users u ON u.id = f.user
                     WHERE (?1 IS NULL OR f.n < ?1) AND (f.done = 0 OR NOT ?2) ORDER BY f.n DESC LIMIT 101"
                ))?
                .query_map(params![q.before, q.open], |r| {
                    let mut v = read(r)?;
                    if let Some(v) = v.as_object_mut() {
                        v.remove("id");
                        v.insert("n".into(), json!(r.get::<_, i64>(0)?));
                        v.insert("who".into(), json!(if r.get(13)? { None } else { r.get::<_, Option<String>>(14)? }));
                        if r.get(15)? {
                            v.insert("outside".into(), json!(true));
                        }
                    }
                    Ok(v)
                })?
                .collect::<Result<_, _>>()?;
            let more = list.len() > 100;
            list.truncate(100);
            let (list, cut) = store::cut(list);
            Ok(json!({ "feedback": list, "waiting": waiting, "more": more || cut }))
        })
        .await
        .map(Json)
}
#[derive(Deserialize)]
struct Mark {
    done: bool,
}
async fn mark(State(app): S, p: Person, At(n): At<i64>, Body(b): Body<Mark>) -> Result<Response, Fail> {
    p.owner_only()?;
    let found = app
        .db
        .run(move |t| {
            Ok(t.execute(
                "UPDATE feedback SET done = ?2, done_at = CASE WHEN ?2 THEN coalesce(done_at, ?3) END WHERE n = ?1",
                params![n, b.done, now()],
            )?)
        })
        .await?;
    if found == 0 { Err(Fail::not_found()) } else { Ok(done()) }
}
async fn remove(State(app): S, p: Person, At(n): At<i64>) -> Result<Response, Fail> {
    p.owner_only()?;
    app.db.run(move |t| Ok(t.execute("DELETE FROM feedback WHERE n = ?1", [n])?)).await?;
    Ok(done())
}
/// As text inside JSON, never as a file with an address of its own: a browser must not open what somebody else sent.
async fn picture(State(app): S, p: Person, At(n): At<i64>) -> Result<Response, Fail> {
    p.owner_only()?;
    app.db.answer(move |t| Ok(json!({ "picture": seen::picture(t, n)? }))).await
}
pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    outside::tidy(t)?;
    seen::tidy(t)
}
