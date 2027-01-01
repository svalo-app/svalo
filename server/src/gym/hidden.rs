//! People whose gyms and changes somebody does not want to see. They are named by a gym or a change, never by a person's name or
//! id, and they never learn of it. What was agreed about a gym stays the same for everybody.
use super::{Gym, S, edits, find};
use crate::{
    At, Body, done,
    shared::{
        auth::{EvenEnded, Person},
        fail::{Answer, Fail},
        secret,
        time::now,
    },
};
use axum::{Json, extract::State, response::Response};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeSet;

const MOST: i64 = 200;

#[derive(Deserialize)]
pub struct Whom {
    gym: String,
    edit: Option<String>,
}
pub async fn hide(State(app): S, EvenEnded(p): EvenEnded, Body(b): Body<Whom>) -> Answer {
    app.limits.count(format!("hide {}", p.id), 30)?;
    app.db
        .run(move |t| {
            let whose: Option<String> = match &b.edit {
                Some(e) => {
                    t.query_row("SELECT user FROM gym_edits WHERE gym = ?1 AND id = ?2", [&b.gym, e], |r| r.get(0)).optional()?.flatten()
                }
                None => edits::adder(t, &b.gym)?,
            };
            let whose = whose.ok_or_else(Fail::not_found)?;
            if whose == p.id {
                return Err(Fail::invalid("This was you"));
            }
            let there: Option<String> =
                t.query_row("SELECT id FROM gym_hidden WHERE user = ?1 AND against = ?2", [&p.id, &whose], |r| r.get(0)).optional()?;
            if let Some(id) = there {
                return Ok(json!({ "id": id }));
            }
            if t.query_row("SELECT count(*) FROM gym_hidden WHERE user = ?1", [&p.id], |r| r.get::<_, i64>(0))? >= MOST {
                return Err(Fail::invalid(format!("At most {MOST} people can be hidden")));
            }
            let id = secret::id()?;
            t.execute(
                "INSERT INTO gym_hidden (id, user, against, gym, at) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![id, p.id, whose, b.gym, now()],
            )?;
            Ok(json!({ "id": id }))
        })
        .await
        .map(Json)
}
pub async fn list(State(app): S, p: Person) -> Answer {
    let named = !app.config.hosted;
    app.db
        .run(move |t| {
            let rows: Vec<(String, i64, String, String)> = t
                .prepare("SELECT h.id, h.at, h.gym, u.name FROM gym_hidden h JOIN users u ON u.id = h.against WHERE h.user = ?1 ORDER BY h.at DESC, h.id")?
                .query_map([&p.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
                .collect::<Result<_, _>>()?;
            let mut list = vec![];
            for (id, at, gym, by) in rows {
                // What the owner took away is not read out here either
                let name = find(t, &gym)?.filter(|(g, _)| g.shut.is_none()).map(|(g, _)| g.name).unwrap_or_default();
                let mut v = json!({ "id": id, "at": at, "gym": name });
                if let Some(o) = v.as_object_mut().filter(|_| named) {
                    o.insert("by".into(), json!(by));
                }
                list.push(v);
            }
            Ok(json!({ "hidden": list }))
        })
        .await
        .map(Json)
}
pub async fn show_again(State(app): S, p: Person, At(id): At<String>) -> Result<Response, Fail> {
    app.db.run(move |t| Ok(t.execute("DELETE FROM gym_hidden WHERE user = ?1 AND id = ?2", [p.id, id])?)).await?;
    Ok(done())
}

/// The first change of a gym says who added it.
const FIRST: &str = "e.field = 'removed' AND e.was = 'true' AND e.n = (SELECT min(n) FROM gym_edits WHERE gym = e.gym)";
fn ids(t: &Transaction, sql: &str, user: &str) -> Result<BTreeSet<String>, Fail> {
    Ok(t.prepare(sql)?.query_map([user], |r| r.get(0))?.collect::<Result<_, _>>()?)
}
/// Shared gyms that this person added.
pub fn mine(t: &Transaction, user: &str) -> Result<BTreeSet<String>, Fail> {
    ids(t, &format!("SELECT e.gym FROM gym_edits e WHERE e.user = ?1 AND {FIRST}"), user)
}
/// Shared gyms added by somebody whom this person hides.
pub fn gyms(t: &Transaction, user: &str) -> Result<BTreeSet<String>, Fail> {
    ids(t, &format!("SELECT e.gym FROM gym_hidden h JOIN gym_edits e ON e.user = h.against WHERE h.user = ?1 AND {FIRST}"), user)
}
/// Leaves those out, but never one where the person trains or has trained: their history hangs on it.
pub fn without(t: &Transaction, user: &str, all: Vec<Gym>) -> Result<Vec<Gym>, Fail> {
    let hidden = gyms(t, user)?;
    if hidden.is_empty() {
        return Ok(all);
    }
    let mut trains = t.prepare(
        "SELECT 1 FROM records WHERE user = ?1 AND body IS NOT NULL AND ((kind = 'settings' AND id = 'me' AND json_extract(body, '$.gymId') = ?2)
           OR (kind = 'workout' AND json_extract(body, '$.gym') = ?2))",
    )?;
    let mut out = vec![];
    for g in all {
        if !hidden.contains(&g.id) || trains.exists([user, &g.id])? {
            out.push(g);
        }
    }
    Ok(out)
}
/// The same for a list that is already text, and marks what they added themselves.
pub fn as_they_see(gyms: Vec<Value>, hidden: &BTreeSet<String>, mine: &BTreeSet<String>) -> Vec<Value> {
    let has = |all: &BTreeSet<String>, g: &Value| g.get("id").and_then(Value::as_str).is_some_and(|id| all.contains(id));
    let mut left: Vec<Value> = gyms.into_iter().filter(|g| !has(hidden, g)).collect();
    for g in &mut left {
        if has(mine, g)
            && let Some(o) = g.as_object_mut()
        {
            o.insert("mine".into(), json!(true));
        }
    }
    left
}
