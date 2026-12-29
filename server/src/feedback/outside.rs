//! Reports from people without an account here: from an app that somebody built, or from somebody else's server. Only where the
//! settings open it, but taken back at any time. Anybody can write anything here, so little is taken, nothing of it is read out
//! again, and all of it goes by itself.
use super::{
    Message, S, insert, kept_since,
    redraw::redraw,
    seen::{self, LARGEST, Seen},
};
use crate::{
    App, At, Body, SMALL, done,
    exercise::movement,
    shared::{
        auth::Visitor,
        fail::Fail,
        notice,
        time::{DAY, HOUR, now},
    },
};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, FromRequest, Request, State},
    http::{HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::put,
};
use rusqlite::{OptionalExtension, Transaction, params};
use serde_json::{Value, json};
use std::{sync::Arc, time::Duration};
use tokio::sync::Semaphore;

/// Of one address. A gym shares one, so it is more than one person needs.
const A_MINUTE: u32 = 10;
const A_DAY: u32 = 30;
/// Of everybody together, and how many may lie here. About 25 KB each at most.
const ALL_A_DAY: i64 = 100;
const KEPT: i64 = 500;
/// Pictures, of one address and of everybody together. One more is left out, and its report is kept.
const PICTURES_A_DAY: u32 = 5;
const ALL_PICTURES_A_DAY: u32 = 40;
/// A picture as text, and the words with it.
const WITH_PICTURE: usize = LARGEST.div_ceil(3) * 4 + SMALL;
/// So long a request with a picture may take to arrive.
const ARRIVES: Duration = Duration::from_secs(30);
const PICTURE_KEPT: i64 = 30 * DAY;
const AFTER_DONE: i64 = 30 * DAY;
const LONGEST_KEPT: i64 = 365 * DAY;

/// Requests as large as a picture that may be under way at once, about 7 MB together, and pictures that are drawn at once.
pub struct Doors {
    large: Semaphore,
    drawing: Semaphore,
}
impl Default for Doors {
    fn default() -> Self {
        Doors { large: Semaphore::new(16), drawing: Semaphore::new(1) }
    }
}

pub fn open_routes() -> Router<Arc<App>> {
    Router::new()
        .route("/api/reports/{id}", put(send).delete(withdraw))
        .layer(DefaultBodyLimit::max(WITH_PICTURE))
        .layer(middleware::from_fn(from_anywhere))
}
/// Pages of any server may send here. No cookie or sign-in is ever looked at, so there is nothing that such a page could borrow.
async fn from_anywhere(request: Request, next: Next) -> Response {
    let asks = request.method() == Method::OPTIONS;
    let mut response = if asks { StatusCode::NO_CONTENT.into_response() } else { next.run(request).await };
    let h = response.headers_mut();
    h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    if asks {
        h.insert(header::ACCESS_CONTROL_ALLOW_METHODS, HeaderValue::from_static("PUT, DELETE"));
        h.insert(header::ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("content-type"));
        h.insert(header::ACCESS_CONTROL_MAX_AGE, HeaderValue::from_static("86400"));
    }
    response
}
/// The id is all that somebody needs to take a report back, so it has to be one that nobody guesses.
fn random(id: &str) -> Result<(), Fail> {
    if (32..=64).contains(&id.len()) && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') {
        Ok(())
    } else {
        Err(Fail::invalid("The id: 32 to 64 letters, digits or -, random"))
    }
}
/// Without a sign-in nothing large is taken in before it is known that there is room for it.
async fn read(app: &Arc<App>, request: Request) -> Result<Message, Fail> {
    let length = request.headers().get(header::CONTENT_LENGTH).and_then(|l| l.to_str().ok()?.parse::<usize>().ok());
    let _held = match length {
        Some(l) if l <= SMALL => None,
        _ => Some(app.reports.large.try_acquire().map_err(|_| Fail::too_many())?),
    };
    let whole = tokio::time::timeout(ARRIVES, Body::<Message>::from_request(request, app)).await;
    whole.map_err(|_| Fail::invalid("The request took too long"))?.map(|Body(b)| b)
}
/// The answer is the same for a repeated one. With a picture it also says if that was kept.
async fn send(State(app): S, visitor: Visitor, At(id): At<String>, request: Request) -> Result<Response, Fail> {
    if !app.config.open_reports {
        return Err(Fail::not_found());
    }
    visitor.limit(&app, "report", A_MINUTE)?;
    random(&id)?;
    let mut m = read(&app, request).await?.checked()?;
    let picture = m.seen.as_mut().map(Seen::checked).transpose()?.flatten();
    if picture.is_some() && !app.config.open_pictures {
        return Err(Fail::invalid("No pictures without an account"));
    }
    let movement = m.movement.take().map(|v| movement::check(&v)).transpose()?;
    app.days.count(format!("report {}", visitor.address()), A_DAY)?;
    let sent = picture.is_some();
    let picture = match picture {
        Some(file) => drawn_anew(&app, &visitor, file).await?,
        None => None,
    };
    let kept = app.db.run(move |t| save(t, &id, &m, movement.as_deref(), picture.as_deref())).await?;
    Ok(if sent { Json(json!({ "picture": kept })).into_response() } else { done() })
}
/// None: there were enough today.
async fn drawn_anew(app: &App, visitor: &Visitor, file: Vec<u8>) -> Result<Option<Vec<u8>>, Fail> {
    let mine = app.days.add(format!("report picture {}", visitor.address())) <= PICTURES_A_DAY;
    if !mine || app.days.add("report pictures".into()) > ALL_PICTURES_A_DAY {
        return Ok(None);
    }
    let wrong = || Fail::invalid("The picture could not be read");
    let _held = app.reports.drawing.acquire().await.map_err(Fail::server)?;
    // On a thread of its own: a file that makes the reader stumble ends that thread and nothing else
    let work = tokio::task::spawn_blocking(move || redraw(&file, seen::size(&file).ok_or_else(wrong)?, LARGEST));
    work.await.map_err(|_| wrong())?.map(Some)
}
/// If its picture is here, also for one that was here already.
fn save(t: &Transaction, id: &str, m: &Message, movement: Option<&str>, picture: Option<&[u8]>) -> Result<bool, Fail> {
    let has_picture = |n: i64| -> Result<bool, Fail> { Ok(t.prepare("SELECT 1 FROM feedback_pictures WHERE n = ?1")?.exists([n])?) };
    if let Some(n) = t.query_row("SELECT n FROM feedback WHERE user IS NULL AND id = ?1", [id], |r| r.get(0)).optional()? {
        return has_picture(n);
    }
    if kept_since(t, None, now() - DAY)? >= ALL_A_DAY {
        return Err(Fail::too_many());
    }
    if kept_since(t, None, 0)? >= KEPT
        && t.execute("DELETE FROM feedback WHERE n = (SELECT min(n) FROM feedback WHERE user IS NULL AND done = 1)", [])? == 0
    {
        return Err(Fail::too_many());
    }
    insert(t, None, id, m, movement)?;
    let n = t.last_insert_rowid();
    if let Some(jpeg) = picture {
        seen::keep(t, n, None, jpeg)?;
    }
    notice::feedback(t, "", "")?;
    has_picture(n)
}
/// Also after the entry was shut: that was promised when it was sent.
async fn withdraw(State(app): S, visitor: Visitor, At(id): At<String>) -> Result<Response, Fail> {
    visitor.limit(&app, "report", A_MINUTE)?;
    app.db.run(move |t| Ok(t.execute("DELETE FROM feedback WHERE user IS NULL AND id = ?1", [id])?)).await?;
    Ok(done())
}
/// After a flood: all that came in these last hours, read or not. Messages of people with an account stay.
pub fn drop_recent(t: &Transaction, hours: &str) -> Result<Value, Fail> {
    let hours = hours.parse::<u16>().ok().filter(|h| *h > 0).ok_or_else(|| Fail::invalid("How many hours back: a number from 1"))?;
    let gone = t.execute("DELETE FROM feedback WHERE user IS NULL AND at >= ?1", [now() - i64::from(hours) * HOUR])?;
    Ok(json!({ "deleted": gone }))
}
/// There is no account that these could go with, so the words go as well. Pictures go first.
pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    t.execute("DELETE FROM feedback_pictures WHERE n IN (SELECT n FROM feedback WHERE user IS NULL AND at < ?1)", [now() - PICTURE_KEPT])?;
    t.execute(
        "DELETE FROM feedback WHERE user IS NULL AND (at < ?1 OR (done = 1 AND done_at < ?2))",
        params![now() - LONGEST_KEPT, now() - AFTER_DONE],
    )?;
    Ok(())
}
