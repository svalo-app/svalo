//! The Svalo server. The interface is described in docs/api.md.
//! Folders are features. Each one holds its routes, its rules and its SQL; `shared` is used by all of them.
pub mod account;
pub mod ai;
pub mod coach;
pub mod config;
pub mod exercise;
pub mod feedback;
pub mod friends;
pub mod gym;
pub mod hevy;
pub mod news;
pub mod notices;
pub mod plan;
pub mod program;
pub mod shared;
pub mod sync;
pub mod together;
pub mod training;

use axum::{
    Json, Router,
    extract::{
        DefaultBodyLimit, FromRequest, FromRequestParts, Path, Query, State,
        rejection::{JsonRejection, PathRejection, QueryRejection},
    },
    http::{HeaderValue, header},
    middleware,
    response::{IntoResponse, Response},
    routing::get,
};
use config::Config;
use exercise::catalog::Catalog;
use gym::rules::Rules;
use plan::plan;
use shared::{
    auth,
    db::Db,
    fail::{self, Fail},
    limit::{Limits, Open, Turns},
    memory::Memory,
    post::Post,
    refused::Refused,
    time::{DAY, HOUR, MINUTE},
    vault::Vault,
};
use std::{sync::Arc, time::Duration};
use webauthn_rs::{Webauthn, WebauthnBuilder};

/// The most that a request without a sign-in may bring along.
pub const SMALL: usize = 64 << 10;

pub struct App {
    pub config: Config,
    pub db: Db,
    pub catalog: Catalog,
    pub limits: Limits,
    pub hours: Limits,
    pub days: Limits,
    pub post: Post,
    pub google: account::google::Client,
    pub refused: Refused,
    pub turns: Turns,
    pub open: Open,
    pub webauthn: Webauthn,
    pub account: account::Running,
    pub consents: Memory<ai::oauth::Request>,
    pub codes: Memory<ai::oauth::Grant>,
    pub hevy: hevy::Client,
    pub vault: Vault,
    pub rooms: together::Rooms,
    pub reports: feedback::outside::Doors,
    pub gyms: gym::list::Lists,
    pub rules: Option<Rules>,
    pub news: news::News,
    /// Answers to renewals of the last minute, for a repeat of the same request.
    pub renewed: Memory<serde_json::Value>,
    /// Of the plan.
    pub kept: plan::Kept,
}

impl App {
    pub fn new(config: Config, db: Db) -> Result<Arc<Self>, String> {
        let kept = plan().keep(&config)?;
        Self::with(config, db, kept)
    }
    pub fn with(config: Config, db: Db, kept: plan::Kept) -> Result<Arc<Self>, String> {
        let catalog = Catalog::load(config.catalog.as_deref())?;
        let rules = config.rules.as_deref().map(Rules::read).transpose()?;
        db.now(|t| {
            if config.hosted {
                account::rules::set(t, account::rules::Inviting::Owner)?;
            }
            gym::rules::set(t, rules.as_ref())?;
            plan().begin(t, &kept)?;
            account::passkeys::same_domain(t, &config)
        })
        .map_err(|e| e.message)?;
        // Only this one address may use them, no neighbour below the same domain
        let webauthn = WebauthnBuilder::new(config.passkey_domain()?, &config.origin)
            .and_then(|b| b.rp_name("Svalo").timeout(Duration::from_secs(300)).build())
            .map_err(|e| format!("passkeys: {e}"))?;
        Ok(Arc::new(App {
            hevy: hevy::Client::new(config.hevy.clone()),
            post: Post::new(config.mail.clone()),
            google: account::google::Client::new(config.google.clone()),
            vault: Vault::new(config.key_file.clone()),
            rooms: together::Rooms::default(),
            reports: feedback::outside::Doors::default(),
            gyms: gym::list::Lists::default(),
            rules,
            news: news::News::default(),
            refused: Refused::new(config.log_refused),
            config,
            db,
            catalog,
            limits: Limits::default(),
            hours: Limits::per(HOUR),
            days: Limits::per(DAY),
            turns: Turns::default(),
            open: Open::default(),
            webauthn,
            account: account::Running::default(),
            consents: Memory::new(10 * MINUTE),
            codes: Memory::new(MINUTE),
            renewed: Memory::new(MINUTE),
            kept,
        }))
    }
    /// Once a minute: what a command beside the running server has changed.
    pub async fn minute(self: &Arc<Self>) {
        self.refused.minute();
        news::look(self).await;
        let (db, database) = (self.db.clone(), self.config.database.clone());
        if let Ok(Err(why)) = tokio::task::spawn_blocking(move || account::gone::to_disk(&db, &database)).await {
            eprintln!("error: the list of deleted accounts could not be written: {why}");
        }
        plan().minute(self).await;
        let rooms = self.rooms.sessions();
        if rooms.is_empty() {
            return;
        }
        let ended = self
            .db
            .run(move |t| {
                let over = plan().over("u.id", "?2");
                let mut good = t.prepare(&format!("SELECT 1 FROM sessions s JOIN users u ON u.id = s.user WHERE s.id = ?1 AND ?2 > 0 AND u.paused IS NULL AND NOT EXISTS (SELECT 1 FROM later l WHERE l.user = u.id AND l.what IN ('moved', 'locked')) AND NOT {over}"))?;
                let mut ended = vec![];
                for session in rooms {
                    if !good.exists(rusqlite::params![session, shared::time::now()])? {
                        ended.push(session);
                    }
                }
                Ok(ended)
            })
            .await;
        for session in ended.unwrap_or_default() {
            self.rooms.signed_out(&session);
        }
    }
    /// Once an hour: forgets what is past its time.
    pub async fn tidy(self: &Arc<Self>) {
        self.refused.hour();
        let app = self.clone();
        self.account.tidy();
        self.consents.tidy();
        self.codes.tidy();
        self.renewed.tidy();
        self.turns.tidy();
        self.rooms.tidy();
        let done = self
            .db
            .run(move |t| {
                auth::drop_old_sessions(t)?;
                account::tidy(t, &app)?;
                plan().tidy(t, &app)?;
                sync::store::tidy(t)?;
                ai::tidy(t)?;
                hevy::tidy(t)?;
                feedback::tidy(t)?;
                gym::edits::tidy(t)?;
                gym::reports::tidy(t)?;
                notices::tidy(t)
            })
            .await;
        if done.is_err() {
            eprintln!("error: tidying up failed");
        }
    }
}

pub fn router(app: Arc<App>) -> Router {
    let api = Router::new()
        .route("/health", get(health))
        .merge(account::routes())
        .merge(sync::routes())
        .merge(gym::routes())
        .merge(coach::routes())
        .merge(notices::routes())
        .merge(ai::routes())
        .merge(feedback::routes())
        .merge(friends::routes())
        .merge(hevy::routes())
        .merge(together::routes())
        .merge(plan().routes())
        .fallback(|| async { Fail::not_found() })
        .layer(middleware::from_fn_with_state(app.clone(), auth::gate));
    let mut all =
        Router::new().nest("/api", api).merge(ai::open_routes()).merge(feedback::outside::open_routes()).merge(plan().open_routes());
    all = all.layer(DefaultBodyLimit::max(512 << 10)).layer(middleware::from_fn_with_state(app.clone(), auth::private));
    if let Some(web) = &app.config.web {
        let files = Router::new().fallback_service(tower_http::services::ServeDir::new(web));
        all = all.fallback_service(files.layer(middleware::map_response(guarded)));
    }
    all.with_state(app)
}

/// What the app's pages may load and who may show them, the same as in the Caddy example in docs/self-hosting.md. The other addresses are the map of a gym, and reports to Svalo's makers.
const PAGE: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; \
    connect-src 'self' https://tiles.openfreemap.org https://my.svalo.app/api/reports/; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; \
    frame-ancestors 'none'";
async fn guarded(mut response: Response) -> Response {
    let h = response.headers_mut();
    h.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static(PAGE));
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    h.insert(header::REFERRER_POLICY, HeaderValue::from_static("same-origin"));
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    response
}

/// Answers only when the database does. `domain`: what passkeys and spare keys belong to.
async fn health(State(app): State<Arc<App>>) -> fail::Answer {
    let domain = app.config.passkey_domain().map_err(Fail::server)?;
    app.db.run(|t| Ok(t.query_row("SELECT count(*) FROM meta", [], |r| r.get::<_, i64>(0))?)).await?;
    Ok(Json(serde_json::json!({ "ok": true, "version": env!("CARGO_PKG_VERSION"), "domain": domain, "sync": sync::KNOWN })))
}

/// The body, path and query of a request, with our own kind of error when they do not fit.
pub struct Body<T>(pub T);
impl<S: Send + Sync, T: serde::de::DeserializeOwned> FromRequest<S> for Body<T> {
    type Rejection = Fail;
    async fn from_request(request: axum::extract::Request, state: &S) -> Result<Self, Fail> {
        Json::<T>::from_request(request, state).await.map(|Json(b)| Body(b)).map_err(|e: JsonRejection| {
            if e.status() == axum::http::StatusCode::PAYLOAD_TOO_LARGE {
                Fail::invalid("The request is too large")
            } else {
                Fail::invalid(e.body_text())
            }
        })
    }
}
pub struct At<T>(pub T);
impl<S: Send + Sync, T: serde::de::DeserializeOwned + Send> FromRequestParts<S> for At<T> {
    type Rejection = Fail;
    async fn from_request_parts(parts: &mut axum::http::request::Parts, state: &S) -> Result<Self, Fail> {
        Path::<T>::from_request_parts(parts, state).await.map(|Path(p)| At(p)).map_err(|_: PathRejection| Fail::not_found())
    }
}
pub struct Asked<T>(pub T);
impl<S: Send + Sync, T: serde::de::DeserializeOwned> FromRequestParts<S> for Asked<T> {
    type Rejection = Fail;
    async fn from_request_parts(parts: &mut axum::http::request::Parts, state: &S) -> Result<Self, Fail> {
        Query::<T>::from_request_parts(parts, state)
            .await
            .map(|Query(q)| Asked(q))
            .map_err(|e: QueryRejection| Fail::invalid(e.body_text()))
    }
}
/// An empty object, the answer when there is nothing to say.
pub fn done() -> axum::response::Response {
    Json(serde_json::json!({})).into_response()
}
