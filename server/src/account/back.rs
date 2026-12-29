//! Ways back into an account without its passkey: the spare key, and the link that whoever runs the server makes.
//! What comes in like this is new for seven days (`returns`). The limit belongs to all that grew out of it, not to one
//! sign-in: or a finder would add a passkey, sign in with that, and be free.
use super::{
    later::{self, Step},
    me,
    passkeys::{self, Way},
    ways::{self, Gone, Own},
};
use crate::{
    App, At, Body,
    shared::{
        auth::{self, EvenPaused, Person, Visitor},
        fail::{Answer, Fail},
        notice,
        post::Warning,
        refused::Kind,
        secret,
        time::{DAY, now},
    },
    sync::store,
};
use axum::{Json, extract::State, http::HeaderMap, response::Response};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

type S = State<Arc<App>>;
/// So long older devices can say that it was somebody else.
pub const NEW: i64 = 7 * DAY;
/// So long after the last sign-in ended there may still be somebody who has to be asked.
pub const REMEMBERED: i64 = 30 * DAY;

/// Is somebody signed in, or was a moment ago? Then a stranger's story can be contradicted.
pub fn signed_in_lately(t: &Transaction, user: &str) -> Result<bool, Fail> {
    Ok(t.query_row(
        "SELECT EXISTS (SELECT 1 FROM sessions WHERE user = ?1)
             OR EXISTS (SELECT 1 FROM users WHERE id = ?1 AND max(coalesce(last_day, 0), coalesce(signed_out, 0)) > ?2)",
        params![user, now() - REMEMBERED],
        |r| r.get(0),
    )?)
}
/// What the new sign-in grows out of. Nothing, if there is no device that could object.
/// Has to be asked before anything of the account changes. `spare`: the hash of the spare key or the password that was used.
pub fn begin(t: &Transaction, user: &str, how: &str, device: &str, spare: Option<&[u8; 32]>) -> Result<Option<String>, Fail> {
    if !signed_in_lately(t, user)? {
        return Ok(None);
    }
    let (id, at) = (secret::id()?, now());
    t.execute(
        "INSERT INTO returns (id, user, how, device, at, until, seq, spare) SELECT ?1, id, ?3, ?4, ?5, ?6, seq, ?7 FROM users WHERE id = ?2",
        params![id, user, how, device, at, at + NEW, spare],
    )?;
    Ok(Some(id))
}
/// Seven days without an objection, or a second way in that is older: all of it is as good as any other now, and its spare key
/// takes the place of the older one. What was there before stays 30 days longer.
pub fn settle(t: &Transaction, id: &str) -> Result<(), Fail> {
    let user: String = t.query_row("SELECT user FROM returns WHERE id = ?1", [id], |r| r.get(0))?;
    t.execute("UPDATE returns SET state = 'settled', until = min(until, ?2) WHERE id = ?1", params![id, now()])?;
    for table in ["sessions", "passkeys", "spare_keys", "passwords", "known"] {
        t.execute(&format!("UPDATE {table} SET back = NULL WHERE back = ?1"), [id])?;
    }
    ways::end_replaced(t, &user)?;
    later::forget_replaced(t, &user)?;
    store::forget_what_waited(t, &user, id)
}
pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    let over: Vec<String> = t
        .prepare("SELECT id FROM returns WHERE state = 'new' AND until <= ?1")?
        .query_map([now()], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    for id in over {
        settle(t, &id)?;
    }
    t.execute("DELETE FROM returns WHERE state <> 'new' AND until < ?1", [now() - REMEMBERED])?;
    Ok(())
}

/// What the phone made out of the key for signing in: 32 bytes. The key itself never gets here.
pub fn read(value: &str) -> Result<[u8; 32], Fail> {
    match URL_SAFE_NO_PAD.decode(value) {
        Ok(bytes) if bytes.len() == 32 => Ok(secret::hash(value)),
        _ => Err(Fail::invalid("The value of a spare key is 32 bytes as base64url")),
    }
}
/// A new key ends the old one. One made by a new sign-in only stands beside it, until nobody has objected, and one that is only lent for
/// seven days: whoever calls this for a settled person asks `ways::stays_beside` first.
pub fn keep(t: &Transaction, user: &str, hash: &[u8; 32], back: Option<&str>, made: Option<&str>) -> Result<(), Fail> {
    let lent = back.is_none() && matches!(made, Some("mail" | "google"));
    if !lent {
        t.execute("DELETE FROM spare_keys WHERE user = ?1 AND (?2 IS NULL OR back = ?2)", params![user, back])?;
        later::forget_replaced(t, user)?;
    }
    let fresh = t.execute(
        "INSERT INTO spare_keys (hash, user, created, back, proof) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT DO NOTHING",
        params![hash, user, now(), back, made],
    )?;
    if fresh == 0 { Err(Fail::invalid("This spare key is in use already")) } else { Ok(()) }
}

#[derive(Deserialize)]
pub struct Made {
    value: String,
}
pub async fn make(State(app): S, EvenPaused(p): EvenPaused, Body(b): Body<Made>) -> Answer {
    p.proved()?;
    let hash = read(&b.value)?;
    let all = app.clone();
    app.db
        .run(move |t| {
            // "This wasn't me" may have come in between
            if !auth::alive(t, &p.id, &p.session)? {
                return Err(Fail::signed_out());
            }
            let beside = p.back().is_none() && p.only_lent() && ways::stays_beside(t, &p.id, Own::Spare)?;
            keep(t, &p.id, &hash, p.back(), ways::made_with(t, &p)?)?;
            if beside {
                later::put(t, &all, &p, Step::OldSpare)?;
            }
            let device: String = t.query_row("SELECT device FROM sessions WHERE id = ?1", [&p.session], |r| r.get(0))?;
            notice::tell(t, &p.id, "spare_made", &device)?;
            all.post.warn(t, &p.id, &Warning::WayAdded("a spare key"))?;
            me::about_session(t, &p.id, &p.session)
        })
        .await
        .map(Json)
}
pub async fn remove(State(app): S, EvenPaused(p): EvenPaused) -> Answer {
    p.confirmed()?;
    let all = app.clone();
    app.db
        .run(move |t| {
            if ways::may_remove(t, &p, Gone::Spare)? {
                later::put(t, &all, &p, Step::Spare)?;
            } else if t.execute("DELETE FROM spare_keys WHERE user = ?1", [&p.id])? > 0 {
                all.post.warn(t, &p.id, &Warning::WayRemoved("your spare key"))?;
                later::forget_replaced(t, &p.id)?;
            }
            me::about_session(t, &p.id, &p.session)
        })
        .await
        .map(Json)
}

/// A spare key or an invite is used up when it opens the door. If the connection breaks before the answer is there, the phone asks
/// again with the same `Idempotency-Key`, a random one that nobody else knows, and gets into the same sign-in.
#[derive(Clone)]
pub struct Repeat(Option<String>);
impl Repeat {
    pub fn of(headers: &HeaderMap, asked: &[&str]) -> Result<Self, Fail> {
        let Some(key) = headers.get("idempotency-key") else { return Ok(Repeat(None)) };
        let key = key.to_str().unwrap_or_default();
        if !(32..=100).contains(&key.len()) || !key.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_') {
            return Err(Fail::invalid("Idempotency-Key: 32 to 100 random letters, digits, - or _"));
        }
        Ok(Repeat(Some(secret::challenge(&json!([key, asked]).to_string()))))
    }
    /// The sign-in that the first one made, with a new token. Nothing if there was none, or it has ended since.
    /// Asked in the same step that would use up the key: the first one may still be at work when the second one gets here.
    pub fn again(&self, app: &App, t: &Transaction) -> Result<Option<(Value, String)>, Fail> {
        let Some(session) = self.0.as_ref().and_then(|k| app.account.keys.peek(k)) else { return Ok(None) };
        let Some(token) = auth::new_token(t, &session)? else { return Ok(None) };
        let user: String = t.query_row("SELECT user FROM sessions WHERE id = ?1", [&session], |r| r.get(0))?;
        Ok(Some((me::about_session(t, &user, &session)?, token)))
    }
    /// Remembered before the key is used up for good, so that it also happens when the phone hangs up in the middle.
    pub fn done(&self, app: &App, me: &Value) -> Result<(), Fail> {
        let list = me.get("devices").and_then(Value::as_array);
        let here = list.and_then(|l| l.iter().find(|d| d.get("current") == Some(&json!(true)))).and_then(|d| d.get("id")?.as_str());
        if let (Some(key), Some(session)) = (&self.0, here) {
            app.account.keys.put(key.clone(), session.to_owned())?;
        }
        Ok(())
    }
}

#[derive(Deserialize)]
pub struct WithKey {
    value: String,
    device: String,
    /// The mark of this device, from `POST /api/known`.
    known: Option<String>,
    #[serde(default)]
    token: bool,
}
/// Whoever has a passkey uses the spare key once, to get a new one. Without any passkey it is the usual way in, and also confirms.
pub async fn sign_in(State(app): S, visitor: Visitor, headers: HeaderMap, Body(b): Body<WithKey>) -> Result<Response, Fail> {
    visitor.door(&app, Kind::Signin, 30)?;
    let (hash, device) = (read(&b.value)?, passkeys::device_name(&b.device)?);
    let repeat = Repeat::of(&headers, &["signin", &b.value, &device])?;
    let here = auth::person(&app, &headers, &visitor).await?;
    let all = app.clone();
    let found = app
        .db
        .run(move |t| {
            if let Some((me, token)) = repeat.again(&all, t)? {
                return Ok(Some((me, Some(token))));
            }
            let at = now();
            let Some((user, key_back, proof)) = t
                .query_row(
                    "SELECT k.user, r.id, k.proof, k.created FROM spare_keys k LEFT JOIN returns r ON r.id = k.back AND r.state = 'new' AND r.until > ?2 WHERE k.hash = ?1",
                    params![hash, at],
                    |r| {
                        let proof = ways::worth("spare", r.get::<_, Option<String>>(2)?.as_deref(), r.get(3)?);
                        Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?, proof))
                    },
                )
                .optional()?
            else {
                return Ok(None);
            };
            // One that a new sign-in added does not count, or it could take the key away from the older devices
            let passkey: bool = t.query_row(
                "SELECT EXISTS (SELECT 1 FROM passkeys p LEFT JOIN returns r ON r.id = p.back AND r.state = 'new' AND r.until > ?2 WHERE p.user = ?1 AND r.id IS NULL)",
                params![user, at],
                |r| r.get(0),
            )?;
            if let Some(here) = here.as_ref().filter(|p| p.id == user && (!passkey || p.back().is_some())) {
                ways::confirm(t, here, proof, key_back.as_deref(), at)?;
                return Ok(Some((me::about_session(t, &user, &here.session)?, None)));
            }
            let known = ways::known_device(t, b.known.as_deref(), &user)?;
            let back = match (key_back, &known) {
                (Some(back), _) => Some(back),
                (None, Some(known)) => known.back.clone(),
                (None, None) => begin(t, &user, "spare", &device, Some(&hash))?,
            };
            if passkey {
                t.execute("DELETE FROM spare_keys WHERE hash = ?1", [hash])?;
                later::forget_replaced(t, &user)?;
            }
            auth::end_replaced(t, here.as_ref())?;
            let token = auth::new_session(t, &user, &device, Some(at), back.as_deref())?;
            ways::came_by(t, &token, proof)?;
            notice::tell(t, &user, "device_joined", &device)?;
            let me = me::about(t, &user, &token)?;
            repeat.done(&all, &me)?;
            match known {
                Some(known) => known.moves_to(t, &token)?,
                None => all.post.warn(t, &user, &Warning::SignedIn { how: "spare", device: &device })?,
            }
            Ok(Some((me, Some(token))))
        })
        .await?;
    let Some((me, token)) = found else {
        app.refused.wrong(Kind::Signin);
        return Err(Fail::forbidden("This spare key does not fit. It may have been used or replaced"));
    };
    passkeys::entered(&app, me, token.as_deref(), b.token)
}

#[derive(Deserialize)]
pub struct JoinKey {
    invite: String,
    name: String,
    value: String,
    device: String,
    #[serde(default)]
    token: bool,
}
/// Joins with a spare key instead of a passkey, for a phone that cannot make one.
pub async fn join(State(app): S, visitor: Visitor, headers: HeaderMap, Body(b): Body<JoinKey>) -> Result<Response, Fail> {
    visitor.door(&app, Kind::Join, 20)?;
    let (hash, device) = (read(&b.value)?, passkeys::device_name(&b.device)?);
    let repeat = Repeat::of(&headers, &["join", &b.value, &device, &b.invite, &b.name])?;
    let here = auth::person(&app, &headers, &visitor).await?;
    let all = app.clone();
    let (me, token) = app
        .db
        .run(move |t| {
            if let Some(again) = repeat.again(&all, t)? {
                return Ok(again);
            }
            let user = webauthn_rs::prelude::Uuid::new_v4().to_string();
            let (me, token) = passkeys::enter(t, &b.invite, None, &user, &b.name, &device, &Way::Key(&hash), here.as_ref())?;
            repeat.done(&all, &me)?;
            Ok((me, token))
        })
        .await
        .inspect_err(passkeys::wrong_invite(&app))?;
    passkeys::entered(&app, me, Some(&token), b.token)
}

/// "This wasn't me": ends everything that grew out of one return, and out of every other one that came in the same way, because
/// whoever has the paper or the password can come more than once. No passkey is asked for, because it may be the thing that is lost.
/// What it did to the records stays until the person asks to put it back.
pub async fn refuse(State(app): S, EvenPaused(p): EvenPaused, At(id): At<String>) -> Answer {
    p.settled()?;
    let all = app.clone();
    app.db
        .run(move |t| {
            let (how, spare): (String, Option<Vec<u8>>) = t
                .query_row(
                    "SELECT how, spare FROM returns WHERE id = ?1 AND user = ?2 AND state = 'new' AND until > ?3",
                    params![id, p.id, now()],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?
                .ok_or_else(Fail::not_found)?;
            let same: Vec<String> = t
                .prepare(
                    "SELECT id FROM returns WHERE user = ?1 AND state = 'new' AND until > ?2
                         AND (id = ?3 OR spare = ?4 OR how = ?5 AND (how IN ('mail', 'google') OR how = 'password' AND (spare IS NULL OR ?4 IS NULL)))",
                )?
                .query_map(params![p.id, now(), id, spare, how], |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            for id in same {
                ways::end_new(t, &all, &p.id, &id, true)?;
            }
            ways::forget_signed_out(t, &p.id)?;
            me::about_session(t, &p.id, &p.session)
        })
        .await
        .map(Json)
}
/// Puts every record that a refused sign-in changed back to what it was before. What it wrote stays as an old version.
pub async fn put_back(State(app): S, p: Person, At(id): At<String>) -> Answer {
    p.settled()?;
    app.db
        .run(move |t| {
            t.query_row("SELECT 1 FROM returns WHERE id = ?1 AND user = ?2 AND state = 'refused'", [&id, &p.id], |_| Ok(()))
                .optional()?
                .ok_or_else(Fail::not_found)?;
            store::put_back(t, &p.id, &id)?;
            t.execute("DELETE FROM returns WHERE id = ?1", [&id])?;
            me::about_session(t, &p.id, &p.session)
        })
        .await
        .map(Json)
}
/// Any device may stop the link of whoever runs the server. A thief's phone can only delay with it.
pub async fn stop(State(app): S, EvenPaused(p): EvenPaused) -> Answer {
    app.db
        .run(move |t| {
            if t.execute(
                "UPDATE invites SET stopped = 1 WHERE kind = 'recover' AND user = ?1 AND stopped = 0 AND expires > ?2",
                params![p.id, now()],
            )? == 0
            {
                return Err(Fail::not_found());
            }
            me::about_session(t, &p.id, &p.session)
        })
        .await
        .map(Json)
}
