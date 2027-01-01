//! The person's own account: seeing it, taking everything along, deleting it.
use crate::plan::{add, is_over, plan};
use crate::{
    App, Body,
    shared::{
        auth::{self, EvenPaused, Person},
        fail::{Answer, Fail},
        notice, secret, text,
        time::now,
    },
};
use axum::{
    Json,
    extract::State,
    http::header,
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use rusqlite::{OptionalExtension, Transaction, params, types::ValueRef};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

use super::{
    gone,
    later::{self, Step},
    moved,
    rules::{self, Inviting},
};

type S = State<Arc<App>>;

/// What the app shows about the account, seen from the sign-in with this token.
pub fn about(t: &Transaction, user: &str, token: &str) -> Result<Value, Fail> {
    let session: String = t.query_row("SELECT id FROM sessions WHERE hash = ?1", [secret::hash(token)], |r| r.get(0))?;
    about_session(t, user, &session)
}
pub fn about_session(t: &Transaction, user: &str, session: &str) -> Result<Value, Fail> {
    let (name, owner, paused): (String, bool, bool) =
        t.query_row("SELECT name, owner, paused IS NOT NULL FROM users WHERE id = ?1", [user], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    let at = now();
    let passkeys: Vec<Value> = t.prepare("SELECT p.id, p.name, p.created, p.used, r.id FROM passkeys p LEFT JOIN returns r ON r.id = p.back AND r.state = 'new' AND r.until > ?2 WHERE p.user = ?1 ORDER BY p.created")?
        .query_map(params![user, at], |r| Ok(json!({ "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "created": r.get::<_, i64>(2)?, "used": r.get::<_, Option<i64>>(3)?, "back": r.get::<_, Option<String>>(4)? })))?.collect::<Result<_, _>>()?;
    let devices: Vec<Value> = t.prepare("SELECT s.id, s.device, s.created, s.used, r.id FROM sessions s LEFT JOIN returns r ON r.id = s.back AND r.state = 'new' AND r.until > ?2 WHERE s.user = ?1 ORDER BY s.used DESC")?
        .query_map(params![user, at], |r| { let id: String = r.get(0)?; Ok(json!({ "current": id == session, "id": id, "name": r.get::<_, String>(1)?, "created": r.get::<_, i64>(2)?, "used": r.get::<_, i64>(3)?, "back": r.get::<_, Option<String>>(4)? })) })?.collect::<Result<_, _>>()?;
    // Those that can still be refused, and those that were and whose changes can still be put back
    let mut returns: Vec<Value> = vec![];
    let mut new = false;
    let mut q = t.prepare(
        "SELECT r.id, r.how, r.device, r.at, r.until, r.state = 'refused', coalesce(r.id = (SELECT back FROM sessions WHERE id = ?3), 0),
             (SELECT count(*) FROM return_records WHERE back = r.id) AS n
         FROM returns r WHERE r.user = ?1 AND (r.state = 'new' AND r.until > ?2 OR r.state = 'refused' AND n > 0) ORDER BY r.at",
    )?;
    let mut rows = q.query(params![user, at, session])?;
    while let Some(r) = rows.next()? {
        let mine: bool = r.get(6)?;
        new |= mine;
        returns.push(json!({ "id": r.get::<_, String>(0)?, "how": r.get::<_, String>(1)?, "device": r.get::<_, String>(2)?, "at": r.get::<_, i64>(3)?,
            "until": r.get::<_, i64>(4)?, "refused": r.get::<_, bool>(5)?, "mine": mine, "records": r.get::<_, i64>(7)? }));
    }
    let spare = t.query_row("SELECT created, doubtful, (SELECT id FROM returns r WHERE r.id = k.back AND r.state = 'new' AND r.until > ?2) FROM spare_keys k WHERE user = ?1 ORDER BY created DESC LIMIT 1", params![user, at],
        |r| Ok(json!({ "created": r.get::<_, i64>(0)?, "doubtful": r.get::<_, bool>(1)?, "back": r.get::<_, Option<String>>(2)? }))).optional()?;
    let email = t
        .query_row("SELECT address, since, shut FROM emails WHERE user = ?1", [user], |r| {
            let shut: i64 = r.get(2)?;
            Ok(json!({ "address": r.get::<_, String>(0)?, "since": r.get::<_, i64>(1)?, "shut": (shut > at).then_some(shut) }))
        })
        .optional()?;
    // Apart, because an app may fall over a step in `later` that it does not know
    let before = t
        .query_row("SELECT id, device, at, due FROM later WHERE user = ?1 AND what = 'password'", [user], |r| {
            Ok(json!({ "id": r.get::<_, String>(0)?, "device": r.get::<_, String>(1)?, "at": r.get::<_, i64>(2)?, "due": r.get::<_, i64>(3)? }))
        })
        .optional()?;
    let password = t.query_row("SELECT created, (SELECT id FROM returns r WHERE r.id = p.back AND r.state = 'new' AND r.until > ?2) FROM passwords p WHERE user = ?1 ORDER BY p.id DESC LIMIT 1", params![user, at],
        |r| Ok(json!({ "created": r.get::<_, i64>(0)?, "back": r.get::<_, Option<String>>(1)?, "before": before }))).optional()?;
    let google = t
        .query_row("SELECT since, shut FROM googles WHERE user = ?1", [user], |r| {
            let shut: i64 = r.get(1)?;
            Ok(json!({ "since": r.get::<_, i64>(0)?, "shut": (shut > at).then_some(shut) }))
        })
        .optional()?;
    let later: Vec<Value> = t
        .prepare(
            "SELECT id, what, arg, device, at, due FROM later WHERE user = ?1 AND what NOT IN ('password', 'moved', 'locked') ORDER BY due",
        )?
        .query_map([user], |r| {
            Ok(json!({ "id": r.get::<_, String>(0)?, "what": r.get::<_, String>(1)?, "arg": r.get::<_, String>(2)?,
                "device": r.get::<_, String>(3)?, "at": r.get::<_, i64>(4)?, "due": r.get::<_, i64>(5)? }))
        })?
        .collect::<Result<_, _>>()?;
    let recover = t
        .query_row(
            "SELECT coalesce(starts, 0), expires FROM invites WHERE kind = 'recover' AND user = ?1 AND stopped = 0 AND expires > ?2",
            params![user, at],
            |r| Ok(json!({ "starts": r.get::<_, i64>(0)?, "expires": r.get::<_, i64>(1)? })),
        )
        .optional()?;
    let moved = moved::about(t, user)?;
    let may_invite = !new && !is_over(t, user)? && moved.is_null() && (owner || !paused && rules::get(t)? == Inviting::Everyone);
    let mut all = json!({ "id": user, "name": name, "owner": owner, "paused": paused, "mayInvite": may_invite, "passkeys": passkeys, "devices": devices,
        "spareKey": spare, "returns": returns, "recover": recover, "email": email, "password": password, "google": google, "later": later, "moved": moved, "gymCare": crate::gym::rules::about(t, user)? });
    add(&mut all, plan().about(t, user)?);
    Ok(all)
}
pub async fn show(State(app): S, EvenPaused(p): EvenPaused) -> Answer {
    app.db.run(move |t| about_session(t, &p.id, &p.session)).await.map(Json)
}

#[derive(Deserialize)]
pub struct Rename {
    name: String,
}
pub async fn rename(State(app): S, p: Person, Body(b): Body<Rename>) -> Answer {
    let name = text::line("The name", &b.name, 40)?;
    app.db
        .run(move |t| {
            t.execute("UPDATE users SET name = ?1 WHERE id = ?2", params![name, p.id])?;
            about_session(t, &p.id, &p.session)
        })
        .await
        .map(Json)
}
pub async fn invite(State(app): S, p: Person) -> Answer {
    app.limits.count(format!("invite {}", p.id), 10)?;
    let config = app.config.clone();
    let (link, expires) = app
        .db
        .run(move |t| {
            rules::may_invite(t, &p)?;
            super::invite(t, &config, Some(&p.id), false)
        })
        .await?;
    Ok(Json(json!({ "link": link, "expires": expires })))
}
/// Everything that hangs on the person goes with them, the database does it by its references.
pub async fn leave(State(app): S, EvenPaused(p): EvenPaused) -> Result<Response, Fail> {
    p.confirmed()?;
    let all = app.clone();
    let waits = p.only_lent();
    app.db
        .run(move |t| {
            if waits {
                return later::put(t, &all, &p, Step::Leave);
            }
            delete(t, &p.id)?;
            // In here it also happens when the phone hangs up in the middle
            all.rooms.forget(&p.id);
            Ok(())
        })
        .await?;
    if waits {
        // It could be whoever holds the unlocked phone
        return Ok(Json(json!({ "waits": true })).into_response());
    }
    Ok(([(header::SET_COOKIE, auth::cookie(&app, None)?)], Json(json!({}))).into_response())
}
/// The caller ends the rooms, where there is a running server.
pub fn delete(t: &Transaction, user: &str) -> Result<(), Fail> {
    let name: String = t.query_row("SELECT name FROM users WHERE id = ?1", [user], |r| r.get(0))?;
    for person in t
        .prepare("SELECT person FROM coaches WHERE coach = ?1")?
        .query_map([user], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?
    {
        notice::tell(t, &person, "coach_left", &name)?;
    }
    rules::end_links(t, user)?;
    plan().leaves(t, user)?;
    t.execute("DELETE FROM users WHERE id = ?1", [user])?;
    gone::note(t, user)
}

/// What the export holds. Hashes of codes and the passkeys' technical data are left out.
const EXPORT: &[(&str, &str)] = &[
    ("account", "SELECT id, name, owner, created, paused, last_day AS lastDay, signed_out AS signedOut FROM users WHERE id = ?1"),
    ("passkeys", "SELECT name, created, used FROM passkeys WHERE user = ?1"),
    ("devices", "SELECT device, created, used FROM sessions WHERE user = ?1"),
    ("spareKeys", "SELECT created FROM spare_keys WHERE user = ?1"),
    ("email", "SELECT address, since FROM emails WHERE user = ?1"),
    ("emailBefore", "SELECT address, until FROM emails_before WHERE user = ?1"),
    ("password", "SELECT created FROM passwords WHERE user = ?1"),
    ("google", "SELECT sub AS number, since FROM googles WHERE user = ?1"),
    ("later", "SELECT what, device, at, due FROM later WHERE user = ?1 AND what NOT IN ('moved', 'locked')"),
    ("moved", "SELECT arg AS address, device, at, iif(what = 'moved', due, NULL) AS due FROM later WHERE user = ?1 AND what IN ('moved', 'locked')"),
    ("knownDevices", "SELECT used FROM known WHERE user = ?1"),
    ("returns", "SELECT how, device, at, until FROM returns WHERE user = ?1"),
    ("records", "SELECT kind, id, rev, body, by, at FROM records WHERE user = ?1 AND body IS NOT NULL ORDER BY kind, id"),
    ("replaced", "SELECT kind, id, rev, body, by, at, replaced FROM versions WHERE user = ?1 AND body IS NOT NULL ORDER BY kind, id, rev"),
    (
        "coaches",
        "SELECT u.name, c.history, c.weight, c.hurts_since AS hurtsSince, c.since FROM coaches c JOIN users u ON u.id = c.coach WHERE c.person = ?1",
    ),
    ("coaching", "SELECT u.name, c.history, c.weight, c.since FROM coaches c JOIN users u ON u.id = c.person WHERE c.coach = ?1"),
    ("notices", "SELECT at, read, undone, kind, who, template, template_name FROM notices WHERE user = ?1 ORDER BY id"),
    ("ai", "SELECT name, kind, history, weight, created, used FROM ai_connections WHERE user = ?1"),
    ("proposals", "SELECT id, who, at, state, kind, template, name, gym, items, detail, reason FROM proposals WHERE user = ?1 ORDER BY at"),
    (
        "feedback",
        "SELECT id, at, done, kind, about, exercise, moment, text, app, seen, movement, nameless FROM feedback WHERE user = ?1 ORDER BY n",
    ),
    ("feedbackPictures", "SELECT f.id, p.jpeg FROM feedback_pictures p JOIN feedback f USING (n) WHERE f.user = ?1 ORDER BY n"),
    ("friends", "SELECT since FROM friends WHERE user = ?1"),
    ("hevy", "SELECT since FROM hevy_keys WHERE user = ?1"),
    ("hevySent", "SELECT at, answer FROM hevy_sent WHERE user = ?1 ORDER BY at"),
    // Of a gym that the owner took away nobody gets the words, not even who wrote them: it can be somebody's home
    (
        "gymEdits",
        "SELECT e.gym, e.at, e.field, e.key, iif(s.shut, 'null', e.was) AS was, iif(s.shut, 'null', e.now) AS now, e.state
         FROM gym_edits e JOIN (SELECT id, json_extract(body, '$.shut') IS NOT NULL AS shut FROM gyms) s ON s.id = e.gym WHERE e.user = ?1 ORDER BY e.n",
    ),
    ("gymRules", "SELECT version, day FROM rules_accepted WHERE user = ?1"),
    ("gymReports", "SELECT id, at, gym, edit, why, text, done FROM gym_reports WHERE user = ?1 ORDER BY n"),
    ("gymHidden", "SELECT id, at, gym FROM gym_hidden WHERE user = ?1 ORDER BY at"),
];
pub async fn export(State(app): S, EvenPaused(p): EvenPaused) -> Result<Response, Fail> {
    app.limits.count(format!("export {}", p.id), 3)?;
    let all = app
        .db
        .run(move |t| {
            // Written straight into text: rebuilding years of training as objects would take many times the memory
            let mut out = String::from("{\"v\":1");
            for (name, sql) in EXPORT.iter().chain(plan().export()) {
                out.push_str(&format!(",\"{name}\":["));
                rows(t, sql, &p.id, &mut out)?;
                out.push(']');
            }
            out.push('}');
            Ok(out)
        })
        .await?;
    Ok(([(header::CONTENT_DISPOSITION, "attachment; filename=\"svalo-export.json\""), (header::CONTENT_TYPE, "application/json")], all)
        .into_response())
}
fn rows(t: &Transaction, sql: &str, user: &str, out: &mut String) -> Result<(), Fail> {
    let mut q = t.prepare(sql)?;
    let names: Vec<String> = q.column_names().map(str::to_owned).collect();
    let mut found = q.query([user])?;
    let mut first = true;
    while let Some(r) = found.next()? {
        out.push_str(if first { "{" } else { ",{" });
        first = false;
        for (n, name) in names.iter().enumerate() {
            out.push_str(&format!("{}\"{name}\":", if n == 0 { "" } else { "," }));
            match r.get_ref(n)? {
                ValueRef::Integer(i)
                    if matches!(name.as_str(), "owner" | "history" | "weight" | "read" | "undone" | "done" | "nameless") =>
                {
                    out.push_str(if i == 0 { "false" } else { "true" })
                }
                ValueRef::Integer(i) => out.push_str(&i.to_string()),
                ValueRef::Real(f) => out.push_str(&json!(f).to_string()),
                // these are stored as JSON already
                ValueRef::Text(b)
                    if matches!(name.as_str(), "body" | "items" | "was" | "now" | "app" | "seen" | "movement" | "detail" | "answer") =>
                {
                    out.push_str(&String::from_utf8_lossy(b))
                }
                ValueRef::Text(b) => out.push_str(&json!(String::from_utf8_lossy(b)).to_string()),
                ValueRef::Blob(b) if name == "jpeg" => out.push_str(&json!(STANDARD.encode(b)).to_string()),
                _ => out.push_str("null"),
            }
        }
        out.push('}');
    }
    Ok(())
}
