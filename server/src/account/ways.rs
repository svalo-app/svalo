//! What all ways to sign in share: letting a device in, confirming on one that is in already, what counts as new, and that
//! nobody removes their last way.
use super::{back, later, me, passkeys};
use crate::plan::{add, plan};
use crate::{
    App,
    shared::{
        auth::{self, EvenPaused, Person},
        fail::{Answer, Fail},
        notice,
        post::Warning,
        secret,
        time::{DAY, now},
    },
};
use axum::{Json, extract::State, response::Response};
use rusqlite::{OptionalExtension, Transaction, params};
use serde_json::{Value, json};
use std::sync::Arc;

type S = State<Arc<App>>;
/// As long as a sign-in lasts without use.
const KNOWN: i64 = 180 * DAY;

/// Which ways this server offers beside passkeys and spare keys.
pub async fn show(State(app): S) -> Json<Value> {
    let mut ways =
        json!({ "mail": app.post.on(), "password": app.post.on(), "google": app.google.on(), "app": app.config.app_link.is_some() });
    add(&mut ways, plan().ways(&app));
    Json(ways)
}

/// Somebody has just shown that they are `user`.
pub struct Shown<'a> {
    pub user: &'a str,
    /// password, mail, google
    pub how: &'static str,
    /// What it is worth, see `made_with`.
    pub proof: &'static str,
    pub device: &'a str,
    /// What the way itself grew out of, if that is new.
    pub back: Option<String>,
    pub known: Option<&'a str>,
    /// Which password it was, see `refuse`.
    pub used: Option<[u8; 32]>,
}
/// Does showing this end the limits of a sign-in that came in with `came`? A stranger who found one of them has not found the other.
/// Only for a way that was there before.
fn second(came: &str, shown: &str) -> bool {
    match (came, shown) {
        ("link", _) | (_, "passkey") => true,
        ("password", s) => matches!(s, "mail" | "spare" | "google"),
        // The mailbox is often at Google too: one break-in there would be both ways, whichever is shown first. A password that the
        // mailbox brought is as new as that, so it gets here only if it was there before
        ("mail", s) => matches!(s, "password" | "spare"),
        ("google", s) => matches!(s, "password" | "spare"),
        ("spare", s) => matches!(s, "password" | "google" | "mail"),
        _ => false,
    }
}
/// Ends the limits of this device if `how` is a second way. Says whether they are over.
pub fn second_way(t: &Transaction, here: &Person, how: &str) -> Result<bool, Fail> {
    let Some(back) = here.back() else { return Ok(true) };
    let came: String = t.query_row("SELECT how FROM returns WHERE id = ?1", [back], |r| r.get(0))?;
    let over = second(&came, how);
    if over {
        back::settle(t, back)?;
    }
    Ok(over)
}
/// The person of this device showed again that it is them. `back`: what the way they used grew out of, if that is new.
pub fn confirm(t: &Transaction, here: &Person, how: &str, back: Option<&str>, at: i64) -> Result<(), Fail> {
    match (back, here.back()) {
        (None, _) => {
            second_way(t, here, how)?;
        }
        (Some(way), Some(back)) if way == back => {}
        // A finder's own passkey or password must not make an older device obey them
        _ => return Err(Fail::new_sign_in(None)),
    }
    t.execute(
        "UPDATE sessions SET passkey_at = ?1, proof = ?2, way = CASE WHEN ?2 IN ('passkey', 'spare') THEN NULL ELSE way END WHERE id = ?3",
        params![at, how, here.session],
    )?;
    Ok(())
}
/// Lets the device in, or confirms if it is in already. Without a token it was that.
pub fn come_in(t: &Transaction, app: &App, shown: Shown, here: Option<&Person>) -> Result<(Value, Option<String>), Fail> {
    if let Some(here) = here.filter(|p| p.id == shown.user) {
        confirm(t, here, shown.proof, shown.back.as_deref(), now())?;
        return Ok((me::about_session(t, shown.user, &here.session)?, None));
    }
    let known = known_device(t, shown.known, shown.user)?;
    let back = match (shown.back, &known) {
        (Some(back), _) => Some(back),
        (None, Some(known)) => known.back.clone(),
        (None, None) => back::begin(t, shown.user, shown.how, shown.device, shown.used.as_ref())?,
    };
    auth::end_replaced(t, here)?;
    let token = auth::new_session(t, shown.user, shown.device, Some(now()), back.as_deref())?;
    came_by(t, &token, shown.proof)?;
    notice::tell(t, shown.user, "device_joined", shown.device)?;
    match known {
        Some(known) => known.moves_to(t, &token)?,
        None => app.post.warn(t, shown.user, &Warning::SignedIn { how: shown.how, device: shown.device })?,
    }
    Ok((me::about(t, shown.user, &token)?, Some(token)))
}
/// Writes down how this sign-in began. Without a passkey or a spare key the owner's pages stay closed to it.
pub fn came_by(t: &Transaction, token: &str, how: &str) -> Result<(), Fail> {
    t.execute(
        "UPDATE sessions SET way = CASE WHEN ?1 IN ('passkey', 'spare') THEN NULL ELSE ?1 END, proof = ?1 WHERE hash = ?2",
        params![how, secret::hash(token)],
    )?;
    Ok(())
}

/// A device that another one lets in: the owner's pages stay as closed as they are there, also if a weaker way only confirmed there.
pub fn let_in_by(t: &Transaction, token: &str, by: &str) -> Result<(), Fail> {
    t.execute(
        "UPDATE sessions SET way = (SELECT coalesce(way, CASE WHEN proof IN ('password', 'mail', 'google') THEN proof END) FROM sessions WHERE id = ?1) WHERE hash = ?2",
        params![by, secret::hash(token)],
    )?;
    Ok(())
}

/// Or whoever holds an unlocked phone with its mailbox or Google on it would make a passkey, confirm with that one, and wait for nothing. In the same
/// way a password would open the owner's pages, although the owner has a passkey.
pub fn made_with(t: &Transaction, p: &Person) -> Result<Option<&'static str>, Fail> {
    if p.only_lent() {
        return Ok(Some(if p.proof() == "mail" { "mail" } else { "google" }));
    }
    if !p.owner || matches!(p.proof(), "passkey" | "spare") {
        return Ok(None);
    }
    let better = "SELECT EXISTS (SELECT 1 FROM passkeys WHERE user = ?1) OR EXISTS (SELECT 1 FROM spare_keys WHERE user = ?1)";
    Ok(t.query_row(better, [&p.id], |r| r.get::<_, bool>(0))?.then_some("password"))
}
/// What showing `how` is worth, if this had confirmed when it was made `created`.
pub fn worth(how: &'static str, made: Option<&str>, created: i64) -> &'static str {
    match made {
        Some("google") if now() - created < back::NEW => "google",
        Some("mail") if now() - created < back::NEW => "mail",
        Some(_) if now() - created < back::NEW => "password",
        _ => how,
    }
}

/// A device that shows the mark it was given.
pub struct Known {
    hash: [u8; 32],
    /// What the mark itself grew out of, if that is still new. Whoever signs in with it is as new.
    pub back: Option<String>,
}
impl Known {
    /// The mark belongs to this sign-in from now on.
    pub fn moves_to(&self, t: &Transaction, session: &str) -> Result<(), Fail> {
        t.execute(
            "UPDATE known SET used = ?1, session = (SELECT id FROM sessions WHERE hash = ?2) WHERE hash = ?3",
            params![now(), secret::hash(session), self.hash],
        )?;
        Ok(())
    }
}
pub fn known_device(t: &Transaction, token: Option<&str>, user: &str) -> Result<Option<Known>, Fail> {
    let Some(hash) = token.map(secret::hash) else { return Ok(None) };
    Ok(t.query_row(
        "SELECT r.id FROM known k LEFT JOIN returns r ON r.id = k.back AND r.state = 'new' AND r.until > ?4 WHERE k.hash = ?1 AND k.user = ?2 AND k.used > ?3",
        params![hash, user, now() - KNOWN, now()],
        |r| Ok(Known { hash, back: r.get(0)? }),
    )
    .optional()?)
}
pub fn is_known(t: &Transaction, token: Option<&str>, user: &str) -> Result<bool, Fail> {
    Ok(known_device(t, token, user)?.is_some())
}
/// A mark that this device keeps, also after signing out. It opens nothing; it only makes the next sign-in no surprise.
pub async fn know(State(app): S, EvenPaused(p): EvenPaused) -> Answer {
    let token = secret::token("svalo_d_")?;
    let hash = secret::hash(&token);
    app.db
        .run(move |t| {
            if !auth::alive(t, &p.id, &p.session)? {
                return Err(Fail::signed_out());
            }
            t.execute("DELETE FROM known WHERE session = ?1", [&p.session])?;
            t.execute(
                "INSERT INTO known (hash, user, session, used, back) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![hash, p.id, p.session, now(), p.back()],
            )?;
            Ok(())
        })
        .await?;
    Ok(Json(json!({ "known": token })))
}

/// Marks of devices that are signed out. Nobody sees them in the list, so they end with whatever ends what somebody else may hold.
pub fn forget_signed_out(t: &Transaction, user: &str) -> Result<(), Fail> {
    t.execute("DELETE FROM known WHERE user = ?1 AND session NOT IN (SELECT id FROM sessions WHERE user = ?1)", [user])?;
    Ok(())
}

/// Made a short time ago with nothing but a mail or Google. `?1` is the person, `?2` seven days ago.
const LENT: &str = "(coalesce(proof, '') IN ('google', 'mail') AND created > ?2)";
/// Before a new password or spare key is kept that only a mail or Google confirmed. The one from before stays and works beside it for
/// seven days, or whoever holds the unlocked phone could shut the person out at once. Says whether there is one.
pub fn stays_beside(t: &Transaction, user: &str, table: Own) -> Result<bool, Fail> {
    let (table, week) = (table.name(), now() - back::NEW);
    t.execute(&format!("DELETE FROM {table} WHERE user = ?1 AND back IS NULL AND {LENT}"), params![user, week])?;
    Ok(t.query_row(&format!("SELECT EXISTS (SELECT 1 FROM {table} WHERE user = ?1 AND back IS NULL)"), [user], |r| r.get(0))?)
}
/// Is there one that is only lent, and one from before?
pub fn has_both(t: &Transaction, user: &str, table: Own) -> Result<bool, Fail> {
    let q = format!("SELECT count(DISTINCT {LENT}) = 2 FROM {} WHERE user = ?1 AND back IS NULL", table.name());
    Ok(t.query_row(&q, params![user, now() - back::NEW], |r| r.get(0))?)
}
/// "Stop" was pressed: the new one goes, and the one from before stays. Not if that is gone meanwhile.
pub fn take_new_one_back(t: &Transaction, user: &str, table: Own) -> Result<(), Fail> {
    let table = table.name();
    t.execute(
        &format!("DELETE FROM {table} WHERE user = ?1 AND back IS NULL AND {LENT} AND EXISTS (SELECT 1 FROM {table} WHERE user = ?1 AND back IS NULL AND NOT {LENT})"),
        params![user, now() - back::NEW],
    )?;
    Ok(())
}
/// Ends what has a newer one that is no longer lent. Says whether there was any.
pub fn end_replaced(t: &Transaction, user: &str) -> Result<bool, Fail> {
    let week = now() - back::NEW;
    let keys = t.execute(
        &format!("DELETE FROM spare_keys WHERE user = ?1 AND back IS NULL AND (created, hash) < (SELECT created, hash FROM spare_keys WHERE user = ?1 AND back IS NULL AND NOT {LENT} ORDER BY created DESC, hash DESC LIMIT 1)"),
        params![user, week],
    )?;
    let passwords = t.execute(
        &format!(
            "DELETE FROM passwords WHERE user = ?1 AND id < (SELECT max(id) FROM passwords WHERE user = ?1 AND back IS NULL AND NOT {LENT})"
        ),
        params![user, week],
    )?;
    Ok(keys + passwords > 0)
}
/// The passwords that open this account, the newest first. One made by a new sign-in suspends the others. Beside one that is only
/// lent the one from before works too.
pub fn passwords(t: &Transaction, user: &str) -> Result<Vec<(i64, String)>, Fail> {
    let all: Vec<(i64, String, bool, bool)> = t
        .prepare(&format!("SELECT id, hash, back IS NULL, {LENT} FROM passwords WHERE user = ?1 ORDER BY id DESC"))?
        .query_map(params![user, now() - back::NEW], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
        .collect::<Result<_, _>>()?;
    let beside = all.first().is_some_and(|(_, _, settled, lent)| *settled && *lent);
    let before = all.iter().skip(1).find(|(_, _, settled, lent)| beside && *settled && !lent);
    Ok(all.first().into_iter().chain(before).map(|(id, hash, ..)| (*id, hash.clone())).collect())
}
/// Where the person's own ways are kept of which there is one at a time.
#[derive(Clone, Copy)]
pub enum Own {
    Spare,
    Password,
}
impl Own {
    fn name(self) -> &'static str {
        match self {
            Own::Spare => "spare_keys",
            Own::Password => "passwords",
        }
    }
}

/// Ends one new sign-in with everything that grew out of it. `stranger`: the person said that it wasn't them, so whoever it was
/// also holds the way they came in with.
pub fn end_new(t: &Transaction, app: &App, user: &str, id: &str, stranger: bool) -> Result<(), Fail> {
    let (how, spare): (String, Option<Vec<u8>>) =
        t.query_row("SELECT how, spare FROM returns WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))?;
    let ended = t
        .prepare("DELETE FROM sessions WHERE back = ?1 RETURNING id")?
        .query_map([id], |r| r.get(0))?
        .collect::<Result<Vec<String>, _>>()?;
    for table in ["passkeys", "spare_keys", "passwords", "known"] {
        t.execute(&format!("DELETE FROM {table} WHERE back = ?1"), [id])?;
    }
    if stranger {
        let shut = now() + back::NEW;
        match how.as_str() {
            "spare" => t.execute("DELETE FROM spare_keys WHERE hash = ?1", [spare])?,
            "password" => {
                // Only the one that they knew. A sign-in may not say which
                for (id, hash) in passwords(t, user)? {
                    if spare.as_ref().is_none_or(|used| *used == secret::hash(&hash)) {
                        t.execute("DELETE FROM passwords WHERE id = ?1", [id])?;
                    }
                }
                0
            }
            // Not taken away: it may be the only way the person has. It opens no other device for a while
            "mail" => t.execute("UPDATE emails SET shut = ?1 WHERE user = ?2", params![shut, user])?,
            "google" => t.execute("UPDATE googles SET shut = ?1 WHERE user = ?2", params![shut, user])?,
            _ => 0,
        };
    }
    t.execute("UPDATE returns SET state = 'refused', until = ?2 WHERE id = ?1", params![id, now()])?;
    later::forget_replaced(t, user)?;
    for session in ended {
        app.rooms.signed_out(&session);
    }
    Ok(())
}
/// The ids of what is new on this account.
pub fn all_new(t: &Transaction, user: &str) -> Result<Vec<String>, Fail> {
    Ok(t.prepare("SELECT id FROM returns WHERE user = ?1 AND state = 'new' AND until > ?2")?
        .query_map(params![user, now()], |r| r.get(0))?
        .collect::<Result<_, _>>()?)
}

/// A way that is to be removed.
#[derive(Clone, Copy)]
pub enum Gone<'a> {
    Passkey(&'a str),
    Spare,
    Email,
    Google,
}
/// What is left without it: ways of our own, and those that lie on an unlocked phone (the mailbox, Google). `new`: also count what a
/// new sign-in added. `made`: also what was made a short time ago with nothing but one of these.
pub fn left(t: &Transaction, user: &str, gone: Gone, new: bool, made: bool) -> Result<(bool, bool), Fail> {
    let passkey = if let Gone::Passkey(id) = gone { id } else { "" };
    // One that a lent one is about to replace is on its way out as well
    let stays = |own| Ok::<bool, Fail>(made || !has_both(t, user, own)?);
    // Whoever has the mailbox sets a new password, so it is no way back in for somebody whose passkey or key is taken away
    let reset = !made && matches!(gone, Gone::Passkey(_) | Gone::Spare);
    let (key, password) =
        (!matches!(gone, Gone::Spare) && stays(Own::Spare)?, !matches!(gone, Gone::Email) && !reset && stays(Own::Password)?);
    let ours = t.query_row(
        "SELECT EXISTS (SELECT 1 FROM passkeys WHERE user = ?1 AND id <> ?2 AND (?3 OR back IS NULL) AND (?6 OR coalesce(proof, '') NOT IN ('google', 'mail') OR created <= ?7))
             OR ?4 AND EXISTS (SELECT 1 FROM spare_keys WHERE user = ?1 AND (?3 OR back IS NULL) AND (?6 OR coalesce(proof, '') NOT IN ('google', 'mail') OR created <= ?7))
             OR ?5 AND EXISTS (SELECT 1 FROM passwords WHERE user = ?1 AND (?3 OR back IS NULL) AND (?6 OR coalesce(proof, '') NOT IN ('google', 'mail') OR created <= ?7))",
        params![user, passkey, new, key, password, made, now() - back::NEW],
        |r| r.get(0),
    )?;
    let lent = t.query_row(
        "SELECT ?2 AND EXISTS (SELECT 1 FROM googles WHERE user = ?1) OR ?3 AND EXISTS (SELECT 1 FROM emails WHERE user = ?1)",
        params![user, !matches!(gone, Gone::Google), !matches!(gone, Gone::Email)],
        |r| r.get(0),
    )?;
    Ok((ours, lent))
}
/// Nobody removes their last way in. Says whether it has to wait: a mail and Google prove no more than that
/// somebody holds the unlocked phone.
pub fn may_remove(t: &Transaction, p: &Person, gone: Gone) -> Result<bool, Fail> {
    let new = p.back().is_some();
    if left(t, &p.id, gone, new, true)? == (false, false) {
        return Err(Fail::invalid("This is your only way to sign in. Add another one first"));
    }
    Ok(p.only_lent() && !left(t, &p.id, gone, new, false)?.0)
}

/// The answer after signing in, where the first one may have been lost.
pub fn answer(app: &App, (me, token): (Value, Option<String>), in_answer: bool) -> Result<Response, Fail> {
    passkeys::entered(app, me, token.as_deref(), in_answer)
}
/// Marks of devices that nobody used for long.
pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    t.execute("DELETE FROM known WHERE used < ?1 AND session NOT IN (SELECT id FROM sessions)", [now() - KNOWN])?;
    Ok(())
}
