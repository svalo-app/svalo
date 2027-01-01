//! Who is asking. A handler that takes a `Person` runs only for a signed-in person, one that takes an `Ai` only for a connected AI.
//! The two are kept in separate tables, so an AI's key can never open a person's part of the interface.
use super::refused::Kind;
use super::{
    fail::Fail,
    limit,
    line::{Held, Peer},
    secret,
    share::Share,
    time::{DAY, HOUR, MINUTE, now},
};
use crate::{App, plan::plan};
use axum::{
    extract::{ConnectInfo, FromRequestParts, Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, header, request::Parts},
    middleware::Next,
    response::{IntoResponse, Response},
};
use rusqlite::{OptionalExtension, Transaction, params};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

/// A sign-in ends after this long without use. Training is irregular, and offline phones should not be locked out.
const SESSION_LIFE: i64 = 180 * DAY;
/// Wrong tokens from one address in a minute. After that nothing from there is looked up.
const WRONG: u32 = 100;
/// The header in which the website names the person it shows. Missing in older apps and on phones, which have no cookie.
const WHO: &str = "x-svalo-person";
/// How long a used passkey counts for steps that need one.
const CONFIRMED: i64 = 10 * MINUTE;

/// Long enough for a full sync over a bad connection.
const LONGEST: std::time::Duration = std::time::Duration::from_secs(60);

#[derive(Clone, Debug)]
pub struct Person {
    pub id: String,
    pub name: String,
    pub owner: bool,
    pub session: String,
    pub paused: bool,
    /// They took everything to another server: the copy here can be read, but not changed.
    moved: Option<Moved>,
    /// Their time here is over: the same for them, see `plan`.
    ended: bool,
    /// Came back without the passkey a short time ago: what it grew out of, and until when it counts as new.
    new: Option<(String, i64)>,
    /// When the person last confirmed that it is them, also in another way than with a passkey.
    pub passkey_at: Option<i64>,
    proof: Option<String>,
    /// Came in with a password, a mail or Google, and no passkey or spare key was shown here since.
    weak: bool,
    /// This request moved the end of the sign-in further away.
    prolonged: bool,
    /// Held until the work is done, and by the answer until it has gone out.
    pub turn: Option<limit::Turn>,
}
/// Where somebody went, and when the copy here is deleted.
#[derive(Clone, Debug)]
struct Moved {
    to: String,
    until: Option<i64>,
}
impl Moved {
    /// The two columns that `JOINED` brings: where to, and until when.
    const COLUMNS: &str = "m.arg, iif(m.what = 'moved', m.due, NULL)";
    const JOINED: &str = "LEFT JOIN later m ON m.user = u.id AND m.what IN ('moved', 'locked')";
    fn read(r: &rusqlite::Row, first: usize) -> rusqlite::Result<Option<Self>> {
        let until = r.get(first + 1)?;
        Ok(r.get::<_, Option<String>>(first)?.map(|to| Moved { to, until }))
    }
}
/// Tells `gate` that the browser's cookie has to be prolonged as well.
#[derive(Clone, Default)]
struct Prolonged(Arc<AtomicBool>);

impl Person {
    /// Before anything of theirs is changed, where a request may also only read.
    pub fn still_here(&self) -> Result<(), Fail> {
        self.not_moved()?;
        if self.ended { Err(Fail::ended()) } else { Ok(()) }
    }
    fn not_moved(&self) -> Result<(), Fail> {
        self.moved.as_ref().map_or(Ok(()), |m| Err(Fail::moved(&m.to, m.until)))
    }
    /// The one change that somebody whose time is over can still make: throwing things away.
    pub fn may_throw_away(&self) -> bool {
        self.moved.is_none()
    }
    /// Not for a new sign-in: these are other people's things.
    pub fn owner_only(&self) -> Result<(), Fail> {
        self.settled()?;
        if !self.owner {
            return Err(Fail::forbidden("Only the owner of this server can see or change this"));
        }
        if self.weak { Err(Fail::confirm_with_passkey()) } else { Ok(()) }
    }
    /// For the owner's steps, where a password, a mail or Google is not enough.
    pub fn confirmed_as_owner(&self) -> Result<(), Fail> {
        self.confirmed()?;
        if self.weak || !matches!(self.proof(), "passkey" | "spare") { Err(Fail::confirm_with_passkey()) } else { Ok(()) }
    }
    /// What they confirmed with: passkey, spare, password, mail or google.
    pub fn proof(&self) -> &str {
        self.proof.as_deref().unwrap_or("passkey")
    }
    /// Whoever holds the unlocked phone can also open its mailbox and its Google account, so what only these confirmed waits
    /// where it would shut the person out.
    pub fn only_lent(&self) -> bool {
        matches!(self.proof(), "google" | "mail")
    }
    /// What this sign-in grew out of, while that is new.
    pub fn back(&self) -> Option<&str> {
        self.new.as_ref().map(|(back, _)| back.as_str())
    }
    pub fn new_until(&self) -> Option<i64> {
        self.new.as_ref().map(|(_, until)| *until)
    }
    /// Not for somebody who has just come back without the passkey: it could be a finder.
    pub fn settled(&self) -> Result<(), Fail> {
        self.new_until().map_or(Ok(()), |until| Err(Fail::new_sign_in(Some(until))))
    }
    /// For steps that would let someone in for good, or destroy everything: a borrowed unlocked phone is not enough.
    pub fn confirmed(&self) -> Result<(), Fail> {
        self.settled()?;
        self.proved()
    }
    /// The same also for a new sign-in. Only for steps whose result is as new as the sign-in itself.
    pub fn proved(&self) -> Result<(), Fail> {
        if self.passkey_at.is_some_and(|at| now() - at < CONFIRMED) { Ok(()) } else { Err(Fail::confirm()) }
    }
}

pub fn cookie_name(app: &App) -> &'static str {
    if app.config.secure() { "__Host-svalo" } else { "svalo" }
}
/// The browser keeps it from the page's own code, from other sites, and (`__Host-`) from being set by a neighbouring subdomain.
pub fn cookie(app: &App, token: Option<&str>) -> Result<HeaderValue, Fail> {
    let secure = if app.config.secure() { "; Secure" } else { "" };
    let (value, seconds) = token.map_or(("", 0), |t| (t, SESSION_LIFE / 1000));
    HeaderValue::from_str(&format!("{}={value}; Path=/; HttpOnly; SameSite=Strict; Max-Age={seconds}{secure}", cookie_name(app)))
        .map_err(Fail::server)
}
pub fn bearer(headers: &HeaderMap) -> Option<&str> {
    let (kind, token) = headers.get(header::AUTHORIZATION)?.to_str().ok()?.split_once(' ')?;
    kind.eq_ignore_ascii_case("bearer").then(|| token.trim())
}
fn session_token(app: &App, headers: &HeaderMap) -> Option<String> {
    if headers.contains_key(header::AUTHORIZATION) {
        return bearer(headers).map(str::to_owned);
    }
    read_cookie(headers, cookie_name(app))
}
pub fn read_cookie(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|c| c.trim().split_once('='))
        .find(|(n, _)| *n == name)
        .map(|(_, v)| v.to_owned())
}

/// The person behind the request, or nothing. Does not refuse by itself.
pub async fn person(app: &App, headers: &HeaderMap, from: &Visitor) -> Result<Option<Person>, Fail> {
    let Some(token) = session_token(app, headers).filter(|t| !t.is_empty()) else { return Ok(None) };
    from.may_try(app, Kind::Key)?;
    let found = app.db.run(move |t| {
        let (hash, at) = (secret::hash(&token), now());
        // Also at the first use on a new day, because the day is what whoever runs the server sees
        let later = |used: i64| at - used > HOUR || at / DAY != used / DAY;
        let found = t.prepare_cached(&format!("SELECT u.id, u.name, u.owner, s.id, s.passkey_at, s.used, u.paused IS NOT NULL, b.id, b.until, s.proof, s.way IS NOT NULL, {}, {} FROM sessions s JOIN users u ON u.id = s.user {} LEFT JOIN returns b ON b.id = s.back AND b.state = 'new' AND b.until > ?3 WHERE s.hash = ?1 AND s.used > ?2", Moved::COLUMNS, plan().over("u.id", "?3"), Moved::JOINED))?.query_row(params![hash, at - SESSION_LIFE, at],
            |r| Ok(Person { new: r.get::<_, Option<String>>(7)?.zip(r.get(8)?), proof: r.get(9)?, weak: r.get(10)?, id: r.get(0)?, name: r.get(1)?, owner: r.get(2)?, session: r.get(3)?, passkey_at: r.get(4)?, paused: r.get(6)?, moved: Moved::read(r, 11)?, ended: r.get(13)?, prolonged: later(r.get(5)?), turn: None })).optional()?;
        if found.as_ref().is_some_and(|p| p.prolonged) {
            t.execute("UPDATE sessions SET used = ?1 WHERE hash = ?2", params![at, hash])?;
            // Its mark lasts as long after the last use, not after the sign-in
            t.execute("UPDATE known SET used = ?1 WHERE session = (SELECT id FROM sessions WHERE hash = ?2)", params![at, hash])?;
        }
        Ok(found)
    }).await?;
    if found.is_none() {
        from.was_wrong(app, Kind::Key)?;
    }
    Ok(found)
}

/// Somebody signed in, also while their account is paused or has moved. Only for what they need to see to their account and to leave.
/// Everything else asks for a `Person`, so a new request is closed to them unless someone opens it on purpose.
pub struct EvenPaused(pub Person);
impl FromRequestParts<Arc<App>> for Person {
    type Rejection = Fail;
    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self, Fail> {
        let EvenMoved(person) = EvenMoved::from_request_parts(parts, app).await?;
        // Every DELETE that asks for a `Person` only takes something back: a coach, an AI, a friend's look
        if !matches!(parts.method, Method::GET | Method::HEAD | Method::DELETE) {
            person.still_here()?;
        }
        Ok(person)
    }
}
/// The same for a request that may only read, although it is a POST. It has to ask `still_here` itself before it changes anything.
pub struct EvenMoved(pub Person);
impl FromRequestParts<Arc<App>> for EvenMoved {
    type Rejection = Fail;
    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self, Fail> {
        let EvenPaused(person) = EvenPaused::from_request_parts(parts, app).await?;
        if person.paused { Err(Fail::paused()) } else { Ok(EvenMoved(person)) }
    }
}
/// Also somebody whose time is over, for the little that has to stay possible: telling us what is wrong, reporting a gym.
pub struct EvenEnded(pub Person);
impl FromRequestParts<Arc<App>> for EvenEnded {
    type Rejection = Fail;
    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self, Fail> {
        let EvenMoved(person) = EvenMoved::from_request_parts(parts, app).await?;
        person.not_moved()?;
        Ok(EvenEnded(person))
    }
}
impl FromRequestParts<Arc<App>> for EvenPaused {
    type Rejection = Fail;
    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self, Fail> {
        let from = Visitor::of(parts);
        let mut person = person(app, &parts.headers, &from).await?.ok_or_else(Fail::signed_out)?;
        // The page says whom it shows. A browser has one cookie, and connecting an AI can make it somebody else's
        if parts.headers.get(WHO).is_some_and(|w| w.as_bytes() != person.id.as_bytes()) {
            return Err(Fail::signed_out());
        }
        if person.prolonged
            && let Some(p) = parts.extensions.get::<Prolonged>()
        {
            p.0.store(true, Ordering::Relaxed);
        }
        // Apart for whoever has just come in: they must not use up what the person needs to say "This wasn't me"
        let who = if person.back().is_some() { format!("new {}", person.id) } else { person.id.clone() };
        app.limits.count(format!("person {who}"), 300)?;
        let turn = app.turns.wait(&who).await?;
        from.hold(turn.clone());
        person.turn = Some(turn);
        Ok(EvenPaused(person))
    }
}

/// Starts a sign-in on a device. Returns the secret token, which is not stored.
/// `back`: what it grows out of, if that is new.
pub fn new_session(t: &Transaction, user: &str, device: &str, passkey_at: Option<i64>, back: Option<&str>) -> Result<String, Fail> {
    let (token, at) = (secret::token("svalo_s_")?, now());
    t.execute(
        "INSERT INTO sessions (hash, id, user, device, created, used, passkey_at, back) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6, ?7)",
        params![secret::hash(&token), secret::id()?, user, device, at, passkey_at, back],
    )?;
    Ok(token)
}
/// Another token for the same sign-in, because the answer with the first one never arrived. That one is dead then.
pub fn new_token(t: &Transaction, session: &str) -> Result<Option<String>, Fail> {
    let token = secret::token("svalo_s_")?;
    let hit = t.execute("UPDATE sessions SET hash = ?1 WHERE id = ?2", params![secret::hash(&token), session])?;
    Ok((hit > 0).then_some(token))
}
pub fn alive(t: &Transaction, user: &str, session: &str) -> Result<bool, Fail> {
    Ok(t.query_row("SELECT 1 FROM sessions WHERE id = ?1 AND user = ?2", [session, user], |_| Ok(())).optional()?.is_some())
}
/// The device is about to get a new sign-in, so nobody can use the one it had. Left alive, a late answer to it could
/// put its cookie back, and the browser would be another person than the app shows.
pub fn end_replaced(t: &Transaction, here: Option<&Person>) -> Result<(), Fail> {
    if let Some(p) = here {
        t.execute("DELETE FROM sessions WHERE id = ?1", [&p.session])?;
    }
    Ok(())
}
pub fn drop_old_sessions(t: &Transaction) -> Result<(), Fail> {
    t.execute("DELETE FROM sessions WHERE used < ?1", [now() - SESSION_LIFE])?;
    Ok(())
}

/// A connected AI. It acts for `user`, but may only read, and create proposals.
#[derive(Clone, Debug)]
pub struct Ai {
    pub connection: String,
    pub user: String,
    pub name: String,
    pub share: Share,
    pub turn: Option<limit::Turn>,
}

/// The key is looked up before anything about the address: everybody who uses the same AI service comes from its addresses, and one
/// of them with wrong keys must not close it for the others. A good key has a limit of its own.
pub async fn ai(app: &App, headers: &HeaderMap, from: &Visitor) -> Result<Option<Ai>, Fail> {
    let Some(token) = bearer(headers).map(str::to_owned) else { return Ok(None) };
    let found = app.db.run(move |t| {
        let at = now();
        let found = t.query_row(&format!("SELECT c.id, c.user, c.name, c.history, c.weight, c.used, u.paused IS NOT NULL, {}, {} FROM ai_tokens k JOIN ai_connections c ON c.id = k.connection JOIN users u ON u.id = c.user {} WHERE k.hash = ?1 AND k.kind IN ('key', 'access') AND (k.expires IS NULL OR k.expires > ?2)", Moved::COLUMNS, plan().over("u.id", "?2"), Moved::JOINED), params![secret::hash(&token), at],
            |r| Ok((Ai { connection: r.get(0)?, user: r.get(1)?, name: r.get(2)?, share: Share { history: r.get(3)?, weight: r.get(4)? }, turn: None }, r.get::<_, Option<i64>>(5)?, r.get(6)?, Moved::read(r, 7)?, r.get(9)?))).optional()?;
        if let Some((ai, used, ..)) = &found && at - used.unwrap_or(0) > MINUTE { t.execute("UPDATE ai_connections SET used = ?1 WHERE id = ?2", params![at, ai.connection])?; }
        Ok(found.map(|(ai, _, paused, moved, ended)| (ai, paused, moved, ended)))
    }).await?;
    let Some((mut ai, paused, moved, ended)) = found else {
        from.was_wrong(app, Kind::Key)?;
        return Ok(None);
    };
    app.limits.count(format!("ai {}", ai.connection), 120)?;
    if paused {
        return Err(Fail::paused());
    }
    if moved.is_some() {
        return Err(Fail::moved_away());
    }
    if ended {
        return Err(Fail::ended());
    }
    let turn = app.turns.wait(&ai.user).await?;
    from.hold(turn.clone());
    ai.turn = Some(turn);
    Ok(Some(ai))
}

/// For everything under /api. Another website must not be able to use a person's sign-in:
/// a request that changes something needs our own header, which browsers let only our own pages send.
pub async fn gate(State(app): State<Arc<App>>, mut request: Request, next: Next) -> Response {
    let prolonged = Prolonged::default();
    request.extensions_mut().insert(prolonged.clone());
    let token = if request.headers().contains_key(header::AUTHORIZATION) { None } else { session_token(&app, request.headers()) };
    let (headers, method) = (request.headers(), request.method().clone());
    let origin = headers.get(header::ORIGIN).and_then(|o| o.to_str().ok()).map(str::to_owned);
    let shell = origin.as_ref().filter(|o| app.config.shells.contains(o)).and_then(|o| HeaderValue::from_str(o).ok());
    let mut response = if method == Method::OPTIONS {
        // Without "allow credentials", so a shell can never use the cookie of a browser
        StatusCode::NO_CONTENT.into_response()
    } else if origin.is_some() && shell.is_none() && origin != Some(app.config.origin_text()) {
        Fail::forbidden("This page may not call the server").into_response()
    } else if method != Method::GET && method != Method::HEAD && headers.get("x-svalo").is_none_or(|v| v != "1") {
        Fail::forbidden("The header X-Svalo is missing").into_response()
    } else {
        next.run(request).await
    };
    let h = response.headers_mut();
    // A cookie has an end of its own, which would come even for a browser in daily use
    if prolonged.0.load(Ordering::Relaxed)
        && !h.contains_key(header::SET_COOKIE)
        && let Some(Ok(cookie)) = token.map(|t| cookie(&app, Some(&t)))
    {
        h.insert(header::SET_COOKIE, cookie);
    }
    if let Some(shell) = shell {
        h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, shell);
        if method == Method::OPTIONS {
            h.insert(header::ACCESS_CONTROL_ALLOW_METHODS, HeaderValue::from_static("GET, POST, PUT, PATCH, DELETE"));
            h.insert(
                header::ACCESS_CONTROL_ALLOW_HEADERS,
                HeaderValue::from_static("authorization, content-type, x-svalo, idempotency-key"),
            );
            h.insert(header::ACCESS_CONTROL_MAX_AGE, HeaderValue::from_static("86400"));
        }
    }
    h.append(header::VARY, HeaderValue::from_static("origin"));
    response
}
/// Answers hold personal data: no cache may keep them unless one says so itself, and no browser may guess another type.
pub async fn private(State(app): State<Arc<App>>, mut request: Request, next: Next) -> Response {
    // Counted before anything is read: requests that never end would use up the memory and the connections
    let peer = request.extensions().get::<ConnectInfo<Peer>>().map(|c| c.0.0);
    let path = request.uri().path();
    // Whoever waits in a room is counted apart, or a group behind one address in a gym could do nothing else
    let what = if path.starts_with("/api/rooms/") { "room" } else { "any" };
    let who = format!("{what} {}", limit::address(peer, request.headers()));
    // Without an answer to this one the server would be started anew, again and again
    let always = path == "/api/health";
    let Some(_open) = app.open.enter(who, always) else { return Fail::too_many().into_response() };
    let held = Held::default();
    request.extensions_mut().insert(held.clone());
    // Reading the request is part of it: someone who sends a byte a minute must not hold on to memory
    let mut response =
        tokio::time::timeout(LONGEST, next.run(request)).await.unwrap_or_else(|_| StatusCode::REQUEST_TIMEOUT.into_response());
    let h = response.headers_mut();
    h.entry(header::CACHE_CONTROL).or_insert(HeaderValue::from_static("no-store"));
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    h.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    response.map(|body| held.until_sent(body))
}

/// The visitor's address, for limits on requests without a sign-in.
pub struct Visitor(String, Held);
impl Visitor {
    fn of(parts: &Parts) -> Self {
        let peer = parts.extensions.get::<ConnectInfo<Peer>>().map(|c| c.0.0);
        Visitor(limit::address(peer, &parts.headers), parts.extensions.get::<Held>().cloned().unwrap_or_default())
    }
    /// Until the answer to this request has gone out.
    pub fn hold(&self, what: impl Send + 'static) {
        self.1.keep(what);
    }
    /// Each kind is counted apart: after a restart, phones that ask for their room must not lock out everybody around them.
    pub fn may_try(&self, app: &App, kind: Kind) -> Result<(), Fail> {
        if app.limits.seen(&format!("wrong {} {}", kind.name(), self.0)) >= WRONG { Err(Fail::too_many()) } else { Ok(()) }
    }
    pub fn was_wrong(&self, app: &App, kind: Kind) -> Result<(), Fail> {
        app.refused.wrong(kind);
        let n = app.limits.add(format!("wrong {} {}", kind.name(), self.0));
        if n == WRONG {
            // From now on this address has to wait
            app.refused.passed(kind, &self.0);
        }
        if n > WRONG { Err(Fail::too_many()) } else { Ok(()) }
    }
    pub fn address(&self) -> &str {
        &self.0
    }
    pub fn limit(&self, app: &App, what: &str, most: u32) -> Result<(), Fail> {
        app.limits.count(format!("{what} {}", self.0), most)
    }
    /// The same for a door that people try to break in through: whoever runs the server can see it.
    pub fn door(&self, app: &App, kind: Kind, most: u32) -> Result<(), Fail> {
        let n = app.limits.add(format!("{} {}", kind.name(), self.0));
        if n == most + 1 {
            app.refused.passed(kind, &self.0);
        }
        if n > most { Err(Fail::too_many()) } else { Ok(()) }
    }
}
impl FromRequestParts<Arc<App>> for Visitor {
    type Rejection = Fail;
    async fn from_request_parts(parts: &mut Parts, _: &Arc<App>) -> Result<Self, Fail> {
        Ok(Visitor::of(parts))
    }
}
