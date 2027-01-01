//! Reports about a shared gym or a change to it. They go to the owner of this server and to nobody else, and nobody is told who
//! sent one. The owner can take the thing back at once, without a second person.
use super::{Field, Gym, S, edits, find};
use crate::{
    Asked, At, Body, done,
    shared::{
        auth::{EvenEnded, Person},
        fail::{Answer, Fail},
        notice, text,
        time::{DAY, now},
    },
    sync::store,
};
use axum::{Json, extract::State, response::Response};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};

const A_DAY: i64 = 20;
/// Kept of one person. After that, the oldest that the owner is done with make room.
const KEPT: i64 = 100;
const LONGEST: usize = 500;
/// It can hold something about another person, so it does not stay. The privacy page promises both.
const AFTER_DONE: i64 = 30 * DAY;
const LONGEST_KEPT: i64 = 365 * DAY;
const PAGE: usize = 100;

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Why {
    Offensive,
    /// Somebody's home, or something about a person
    Private,
    False,
    Ad,
    Other,
}
impl Why {
    fn name(self) -> &'static str {
        match self {
            Why::Offensive => "offensive",
            Why::Private => "private",
            Why::False => "false",
            Why::Ad => "ad",
            Why::Other => "other",
        }
    }
}
#[derive(Deserialize)]
pub struct Report {
    gym: String,
    edit: Option<String>,
    why: Why,
    #[serde(default)]
    text: String,
}
/// The phone chooses the id, so a report whose answer was lost can be sent again without becoming two.
pub async fn send(State(app): S, EvenEnded(p): EvenEnded, At(id): At<String>, Body(mut b): Body<Report>) -> Result<Response, Fail> {
    if !(8..=64).contains(&id.len()) || !id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') {
        return Err(Fail::invalid("The id: 8 to 64 letters, digits or -"));
    }
    b.text = text::block("The text", &b.text, LONGEST)?;
    if b.why == Why::Other && b.text.is_empty() {
        return Err(Fail::invalid("The text is empty"));
    }
    app.limits.count(format!("gym report {}", p.id), 30)?;
    app.db.run(move |t| save(t, &p, &id, &b)).await?;
    Ok(done())
}
fn save(t: &Transaction, p: &Person, id: &str, b: &Report) -> Result<(), Fail> {
    // Also when the same person reported the same thing already and nobody has looked yet
    let there = "SELECT EXISTS (SELECT 1 FROM gym_reports WHERE user = ?1 AND (id = ?2 OR (done = 0 AND gym = ?3 AND edit IS ?4)))";
    if t.query_row(there, params![p.id, id, b.gym, b.edit], |r| r.get(0))? {
        return Ok(());
    }
    let (gym, _) = find(t, &b.gym)?.filter(|(g, _)| g.shut.is_none()).ok_or_else(Fail::not_found)?;
    if let Some(edit) = &b.edit
        && !t.query_row("SELECT EXISTS (SELECT 1 FROM gym_edits WHERE gym = ?1 AND id = ?2)", [&gym.id, edit], |r| r.get(0))?
    {
        return Err(Fail::not_found());
    }
    let since =
        |at: i64| t.query_row("SELECT count(*) FROM gym_reports WHERE user = ?1 AND at > ?2", params![p.id, at], |r| r.get::<_, i64>(0));
    if since(now() - DAY)? >= A_DAY {
        return Err(Fail::invalid(format!("{A_DAY} reports were sent today already")));
    }
    if since(0)? >= KEPT
        && t.execute("DELETE FROM gym_reports WHERE n = (SELECT min(n) FROM gym_reports WHERE user = ?1 AND done = 1)", [&p.id])? == 0
    {
        return Err(Fail::invalid(format!("{KEPT} reports are waiting to be read")));
    }
    t.execute(
        "INSERT INTO gym_reports (user, id, at, gym, edit, why, text) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![p.id, id, now(), gym.id, b.edit, b.why.name(), b.text],
    )?;
    // Older apps show it as feedback. No name: the owner is not told who it was
    notice::feedback(t, &p.id, "")
}

#[derive(Deserialize)]
pub struct Which {
    before: Option<i64>,
}
pub async fn all(State(app): S, p: Person, Asked(q): Asked<Which>) -> Answer {
    p.owner_only()?;
    app.db
        .run(move |t| {
            let waiting: i64 = t.query_row("SELECT count(*) FROM gym_reports WHERE done = 0", [], |r| r.get(0))?;
            // Open ones first, then the newest. The next page begins after the report `before`, wherever that one stands
            let rows: Vec<i64> = t
                .prepare(
                    "SELECT n FROM gym_reports WHERE ?1 IS NULL
                       OR (done, -n) > (coalesce((SELECT done FROM gym_reports WHERE n = ?1), 1), -?1) ORDER BY done, n DESC LIMIT ?2",
                )?
                .query_map(params![q.before, 101], |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            let list = rows.iter().take(PAGE).map(|n| read(t, *n)).collect::<Result<Vec<_>, _>>()?;
            let (list, cut) = store::cut(list);
            Ok(json!({ "reports": list, "waiting": waiting, "more": rows.len() > PAGE || cut }))
        })
        .await
        .map(Json)
}
fn read(t: &Transaction, n: i64) -> Result<Value, Fail> {
    let (mut v, id, edit) = t.query_row("SELECT at, done, why, text, gym, edit FROM gym_reports WHERE n = ?1", [n], |r| {
        let v = json!({ "n": n, "at": r.get::<_, i64>(0)?, "done": r.get::<_, bool>(1)?, "why": r.get::<_, String>(2)?, "text": r.get::<_, String>(3)? });
        Ok((v, r.get::<_, String>(4)?, r.get::<_, Option<String>>(5)?))
    })?;
    let (gym, _) = find(t, &id)?.ok_or_else(Fail::not_found)?;
    let whose = match &edit {
        Some(e) => t.query_row("SELECT user FROM gym_edits WHERE id = ?1", [e], |r| r.get(0)).optional()?.flatten(),
        None => edits::adder(t, &id)?,
    };
    let by: Option<String> =
        whose.map(|u: String| t.query_row("SELECT name FROM users WHERE id = ?1", [u], |r| r.get(0)).optional()).transpose()?.flatten();
    if let Some(o) = v.as_object_mut() {
        o.insert("gym".into(), about(&gym));
        o.insert("by".into(), json!(by));
        if let Some(e) = edit {
            o.insert("edit".into(), edits::one(t, &e)?);
        }
    }
    Ok(v)
}
fn about(g: &Gym) -> Value {
    json!({ "id": g.id, "name": g.name, "address": g.value(Field::Address, ""), "removed": g.removed, "mayRestore": g.shut.is_some() && !g.name.is_empty() })
}

#[derive(Deserialize)]
pub struct Mark {
    done: bool,
}
const DONE: &str = "UPDATE gym_reports SET done = ?1, done_at = CASE WHEN ?1 THEN coalesce(done_at, ?2) END WHERE";
pub async fn mark(State(app): S, p: Person, At(n): At<i64>, Body(b): Body<Mark>) -> Result<Response, Fail> {
    p.owner_only()?;
    let found = app.db.run(move |t| Ok(t.execute(&format!("{DONE} n = ?3"), params![b.done, now(), n])?)).await?;
    if found == 0 { Err(Fail::not_found()) } else { Ok(done()) }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum What {
    Undo,
    Remove,
    /// Takes the owner's own "remove" back. The report is open again
    Restore,
}
#[derive(Deserialize)]
pub struct Act {
    what: What,
}
pub async fn act(State(app): S, p: Person, At(n): At<i64>, Body(b): Body<Act>) -> Result<Response, Fail> {
    p.owner_only()?;
    let state = app.clone();
    app.db
        .run(move |t| {
            let (gym, edit): (String, Option<String>) = t
                .query_row("SELECT gym, edit FROM gym_reports WHERE n = ?1", [n], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()?
                .ok_or_else(Fail::not_found)?;
            // The same thing reported by several people is done for all of them
            match (b.what, edit) {
                (What::Undo, None) => return Err(Fail::invalid("This report is about the gym, not about a change")),
                (What::Undo, Some(e)) => {
                    edits::undo_as_owner(t, &state.catalog, &p.id, &gym, &e)?;
                    t.execute(&format!("{DONE} done = 0 AND gym = ?3 AND edit = ?4"), params![true, now(), gym, e])?;
                }
                (What::Remove, _) => {
                    edits::shut(t, &p.id, &gym)?;
                    t.execute(&format!("{DONE} done = 0 AND gym = ?3"), params![true, now(), gym])?;
                }
                (What::Restore, _) => {
                    edits::open_again(t, &p.id, &gym)?;
                    t.execute(&format!("{DONE} n = ?3"), params![false, now(), n])?;
                }
            }
            Ok(())
        })
        .await?;
    Ok(done())
}
pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    t.execute("DELETE FROM gym_reports WHERE at < ?1 OR (done = 1 AND done_at < ?2)", [now() - LONGEST_KEPT, now() - AFTER_DONE])?;
    Ok(())
}
