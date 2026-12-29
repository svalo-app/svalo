//! A person's own connection to Hevy. The app compares, asks and undoes; the server only holds the key and passes on
//! the calls in this file. Neither a coach nor an AI gets here. Hevy's interface: https://api.hevyapp.com/docs
mod client;
mod sent;

use crate::{
    App, Asked, At, Body,
    shared::{
        auth::Person,
        fail::{Answer, Fail},
        notice,
        time::now,
    },
};
use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, header},
    response::{IntoResponse, Response},
    routing::{get, put},
};
pub use client::Client;
use client::{Call, Ended};
use rusqlite::{OptionalExtension, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;
use url::form_urlencoded::Serializer;

pub use sent::tidy;
type S = State<Arc<App>>;

pub fn routes() -> Router<Arc<App>> {
    Router::new()
        .route("/hevy", get(show).put(connect).delete(disconnect))
        .route("/hevy/workouts", get(workouts).post(add))
        .route("/hevy/workouts/{id}", put(replace))
        .route("/hevy/events", get(events))
        .route("/hevy/exercises", get(exercises))
}

async fn key(app: &App, user: &str) -> Result<Option<String>, Fail> {
    let id = user.to_owned();
    let sealed: Option<Vec<u8>> =
        app.db.run(move |t| Ok(t.query_row("SELECT sealed FROM hevy_keys WHERE user = ?1", [id], |r| r.get(0)).optional()?)).await?;
    sealed.map_or(Ok(None), |s| app.vault.open(user, &s))
}
/// What every call to Hevy begins with. Switched off, the addresses do not exist.
async fn ready(app: &App, p: &Person) -> Result<String, Fail> {
    if !app.hevy.on() {
        return Err(Fail::not_found());
    }
    app.limits.count(format!("hevy {}", p.id), 120)?;
    key(app, &p.id).await?.ok_or_else(Fail::hevy_key)
}
fn passed_on(json: String) -> Response {
    ([(header::CONTENT_TYPE, "application/json")], json).into_response()
}

async fn show(State(app): S, p: Person) -> Answer {
    let on = app.hevy.on();
    Ok(Json(json!({ "available": on, "connected": on && key(&app, &p.id).await?.is_some() })))
}
#[derive(Deserialize)]
struct Key {
    key: String,
}
async fn connect(State(app): S, p: Person, Body(b): Body<Key>) -> Answer {
    if !app.hevy.on() {
        return Err(Fail::not_found());
    }
    // It would go on after "This wasn't me", and what the person sends would reach a stranger
    p.settled()?;
    app.limits.count(format!("hevy key {}", p.id), 5)?;
    let key = b.key.trim().to_owned();
    if !(16..=200).contains(&key.len()) || !key.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_') {
        return Err(Fail::hevy_key());
    }
    app.hevy.call(&key, Call::Get("workouts/count".into())).await.map_err(Ended::fail)?;
    let sealed = app.vault.seal(&p.id, &key)?;
    app.db
        .run(move |t| {
            t.execute(
                "INSERT INTO hevy_keys VALUES (?1, ?2, ?3) ON CONFLICT (user) DO UPDATE SET sealed = ?2, since = ?3",
                params![p.id, sealed, now()],
            )?;
            // With a stranger's key in here, what the person sends would land in the stranger's account
            let device: String = t.query_row("SELECT device FROM sessions WHERE id = ?1", [&p.session], |r| r.get(0))?;
            notice::tell(t, &p.id, "hevy_connected", &device)?;
            Ok(json!({ "available": true, "connected": true }))
        })
        .await
        .map(Json)
}
/// Also works while Hevy is switched off: nobody's key may be stuck here.
async fn disconnect(State(app): S, p: Person) -> Answer {
    let on = app.hevy.on();
    app.db
        .run(move |t| {
            t.execute("DELETE FROM hevy_keys WHERE user = ?1", [&p.id])?;
            // What was sent stays noted for its day, without the content: a repeat must not make a second workout
            t.execute("UPDATE hevy_sent SET answer = NULL WHERE user = ?1", [&p.id])?;
            Ok(json!({ "available": on, "connected": false }))
        })
        .await
        .map(Json)
}

#[derive(Deserialize)]
struct Page {
    #[serde(default = "first")]
    page: u32,
    #[serde(default)]
    since: Option<String>,
}
fn first() -> u32 {
    1
}
async fn list(app: &App, p: &Person, what: &str, page: u32, more: &[(&str, &str)]) -> Result<Response, Fail> {
    if !(1..=100_000).contains(&page) {
        return Err(Fail::invalid("page: a number from 1"));
    }
    let key = ready(app, p).await?;
    let query = Serializer::new(String::new()).append_pair("page", &page.to_string()).extend_pairs(more).finish();
    app.hevy.call(&key, Call::Get(format!("{what}?{query}"))).await.map(passed_on).map_err(Ended::fail)
}
async fn workouts(State(app): S, p: Person, Asked(q): Asked<Page>) -> Result<Response, Fail> {
    list(&app, &p, "workouts", q.page, &[("pageSize", "10")]).await
}
async fn exercises(State(app): S, p: Person, Asked(q): Asked<Page>) -> Result<Response, Fail> {
    list(&app, &p, "exercise_templates", q.page, &[("pageSize", "100")]).await
}
async fn events(State(app): S, p: Person, Asked(q): Asked<Page>) -> Result<Response, Fail> {
    let since = q.since.unwrap_or_else(|| "1970-01-01T00:00:00Z".into());
    if since.len() > 40 || !since.bytes().all(|c| c.is_ascii_digit() || b"TZ:.+-".contains(&c)) {
        return Err(Fail::invalid("since: a time like 2026-12-24T09:00:00Z"));
    }
    list(&app, &p, "workouts/events", q.page, &[("pageSize", "10"), ("since", &since)]).await
}

/// Exactly the one field that Hevy takes, so nothing else can be passed on by mistake.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Sending {
    workout: serde_json::Map<String, Value>,
}
impl Sending {
    fn text(self) -> String {
        json!({ "workout": self.workout }).to_string()
    }
}
async fn replace(State(app): S, p: Person, At(id): At<String>, Body(b): Body<Sending>) -> Result<Response, Fail> {
    // Only characters that cannot lead to another address
    if id.is_empty() || id.len() > 64 || !id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') {
        return Err(Fail::not_found());
    }
    let key = ready(&app, &p).await?;
    app.hevy.call(&key, Call::Put(format!("workouts/{id}"), b.text())).await.map(passed_on).map_err(Ended::fail)
}
async fn add(State(app): S, p: Person, headers: HeaderMap, Body(b): Body<Sending>) -> Result<Response, Fail> {
    let repeat = headers.get("idempotency-key").and_then(|v| v.to_str().ok()).unwrap_or_default().to_owned();
    if !(8..=100).contains(&repeat.len()) || !repeat.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_') {
        return Err(Fail::invalid("The header Idempotency-Key is needed: 8 to 100 letters, digits, - or _"));
    }
    let key = ready(&app, &p).await?;
    // On its own, so that it is noted to the end even when the phone hangs up in between
    tokio::spawn(async move {
        let _turn = p.turn;
        sent::once(&app, &key, &p.id, &repeat, b.text()).await
    })
    .await
    .map_err(|_| Fail::server("sending to Hevy stopped unexpectedly"))?
    .map(passed_on)
}
