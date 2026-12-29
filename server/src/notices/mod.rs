//! The person's list of what others changed, with undo.
use crate::{
    App, At, Body, done,
    shared::{
        auth::{EvenPaused, Person},
        fail::{Answer, Fail},
        notice,
        time::{DAY, now},
    },
    sync::store::{self, Budget, Kind},
};
use axum::{
    Json, Router,
    extract::State,
    response::Response,
    routing::{get, post},
};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

type S = State<Arc<App>>;

pub fn routes() -> Router<Arc<App>> {
    Router::new().route("/notices", get(list)).route("/notices/read", post(read)).route("/notices/{id}/undo", post(undo))
}

/// `before` and `after` hold the template itself, so the app can say what changed without searching through versions.
async fn list(State(app): S, EvenPaused(p): EvenPaused) -> Answer {
    app.db.run(move |t| {
        type Row = (Value, Option<String>, Option<i64>, Option<i64>);
        let rows: Vec<Row> = t.prepare("SELECT id, at, read, undone, kind, who, template, template_name, rev_before, rev_after FROM notices WHERE user = ?1 ORDER BY id DESC LIMIT 100")?.query_map([&p.id], |r| {
            let template: Option<String> = r.get(6)?;
            let mut n = json!({ "id": r.get::<_, i64>(0)?, "at": r.get::<_, i64>(1)?, "read": r.get::<_, bool>(2)?, "undone": r.get::<_, bool>(3)?, "kind": r.get::<_, String>(4)?, "who": r.get::<_, String>(5)? });
            if let (Some(id), Some(n)) = (&template, n.as_object_mut()) { n.insert("template".into(), json!({ "id": id, "name": r.get::<_, Option<String>>(7)? })); }
            Ok((n, template, r.get(8)?, r.get(9)?))
        })?.collect::<Result<_, _>>()?;
        let body = |id: &Option<String>, rev: Option<i64>| -> Result<Option<Value>, Fail> {
            let (Some(id), Some(rev)) = (id, rev) else { return Ok(None) };
            store::body_at(t, &p.id, Kind::Template, id, rev)?.map(|b| Ok(serde_json::from_str(&b)?)).transpose()
        };
        let (mut size, mut notices) = (0, vec![]);
        for (mut n, template, before, after) in rows {
            if let (Some(n), Some(_)) = (n.as_object_mut(), after) { n.insert("before".into(), json!(body(&template, before)?)); n.insert("after".into(), json!(body(&template, after)?)); }
            size += n.to_string().len();
            if size > store::ANSWER && !notices.is_empty() { break; }
            notices.push(n);
        }
        Ok(json!({ "notices": notices }))
    }).await.map(Json)
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Read {
    up_to: i64,
}
async fn read(State(app): S, EvenPaused(p): EvenPaused, Body(b): Body<Read>) -> Result<Response, Fail> {
    app.db.run(move |t| Ok(t.execute("UPDATE notices SET read = 1 WHERE user = ?1 AND id <= ?2", params![p.id, b.up_to])?)).await?;
    Ok(done())
}
#[derive(Deserialize)]
struct Undo {
    #[serde(default)]
    again: bool,
}
async fn undo(State(app): S, p: Person, At(id): At<i64>, Body(b): Body<Undo>) -> Answer {
    app.db.run(move |t| take_back(t, &p, id, b.again)).await.map(Json)
}

/// Puts the template back to what it was before the coach's change. A template the coach made is removed.
fn take_back(t: &Transaction, p: &Person, id: i64, again: bool) -> Result<Value, Fail> {
    type Row = (bool, Option<String>, Option<String>, Option<String>, Option<i64>, Option<i64>);
    let row: Option<Row> = t
        .query_row(
            "SELECT undone, coach, template, template_name, rev_before, rev_after FROM notices WHERE id = ?1 AND user = ?2",
            params![id, p.id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
        )
        .optional()?;
    let Some((undone, Some(coach), Some(template), name, before, Some(after))) = row else { return Err(Fail::not_found()) };
    let now = store::get(t, &p.id, Kind::Template, &template)?.ok_or_else(Fail::not_found)?;
    if undone {
        return now.json();
    }
    if now.rev != after && !again {
        return Err(Fail::conflict("The template was changed again since").with(json!({ "current": now.json()? })));
    }
    let body = match before {
        Some(rev) => Some(store::body_at(t, &p.id, Kind::Template, &template, rev)?.ok_or_else(Fail::not_found)?),
        None => None,
    };
    store::write(t, &p.id, &mut Budget::own(t, &p.id, p.back())?, Kind::Template, &template, body.as_deref(), "me", None)?;
    t.execute("UPDATE notices SET undone = 1, read = 1 WHERE id = ?1", [id])?;
    notice::change_undone(t, &coach, (&p.id, &p.name), &template, name.as_deref().unwrap_or_default())?;
    store::get(t, &p.id, Kind::Template, &template)?.ok_or_else(Fail::not_found)?.json()
}
pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    t.execute("DELETE FROM notices WHERE at < ?1", [now() - 180 * DAY])?;
    Ok(())
}
