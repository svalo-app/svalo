//! Lets a person connect an AI service from the service's own page, with OAuth 2.1: registration, a consent page, a one-time code, short access tokens.
//! What Claude needs from it: https://claude.com/docs/connectors/building/authentication
use super::connections;
use crate::{
    App, Asked, Body,
    config::Config,
    shared::{
        auth::{Person, Visitor},
        fail::{Answer, Fail},
        secret,
        share::Share,
        text,
        time::{DAY, HOUR, MINUTE, now},
    },
};
use axum::{
    Form, Json,
    extract::{State, rejection::FormRejection},
    http::{HeaderValue, StatusCode, header},
    response::{Html, IntoResponse, Response},
};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;
use url::{Host, Url};

type S = State<Arc<App>>;
const ACCESS_LIFE: i64 = HOUR;
const REFRESH_LIFE: i64 = 90 * DAY;
const MOST_CLIENTS: i64 = 2000;

/// A consent page that is open, waiting for the person's answer.
pub struct Request {
    client: String,
    name: String,
    known: bool,
    back: Url,
    challenge: String,
    state: Option<String>,
}
/// What the person agreed to, until the AI service fetches its tokens.
pub struct Grant {
    client: String,
    name: String,
    back: Url,
    challenge: String,
    user: String,
    session: String,
    share: Share,
}

pub fn pointer(config: &Config) -> HeaderValue {
    HeaderValue::from_str(&format!("Bearer resource_metadata=\"{}/.well-known/oauth-protected-resource/mcp\"", config.origin_text()))
        .unwrap_or(HeaderValue::from_static("Bearer"))
}
pub async fn resource(State(app): S) -> Json<Value> {
    Json(
        json!({ "resource": app.config.mcp_url(), "authorization_servers": [app.config.origin_text()], "resource_name": "Svalo", "bearer_methods_supported": ["header"], "scopes_supported": ["training"] }),
    )
}
pub async fn server(State(app): S) -> Json<Value> {
    let o = app.config.origin_text();
    Json(json!({
        "issuer": o, "authorization_endpoint": format!("{o}/oauth/authorize"), "token_endpoint": format!("{o}/oauth/token"), "registration_endpoint": format!("{o}/oauth/register"),
        "response_types_supported": ["code"], "grant_types_supported": ["authorization_code", "refresh_token"], "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"], "scopes_supported": ["training"], "authorization_response_iss_parameter_supported": true,
    }))
}

/// The error format of OAuth, which differs from ours.
fn refuse(error: &str, why: &str) -> Response {
    (StatusCode::BAD_REQUEST, Json(json!({ "error": error, "error_description": why }))).into_response()
}

fn loopback(u: &Url) -> bool {
    u.scheme() == "http"
        && match u.host() {
            Some(Host::Domain(d)) => d == "localhost",
            Some(Host::Ipv4(a)) => a.is_loopback(),
            Some(Host::Ipv6(a)) => a.is_loopback(),
            None => false,
        }
}
/// Whether an entry of the list covers this address. Paths are exact, because another page of the same service could pass the code on.
fn listed(entry: &str, host: &str, path: &str) -> bool {
    match entry.find('/') {
        None => entry == host,
        Some(at) => {
            let (h, p) = entry.split_at(at);
            h == host && if p.ends_with('/') { path.starts_with(p) && path.len() > p.len() } else { path == p }
        }
    }
}
/// Any service may connect. What this rules out is an address where the code could be read on the way,
/// or that starts something in the browser. Programs with an address of their own need the form of RFC 8252, with a dot, or be on the list.
fn acceptable(address: &str) -> Option<Url> {
    let u = Url::parse(address)
        .ok()
        .filter(|u| address.len() <= 500 && u.fragment().is_none() && u.username().is_empty() && u.password().is_none())?;
    let web = u.scheme() == "https" && u.host_str().is_some_and(|h| !h.is_empty());
    (web || loopback(&u) || own_scheme(&u)).then_some(u)
}
/// Editors whose address has no dot. Not every scheme: some start programs of the system.
const PROGRAMS: &[&str] = &["cursor", "vscode", "vscode-insiders"];
fn own_scheme(u: &Url) -> bool {
    u.scheme().contains('.') || PROGRAMS.contains(&u.scheme())
}
/// A service on our list. Anyone can register an "AI" with any name and mail its link around, so the others get a warning,
/// and are never sent a browser that has not been asked first.
fn known(config: &Config, u: &Url) -> bool {
    u.scheme() == "https" && u.port().is_none() && u.host_str().is_some_and(|h| config.ai_hosts.iter().any(|a| listed(a, h, u.path())))
}
/// Runs on the person's own device, so there is no website to name.
fn on_device(u: &Url) -> bool {
    loopback(u) || own_scheme(u)
}
fn host(u: &Url) -> String {
    u.host_str().map(|h| u.port().map_or_else(|| h.to_owned(), |p| format!("{h}:{p}"))).unwrap_or_default()
}
/// Programs on the person's own computer pick a new port each time (RFC 8252), everything else has to match exactly.
fn matches(registered: &Url, asked: &Url) -> bool {
    registered == asked
        || (loopback(registered)
            && loopback(asked)
            && registered.host() == asked.host()
            && registered.path() == asked.path()
            && registered.query() == asked.query())
}

#[derive(Deserialize)]
pub struct Client {
    #[serde(default)]
    client_name: Option<String>,
    redirect_uris: Vec<String>,
}
pub async fn register(State(app): S, visitor: Visitor, body: Result<Body<Client>, Fail>) -> Result<Response, Fail> {
    visitor.limit(&app, "register", 10)?;
    let Ok(Body(mut c)) = body else { return Ok(refuse("invalid_client_metadata", "redirect_uris is needed")) };
    // Some programs name several addresses. The answer lists those that count
    c.redirect_uris.truncate(10);
    c.redirect_uris.retain(|u| acceptable(u).is_some());
    if c.redirect_uris.is_empty() {
        return Ok(refuse("invalid_redirect_uri", "An address must start with https://, or lead to a program on the person's own device"));
    }
    let name = c.client_name.as_deref().and_then(|n| text::line("The name", n, 60).ok()).unwrap_or_else(|| "AI".into());
    let (id, redirects, shown) = (secret::id()?, serde_json::to_string(&c.redirect_uris)?, name.clone());
    let answer = json!({ "client_id": id, "client_id_issued_at": now() / 1000, "client_name": shown, "redirect_uris": c.redirect_uris, "token_endpoint_auth_method": "none", "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"] });
    app.db.run(move |t| {
        if t.query_row("SELECT count(*) FROM ai_clients", [], |r| r.get::<_, i64>(0))? >= MOST_CLIENTS {
            // Anyone may register, so a flood must not lock out the next real one
            t.execute("DELETE FROM ai_clients WHERE id = (SELECT id FROM ai_clients WHERE id NOT IN (SELECT client FROM ai_connections WHERE client IS NOT NULL) ORDER BY created LIMIT 1)", [])?;
        }
        Ok(t.execute("INSERT INTO ai_clients VALUES (?1, ?2, ?3, ?4)", params![id, name, redirects, now()])?)
    }).await?;
    Ok((StatusCode::CREATED, Json(answer)).into_response())
}

#[derive(Deserialize)]
pub struct Authorize {
    client_id: Option<String>,
    redirect_uri: Option<String>,
    response_type: Option<String>,
    code_challenge: Option<String>,
    code_challenge_method: Option<String>,
    state: Option<String>,
    resource: Option<String>,
}
/// Shows the consent page. Until the address to go back to is known to be right, errors are shown here and never sent there.
pub async fn authorize(State(app): S, visitor: Visitor, Asked(q): Asked<Authorize>) -> Result<Response, Fail> {
    visitor.limit(&app, "authorize", 20)?;
    let id = q.client_id.unwrap_or_default();
    let find = id.clone();
    let found: Option<(String, String)> = app
        .db
        .run(move |t| {
            Ok(t.query_row("SELECT name, redirects FROM ai_clients WHERE id = ?1", [find], |r| Ok((r.get(0)?, r.get(1)?))).optional()?)
        })
        .await?;
    let Some((name, redirects)) = found else {
        return problem("This connection is not known here any more. Remove it in your AI app and add it again.");
    };
    let allowed: Vec<String> = serde_json::from_str(&redirects)?;
    let back = q
        .redirect_uri
        .as_deref()
        .and_then(acceptable)
        .filter(|r| allowed.iter().filter_map(|a| Url::parse(a).ok()).any(|a| matches(&a, r)));
    let Some(back) = back else { return problem("The AI app asked to be sent to an address it did not register. Nothing was connected.") };
    let fits = |c: &String| c.len() == 43 && c.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    let error = if q.response_type.as_deref() != Some("code") {
        Some("unsupported_response_type")
    } else if q.code_challenge_method.as_deref() != Some("S256")
        || !q.code_challenge.as_ref().is_some_and(fits)
        || q.state.as_ref().is_some_and(|s| s.len() > 2000)
    {
        Some("invalid_request")
    } else if q.resource.as_deref().is_some_and(|r| r.trim_end_matches('/') != app.config.mcp_url()) {
        Some("invalid_target")
    } else {
        None
    };
    if let Some(e) = error {
        if !known(&app.config, &back) {
            return problem("The AI app sent an incomplete request. Nothing was connected.");
        }
        return Ok(
            (StatusCode::SEE_OTHER, [(header::LOCATION, send(&app.config, &back, &[("error", e)], q.state.as_deref()))]).into_response()
        );
    }
    let flow = secret::token("")?;
    let (known, local) = (known(&app.config, &back), on_device(&back));
    let (host, address) = (host(&back), back.to_string());
    // The name is whatever the service says. Beside it stays the one thing it cannot choose freely
    let name = match () {
        () if known || loopback(&back) => name,
        () if local => format!("{name} ({})", back.scheme()),
        () => format!("{name} ({host})"),
    };
    app.consents.put(
        flow.clone(),
        Request { client: id, name: name.clone(), known, back, challenge: q.code_challenge.unwrap_or_default(), state: q.state },
    )?;
    page(
        &[
            ("NAME", &name),
            ("HOST", if local { "a program on this device" } else { &host }),
            ("ADDRESS", &address),
            ("LOCAL", if local { "" } else { "hidden" }),
            ("STRANGE", if known || local { "hidden" } else { "" }),
            ("FLOW", &flow),
        ],
        include_str!("consent.html"),
    )
}
fn send(config: &Config, back: &Url, with: &[(&str, &str)], state: Option<&str>) -> String {
    let mut to = back.clone();
    to.query_pairs_mut().extend_pairs(with).extend_pairs(state.map(|s| ("state", s))).append_pair("iss", &config.origin_text());
    to.into()
}
fn problem(what: &str) -> Result<Response, Fail> {
    let mut r = page(&[("WHAT", what)], include_str!("problem.html"))?;
    *r.status_mut() = StatusCode::BAD_REQUEST;
    Ok(r)
}
/// Fills a page in. Values are escaped, only the page's own code runs, and no other site can put it in a frame.
fn page(values: &[(&str, &str)], html: &str) -> Result<Response, Fail> {
    let nonce = secret::id()?;
    let mut out = html.replace("{{NONCE}}", &nonce);
    for (name, value) in values {
        // braces too, so that a name cannot pretend to be another placeholder
        let safe = value
            .replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
            .replace('"', "&quot;")
            .replace('\'', "&#39;")
            .replace('{', "&#123;");
        out = out.replace(&format!("{{{{{name}}}}}"), &safe);
    }
    let policy = format!(
        "default-src 'none'; script-src 'nonce-{nonce}'; style-src 'nonce-{nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    );
    Ok((
        [
            (header::CONTENT_SECURITY_POLICY, HeaderValue::from_str(&policy).map_err(Fail::server)?),
            (header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY")),
        ],
        Html(out),
    )
        .into_response())
}

#[derive(Deserialize)]
pub struct Decision {
    flow: String,
    allow: bool,
    #[serde(default)]
    history: bool,
    #[serde(default)]
    weight: bool,
}
/// The person's answer, given on our own page right after using their passkey.
pub async fn decide(State(app): S, p: Person, Body(b): Body<Decision>) -> Answer {
    if b.allow {
        p.confirmed()?;
    }
    let share = Share { history: b.history, weight: b.weight }.checked()?;
    let r = app.consents.take(&b.flow).ok_or_else(|| Fail::forbidden("This took too long. Start again in your AI app"))?;
    let to = if b.allow {
        let code = secret::token("")?;
        let to = send(&app.config, &r.back, &[("code", &code)], r.state.as_deref());
        app.codes.put(
            code,
            Grant { client: r.client, name: r.name, back: r.back, challenge: r.challenge, user: p.id, session: p.session, share },
        )?;
        to
    } else if r.known {
        send(&app.config, &r.back, &[("error", "access_denied")], r.state.as_deref())
    } else {
        // Saying no must not lead to the page of someone nobody knows
        return Ok(Json(json!({ "to": null })));
    };
    Ok(Json(json!({ "to": to })))
}

#[derive(Deserialize)]
pub struct Exchange {
    grant_type: String,
    code: Option<String>,
    redirect_uri: Option<String>,
    code_verifier: Option<String>,
    client_id: Option<String>,
    refresh_token: Option<String>,
    resource: Option<String>,
}
pub async fn token(State(app): S, visitor: Visitor, form: Result<Form<Exchange>, FormRejection>) -> Result<Response, Fail> {
    visitor.limit(&app, "token", 60)?;
    let Ok(Form(f)) = form else { return Ok(refuse("invalid_request", "The form is incomplete")) };
    if f.resource.as_deref().is_some_and(|r| r.trim_end_matches('/') != app.config.mcp_url()) {
        return Ok(refuse("invalid_target", "This server has only one resource"));
    }
    let client = f.client_id.unwrap_or_default();
    let tokens = match f.grant_type.as_str() {
        "authorization_code" => {
            let right = |g: &Grant| {
                g.client == client
                    && f.code_verifier.as_deref().is_some_and(|v| (43..=128).contains(&v.len()) && secret::challenge(v) == g.challenge)
                    && f.redirect_uri.as_deref().is_none_or(|r| Url::parse(r).is_ok_and(|r| r == g.back))
            };
            let Some(g) = f.code.as_deref().and_then(|c| app.codes.take(c)).filter(right) else {
                return Ok(refuse("invalid_grant", "The code is wrong, used or expired"));
            };
            app.db
                .run(move |t| {
                    // The account or the sign-in that agreed may have been removed in this minute
                    if t.query_row("SELECT 1 FROM sessions WHERE id = ?1 AND user = ?2", [&g.session, &g.user], |_| Ok(()))
                        .optional()?
                        .is_none()
                    {
                        return Ok(None);
                    }
                    // Connecting again replaces the old connection of the same registration
                    t.execute("DELETE FROM ai_connections WHERE user = ?1 AND client = ?2", params![g.user, g.client])?;
                    let c = connections::add(t, &g.user, &g.name, Some(&g.client), g.share)?;
                    new_tokens(t, &c).map(Some)
                })
                .await?
        }
        "refresh_token" => {
            let refresh = f.refresh_token.unwrap_or_default();
            let state = app.clone();
            app.db.run(move |t| renew(&state, t, &client, &refresh)).await?
        }
        _ => return Ok(refuse("unsupported_grant_type", "authorization_code or refresh_token")),
    };
    Ok(tokens.map_or_else(|| refuse("invalid_grant", "The refresh token is wrong, used or expired"), |v| Json(v).into_response()))
}
fn new_tokens(t: &Transaction, connection: &str) -> Result<Value, Fail> {
    let (access, refresh, at) = (secret::token("svalo_a_")?, secret::token("svalo_r_")?, now());
    t.execute(
        "INSERT INTO ai_tokens (hash, connection, kind, expires) VALUES (?1, ?2, 'access', ?3), (?4, ?2, 'refresh', ?5)",
        params![secret::hash(&access), connection, at + ACCESS_LIFE, secret::hash(&refresh), at + REFRESH_LIFE],
    )?;
    Ok(
        json!({ "access_token": access, "token_type": "Bearer", "expires_in": ACCESS_LIFE / 1000, "refresh_token": refresh, "scope": "training" }),
    )
}
/// Every refresh token works once. If one comes back later, two parties have it, one of them a thief, so the connection ends.
/// Within a minute it is only a repeated request whose answer got lost, and gets the same answer: there is never a second chain.
fn renew(app: &App, t: &Transaction, client: &str, refresh: &str) -> Result<Option<Value>, Fail> {
    let (hash, at) = (secret::hash(refresh), now());
    let found: Option<(String, Option<i64>)> = t.query_row("SELECT c.id, k.rotated FROM ai_tokens k JOIN ai_connections c ON c.id = k.connection WHERE k.hash = ?1 AND k.kind = 'refresh' AND k.expires > ?2 AND c.client = ?3", params![hash, at, client], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
    let Some((connection, rotated)) = found else { return Ok(None) };
    if rotated.is_some_and(|r| at - r > MINUTE) {
        t.execute("DELETE FROM ai_connections WHERE id = ?1", [connection])?;
        return Ok(None);
    }
    let name = secret::challenge(refresh);
    if rotated.is_some() {
        return Ok(app.renewed.peek(&name));
    }
    t.execute("UPDATE ai_tokens SET rotated = ?1 WHERE hash = ?2", params![at, hash])?;
    let tokens = new_tokens(t, &connection)?;
    app.renewed.put(name, tokens.clone())?;
    Ok(Some(tokens))
}
