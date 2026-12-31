//! What the owner decides for the whole server: who may invite new people, and whether they hear about newer versions.
use crate::{
    App, Body, news,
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
        // A coach with an account can still use theirs
        t.execute("UPDATE invites SET n = NULL WHERE kind = 'coach' AND maker IN (SELECT id FROM users WHERE owner = 0)", [])?;
    }
    Ok(())
}
/// Before anything is made that lets a new person in. The owner needs a passkey for it, as for every step that opens the server.
pub fn may_invite(t: &Transaction, p: &Person) -> Result<(), Fail> {
    if p.owner {
        return p.confirmed_as_owner();
    }
    member_may_invite(t, &p.id)?;
    p.confirmed()
}
fn member_may_invite(t: &Transaction, member: &str) -> Result<(), Fail> {
    if get(t)? != Inviting::Everyone {
        return Err(Fail::forbidden("Only the owner of this server can invite people"));
    }
    let open: i64 =
        t.query_row("SELECT count(*) FROM invites WHERE n IS NOT NULL AND maker = ?1 AND expires > ?2", params![member, now()], |r| {
            r.get(0)
        })?;
    if open >= MOST_LINKS { Err(Fail::invalid("Too many of your invites are still unused")) } else { Ok(()) }
}

/// The unused links that somebody made: invites, and codes for a coach. Whoever is paused, signed out or gone lets nobody in.
pub fn end_links(t: &Transaction, maker: &str) -> Result<(), Fail> {
    t.execute("DELETE FROM invites WHERE maker = ?1", [maker])?;
    Ok(())
}

fn settings(t: &Transaction, app: &App) -> Result<Value, Fail> {
    let mut all = json!({ "inviting": get(t)?, "hosted": app.config.hosted });
    if let (Some(all), Some(news)) = (all.as_object_mut(), news::show(t, app.config.news.as_ref())?) {
        all.insert("news".into(), news);
    }
    Ok(all)
}
pub async fn show(State(app): S, p: Person) -> Answer {
    p.owner_only()?;
    let all = app.clone();
    app.db.run(move |t| settings(t, &all)).await.map(Json)
}
#[derive(Deserialize)]
pub struct Change {
    inviting: Option<Inviting>,
    /// Whether the owner hears about newer servers
    news: Option<bool>,
}
pub async fn change(State(app): S, p: Person, Body(b): Body<Change>) -> Answer {
    p.owner_only()?;
    if b.inviting.is_none() && b.news.is_none() {
        return Err(Fail::invalid("Say what to change"));
    }
    if b.news.is_some() && app.config.news.is_none() {
        return Err(Fail::invalid("This server is not set up to ask for newer versions"));
    }
    if b.inviting == Some(Inviting::Everyone) {
        if app.config.hosted {
            return Err(Fail::forbidden("On a hosted server only its owner invites people"));
        }
        // Opens the door for others, so a forgotten open browser is not enough
        p.confirmed_as_owner()?;
    }
    app.db
        .run(move |t| {
            if let Some(who) = b.inviting {
                set(t, who)?;
            }
            if let Some(on) = b.news {
                news::switch(t, on)?;
            }
            Ok(())
        })
        .await?;
    if b.news.is_some() {
        // Off means that no question goes out from now on, not from the next minute on
        news::look(&app).await;
    }
    let all = app.clone();
    app.db.run(move |t| settings(t, &all)).await.map(Json)
}
