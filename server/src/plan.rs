//! Doors for a program that puts something of its own on top of this server, such as how long an account here lasts. This server alone
//! puts nothing there: no account ever ends, and nobody joins without an invite.
//! Such a program is a crate that uses this one. Its `main` hands its `Plan` to `program::main`, and it keeps its own tables. What it
//! decides for a person is asked anew at each request, always here.
use crate::{
    App,
    config::Config,
    shared::{
        db,
        fail::{Answer, Fail},
        time::now,
    },
};
use axum::Router;
use rusqlite::{Connection, Transaction, params};
use serde_json::{Map, Value};
use std::{
    any::Any,
    pin::Pin,
    sync::{Arc, OnceLock},
};

/// What a plan keeps for one running server, such as its settings.
pub type Kept = Arc<dyn Any + Send + Sync>;
pub type Work<'a> = Pin<Box<dyn Future<Output = ()> + Send + 'a>>;
/// The fields that a request or an answer has beside ours.
pub type Fields = Map<String, Value>;

/// Somebody new, by an invite that was used up a moment ago.
pub struct Invited<'a> {
    pub user: &'a str,
    pub owner: bool,
    /// By a coach's link, not by one that was made for a new person.
    pub by_coach: bool,
    /// When the invite was made.
    pub made: i64,
}

/// Every door does nothing unless a plan says otherwise.
pub trait Plan: Sync {
    /// Written into the database. From then on only a program with this name opens it, because another would not know what its tables
    /// are for.
    fn name(&self) -> &'static str {
        ""
    }
    /// Lines for the list of commands.
    fn help(&self) -> &'static str {
        ""
    }
    fn command(&self, _t: &Transaction, _words: &[&str]) -> Option<Answer> {
        None
    }
    /// Each time the database is opened: makes the tables that are missing.
    fn tables(&self, _t: &Transaction) -> Result<(), String> {
        Ok(())
    }
    /// Reads the settings.
    fn keep(&self, _config: &Config) -> Result<Kept, String> {
        Ok(Arc::new(()))
    }
    fn begin(&self, _t: &Transaction, _kept: &Kept) -> Result<(), Fail> {
        Ok(())
    }
    fn minute<'a>(&'a self, _app: &'a Arc<App>) -> Work<'a> {
        Box::pin(async {})
    }
    /// Every hour.
    fn tidy(&self, _t: &Transaction, _app: &App) -> Result<(), Fail> {
        Ok(())
    }
    /// An older copy took the place of the database. Its tables may not be there yet.
    fn put_back(&self, _t: &Connection) -> Result<(), Fail> {
        Ok(())
    }
    /// SQL that is true for somebody whose time here is over: they can read, take along and delete, but not change. `user` and `at` are
    /// written into it, so only ever our own words.
    fn over(&self, _user: &str, _at: &str) -> String {
        "0".into()
    }
    /// More about the account, for the person.
    fn about(&self, _t: &Transaction, _user: &str) -> Result<Fields, Fail> {
        Ok(Fields::new())
    }
    /// Before the account is deleted.
    fn leaves(&self, _t: &Transaction, _user: &str) -> Result<(), Fail> {
        Ok(())
    }
    /// More for whoever runs the server: about one person, and about all.
    fn report_on(&self, _t: &Transaction, _user: &str) -> Result<Fields, Fail> {
        Ok(Fields::new())
    }
    fn report(&self, _t: &Transaction) -> Result<Fields, Fail> {
        Ok(Fields::new())
    }
    /// More lists for the export, each with its SQL, where `?1` is the person.
    fn export(&self) -> &'static [(&'static str, &'static str)] {
        &[]
    }
    /// More about which ways in there are, for everybody.
    fn ways(&self, _app: &App) -> Fields {
        Fields::new()
    }
    /// Below /api, for people.
    fn routes(&self) -> Router<Arc<App>> {
        Router::new()
    }
    /// For other services. Nothing asks here who it is.
    fn open_routes(&self) -> Router<Arc<App>> {
        Router::new()
    }
    fn invited(&self, _t: &Transaction, _new: &Invited) -> Result<(), Fail> {
        Ok(())
    }
    /// More about an invite, for whoever holds it.
    fn about_invite(&self, _t: &Transaction, _new: &Invited) -> Result<Fields, Fail> {
        Ok(Fields::new())
    }
    /// Somebody wants an account without an invite. `said`: what came along with that. Asked before the mail with the code goes out, and
    /// again when it comes back.
    fn may_join(&self, _app: &App, _visitor: &str, _said: &Fields) -> Result<(), Fail> {
        Err(Fail::conflict("New people need an invite here"))
    }
    /// The same in the step that makes the account, and before the mail.
    fn has_room(&self, _t: &Transaction, _app: &App) -> Result<(), Fail> {
        Err(Fail::conflict("New people need an invite here"))
    }
    /// May one more such mail go out? They have a count of their own, or they could use up everybody else's.
    fn may_write(&self, _app: &App, _visitor: &str, _to: &str) -> bool {
        false
    }
    /// In the same step as the new account, after `invited`.
    fn joined(&self, _t: &Transaction, _app: &App, _visitor: &str, _user: &str, _said: &Fields) -> Result<(), Fail> {
        Ok(())
    }
}

struct Nothing;
impl Plan for Nothing {}
static PLAN: OnceLock<&'static dyn Plan> = OnceLock::new();

/// Before anything else, and only once. Says whether that was so.
pub fn set(plan: &'static dyn Plan) -> bool {
    PLAN.set(plan).is_ok()
}
pub fn plan() -> &'static dyn Plan {
    *PLAN.get_or_init(|| &Nothing)
}

pub fn is_over(t: &Transaction, user: &str) -> Result<bool, Fail> {
    Ok(t.query_row(&format!("SELECT {} FROM (SELECT ?1, ?2)", plan().over("?1", "?2")), params![user, now()], |r| r.get(0))?)
}
/// Before somebody else changes something of this person. Not why: that is only for them.
pub fn still_here(t: &Transaction, user: &str) -> Result<(), Fail> {
    if is_over(t, user)? { Err(Fail::forbidden("This person's training can't be changed at the moment")) } else { Ok(()) }
}

/// In `meta`: whose tables are in this database beside ours.
const WHOSE: &str = "plan";
/// Before anything of the database is changed.
pub fn is_ours(c: &Connection) -> Result<(), String> {
    match db::meta(c, WHOSE).map_err(|e| e.to_string())? {
        Some(whose) if whose != plan().name() => Err(format!("it belongs to another program: {whose}")),
        _ => Ok(()),
    }
}
pub fn tables(t: &Transaction) -> Result<(), String> {
    plan().tables(t)?;
    let name = plan().name();
    if name.is_empty() { Ok(()) } else { db::set_meta(t, WHOSE, name).map_err(|e| e.to_string()) }
}
/// Puts the plan's fields to ours.
pub fn add(ours: &mut Value, more: Fields) {
    if let Some(ours) = ours.as_object_mut() {
        ours.extend(more);
    }
}
