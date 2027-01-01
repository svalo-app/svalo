//! The person went to another server, and their phone took everything along. The copy here is locked from then on.
//! It is deleted after 30 days, but only if a passkey, the spare key or the password confirmed that. Any device can stop it.
//! The two servers never talk to each other: where the person went is only shown, to them alone.
use super::{me, rules};
use crate::{
    App, Body,
    shared::{
        auth::{EvenPaused, Person},
        fail::{Answer, Fail},
        notice,
        post::Warning,
        secret,
        time::{DAY, now},
    },
};
use axum::{Json, extract::State};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;
use url::Url;

const KEPT: i64 = 30 * DAY;
/// In `later`: `due` is when the copy is deleted.
pub const LEAVES: &str = "moved";
/// In `later`: nobody confirmed that it may be deleted. `due` is when the person is reminded again.
pub const LOCKED: &str = "locked";
const LONGEST: usize = 200;

/// Another server, as it is shown to the person: `https://` and a host, nothing else.
fn address(text: &str, own: &Url) -> Result<String, Fail> {
    let bad = || Fail::invalid("The new server has to be an address like https://my.svalo.app");
    // The parser would drop line breaks, and a host in other letters can look like a known one
    if text.len() > LONGEST || !text.bytes().all(|b| b.is_ascii_graphic()) {
        return Err(bad());
    }
    let u = Url::parse(text).map_err(|_| bad())?;
    let bare = u.username().is_empty() && u.password().is_none() && u.path() == "/" && u.query().is_none() && u.fragment().is_none();
    if u.scheme() != "https" || u.host_str().is_none() || !bare || text.contains('@') {
        return Err(bad());
    }
    if u.origin() == own.origin() {
        return Err(Fail::invalid("This is the server you are on"));
    }
    Ok(u.origin().ascii_serialization())
}

#[derive(Deserialize)]
pub struct To {
    to: String,
    /// Also delete the copy after 30 days. Needs a passkey, the spare key or the password.
    #[serde(default)]
    delete: bool,
}
/// Also for a paused person: they may leave.
pub async fn lock(State(app): State<Arc<App>>, EvenPaused(p): EvenPaused, Body(b): Body<To>) -> Answer {
    p.settled()?;
    if p.owner {
        return Err(Fail::forbidden("The owner has to look after this server"));
    }
    let to = address(&b.to, &app.config.origin)?;
    if b.delete {
        p.confirmed()?;
        if p.only_lent() {
            return Err(Fail::confirm_with_own());
        }
    }
    app.limits.count(format!("moved {}", p.id), 10)?;
    let all = app.clone();
    app.db
        .run(move |t| {
            put(t, &all, &p, &to, b.delete)?;
            me::about_session(t, &p.id, &p.session)
        })
        .await
        .map(Json)
}
/// Asked again the first time stays, so nobody can put the end off by asking. Only a later yes to deleting starts its 30 days.
fn put(t: &Transaction, app: &App, p: &Person, to: &str, delete: bool) -> Result<(), Fail> {
    let before: Option<(String, String)> = t
        .query_row("SELECT what, arg FROM later WHERE user = ?1 AND what IN (?2, ?3)", params![p.id, LEAVES, LOCKED], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?;
    let what = if delete { LEAVES } else { LOCKED };
    let due = now() + KEPT;
    match before {
        Some((was, arg)) if was == LEAVES || was == what => {
            if arg == to {
                return Ok(());
            }
            t.execute("UPDATE later SET arg = ?1 WHERE user = ?2 AND what = ?3", params![to, p.id, was])?;
            return notice::tell(t, &p.id, "moved", to);
        }
        Some(_) => {
            t.execute(
                "UPDATE later SET what = ?1, arg = ?2, due = ?3 WHERE user = ?4 AND what = ?5",
                params![what, to, due, p.id, LOCKED],
            )?;
        }
        None => {
            let device: String = t.query_row("SELECT device FROM sessions WHERE id = ?1", [&p.session], |r| r.get(0))?;
            t.execute(
                "INSERT INTO later (id, user, what, arg, device, at, due) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![secret::id()?, p.id, what, to, device, now(), due],
            )?;
        }
    }
    rules::end_links(t, &p.id)?;
    app.rooms.forget(&p.id);
    notice::tell(t, &p.id, "moved", to)?;
    app.post.warn(t, &p.id, &Warning::Moved { deleted: delete })
}

/// Every hour. Who never confirmed the deletion hears after 30 days that the copy is still there, by mail only that once.
pub fn remind(t: &Transaction, app: &App) -> Result<(), Fail> {
    let due: Vec<(String, String, bool)> = t
        .prepare("SELECT user, arg, due - at <= ?3 FROM later WHERE what = ?1 AND due <= ?2")?
        .query_map(params![LOCKED, now(), KEPT + DAY], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<Result<_, _>>()?;
    for (user, to, first) in due {
        t.execute("UPDATE later SET due = ?1 WHERE user = ?2 AND what = ?3", params![now() + KEPT, user, LOCKED])?;
        t.execute("DELETE FROM notices WHERE user = ?1 AND kind = 'moved'", [&user])?;
        notice::tell(t, &user, "moved", &to)?;
        if first {
            app.post.warn(t, &user, &Warning::StillHere)?;
        }
    }
    Ok(())
}

/// For the person's own devices. Apart from `later`, because older apps fall over a step there that it does not know.
pub fn about(t: &Transaction, user: &str) -> Result<Value, Fail> {
    let found = t
        .query_row(
            "SELECT id, arg, device, at, due, what = ?2 FROM later WHERE user = ?1 AND what IN (?2, ?3)",
            params![user, LEAVES, LOCKED],
            |r| {
                let due = r.get::<_, bool>(5)?.then(|| r.get::<_, i64>(4)).transpose()?;
                Ok(json!({ "id": r.get::<_, String>(0)?, "to": r.get::<_, String>(1)?, "device": r.get::<_, String>(2)?, "at": r.get::<_, i64>(3)?, "due": due }))
            },
        )
        .optional()?;
    Ok(found.unwrap_or(Value::Null))
}
/// Before anybody else writes into this person's records.
pub fn still_here(t: &Transaction, user: &str) -> Result<(), Fail> {
    let gone: bool =
        t.query_row("SELECT EXISTS (SELECT 1 FROM later WHERE user = ?1 AND what IN (?2, ?3))", params![user, LEAVES, LOCKED], |r| {
            r.get(0)
        })?;
    // Not where to: that is only for the person
    if gone { Err(Fail::forbidden("This person moved to another server")) } else { Ok(()) }
}
/// The step `what` was stopped. Then the address goes from their list too: somebody else may have typed it on an unlocked phone.
pub fn taken_back(t: &Transaction, user: &str, what: &str) -> Result<(), Fail> {
    if what == LEAVES || what == LOCKED {
        t.execute("DELETE FROM notices WHERE user = ?1 AND kind = 'moved'", [user])?;
    }
    Ok(())
}
/// All sign-ins ended, so nobody is left who could stop the deletion. It needs a new yes, but the copy stays locked.
pub fn without_an_end(t: &Transaction, user: &str) -> Result<(), Fail> {
    t.execute("UPDATE later SET what = ?2 WHERE user = ?1 AND what = ?3", [user, LOCKED, LEAVES])?;
    Ok(())
}
/// After an older copy took the place of the database. A stop that came later is not in it, so nothing is deleted without a new yes.
pub const PUT_BACK: &str = "UPDATE later SET what = 'locked' WHERE what = 'moved'; DELETE FROM later WHERE what <> 'locked';";

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_the_address_of_another_server() {
        let own: Url = "https://gym.example.com".parse().unwrap_or_else(|_| unreachable!());
        let read = |a: &str| address(a, &own).ok();
        for (typed, is) in [
            ("https://my.svalo.app", "https://my.svalo.app"),
            ("https://My.Svalo.app/", "https://my.svalo.app"),
            ("https://my.svalo.app:443", "https://my.svalo.app"),
            ("https://home.example.com:8443", "https://home.example.com:8443"),
        ] {
            assert_eq!(read(typed).as_deref(), Some(is), "{typed}");
        }
        let long = format!("https://{}.app", "a.".repeat(100));
        for bad in [
            "",
            "my.svalo.app",
            "http://my.svalo.app",
            "javascript:alert(1)",
            "https://",
            "https://my.svalo.app/t",
            "https://my.svalo.app/?a",
            "https://my.svalo.app/#a",
            "https://eva@my.svalo.app",
            "https://@my.svalo.app",
            "https://eva:pass@my.svalo.app",
            "https://my.svalo.app\n",
            "https://my.sva\tlo.app",
            " https://my.svalo.app",
            "https://my.svaIо.app", // a Cyrillic letter
            "https://gym.example.com",
            "https://GYM.example.com:443/",
            &long,
        ] {
            assert_eq!(read(bad), None, "{bad:?}");
        }
    }
}
