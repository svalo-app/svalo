//! What an AI suggests, waiting for the person. Accepting is a request of the person's app, an AI has no way to make it.
use super::tools::Wanted;
use crate::{
    App, At, Body,
    coach::merged,
    exercise::plan::Planned,
    shared::{
        auth::{Ai, Person},
        fail::{Answer, Fail},
        secret,
        time::now,
    },
    sync::store::{self, Budget, Kind},
};
use axum::{Json, extract::State};
use rusqlite::{OptionalExtension, Row, Transaction, params};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::sync::Arc;

type S = State<Arc<App>>;
const MOST_OPEN: i64 = 20;
/// Text of all proposals of a person. The oldest decided ones make room.
const ROOM: i64 = 2 << 20;
const COLUMNS: &str = "id, who, at, state, kind, template, base, name, gym, items, reason, detail";

struct Proposal {
    id: String,
    who: String,
    at: i64,
    state: String,
    kind: String,
    template: Option<String>,
    base: Option<i64>,
    name: String,
    gym: String,
    items: String,
    reason: String,
    detail: Option<String>,
}
impl Proposal {
    fn read(r: &Row) -> rusqlite::Result<Self> {
        Ok(Proposal {
            id: r.get(0)?,
            who: r.get(1)?,
            at: r.get(2)?,
            state: r.get(3)?,
            kind: r.get(4)?,
            template: r.get(5)?,
            base: r.get(6)?,
            name: r.get(7)?,
            gym: r.get(8)?,
            items: r.get(9)?,
            reason: r.get(10)?,
            detail: r.get(11)?,
        })
    }
    fn items(&self) -> Result<Vec<Planned>, Fail> {
        Ok(serde_json::from_str(&self.items)?)
    }
    fn json(&self) -> Result<Value, Fail> {
        let mut v = json!({ "id": self.id, "from": self.who, "at": self.at, "state": self.state, "kind": self.kind, "name": self.name, "gym": self.gym, "items": self.items()?, "reason": self.reason });
        if let (Some(t), Some(v)) = (&self.template, v.as_object_mut()) {
            v.insert("template".into(), json!(t));
        }
        if let (Some(d), Some(v)) = (&self.detail, v.as_object_mut()) {
            v.extend(serde_json::from_str::<Map<String, Value>>(d)?.into_iter().filter(|(_, x)| !x.is_null()));
        }
        Ok(v)
    }
}

pub fn open(t: &Transaction, user: &str) -> Result<i64, Fail> {
    Ok(t.prepare_cached("SELECT count(*) FROM proposals WHERE user = ?1 AND state = 'open'")?.query_row([user], |r| r.get(0))?)
}

/// Before a new one: not too many open, and the oldest decided ones make room.
fn room(t: &Transaction, ai: &Ai) -> Result<(), Fail> {
    if open(t, &ai.user)? >= MOST_OPEN {
        return Err(Fail::invalid(format!("{MOST_OPEN} proposals are waiting already. The person has to look at them first")));
    }
    t.execute(
        "DELETE FROM proposals WHERE user = ?1 AND state <> 'open' AND id NOT IN (SELECT id FROM
         (SELECT id, sum(octet_length(items) + octet_length(reason) + coalesce(octet_length(detail), 0)) OVER (ORDER BY state <> 'open', at DESC, id) AS size FROM proposals WHERE user = ?1) WHERE size <= ?2)",
        params![ai.user, ROOM],
    )?;
    Ok(())
}
/// The one thing an AI can write.
pub fn create(t: &Transaction, ai: &Ai, w: &Wanted) -> Result<String, Fail> {
    room(t, ai)?;
    let base = match &w.template {
        Some(id) => Some(
            store::get(t, &ai.user, Kind::Template, id)?
                .filter(|r| r.body.is_some())
                .ok_or_else(|| Fail::invalid("There is no template with this id. See list_templates"))?
                .rev,
        ),
        None => None,
    };
    let id = secret::id()?;
    t.execute("INSERT INTO proposals (id, user, who, connection, at, kind, template, base, name, gym, items, reason) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![id, ai.user, ai.name, ai.connection, now(), w.kind, w.template, base, w.name, w.gym, serde_json::to_string(&w.items)?, w.reason])?;
    Ok(id)
}
/// The same for machines of a gym. The items stay empty: older apps read them for every kind.
pub fn create_machine(t: &Transaction, ai: &Ai, name: &str, gym: &str, detail: &Value, reason: &str) -> Result<String, Fail> {
    room(t, ai)?;
    let id = secret::id()?;
    t.execute("INSERT INTO proposals (id, user, who, connection, at, kind, name, gym, items, reason, detail) VALUES (?1, ?2, ?3, ?4, ?5, 'machine', ?6, ?7, '[]', ?8, ?9)",
        params![id, ai.user, ai.name, ai.connection, now(), name, gym, reason, detail.to_string()])?;
    Ok(id)
}
/// An AI sees what became of its own proposals, not those of another one.
pub fn of_connection(t: &Transaction, ai: &Ai) -> Result<Vec<Value>, Fail> {
    Ok(t.prepare("SELECT id, name, kind, state FROM proposals WHERE user = ?1 AND connection = ?2 ORDER BY at DESC LIMIT 50")?
        .query_map(params![ai.user, ai.connection], |r| Ok(json!({ "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "kind": r.get::<_, String>(2)?, "state": r.get::<_, String>(3)? })))?.collect::<Result<_, _>>()?)
}

pub async fn list(State(app): S, p: Person) -> Answer {
    app.db
        .run(move |t| {
            let all = t
                .prepare(&format!("SELECT {COLUMNS} FROM proposals WHERE user = ?1 ORDER BY state <> 'open', at DESC LIMIT 100"))?
                .query_map([p.id], Proposal::read)?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(json!({ "proposals": all.iter().map(Proposal::json).collect::<Result<Vec<_>, _>>()? }))
        })
        .await
        .map(Json)
}
fn find(t: &Transaction, user: &str, id: &str) -> Result<Proposal, Fail> {
    t.query_row(&format!("SELECT {COLUMNS} FROM proposals WHERE id = ?1 AND user = ?2"), params![id, user], Proposal::read)
        .optional()?
        .ok_or_else(Fail::not_found)
}
fn decide(t: &Transaction, id: &str, state: &str) -> Result<(), Fail> {
    t.execute("UPDATE proposals SET state = ?1, decided = ?2 WHERE id = ?3", params![state, now(), id])?;
    Ok(())
}

#[derive(Deserialize)]
pub struct Accept {
    #[serde(default)]
    again: bool,
    /// The app has changed the gym itself, through the same edits as by hand (history, undo, offline).
    #[serde(default)]
    done: bool,
}
pub async fn accept(State(app): S, p: Person, At(id): At<String>, Body(b): Body<Accept>) -> Answer {
    app.db
        .run(move |t| {
            let w = find(t, &p.id, &id)?;
            if w.state != "open" {
                return Err(Fail::conflict("This proposal was decided already"));
            }
            // An app that does not know this kind has not shown what would change
            if w.kind == "machine" && !b.done {
                return Err(Fail::update_app());
            }
            let mut answer = json!({});
            if w.kind == "template" {
                // A new template gets the proposal's own id, so nothing that exists can be hit
                let template = w.template.clone().unwrap_or_else(|| w.id.clone());
                let there = store::get(t, &p.id, Kind::Template, &template)?;
                if there.as_ref().map(|r| r.rev) != w.base && !b.again {
                    return Err(Fail::conflict("The template was changed since this was proposed")
                        .with(json!({ "current": there.map(|r| r.json()).transpose()? })));
                }
                let body = merged(there.as_ref(), &template, &w.name, &w.items()?)?;
                store::write(t, &p.id, &mut Budget::own(t, &p.id, p.back())?, Kind::Template, &template, Some(&body), "ai", None)?;
                answer = json!({ "record": store::get(t, &p.id, Kind::Template, &template)?.ok_or_else(Fail::not_found)?.json()? });
            }
            decide(t, &id, "accepted")?;
            if let Some(a) = answer.as_object_mut() {
                a.insert("proposal".into(), find(t, &p.id, &id)?.json()?);
            }
            Ok(answer)
        })
        .await
        .map(Json)
}
pub async fn dismiss(State(app): S, p: Person, At(id): At<String>) -> Answer {
    app.db
        .run(move |t| {
            if find(t, &p.id, &id)?.state == "open" {
                decide(t, &id, "dismissed")?;
            }
            Ok(json!({ "proposal": find(t, &p.id, &id)?.json()? }))
        })
        .await
        .map(Json)
}
