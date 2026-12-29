//! An outside AI, connected through MCP. It reads, and it creates proposals. Only the person accepts them.
//! What an AI can do is exactly the list in tools.rs. Nothing there writes anything but a proposal.
mod connections;
mod machines;
mod mcp;
mod numbers;
pub mod oauth;
pub mod proposals;
mod tools;

use crate::{
    App,
    shared::{
        fail::Fail,
        time::{DAY, now},
    },
};
use axum::{
    Router,
    extract::DefaultBodyLimit,
    routing::{get, patch, post},
};
use rusqlite::Transaction;
use std::sync::Arc;

pub fn routes() -> Router<Arc<App>> {
    Router::new()
        .route("/ai", get(connections::list))
        .route("/ai/keys", post(connections::new_key))
        .route("/ai/{id}", patch(connections::switch).delete(connections::revoke))
        .route("/proposals", get(proposals::list))
        .route("/proposals/{id}/accept", post(proposals::accept))
        .route("/proposals/{id}/dismiss", post(proposals::dismiss))
        .route("/oauth/decide", post(oauth::decide))
}
/// Called by AI services, which have no sign-in cookie and do not send our header.
pub fn open_routes() -> Router<Arc<App>> {
    Router::new()
        .route("/.well-known/oauth-protected-resource", get(oauth::resource))
        .route("/.well-known/oauth-protected-resource/mcp", get(oauth::resource))
        .route("/.well-known/oauth-authorization-server", get(oauth::server))
        .route("/oauth/register", post(oauth::register))
        .route("/oauth/authorize", get(oauth::authorize))
        .route("/oauth/token", post(oauth::token))
        .layer(DefaultBodyLimit::max(crate::SMALL))
        // Checks the key before it reads anything
        .route("/mcp", post(mcp::handle))
}
pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    let at = now();
    t.execute("DELETE FROM ai_tokens WHERE expires < ?1", [at])?;
    // An app whose refresh token ran out can never come back, it has to connect again
    t.execute("DELETE FROM ai_connections WHERE kind = 'app' AND id NOT IN (SELECT connection FROM ai_tokens)", [])?;
    t.execute(
        "DELETE FROM ai_clients WHERE created < ?1 AND id NOT IN (SELECT client FROM ai_connections WHERE client IS NOT NULL)",
        [at - 30 * DAY],
    )?;
    t.execute("DELETE FROM proposals WHERE coalesce(decided, at) < ?1", [at - 30 * DAY])?;
    Ok(())
}
