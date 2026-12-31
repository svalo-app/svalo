//! Devices that are signed in, and signing in a phone app with a code from the website.
use super::{me, passkeys, ways};
use crate::{
    App, At, Body, done,
    shared::{
        auth::{self, EvenPaused, Visitor},
        fail::{Answer, Fail},
        notice,
        refused::Kind,
        secret,
        time::now,
    },
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, header},
    response::{IntoResponse, Response},
};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::json;
use std::sync::Arc;

type S = State<Arc<App>>;

/// A code dies with the sign-in that made it.
pub struct Pairing {
    user: String,
    session: String,
}
/// Lets another device in for good, so it needs the passkey: a borrowed unlocked phone must not be enough.
pub async fn pair(State(app): S, EvenPaused(p): EvenPaused) -> Answer {
    p.proved()?;
    app.limits.count(format!("pair {}", p.id), 5)?;
    let code = secret::short_code()?;
    let expires = app.account.pairs.put(code.clone(), Pairing { user: p.id, session: p.session })?;
    Ok(Json(json!({ "code": code, "expires": expires })))
}
#[derive(Deserialize)]
pub struct PairFinish {
    code: String,
    device: String,
    #[serde(default)]
    token: bool,
}
/// The new sign-in has no passkey behind it, so steps that need one stay closed to it.
pub async fn pair_finish(State(app): S, visitor: Visitor, headers: HeaderMap, Body(b): Body<PairFinish>) -> Result<Response, Fail> {
    visitor.door(&app, Kind::Pair, 10)?;
    let wrong = || Fail::forbidden("This code is wrong or has expired");
    let device = passkeys::device_name(&b.device)?;
    let Pairing { user, session } = app.account.pairs.take(&secret::read_short_code(&b.code)).ok_or_else(|| {
        app.refused.wrong(Kind::Pair);
        wrong()
    })?;
    let here = auth::person(&app, &headers, &visitor).await?;
    let (me, token) = app
        .db
        .run(move |t| {
            // As new as the sign-in that let it in
            let back: Option<String> = t
                .query_row(
                    "SELECT r.id FROM sessions s LEFT JOIN returns r ON r.id = s.back AND r.state = 'new' AND r.until > ?3 WHERE s.id = ?1 AND s.user = ?2",
                    params![session, user, now()],
                    |r| r.get(0),
                )
                .optional()?
                .ok_or_else(wrong)?;
            auth::end_replaced(t, here.as_ref())?;
            let token = auth::new_session(t, &user, &device, None, back.as_deref())?;
            ways::let_in_by(t, &token, &session)?;
            notice::tell(t, &user, "device_joined", &device)?;
            Ok((me::about(t, &user, &token)?, token))
        })
        .await?;
    passkeys::session(&app, me, &token, b.token)
}
pub async fn sign_out(State(app): S, EvenPaused(p): EvenPaused) -> Result<Response, Fail> {
    end(&app, p.id, p.session, None).await?;
    Ok(([(header::SET_COOKIE, auth::cookie(&app, None)?)], done()).into_response())
}
pub async fn remove(State(app): S, EvenPaused(p): EvenPaused, At(id): At<String>) -> Result<Response, Fail> {
    if let Some(back) = p.back().map(str::to_owned) {
        let (own, id) = (p.session == id, id.clone());
        let grown: bool = app
            .db
            .run(move |t| Ok(t.query_row("SELECT EXISTS (SELECT 1 FROM sessions WHERE id = ?1 AND back = ?2)", [id, back], |r| r.get(0))?))
            .await?;
        if !own && !grown {
            p.settled()?;
        }
    }
    // Sent away by another device, it is as strange as any
    let away = Some(Away { new: p.back().is_some(), sure: p.proved().is_ok() && !p.only_lent(), by: p.session });
    if end(&app, p.id, id, away).await? { Ok(done()) } else { Err(Fail::not_found()) }
}
/// Which device sends another one away.
struct Away {
    by: String,
    new: bool,
    /// Confirmed a moment ago with something that does not lie on an unlocked phone.
    sure: bool,
}
/// Ends a sign-in of this person and the rooms it opened, also when the phone hangs up in the middle.
async fn end(app: &Arc<App>, user: String, session: String, away: Option<Away>) -> Result<bool, Fail> {
    let all = app.clone();
    app.db
        .run(move |t| {
            if let Some(a) = away.as_ref().filter(|a| !a.sure && a.by != session) {
                last_that_could_stop(t, &user, &session, &a.by)?;
            }
            let gone = t.execute("DELETE FROM sessions WHERE id = ?1 AND user = ?2", params![session, user])? > 0;
            if let Some(a) = away {
                t.execute("DELETE FROM known WHERE session = ?1 AND user = ?2", [&session, &user])?;
                if gone && !a.new {
                    ways::forget_signed_out(t, &user)?;
                }
            }
            if gone {
                all.rooms.signed_out(&session);
            }
            Ok(gone)
        })
        .await
}
/// While a step waits (a lock without an end takes nothing away), somebody with the unlocked phone must not send away the last other device that could stop it.
fn last_that_could_stop(t: &Transaction, user: &str, session: &str, by: &str) -> Result<(), Fail> {
    let last: bool = t.query_row(
        "SELECT EXISTS (SELECT 1 FROM later WHERE user = ?1 AND what <> 'locked') AND EXISTS (SELECT 1 FROM sessions WHERE user = ?1 AND id = ?2)
             AND NOT EXISTS (SELECT 1 FROM sessions s LEFT JOIN returns r ON r.id = s.back AND r.state = 'new' AND r.until > ?4 WHERE s.user = ?1 AND s.id NOT IN (?2, ?3) AND r.id IS NULL)",
        params![user, session, by, now()],
        |r| r.get(0),
    )?;
    if last { Err(Fail::confirm_with_own()) } else { Ok(()) }
}
