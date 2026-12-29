//! Friends see on which days you trained, and nothing else. Only people who show theirs see the others'.
use crate::{
    App, Body,
    shared::{
        auth::Person,
        fail::{Answer, Fail},
        secret,
        time::{DAY, MINUTE, now, utc},
    },
};
use axum::{Json, Router, extract::State, routing::get};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::BTreeSet, sync::Arc};

type S = State<Arc<App>>;
/// Today and the 27 days before.
const DAYS: i64 = 28;

pub fn routes() -> Router<Arc<App>> {
    Router::new().route("/friends", get(show).patch(change))
}

async fn show(State(app): S, p: Person) -> Answer {
    if app.config.hosted {
        return Ok(Json(json!({ "available": false, "sharing": false, "friends": [] })));
    }
    app.db.run(move |t| seen_by(t, &p.id)).await.map(Json)
}
#[derive(Deserialize)]
struct Change {
    /// Left out, it stays as it is: a new offset must not switch on again what another device has just switched off.
    sharing: Option<bool>,
    offset: Option<i64>,
}
async fn change(State(app): S, p: Person, Body(b): Body<Change>) -> Answer {
    // On a hosted server people do not know each other
    if app.config.hosted {
        return Err(Fail::not_found());
    }
    if b.offset.is_some_and(|m| !(-12 * 60..=14 * 60).contains(&m)) {
        return Err(Fail::invalid("offset: minutes from UTC, -720 to 840"));
    }
    if b.sharing.is_none() && b.offset.is_none() {
        return Err(Fail::invalid("sharing or offset"));
    }
    app.db
        .run(move |t| {
            match b.sharing {
                Some(true) => t.execute(
                    "INSERT INTO friends VALUES (?1, ?2, coalesce(?3, 0), ?4) ON CONFLICT (user) DO UPDATE SET minutes = coalesce(?3, minutes)",
                    params![p.id, secret::id()?, b.offset, now()],
                )?,
                Some(false) => t.execute("DELETE FROM friends WHERE user = ?1", [&p.id])?,
                None => t.execute("UPDATE friends SET minutes = coalesce(?2, minutes) WHERE user = ?1", params![p.id, b.offset])?,
            };
            seen_by(t, &p.id)
        })
        .await
        .map(Json)
}
fn seen_by(t: &Transaction, user: &str) -> Result<Value, Fail> {
    let sharing = t.query_row("SELECT 1 FROM friends WHERE user = ?1", [user], |_| Ok(())).optional()?.is_some();
    let mut friends = vec![];
    if sharing {
        let others: Vec<(String, String, String, i64)> = t
            .prepare("SELECT f.user, f.id, u.name, f.minutes FROM friends f JOIN users u ON u.id = f.user WHERE f.user <> ?1 ORDER BY u.name, f.id")?
            .query_map([user], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<Result<_, _>>()?;
        for (other, id, name, minutes) in others {
            friends.push(json!({ "id": id, "name": name, "days": days(t, &other, minutes)? }));
        }
    }
    Ok(json!({ "available": true, "sharing": sharing, "friends": friends }))
}
/// The person's own days with a workout, the newest first.
fn days(t: &Transaction, user: &str, minutes: i64) -> Result<Vec<String>, Fail> {
    let day = |at: i64| at.saturating_add(minutes * MINUTE).div_euclid(DAY);
    let (today, at) = (day(now()), now());
    // A workout is saved here after it began, so older records need not be opened
    let starts: Vec<f64> = t
        .prepare(
            "SELECT json_extract(body, '$.start') FROM records WHERE user = ?1 AND kind = 'workout' AND body IS NOT NULL AND at > ?2
             AND json_type(body, '$.start') IN ('integer', 'real') AND coalesce(json_type(body, '$.sample'), 'false') <> 'true'",
        )?
        .query_map(params![user, at - (DAYS + 2) * DAY], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    let found: BTreeSet<i64> = starts.iter().map(|s| day(*s as i64)).filter(|d| (today - DAYS + 1..=today).contains(d)).collect();
    Ok(found.iter().rev().filter_map(|d| utc(d * DAY).split(' ').next().map(str::to_owned)).collect())
}
