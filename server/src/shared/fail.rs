//! What a request can end with when it does not work out. The codes are the interface, see docs/api.md.
use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};

#[derive(Debug)]
pub struct Fail {
    pub status: StatusCode,
    pub code: &'static str,
    pub message: String,
    pub extra: Option<Value>,
}

pub type Answer = Result<Json<Value>, Fail>;

impl Fail {
    fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        Fail { status, code, message: message.into(), extra: None }
    }
    pub fn signed_out() -> Self {
        Self::new(StatusCode::UNAUTHORIZED, "signed_out", "Sign in first")
    }
    pub fn confirm() -> Self {
        Self::new(StatusCode::FORBIDDEN, "confirm", "Use your passkey again to confirm this")
    }
    /// The same where a password or Google is not enough.
    pub fn confirm_with_passkey() -> Self {
        Self::confirm().with(json!({ "with": "passkey" }))
    }
    /// The same where a code by mail or Google is not enough: these lie on the unlocked phone.
    pub fn confirm_with_own() -> Self {
        Self::confirm().with(json!({ "with": "own" }))
    }
    pub fn weak_password(why: &str) -> Self {
        Self::new(StatusCode::UNPROCESSABLE_ENTITY, "weak_password", "This password is too easy to find out").with(json!({ "why": why }))
    }
    pub fn other_person() -> Self {
        Self::new(StatusCode::CONFLICT, "other_person", "This is somebody else's account")
    }
    pub fn no_account() -> Self {
        Self::new(StatusCode::FORBIDDEN, "no_account", "No account here uses this Google account")
    }
    pub fn forbidden(why: impl Into<String>) -> Self {
        Self::new(StatusCode::FORBIDDEN, "forbidden", why)
    }
    /// `until`: when this device may do it, if it is this device that is new.
    pub fn new_sign_in(until: Option<i64>) -> Self {
        Self::new(StatusCode::FORBIDDEN, "new_sign_in", "This is too new for that. An older device or passkey can do it")
            .with(json!({ "until": until }))
    }
    pub fn not_yet(starts: i64) -> Self {
        Self::new(StatusCode::FORBIDDEN, "not_yet", "This link does not work yet").with(json!({ "starts": starts }))
    }
    pub fn paused() -> Self {
        Self::new(StatusCode::FORBIDDEN, "paused", "This account is paused. Ask whoever runs this server")
    }
    /// The person took their training to another server, and the copy here is locked. `until`: when it is deleted, if they said so.
    pub fn moved(to: &str, until: Option<i64>) -> Self {
        Self::moved_away().with(json!({ "to": to, "until": until }))
    }
    /// The same for an AI: where to is only for the person.
    pub fn moved_away() -> Self {
        Self::new(StatusCode::FORBIDDEN, "moved", "This account moved to another server, and the copy here can't be changed")
    }
    /// The time of this account is over, see `plan`. The copy can be read, taken along and deleted.
    pub fn ended() -> Self {
        Self::new(StatusCode::FORBIDDEN, "ended", "The time of this account here is over. Nothing is lost, but nothing can be changed")
    }
    pub fn not_found() -> Self {
        Self::new(StatusCode::NOT_FOUND, "not_found", "Not found")
    }
    pub fn conflict(why: impl Into<String>) -> Self {
        Self::new(StatusCode::CONFLICT, "conflict", why)
    }
    pub fn invalid(why: impl Into<String>) -> Self {
        Self::new(StatusCode::UNPROCESSABLE_ENTITY, "invalid", why)
    }
    /// Goes out as `invalid`. The mark lets the sync save the deletions that came along.
    pub fn full() -> Self {
        Self::invalid("The storage on this server is full").with(json!({ "full": true }))
    }
    pub fn is_full(&self) -> bool {
        self.extra.as_ref().is_some_and(|e| e.get("full").is_some())
    }
    pub fn too_many() -> Self {
        Self::new(StatusCode::TOO_MANY_REQUESTS, "too_many", "Too many requests, wait a minute")
    }
    pub fn update_app() -> Self {
        Self::new(StatusCode::UPGRADE_REQUIRED, "update_app", "This version of the app is too old for the server")
    }
    pub fn update_server() -> Self {
        Self::new(StatusCode::UPGRADE_REQUIRED, "update_server", "This server is too old for this version of the app")
    }
    pub fn hevy_key() -> Self {
        Self::new(StatusCode::FAILED_DEPENDENCY, "hevy_key", "Hevy needs a valid key, and Hevy Pro")
    }
    pub fn hevy_busy(seconds: Option<u64>) -> Self {
        let f = Self::new(StatusCode::SERVICE_UNAVAILABLE, "hevy_busy", "Hevy asks to wait");
        match seconds {
            Some(s) => f.with(json!({ "seconds": s.min(3600) })),
            None => f,
        }
    }
    pub fn hevy_down() -> Self {
        Self::new(StatusCode::BAD_GATEWAY, "hevy_down", "Hevy did not answer")
    }
    pub fn hevy_refused() -> Self {
        Self::new(StatusCode::UNPROCESSABLE_ENTITY, "hevy_refused", "Hevy does not accept this workout")
    }
    /// The one case where trying again could make a double.
    pub fn hevy_unsure() -> Self {
        Self::new(StatusCode::CONFLICT, "hevy_unsure", "Hevy may have this workout already. Look there before sending it again")
    }
    /// The reason goes to the log, not to the person. It must not hold anything personal (code rule G7).
    pub fn server(why: impl std::fmt::Display) -> Self {
        eprintln!("error: {why}");
        Self::new(StatusCode::INTERNAL_SERVER_ERROR, "server", "Something went wrong on the server")
    }
    pub fn with(mut self, extra: Value) -> Self {
        self.extra = Some(extra);
        self
    }
}

impl From<rusqlite::Error> for Fail {
    // rusqlite's messages name tables and columns, never values
    fn from(e: rusqlite::Error) -> Self {
        Fail::server(format!("database: {e}"))
    }
}
impl From<serde_json::Error> for Fail {
    fn from(e: serde_json::Error) -> Self {
        Fail::server(format!("stored data does not parse: {:?} at column {}", e.classify(), e.column()))
    }
}
impl IntoResponse for Fail {
    fn into_response(self) -> Response {
        let mut error = json!({ "code": self.code, "message": self.message });
        if let (Some(Value::Object(extra)), Some(to)) = (self.extra, error.as_object_mut()) {
            to.extend(extra);
        }
        (self.status, Json(json!({ "error": error }))).into_response()
    }
}
