//! People: joining by invite, passkeys, devices, and leaving.
mod back;
mod browser;
mod devices;
pub mod gone;
pub mod google;
mod later;
mod mail;
mod me;
pub mod moved;
pub mod operator;
pub mod passkeys;
mod password;
pub mod rules;
mod ways;

use crate::{
    App,
    config::Config,
    shared::{
        db::{self, Db},
        fail::Fail,
        memory::Memory,
        secret,
        time::{DAY, HOUR, MINUTE, now},
    },
};
use axum::{
    Router,
    extract::DefaultBodyLimit,
    routing::{delete, get, post},
};
use rusqlite::{Transaction, params};
use std::sync::Arc;

pub const INVITE_LIFE: i64 = 7 * DAY;

/// How long the app waits for the browser.
const ROUND: i64 = 15 * MINUTE;

/// Sign-ins and pairings that have started but not finished.
pub struct Running {
    joins: Memory<passkeys::Joining>,
    signins: Memory<webauthn_rs::prelude::DiscoverableAuthentication>,
    adds: Memory<passkeys::Adding>,
    pairs: Memory<devices::Pairing>,
    /// Sign-ins with a spare key whose answer may have been lost, see `back::Repeat`
    keys: Memory<String>,
    /// Mails with codes, by the word that stays with whoever asked
    codes: Memory<mail::Asked>,
    googles: Memory<google::Round>,
    proven: Memory<google::Proven>,
    /// When a round of the Android app began, by its challenge
    rounds: Memory<i64>,
    let_in: Memory<browser::LetIn>,
    hasher: password::Hasher,
}
impl Default for Running {
    fn default() -> Self {
        let life = 5 * MINUTE;
        Running {
            joins: Memory::new(life),
            signins: Memory::new(life),
            adds: Memory::new(life),
            pairs: Memory::new(life),
            keys: Memory::new(2 * life),
            codes: Memory::new(HOUR),
            googles: Memory::new(google::LIFE),
            proven: Memory::new(google::LIFE),
            rounds: Memory::new(ROUND),
            let_in: Memory::new(MINUTE),
            hasher: password::Hasher::default(),
        }
    }
}
impl Running {
    pub fn tidy(&self) {
        self.joins.tidy();
        self.signins.tidy();
        self.adds.tidy();
        self.pairs.tidy();
        self.keys.tidy();
        self.codes.tidy();
        self.googles.tidy();
        self.proven.tidy();
        self.rounds.tidy();
        self.let_in.tidy();
    }
}

pub fn routes() -> Router<Arc<App>> {
    Router::new()
        .route("/join/start", post(passkeys::join_start))
        .route("/join/finish", post(passkeys::join_finish))
        .route("/join/key", post(back::join))
        .route("/signin/key", post(back::sign_in))
        .route("/spare-key", post(back::make).delete(back::remove))
        .route("/returns/{id}/refuse", post(back::refuse))
        .route("/returns/{id}/records", post(back::put_back))
        .route("/recover/stop", post(back::stop))
        .route("/ways", get(ways::show))
        .route("/known", post(ways::know))
        .route("/later/{id}/stop", post(later::stop))
        .route("/join/mail", post(mail::join))
        .route("/join/mail/finish", post(mail::join_finish))
        .route("/signin/mail", post(mail::code))
        .route("/signin/mail/finish", post(mail::code_finish))
        .route("/signin/password", post(mail::sign_in))
        .route("/password", post(mail::change))
        .route("/password/forgot", post(mail::forgot))
        .route("/password/forgot/finish", post(mail::forgot_finish))
        .route("/email", post(mail::add).delete(mail::remove))
        .route("/email/finish", post(mail::add_finish))
        .route("/email/undo", post(mail::undo))
        .route("/email/prove", post(mail::prove))
        .route("/email/prove/finish", post(mail::prove_finish))
        .route("/google", delete(google::remove))
        .route("/google/start", post(google::start))
        .route("/google/back", get(google::returned))
        .route("/google/finish", post(google::finish))
        .route("/app/start", post(browser::start))
        .route("/app/let-in", post(browser::let_in))
        .route("/app/finish", post(browser::finish))
        .route("/signin/start", post(passkeys::signin_start))
        .route("/signin/finish", post(passkeys::signin_finish))
        .route("/passkeys/start", post(passkeys::add_start))
        .route("/passkeys/finish", post(passkeys::add_finish))
        .route("/passkeys/{id}", delete(passkeys::remove))
        .route("/pair", post(devices::pair))
        .route("/pair/finish", post(devices::pair_finish))
        .route("/signout", post(devices::sign_out))
        .route("/devices/{id}", delete(devices::remove))
        .route("/me", get(me::show).patch(me::rename).delete(me::leave))
        .route("/me/moved", post(moved::lock))
        .route("/export", get(me::export))
        .route("/invites", post(me::invite))
        .route("/server", get(rules::show).patch(rules::change))
        .route("/invites/look", post(passkeys::look))
        // Most of these answer people without a sign-in, and a passkey's answer is a few KB
        .layer(DefaultBodyLimit::max(crate::SMALL))
}

/// A one-time link for one new person. The code is behind `#`, which browsers never send to a server. Returns the link and when it ends.
pub fn invite(t: &Transaction, config: &Config, maker: Option<&str>, owner: bool) -> Result<(String, i64), Fail> {
    let (code, expires, n) = (secret::token("")?, now() + INVITE_LIFE, number(t)?);
    t.execute(
        "INSERT INTO invites (hash, kind, maker, owner, expires, n) VALUES (?1, 'join', ?2, ?3, ?4, ?5)",
        params![secret::hash(&code), maker, owner, expires, n],
    )?;
    Ok((link(config, &code), expires))
}
/// Every unused code that can make an account has a number, also a coach's. By it the owner sees and ends them.
pub fn number(t: &Transaction) -> Result<i64, Fail> {
    let n = db::meta(t, "invites")?.and_then(|n| n.parse::<i64>().ok()).unwrap_or(0) + 1;
    db::set_meta(t, "invites", &n.to_string())?;
    Ok(n)
}
fn link(config: &Config, code: &str) -> String {
    format!("{}/#join={code}", config.origin_text())
}
pub fn people(t: &Transaction) -> Result<Vec<(String, String)>, Fail> {
    Ok(t.prepare("SELECT id, name FROM users ORDER BY created")?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<_, _>>()?)
}
pub fn tidy(t: &Transaction, app: &App) -> Result<(), Fail> {
    later::run(t, app)?;
    mail::tidy(t)?;
    ways::tidy(t)?;
    t.execute("DELETE FROM invites WHERE expires < ?1", [now()])?;
    back::tidy(t)?;
    gone::tidy(t)?;
    operator::tidy(t)
}

/// For a plan: deletes the account with everything in it, and what the app shows about it.
pub use me::{about_session as about, delete as erase};
/// Only for tests: a person without a passkey.
#[doc(hidden)]
pub fn plain_person(db: &Db, name: &str) -> Result<(String, String), Fail> {
    db.now(|t| {
        let id = webauthn_rs::prelude::Uuid::new_v4().to_string();
        t.execute("INSERT INTO users (id, name, owner, created) VALUES (?1, ?2, 0, ?3)", params![id, name, now()])?;
        let token = crate::shared::auth::new_session(t, &id, "test", Some(now()), None)?;
        Ok((id, token))
    })
}
