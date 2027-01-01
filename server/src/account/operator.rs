//! Commands for whoever runs the server, typed on the machine itself. None of this can be asked for over the network, so an
//! owner's sign-in in the app gives no power over other people's accounts. Nothing here tells what anybody trains.
use super::{
    back::{REMEMBERED, signed_in_lately},
    later::{self, OPERATOR},
    moved, rules,
};
use crate::plan::{add, plan};
use crate::{
    config::Config,
    shared::{
        fail::Fail,
        notice,
        post::{Post, Warning},
        secret,
        time::{DAY, now},
    },
    sync::store,
};
use rusqlite::{OptionalExtension, Transaction, params};
use serde_json::{Value, json};
use webauthn_rs::prelude::Uuid;

/// How long a link to get back in waits when somebody could object, and how long it works after that. Svalo cannot call
/// anybody, a notice is seen when the app is next opened: who trains three times a week opens it within three days.
const WAIT: i64 = 3 * DAY;
const OPEN: i64 = DAY;

/// Is this person the owner? Refuses anything that is not written exactly like an id.
pub fn is_owner(t: &Transaction, id: &str) -> Result<bool, Fail> {
    if Uuid::parse_str(id).map(|u| u.to_string()).ok().as_deref() != Some(id) {
        return Err(Fail::invalid("This is not the id of a person"));
    }
    t.query_row("SELECT owner FROM users WHERE id = ?1", [id], |r| r.get(0)).optional()?.ok_or_else(|| Fail::invalid("Nobody has this id"))
}

/// People and unused invites. Not even counts of workouts, gyms or feedback.
pub fn report(t: &Transaction) -> Result<Value, Fail> {
    let at = now();
    let mut people = t
        .prepare(
            "SELECT u.id, u.name, u.owner, u.created, u.paused IS NOT NULL,
                (SELECT count(*) FROM sessions WHERE user = u.id), (SELECT count(*) FROM passkeys WHERE user = u.id),
                max(coalesce((SELECT max(used) FROM sessions WHERE user = u.id), 0), coalesce(u.last_day, 0)),
                l.expires, coalesce(l.starts, l.expires - ?2), l.stopped, EXISTS (SELECT 1 FROM spare_keys WHERE user = u.id),
                EXISTS (SELECT 1 FROM passwords WHERE user = u.id), EXISTS (SELECT 1 FROM googles WHERE user = u.id),
                (SELECT min(due) FROM later WHERE user = u.id AND what = 'leave'), EXISTS (SELECT 1 FROM emails WHERE user = u.id)
             FROM users u LEFT JOIN invites l ON l.kind = 'recover' AND l.user = u.id AND l.expires > ?1 ORDER BY u.created, u.id",
        )?
        .query_map([at, super::INVITE_LIFE], |r| {
            let (used, ends): (i64, Option<i64>) = (r.get(7)?, r.get(8)?);
            Ok(json!({
                "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "owner": r.get::<_, bool>(2)?, "joined": r.get::<_, i64>(3)?,
                "paused": r.get::<_, bool>(4)?, "devices": r.get::<_, i64>(5)?, "passkeys": r.get::<_, i64>(6)?,
                "used": (used > 0).then(|| used - used % DAY),
                "recover": match ends {
                    Some(ends) => json!({ "starts": r.get::<_, i64>(9)?, "expires": ends, "stopped": r.get::<_, bool>(10)? }),
                    None => Value::Null,
                },
                "spareKey": r.get::<_, bool>(11)?, "password": r.get::<_, bool>(12)?, "google": r.get::<_, bool>(13)?, "deleted": r.get::<_, Option<i64>>(14)?,
                "mail": r.get::<_, bool>(15)?,
            }))
        })?
        .collect::<Result<Vec<Value>, _>>()?;
    for p in &mut people {
        let id = p.get("id").and_then(Value::as_str).unwrap_or_default();
        let (bytes, more) = (store::used(t, id)?, plan().report_on(t, id)?);
        if let Some(p) = p.as_object_mut() {
            p.insert("bytes".into(), json!(bytes));
            p.extend(more);
        }
    }
    let invites: Vec<Value> = t
        .prepare("SELECT n, owner, expires FROM invites WHERE n IS NOT NULL AND expires > ?1 ORDER BY n")?
        .query_map([at], |r| Ok(json!({ "n": r.get::<_, i64>(0)?, "owner": r.get::<_, bool>(1)?, "expires": r.get::<_, i64>(2)? })))?
        .collect::<Result<_, _>>()?;
    let mut all = json!({ "v": 1, "version": env!("CARGO_PKG_VERSION"), "at": at, "waits": true, "people": people, "invites": invites });
    add(&mut all, plan().report(t)?);
    Ok(all)
}

/// By its number, never by its code: what is typed here ends up in the log of the machine.
pub fn uninvite(t: &Transaction, n: &str) -> Result<Value, Fail> {
    let n: i64 = n.parse().map_err(|_| Fail::invalid("This is not the number of an invite"))?;
    if t.execute("DELETE FROM invites WHERE n = ?1 AND expires > ?2", params![n, now()])? == 0 {
        return Err(Fail::invalid("No unused invite has this number"));
    }
    Ok(json!({ "ok": true }))
}

/// Ends every way into the account that somebody may hold: devices, AI connections, and links or codes that were not used yet.
/// A running server ends the rooms of these devices within a minute.
pub fn sign_out(t: &Transaction, id: &str, passkeys: bool) -> Result<Value, Fail> {
    is_owner(t, id)?;
    let devices = t.execute("DELETE FROM sessions WHERE user = ?1", [id])?;
    let ai = t.execute("DELETE FROM ai_connections WHERE user = ?1", [id])?;
    t.execute("DELETE FROM invites WHERE user = ?1", [id])?;
    rules::end_links(t, id)?;
    // Stolen or not, none of them is trusted any more, and none is left that could stop a step that waits
    t.execute("DELETE FROM known WHERE user = ?1", [id])?;
    // What somebody asked for by mail goes on: whoever runs the server can still stop that
    moved::without_an_end(t, id)?;
    t.execute("DELETE FROM later WHERE user = ?1 AND arg <> ?2 AND what <> ?3", [id, OPERATOR, moved::LOCKED])?;
    let (mut gone, mut keys, mut password, mut google, mut mail) = (0, 0, 0, 0, 0);
    if passkeys {
        gone = t.execute("DELETE FROM passkeys WHERE user = ?1", [id])?;
        // It may have been kept on the stolen phone
        keys = t.execute("DELETE FROM spare_keys WHERE user = ?1", [id])?;
        password = t.execute("DELETE FROM passwords WHERE user = ?1", [id])?;
        google = t.execute("DELETE FROM googles WHERE user = ?1", [id])?;
        mail = t.execute("DELETE FROM emails WHERE user = ?1", [id])?;
        t.execute("DELETE FROM emails_before WHERE user = ?1", [id])?;
    }
    Ok(
        json!({ "devices": devices, "ai": ai, "passkeys": gone, "spareKeys": keys, "password": password > 0, "google": google > 0, "mail": mail > 0 }),
    )
}

/// A link for somebody who lost every way in. If anybody is or was signed in lately it waits, and every device can stop it:
/// signing the devices out first changes nothing about that. `at_once` is for whoever has seen the person, and typed by hand only.
pub fn recover(t: &Transaction, config: &Config, id: &str, at_once: bool) -> Result<Value, Fail> {
    is_owner(t, id)?;
    let waits = !at_once && signed_in_lately(t, id)?;
    let starts = if waits { now() + WAIT } else { now() };
    let (code, expires) = (secret::token("")?, starts + OPEN);
    // Only one way in at a time
    t.execute("DELETE FROM invites WHERE kind = 'recover' AND user = ?1", [id])?;
    t.execute(
        "INSERT INTO invites (hash, kind, user, expires, starts) VALUES (?1, 'recover', ?2, ?3, ?4)",
        params![secret::hash(&code), id, expires, starts],
    )?;
    notice::tell(t, id, "link_asked", "")?;
    Post::new(config.mail.clone()).warn(t, id, &Warning::Link { starts: waits.then_some(starts) })?;
    Ok(json!({ "link": super::link(config, &code), "starts": starts, "expires": expires }))
}

/// Deletes the account like the person would in the app, for somebody who asked by mail. That proves nothing, and unlike a link a
/// deleted account can't be put right: so it always waits, and any device can stop it. Asked again, the first time stays.
pub fn delete(t: &Transaction, config: &Config, id: &str) -> Result<Value, Fail> {
    if is_owner(t, id)? {
        return Err(Fail::invalid("The owner deletes their account in the app"));
    }
    let asked = "SELECT due FROM later WHERE user = ?1 AND what = 'leave' AND arg = ?2";
    if let Some(due) = t.query_row(asked, [id, OPERATOR], |r| r.get::<_, i64>(0)).optional()? {
        return Ok(json!({ "due": due }));
    }
    let due = now() + later::WAIT;
    t.execute(
        "INSERT INTO later (id, user, what, arg, device, at, due) VALUES (?1, ?2, 'leave', ?3, '', ?4, ?5)",
        params![secret::id()?, id, OPERATOR, now(), due],
    )?;
    notice::tell(t, id, "later", "leave")?;
    Post::new(config.mail.clone()).warn(t, id, &Warning::Leave)?;
    Ok(json!({ "due": due }))
}
/// They changed their mind.
pub fn keep(t: &Transaction, id: &str) -> Result<Value, Fail> {
    is_owner(t, id)?;
    if t.execute("DELETE FROM later WHERE user = ?1 AND what = 'leave' AND arg = ?2", [id, OPERATOR])? == 0 {
        return Err(Fail::invalid("This account is not about to be deleted by you"));
    }
    Ok(json!({ "ok": true }))
}

/// Nothing is deleted but their unused links, and the person can still sign in, take everything along, and leave.
pub fn pause(t: &Transaction, id: &str) -> Result<Value, Fail> {
    if is_owner(t, id)? {
        return Err(Fail::invalid("The owner cannot be paused"));
    }
    t.execute("UPDATE users SET paused = coalesce(paused, ?1) WHERE id = ?2", params![now(), id])?;
    rules::end_links(t, id)?;
    Ok(json!({ "ok": true }))
}
pub fn resume(t: &Transaction, id: &str) -> Result<Value, Fail> {
    is_owner(t, id)?;
    t.execute("UPDATE users SET paused = NULL WHERE id = ?1", [id])?;
    Ok(json!({ "ok": true }))
}

pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    t.execute("UPDATE users SET last_day = NULL WHERE last_day < ?1", [now() - REMEMBERED])?;
    t.execute("UPDATE users SET signed_out = NULL WHERE signed_out < ?1", [now() - REMEMBERED])?;
    Ok(())
}
