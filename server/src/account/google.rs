//! Signing in with Google. We ask only who it is and get a number, no name and no address. Nothing of Google is on our pages.
//! The round ends in the browser where it began: a cookie of its own ties it there, or somebody could send a person their own
//! Google link and get their training.
use super::{
    back::Repeat,
    passkeys::{self, Way},
    ways::{self, Shown},
};
use crate::{
    App, Asked, Body,
    config::GoogleSettings,
    shared::{
        auth::{self, EvenPaused, Person, Visitor},
        fail::{Answer, Fail},
        notice, outside,
        post::Warning,
        refused::Kind,
        secret,
        time::now,
    },
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{sync::Arc, time::Duration};
use tokio::sync::Semaphore;
use ureq::Agent;
use url::Url;

type S = State<Arc<App>>;
const LONGEST: Duration = Duration::from_secs(15);
const LARGEST: u64 = 64 << 10;
/// How long somebody may take at Google.
pub const LIFE: i64 = 10 * crate::shared::time::MINUTE;
const ISSUERS: [&str; 2] = ["https://accounts.google.com", "accounts.google.com"];

pub struct Client {
    settings: Option<Arc<GoogleSettings>>,
    agent: Agent,
    gate: Arc<Semaphore>,
}
impl Client {
    pub fn new(settings: Option<GoogleSettings>) -> Self {
        Client { settings: settings.map(Arc::new), agent: outside::agent(LONGEST), gate: Arc::new(Semaphore::new(8)) }
    }
    pub fn on(&self) -> bool {
        self.settings.is_some()
    }
    fn settings(&self) -> Result<Arc<GoogleSettings>, Fail> {
        self.settings.clone().ok_or_else(Fail::not_found)
    }
    /// Who it was, straight from Google. Its answer needs no check of its signature then, because nobody else can have written it.
    async fn who(&self, code: String, verifier: String, back: String) -> Result<Value, &'static str> {
        let settings = self.settings.clone().ok_or("off")?;
        let place = self.gate.clone().acquire_owned().await.map_err(|_| "closed")?;
        let agent = self.agent.clone();
        let asked = tokio::task::spawn_blocking(move || {
            let _place = place;
            let address = settings.token.join("/token").map_err(|_| "address")?;
            let form = [
                ("grant_type", "authorization_code"),
                ("code", &code),
                ("client_id", &settings.id),
                ("client_secret", &settings.secret),
                ("redirect_uri", &back),
                ("code_verifier", &verifier),
            ];
            let mut answer = agent.post(address.as_str()).send_form(form).map_err(|_| "no answer")?;
            if answer.status() != 200 {
                return Err("refused");
            }
            let text = answer.body_mut().with_config().limit(LARGEST).read_to_string().map_err(|_| "no answer")?;
            let all: Value = serde_json::from_str(&text).map_err(|_| "not JSON")?;
            let token = all.get("id_token").and_then(Value::as_str).ok_or("no id_token")?;
            let middle = token.split('.').nth(1).and_then(|m| URL_SAFE_NO_PAD.decode(m).ok()).ok_or("id_token")?;
            serde_json::from_slice(&middle).map_err(|_| "id_token")
        });
        asked.await.map_err(|_| "stopped")?
    }
}

/// A round that has begun.
pub struct Round {
    verifier: String,
    nonce: String,
    tie: [u8; 32],
    why: Why,
}
/// Google has answered. The page fetches the rest, because the sign-in's cookie does not come along from another site.
#[derive(Clone)]
pub struct Proven {
    sub: String,
    tie: [u8; 32],
    why: Why,
}
#[derive(Clone)]
enum Why {
    SignIn,
    /// The invite stays here and never goes to Google.
    Join {
        invite: String,
    },
    Add {
        user: String,
        session: String,
    },
    /// Only this person may come back from it.
    Confirm {
        user: String,
    },
}

fn cookie_name(app: &App) -> &'static str {
    if app.config.secure() { "__Host-svalo-google" } else { "svalo-google" }
}
fn back(app: &App) -> String {
    format!("{}/api/google/back", app.config.origin_text())
}

#[derive(Deserialize)]
pub struct Start {
    what: String,
    invite: Option<String>,
}
pub async fn start(State(app): S, visitor: Visitor, headers: HeaderMap, Body(b): Body<Start>) -> Result<Response, Fail> {
    let settings = app.google.settings()?;
    visitor.door(&app, Kind::Signin, 30)?;
    let here = auth::person(&app, &headers, &visitor).await?;
    let why = match (b.what.as_str(), b.invite, here) {
        ("signin", None, _) => Why::SignIn,
        ("join", Some(invite), _) => {
            let code = invite.clone();
            app.db.run(move |t| passkeys::new_person(t, &code)).await.inspect_err(passkeys::wrong_invite(&app))?;
            Why::Join { invite }
        }
        ("add", None, Some(p)) => {
            p.confirmed()?;
            Why::Add { user: p.id, session: p.session }
        }
        ("confirm", None, Some(p)) => Why::Confirm { user: p.id },
        ("add" | "confirm", None, None) => return Err(Fail::signed_out()),
        _ => return Err(Fail::invalid("what: signin, join with an invite, add or confirm")),
    };
    let (state, tie, nonce, verifier) = (secret::token("")?, secret::token("")?, secret::token("")?, secret::token("")?);
    let mut url = settings.page.join("/o/oauth2/v2/auth").map_err(Fail::server)?;
    url.query_pairs_mut().extend_pairs([
        ("response_type", "code"),
        ("client_id", &settings.id),
        ("redirect_uri", &back(&app)),
        ("scope", "openid"),
        ("state", &state),
        ("nonce", &nonce),
        ("code_challenge", &secret::challenge(&verifier)),
        ("code_challenge_method", "S256"),
        ("prompt", "select_account"),
    ]);
    app.account.googles.put(state, Round { verifier, nonce, tie: secret::hash(&tie), why })?;
    // Lax: it has to come along when Google sends the person back
    let secure = if app.config.secure() { "; Secure" } else { "" };
    let cookie = format!("{}={tie}; Path=/; HttpOnly; SameSite=Lax; Max-Age={}{secure}", cookie_name(&app), LIFE / 1000);
    let cookie = HeaderValue::from_str(&cookie).map_err(Fail::server)?;
    Ok(([(header::SET_COOKIE, cookie)], Json(json!({ "url": url.as_str() }))).into_response())
}
fn tied(app: &App, headers: &HeaderMap, tie: &[u8; 32]) -> bool {
    auth::read_cookie(headers, cookie_name(app)).is_some_and(|c| secret::hash(&c) == *tie)
}

#[derive(Deserialize)]
pub struct Returned {
    state: Option<String>,
    code: Option<String>,
    error: Option<String>,
}
/// Google sends the browser here. It goes on to our page at once, so that the code does not stay in the address bar.
pub async fn returned(State(app): S, visitor: Visitor, headers: HeaderMap, asked: Result<Asked<Returned>, Fail>) -> Result<Response, Fail> {
    app.google.settings()?;
    visitor.door(&app, Kind::Signin, 30)?;
    let word = match asked {
        Ok(Asked(r)) => match look(&app, &headers, r).await {
            Ok(ticket) => ticket,
            Err(word) => word.into(),
        },
        Err(_) => "failed".into(),
    };
    // `failed` and `cancelled` are no tickets: those have 43 signs
    let to = Url::parse(&format!("{}/#google={word}", app.config.origin_text())).map_err(Fail::server)?;
    let to = HeaderValue::from_str(to.as_str()).map_err(Fail::server)?;
    Ok((StatusCode::SEE_OTHER, [(header::LOCATION, to)]).into_response())
}
async fn look(app: &App, headers: &HeaderMap, r: Returned) -> Result<String, &'static str> {
    let state = r.state.ok_or("failed")?;
    let round = app.account.googles.take(&state).filter(|round| tied(app, headers, &round.tie)).ok_or("failed")?;
    let code = match (r.code, r.error) {
        (Some(code), None) if code.len() <= 2000 => code,
        (_, Some(e)) if e == "access_denied" => return Err("cancelled"),
        _ => return Err("failed"),
    };
    let asked = app.google.who(code, round.verifier, back(app)).await;
    let sub = asked.and_then(|claims| sub(&claims, &app.google.settings.as_ref().ok_or("off")?.id, &round.nonce));
    let sub = sub.map_err(|why| {
        // Only which step it was, nothing of what Google said
        eprintln!("error: Google: {why}");
        "failed"
    })?;
    let ticket = secret::token("").map_err(|_| "failed")?;
    app.account.proven.put(ticket.clone(), Proven { sub, tie: round.tie, why: round.why }).map_err(|_| "failed")?;
    Ok(ticket)
}
/// Meant for us, for this round, and still valid.
fn sub(claims: &Value, id: &str, nonce: &str) -> Result<String, &'static str> {
    let text = |name: &str| claims.get(name).and_then(Value::as_str).unwrap_or_default();
    if !ISSUERS.contains(&text("iss")) {
        return Err("another issuer");
    }
    if text("aud") != id {
        return Err("meant for somebody else");
    }
    if text("nonce") != nonce {
        return Err("another round");
    }
    if claims.get("exp").and_then(Value::as_i64).is_none_or(|exp| exp <= now() / 1000) {
        return Err("too old");
    }
    let sub = text("sub");
    if (1..=255).contains(&sub.len()) && sub.bytes().all(|c| c.is_ascii_graphic()) { Ok(sub.into()) } else { Err("no number") }
}

#[derive(Deserialize)]
pub struct Finish {
    ticket: String,
    device: String,
    name: Option<String>,
    known: Option<String>,
    #[serde(default)]
    token: bool,
}
pub async fn finish(State(app): S, visitor: Visitor, headers: HeaderMap, Body(b): Body<Finish>) -> Result<Response, Fail> {
    app.google.settings()?;
    visitor.door(&app, Kind::Signin, 30)?;
    let device = passkeys::device_name(&b.device)?;
    let late = || Fail::forbidden("This took too long, start again");
    let repeat = Repeat::of(&headers, &["google", &b.ticket])?;
    let first = repeat.clone();
    let all = app.clone();
    if let Some((me, token)) = app.db.run(move |t| first.again(&all, t)).await? {
        return passkeys::session(&app, me, &token, b.token);
    }
    // Also asked here: a page could be opened with somebody else's ticket in its address
    let proven = app.account.proven.peek(&b.ticket).filter(|p| tied(&app, &headers, &p.tie)).ok_or_else(late)?;
    let here = auth::person(&app, &headers, &visitor).await?;
    let all = app.clone();
    let done = app
        .db
        .run(move |t| {
            let done = match &proven.why {
                Why::Add { user, session } => {
                    let here = here.as_ref().filter(|p| (&p.id, &p.session) == (user, session)).ok_or_else(Fail::other_person)?;
                    (add(t, &all, here, &proven.sub)?, None)
                }
                Why::Join { invite } => {
                    let name = b.name.as_deref().ok_or_else(|| Fail::invalid("name: is missing"))?;
                    let user = webauthn_rs::prelude::Uuid::new_v4().to_string();
                    let (me, token) = passkeys::enter(t, invite, None, &user, name, &device, &Way::Google(&proven.sub), here.as_ref())?;
                    (me, Some(token))
                }
                Why::SignIn | Why::Confirm { .. } => {
                    let (user, shut): (String, i64) = t
                        .query_row("SELECT user, shut FROM googles WHERE sub = ?1", [&proven.sub], |r| Ok((r.get(0)?, r.get(1)?)))
                        .optional()?
                        .ok_or_else(Fail::no_account)?;
                    if let Why::Confirm { user: meant } = &proven.why
                        && (*meant != user || here.as_ref().is_none_or(|p| p.id != user))
                    {
                        return Err(Fail::other_person());
                    }
                    // Nor on a device that is new itself: it would end its limits
                    if shut > now() && here.as_ref().is_none_or(|p| p.id != user || p.back().is_some()) {
                        return Err(Fail::new_sign_in(Some(shut)));
                    }
                    let shown = Shown {
                        user: &user,
                        how: "google",
                        proof: "google",
                        device: &device,
                        back: None,
                        known: b.known.as_deref(),
                        used: None,
                    };
                    ways::come_in(t, &all, shown, here.as_ref())?
                }
            };
            all.account.proven.take(&b.ticket).ok_or_else(late)?;
            repeat.done(&all, &done.0)?;
            Ok(done)
        })
        .await
        .inspect_err(passkeys::wrong_invite(&app))?;
    ways::answer(&app, done, b.token)
}
fn add(t: &Transaction, app: &App, p: &Person, sub: &str) -> Result<Value, Fail> {
    p.settled()?;
    if !auth::alive(t, &p.id, &p.session)? {
        return Err(Fail::signed_out());
    }
    let whose: Option<String> = t.query_row("SELECT user FROM googles WHERE sub = ?1", [sub], |r| r.get(0)).optional()?;
    match whose {
        Some(user) if user != p.id => return Err(Fail::conflict("Another account here uses this Google account")),
        Some(_) => {
            // The unlocked phone alone does not open again what "This wasn't me" has shut
            if !p.only_lent() {
                t.execute("UPDATE googles SET shut = 0 WHERE sub = ?1", [sub])?;
            }
        }
        None => {
            if t.execute(
                "INSERT INTO googles (sub, user, since) VALUES (?1, ?2, ?3) ON CONFLICT (user) DO NOTHING",
                params![sub, p.id, now()],
            )? == 0
            {
                return Err(Fail::invalid("Another Google account is connected already. Remove it first"));
            }
            notice::tell(t, &p.id, "google_added", "")?;
            app.post.warn(t, &p.id, &Warning::WayAdded("a Google account"))?;
        }
    }
    super::me::about_session(t, &p.id, &p.session)
}
pub async fn remove(State(app): S, EvenPaused(p): EvenPaused) -> Answer {
    p.confirmed()?;
    let all = app.clone();
    app.db
        .run(move |t| {
            // Without another way there is nothing left, so this never has to wait
            ways::may_remove(t, &p, ways::Gone::Google)?;
            if t.execute("DELETE FROM googles WHERE user = ?1", [&p.id])? == 0 {
                return Err(Fail::not_found());
            }
            notice::tell(t, &p.id, "google_removed", "")?;
            all.post.warn(t, &p.id, &Warning::WayRemoved("Google"))?;
            super::me::about_session(t, &p.id, &p.session)
        })
        .await
        .map(Json)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn everything_in_the_answer_has_to_fit() {
        let good = json!({ "iss": ISSUERS[0], "aud": "us", "nonce": "n", "exp": now() / 1000 + 60, "sub": "1234567890" });
        assert_eq!(sub(&good, "us", "n").as_deref(), Ok("1234567890"));
        for (field, value) in [
            ("iss", json!("https://accounts.google.com.evil.example")),
            ("aud", json!("them")),
            ("aud", json!(["us", "them"])),
            ("nonce", json!("m")),
            ("nonce", Value::Null),
            ("exp", json!(now() / 1000 - 1)),
            ("exp", json!("9999999999")),
            ("sub", json!("")),
            ("sub", json!(5)),
            ("sub", json!("1 2")),
        ] {
            let mut bad = good.clone();
            bad[field] = value;
            assert!(sub(&bad, "us", "n").is_err(), "{field}");
        }
    }
}
