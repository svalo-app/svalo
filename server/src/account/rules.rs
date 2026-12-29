//! What the owner decides for the whole server: who may invite new people.
use crate::{
    App, Body,
    shared::{
        auth::Person,
        db,
        fail::{Answer, Fail},
        time::now,
    },
};
use axum::{Json, extract::State};
use rusqlite::{Transaction, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::Arc;

type S = State<Arc<App>>;
/// Unused links one member can have at a time.
const MOST_LINKS: i64 = 5;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Inviting {
    Owner,
    Everyone,
}

/// Anything but a clear "everyone" means the owner alone.
pub fn get(t: &Transaction) -> Result<Inviting, Fail> {
    Ok(if db::meta(t, "inviting")?.as_deref() == Some("everyone") { Inviting::Everyone } else { Inviting::Owner })
}
/// Back to the owner alone also cancels the links that others made and nobody has used.
pub fn set(t: &Transaction, who: Inviting) -> Result<(), Fail> {
    db::set_meta(t, "inviting", if who == Inviting::Everyone { "everyone" } else { "owner" })?;
    if who == Inviting::Owner {
        t.execute("DELETE FROM invites WHERE kind = 'join' AND maker IN (SELECT id FROM users WHERE owner = 0)", [])?;
    }
    Ok(())
}
pub fn member_may_invite(t: &Transaction, member: &str) -> Result<(), Fail> {
    if get(t)? != Inviting::Everyone {
        return Err(Fail::forbidden("Only the owner of this server can invite people"));
    }
    let open: i64 =
        t.query_row("SELECT count(*) FROM invites WHERE kind = 'join' AND maker = ?1 AND expires > ?2", params![member, now()], |r| {
            r.get(0)
        })?;
    if open >= MOST_LINKS { Err(Fail::invalid("Too many of your invites are still unused")) } else { Ok(()) }
}

fn settings(t: &Transaction, hosted: bool) -> Result<Value, Fail> {
    Ok(json!({ "inviting": get(t)?, "hosted": hosted }))
}
pub async fn show(State(app): S, p: Person) -> Answer {
    p.owner_only()?;
    let hosted = app.config.hosted;
    app.db.run(move |t| settings(t, hosted)).await.map(Json)
}
#[derive(Deserialize)]
pub struct Change {
    inviting: Inviting,
}
pub async fn change(State(app): S, p: Person, Body(b): Body<Change>) -> Answer {
    p.owner_only()?;
    let hosted = app.config.hosted;
    if b.inviting == Inviting::Everyone {
        if hosted {
            return Err(Fail::forbidden("On a hosted server only its owner invites people"));
        }
        // Opens the door for others, so a forgotten open browser is not enough
        p.confirmed_as_owner()?;
    }
    app.db
        .run(move |t| {
            set(t, b.inviting)?;
            settings(t, hosted)
        })
        .await
        .map(Json)
}
