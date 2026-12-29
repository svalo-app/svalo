//! Signing in to the Android app through the browser, where passkeys, password managers and Google work. The app keeps a secret
//! and shows only its hash. The code that comes back by a verified link is worth nothing without that secret.
use super::{me, passkeys, ways};
use crate::{
    App, Body,
    shared::{
        auth::{self, EvenPaused, Visitor},
        fail::{Answer, Fail},
        notice,
        refused::Kind,
        secret,
        time::now,
    },
};
use axum::{Json, extract::State, http::HeaderMap, response::Response};
use rusqlite::{OptionalExtension, params};
use serde::Deserialize;
use serde_json::json;
use std::sync::{Arc, Mutex, PoisonError};

type S = State<Arc<App>>;

/// What the browser gives to the app.
#[derive(Clone)]
pub struct LetIn {
    challenge: String,
    user: String,
    session: String,
    /// When and with what the person confirmed, if it was in this round.
    confirmed: Option<(i64, String)>,
    /// The sign-in that came out of it, for an answer that got lost.
    made: Arc<Mutex<Option<String>>>,
}

fn on(app: &App) -> Result<&url::Url, Fail> {
    app.config.app_link.as_ref().ok_or_else(Fail::not_found)
}
#[derive(Deserialize)]
pub struct Start {
    challenge: String,
}
pub async fn start(State(app): S, visitor: Visitor, Body(b): Body<Start>) -> Answer {
    on(&app)?;
    visitor.door(&app, Kind::Pair, 20)?;
    if b.challenge.len() != 43 || !b.challenge.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_') {
        return Err(Fail::invalid("challenge: 43 signs of base64url"));
    }
    // Once more changes nothing, or a page that is loaded again would forget when it began
    let began = app.account.rounds.peek(&b.challenge);
    let expires = match began {
        Some(began) => began + super::ROUND,
        None => app.account.rounds.put(b.challenge, now())?,
    };
    Ok(Json(json!({ "expires": expires })))
}

#[derive(Deserialize)]
pub struct Ask {
    challenge: String,
    #[serde(rename = "as")]
    who: Option<String>,
}
/// The person tapped "Sign in the app on this phone". As strong as letting another device in with a code.
pub async fn let_in(State(app): S, EvenPaused(p): EvenPaused, Body(b): Body<Ask>) -> Answer {
    let link = on(&app)?.clone();
    if b.who.is_some_and(|who| who != p.id) {
        return Err(Fail::other_person());
    }
    p.proved()?;
    app.limits.count(format!("pair {}", p.id), 5)?;
    let began = app.account.rounds.peek(&b.challenge).ok_or_else(|| Fail::forbidden("This took too long, start again in the app"))?;
    let confirmed = p.passkey_at.filter(|at| *at >= began).map(|at| (at, p.proof().to_owned()));
    let code = secret::token("")?;
    let given = LetIn { challenge: b.challenge, user: p.id, session: p.session, confirmed, made: Arc::default() };
    let expires = app.account.let_in.put(code.clone(), given)?;
    Ok(Json(json!({ "link": format!("{link}#code={code}"), "expires": expires })))
}

#[derive(Deserialize)]
pub struct Finish {
    code: String,
    secret: String,
    device: String,
    #[serde(rename = "as")]
    who: Option<String>,
    #[serde(default)]
    token: bool,
}
pub async fn finish(State(app): S, visitor: Visitor, headers: HeaderMap, Body(b): Body<Finish>) -> Result<Response, Fail> {
    on(&app)?;
    visitor.door(&app, Kind::Pair, 10)?;
    let wrong = || Fail::forbidden("This code is wrong or has expired");
    let device = passkeys::device_name(&b.device)?;
    let given = app.account.let_in.peek(&b.code).filter(|g| g.challenge == secret::challenge(&b.secret)).ok_or_else(|| {
        app.refused.wrong(Kind::Pair);
        wrong()
    })?;
    if b.who.as_ref().is_some_and(|who| *who != given.user) {
        return Err(Fail::other_person());
    }
    let here = auth::person(&app, &headers, &visitor).await?;
    let all = app.clone();
    let done = app
        .db
        .run(move |t| {
            let mut made = given.made.lock().unwrap_or_else(PoisonError::into_inner);
            if let Some(session) = made.as_ref() {
                if here.as_ref().is_some_and(|p| p.session == *session) {
                    return Ok((me::about_session(t, &given.user, session)?, None));
                }
                let token = auth::new_token(t, session)?.ok_or_else(wrong)?;
                return Ok((me::about_session(t, &given.user, session)?, Some(token)));
            }
            // As new as the sign-in in the browser, which must still be there
            let back: Option<String> = t
                .query_row(
                    "SELECT r.id FROM sessions s LEFT JOIN returns r ON r.id = s.back AND r.state = 'new' AND r.until > ?3 WHERE s.id = ?1 AND s.user = ?2",
                    params![given.session, given.user, now()],
                    |r| r.get(0),
                )
                .optional()?
                .ok_or_else(wrong)?;
            if let Some(here) = here.as_ref().filter(|p| p.id == given.user) {
                let (at, how) = given.confirmed.as_ref().ok_or_else(Fail::confirm)?;
                ways::confirm(t, here, how, back.as_deref(), *at)?;
                *made = Some(here.session.clone());
                return Ok((me::about_session(t, &given.user, &here.session)?, None));
            }
            auth::end_replaced(t, here.as_ref())?;
            let at = given.confirmed.as_ref().map(|(at, _)| *at);
            let token = auth::new_session(t, &given.user, &device, at, back.as_deref())?;
            t.execute(
                "UPDATE sessions SET proof = ?1 WHERE hash = ?2",
                params![given.confirmed.as_ref().map(|(_, how)| how), secret::hash(&token)],
            )?;
            ways::let_in_by(t, &token, &given.session)?;
            let session: String = t.query_row("SELECT id FROM sessions WHERE hash = ?1", [secret::hash(&token)], |r| r.get(0))?;
            notice::tell(t, &given.user, "device_joined", &device)?;
            // Used up from here on, also when the phone hangs up in the middle
            all.account.rounds.take(&given.challenge);
            let me = me::about_session(t, &given.user, &session)?;
            *made = Some(session);
            Ok((me, Some(token)))
        })
        .await?;
    ways::answer(&app, done, b.token)
}
