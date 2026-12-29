//! Which AIs a person has let in.
use crate::{
    App, At, Body, done,
    shared::{
        auth::Person,
        fail::{Answer, Fail},
        secret,
        share::{Share, Switch},
        text,
        time::now,
    },
};
use axum::{Json, extract::State, response::Response};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

type S = State<Arc<App>>;

/// Adds one and returns its id. The person can have 20.
pub fn add(t: &Transaction, user: &str, name: &str, client: Option<&str>, share: Share) -> Result<String, Fail> {
    if t.query_row("SELECT count(*) FROM ai_connections WHERE user = ?1", [user], |r| r.get::<_, i64>(0))? >= 20 {
        return Err(Fail::invalid("20 connections are the most. Remove one first"));
    }
    let id = secret::id()?;
    t.execute(
        "INSERT INTO ai_connections (id, user, name, kind, client, history, weight, created) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![id, user, name, if client.is_some() { "app" } else { "key" }, client, share.history, share.weight, now()],
    )?;
    crate::shared::notice::tell(t, user, "ai_joined", name)?;
    Ok(id)
}
pub async fn list(State(app): S, p: Person) -> Answer {
    let url = app.config.mcp_url();
    app.db.run(move |t| {
        let list: Vec<Value> = t.prepare("SELECT id, name, kind, history, weight, created, used FROM ai_connections WHERE user = ?1 ORDER BY created")?
            .query_map([p.id], |r| Ok(json!({ "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "kind": r.get::<_, String>(2)?, "history": r.get::<_, bool>(3)?, "weight": r.get::<_, bool>(4)?, "created": r.get::<_, i64>(5)?, "used": r.get::<_, Option<i64>>(6)? })))?.collect::<Result<_, _>>()?;
        Ok(json!({ "url": url, "connections": list }))
    }).await.map(Json)
}
#[derive(Deserialize)]
pub struct NewKey {
    name: String,
    #[serde(flatten)]
    share: Share,
}
pub async fn new_key(State(app): S, p: Person, Body(b): Body<NewKey>) -> Answer {
    p.confirmed()?;
    let (name, share) = (text::line("The name", &b.name, 60)?, b.share.checked()?);
    app.db
        .run(move |t| {
            let (id, key) = (add(t, &p.id, &name, None, share)?, secret::token("svalo_ai_")?);
            t.execute("INSERT INTO ai_tokens (hash, connection, kind) VALUES (?1, ?2, 'key')", params![secret::hash(&key), id])?;
            Ok(json!({ "id": id, "key": key }))
        })
        .await
        .map(Json)
}
pub async fn switch(State(app): S, p: Person, At(id): At<String>, Body(b): Body<Switch>) -> Result<Response, Fail> {
    b.may(&p, None)?;
    app.db
        .run(move |t| {
            let had = t
                .query_row("SELECT history, weight FROM ai_connections WHERE id = ?1 AND user = ?2", params![id, p.id], |r| {
                    Ok(Share { history: r.get(0)?, weight: r.get(1)? })
                })
                .optional()?
                .ok_or_else(Fail::not_found)?;
            let s = b.after(had)?;
            t.execute("UPDATE ai_connections SET history = ?1, weight = ?2 WHERE id = ?3", params![s.history, s.weight, id])?;
            Ok(())
        })
        .await?;
    Ok(done())
}
pub async fn revoke(State(app): S, p: Person, At(id): At<String>) -> Result<Response, Fail> {
    let hit = app.db.run(move |t| Ok(t.execute("DELETE FROM ai_connections WHERE id = ?1 AND user = ?2", params![id, p.id])?)).await?;
    if hit == 0 { Err(Fail::not_found()) } else { Ok(done()) }
}
