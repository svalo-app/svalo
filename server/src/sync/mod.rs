//! Keeps the phones of one person together. The rules for the app are in docs/api.md, section Sync.
mod run;
pub mod store;

use crate::{
    App, Asked, At, Body,
    shared::{
        auth::{EvenMoved, Person},
        db,
        fail::{Answer, Fail},
        notice,
    },
};
use axum::response::Response;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State},
    routing::{get, post},
};
use rusqlite::Transaction;
use serde::Deserialize;
use serde_json::{Value, json, value::RawValue};
use std::{collections::HashSet, sync::Arc};
use store::{Budget, Change, Kind, Pushed};

type S = State<Arc<App>>;
/// The oldest and the newest sync rules that this server speaks. When a new one comes, the one before stays for six months after
/// the Android file with the new one is out, and records are translated between them both ways: one person's phones can differ.
pub const KNOWN: [u32; 2] = [1, 1];

pub fn routes() -> Router<Arc<App>> {
    Router::new() // Read only for a signed-in person, everything else has a much smaller limit
        .route("/sync", post(sync).layer(DefaultBodyLimit::max(4 << 20)))
        .route("/records/count", get(count))
        .route("/records/deleted", get(deleted))
        .route("/records/restore", post(restore_deleted))
        .route("/records/{kind}/{id}/versions", get(versions))
        .route("/records/{kind}/{id}/restore", post(restore))
}

/// Read first: a newer or older message may look different in everything else.
#[derive(Deserialize)]
struct Rules {
    v: u32,
}
#[derive(Deserialize)]
struct Outer {
    v: u32,
    #[serde(default)]
    cursor: Option<String>,
    #[serde(default)]
    changes: Vec<Box<RawValue>>,
    /// The shared gyms this phone wants. Missing in older apps: all of them.
    #[serde(default)]
    gyms: Option<Vec<String>>,
}

/// A change without a body deletes.
#[derive(Deserialize)]
struct Takes {
    #[serde(default)]
    body: Option<serde::de::IgnoredAny>,
}

/// Where a phone stands: the database's timeline, its place in the person's records, and in the shared gyms.
struct Cursor {
    rev: i64,
    gyms: i64,
}
impl Cursor {
    fn read(text: Option<&str>, epoch: &str, now: &Cursor) -> Option<Cursor> {
        let mut words = text?.split('.');
        let (e, rev, gyms) = (words.next()?, words.next()?.parse().ok()?, words.next()?.parse().ok()?);
        (e == epoch && rev <= now.rev && gyms <= now.gyms).then_some(Cursor { rev, gyms })
    }
}

/// Who has to be updated, if these rules are none of the `known` ones.
fn speaks(v: u32, [oldest, newest]: [u32; 2]) -> Result<(), Fail> {
    let who = match v {
        _ if v < oldest => Fail::update_app(),
        _ if v > newest => Fail::update_server(),
        _ => return Ok(()),
    };
    Err(who.with(json!({ "sync": [oldest, newest] })))
}
async fn sync(State(app): S, EvenMoved(p): EvenMoved, Body(b): Body<Box<RawValue>>) -> Result<Response, Fail> {
    let odd = |e: serde_json::Error| Fail::invalid(e.to_string());
    speaks(serde_json::from_str::<Rules>(b.get()).map_err(odd)?.v, KNOWN)?;
    let whole: Outer = serde_json::from_str(b.get()).map_err(odd)?;
    drop(b);
    let b = whole;
    if b.changes.len() > 500 {
        return Err(Fail::invalid("At most 500 changes at once"));
    }
    if b.gyms.as_ref().is_some_and(|g| g.len() > 100) {
        return Err(Fail::invalid("At most 100 gyms at once"));
    }
    let only_throws_away =
        || p.may_throw_away() && b.changes.iter().all(|c| serde_json::from_str::<Takes>(c.get()).is_ok_and(|c| c.body.is_none()));
    if !b.changes.is_empty() && !only_throws_away() {
        p.still_here()?;
    }
    let (p, b) = (Arc::new(p), Arc::new(b));
    let (person, all) = (p.clone(), b.clone());
    match app.db.answer(move |t| both_ways(t, &person, &all, false)).await {
        // Nothing was saved. The deletions still are, or a full person could never make room
        Err(full) if full.is_full() => {
            app.db.run(move |t| both_ways(t, &p, &b, true)).await?;
            Err(full)
        }
        answer => answer,
    }
}
fn both_ways(t: &Transaction, p: &Person, b: &Outer, only_deletions: bool) -> Result<Value, Fail> {
    // Decided before anything is saved: saving moves the end, and an old place could look right again
    let epoch = db::meta(t, "epoch")?.unwrap_or_default();
    let start = Cursor { rev: store::seq(t, &p.id)?, gyms: crate::gym::seq(t)? };
    let known = Cursor::read(b.cursor.as_deref(), &epoch, &start);
    let resend = known.is_none() && b.cursor.is_some();
    let mut budget = Budget::own(t, &p.id, p.back())?;
    let mut own = HashSet::new();
    let (mut results, mut conflicts, mut cut) = (vec![], 0, false);
    for c in &b.changes {
        // Small changes can meet large records. The phone sends again what has no result
        if conflicts > store::ANSWER {
            cut = true;
            break;
        }
        // Unfolded it takes up to a hundred times the memory, so its size is asked first. Twice, for text written with \u
        if c.get().len() > 2 * store::LARGEST {
            results.push(json!({ "ok": false, "code": "invalid", "message": "The record is larger than 256 KB" }));
            continue;
        }
        // One bad change must not hold up the others
        let result = serde_json::from_str::<Change>(c.get()).map_err(|e| Fail::invalid(e.to_string())).and_then(|mut c| {
            if only_deletions && c.body.is_some() {
                return Ok(Pushed::Saved(0));
            }
            // Numbers from a timeline this database does not know could match by chance and hide a conflict
            if resend {
                c.base = 0;
            }
            store::push(t, &p.id, &p.session, &mut budget, c)
        });
        results.push(match result {
            Ok(Pushed::Saved(rev)) => {
                own.insert(rev);
                json!({ "ok": true, "rev": rev })
            }
            Ok(Pushed::Outdated(current)) => {
                conflicts += current.body.as_ref().map_or(0, String::len);
                json!({ "ok": false, "code": "conflict", "current": current.json()? })
            }
            Err(e) if e.code == "invalid" && !e.is_full() => json!({ "ok": false, "code": "invalid", "message": e.message }),
            Err(e) => return Err(e),
        });
    }
    let end = store::seq(t, &p.id)?;
    let from = known.unwrap_or(Cursor { rev: 0, gyms: 0 });
    let (records, rev) = store::since(t, &p.id, from.rev, end, &own)?;
    let (gyms, gyms_rev, more_gyms) = crate::gym::since(t, &p.id, from.gyms, b.gyms.as_deref())?;
    Ok(json!({
        "v": b.v, "results": results, "records": records, "gyms": gyms,
        "cursor": format!("{epoch}.{rev}.{gyms_rev}"), "more": rev < end || more_gyms || cut, "resend": resend,
        "notices": notice::unread(t, &p.id)?, "proposals": crate::ai::proposals::open(t, &p.id)?,
    }))
}

/// How many of each kind there are, without deleted ones. A phone that took everything along compares.
async fn count(State(app): S, p: Person) -> Answer {
    app.db.run(move |t| store::count(t, &p.id)).await.map(Json)
}
async fn versions(State(app): S, p: Person, At((kind, id)): At<(Kind, String)>) -> Result<Response, Fail> {
    app.db.answer(move |t| Ok(json!({ "versions": store::versions(t, &p.id, kind, &id)? }))).await
}
#[derive(Deserialize)]
struct Restore {
    rev: i64,
}
async fn restore(State(app): S, p: Person, At((kind, id)): At<(Kind, String)>, Body(b): Body<Restore>) -> Answer {
    app.db.run(move |t| restore_to(t, &p, kind, &id, b.rev)).await.map(Json)
}
#[derive(Deserialize)]
struct Which {
    #[serde(default)]
    kind: Option<Kind>,
    #[serde(default)]
    before: Option<i64>,
}
/// What the person deleted and can still get back, so that any of their devices can offer it.
async fn deleted(State(app): S, p: Person, Asked(q): Asked<Which>) -> Result<Response, Fail> {
    app.db
        .answer(move |t| {
            let (list, more) = store::deleted(t, &p.id, q.kind, q.before)?;
            Ok(json!({ "deleted": list, "more": more }))
        })
        .await
}
#[derive(Deserialize)]
struct Gone {
    kind: Kind,
    id: String,
}
#[derive(Deserialize)]
struct RestoreAll {
    records: Vec<Gone>,
}
/// Brings many back in one step, all or none. One that exists is left as it is, so a repeat is harmless and nothing newer is lost.
async fn restore_deleted(State(app): S, p: Person, Body(b): Body<RestoreAll>) -> Answer {
    if b.records.len() > 500 {
        return Err(Fail::invalid("At most 500 records at once"));
    }
    app.db
        .run(move |t| {
            let (mut results, mut budget) = (vec![], Budget::own(t, &p.id, p.back())?);
            for r in &b.records {
                results.push(match store::undelete(t, &p.id, &mut budget, r.kind, &r.id)? {
                    Some(rev) => json!({ "ok": true, "rev": rev }),
                    None => json!({ "ok": false, "code": "not_found" }),
                });
            }
            Ok(json!({ "results": results }))
        })
        .await
        .map(Json)
}
fn restore_to(t: &Transaction, p: &Person, kind: Kind, id: &str, rev: i64) -> Result<Value, Fail> {
    let user = p.id.as_str();
    let body = store::body_at(t, user, kind, id, rev)?.ok_or_else(Fail::not_found)?;
    store::write(t, user, &mut Budget::own(t, user, p.back())?, kind, id, Some(&body), "me", None)?;
    store::get(t, user, kind, id)?.ok_or_else(Fail::not_found)?.json()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn says_who_is_too_old() {
        let said = |v| speaks(v, [2, 4]).err().map(|f| (f.code, f.extra));
        let known = Some(json!({ "sync": [2, 4] }));
        for v in 2..=4 {
            assert_eq!(said(v), None, "{v}");
        }
        assert_eq!([said(0), said(1)], [Some(("update_app", known.clone())), Some(("update_app", known.clone()))]);
        assert_eq!([said(5), said(u32::MAX)], [Some(("update_server", known.clone())), Some(("update_server", known))]);
    }
}
