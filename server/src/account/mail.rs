//! E-mail: a code each time, or a password, as the person likes. The address counts only once a code that was sent there came back, and the code is worth nothing on any
//! other device than the one that asked: `flow` stays with that one, the code goes through the mail.
use super::{
    back::{self, Repeat},
    later::{self, Step},
    me,
    passkeys::{self, Way},
    password,
    ways::{self, Gone, Own, Shown},
};
use crate::{
    App, Body,
    plan::{Fields, plan},
    shared::{
        auth::{self, EvenPaused, Person, Visitor},
        fail::{Answer, Fail},
        letter::Letter,
        notice,
        post::{self, For, Warning},
        refused::Kind,
        secret,
        time::{DAY, MINUTE, now},
    },
};
use axum::{Json, extract::State, http::HeaderMap, response::Response};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::{
    Arc,
    atomic::{AtomicU32, Ordering},
};

type S = State<Arc<App>>;
/// How often somebody may type a code: 5 / 32^8 is one in 220 thousand million.
const TRIES: u32 = 5;
/// In a day to one address when strangers ask, and as often again for the devices of that person: nobody uses up the other's.
const CODES_TO_ONE: u32 = 10;
/// Codes for signing in are asked for and typed at once. The others may wait for somebody to find the mailbox.
const QUICK: i64 = 10 * MINUTE;
/// Tries with the password of one account from devices that were never signed in there. 100 x 365 = 36,500 a year.
const STRANGE: u32 = 100;

/// One mail with a code, and what it is for. `hash`: nothing if no code went out, which the asker is not told.
#[derive(Clone)]
pub struct Asked {
    hash: Option<[u8; 32]>,
    tries: Arc<AtomicU32>,
    /// When it ends, if that is before the hour is over.
    ends: Option<i64>,
    about: About,
}
impl Asked {
    fn open(&self, at: i64) -> bool {
        self.ends.is_none_or(|ends| ends > at)
    }
}
#[derive(Clone)]
enum About {
    /// Without an invite: what came along with that.
    Join {
        invite: Result<String, Fields>,
        address: String,
    },
    Address {
        user: String,
        session: String,
        address: String,
    },
    Prove {
        user: String,
        session: String,
    },
    Password {
        address: String,
    },
    SignIn {
        address: String,
    },
}
/// Who wants a mail.
enum Asker {
    /// Whoever types an address, or holds an invite.
    Stranger,
    /// Whoever wants an account without an invite.
    New(String),
    /// The person themselves, by a device that is signed in or known.
    One(String),
}

fn on(app: &App) -> Result<(), Fail> {
    if app.post.on() { Ok(()) } else { Err(Fail::not_found()) }
}
fn address(typed: &str) -> Result<String, Fail> {
    post::address(typed).ok_or_else(|| Fail::invalid("This is not a mail address"))
}
fn of(t: &Transaction, user: &str) -> Result<Option<String>, Fail> {
    Ok(t.query_row("SELECT address FROM emails WHERE user = ?1", [user], |r| r.get(0)).optional()?)
}
fn with_shut(t: &Transaction, user: &str) -> Result<Option<(String, i64)>, Fail> {
    Ok(t.query_row("SELECT address, shut FROM emails WHERE user = ?1", [user], |r| Ok((r.get(0)?, r.get(1)?))).optional()?)
}
/// Nobody else has it, and nobody else could still get it back.
pub fn is_free(t: &Transaction, address: &str, user: &str) -> Result<bool, Fail> {
    Ok(!t.query_row(
        "SELECT EXISTS (SELECT 1 FROM emails WHERE address = ?1 AND user <> ?2)
             OR EXISTS (SELECT 1 FROM emails_before WHERE address = ?1 AND user <> ?2 AND until > ?3)",
        params![address, user, now()],
        |r| r.get::<_, bool>(0),
    )?)
}
/// Before anything is looked up: the answer must not say whether somebody is known here.
fn may_ask(app: &App, visitor: &Visitor, address: &str) -> Result<(), Fail> {
    app.hours.count(format!("mail {}", visitor.address()), 30)?;
    app.hours.count(format!("mail {} {address}", visitor.address()), 5)
}
/// Says whether one more code may go out today. Strangers get three quarters of them, the rest is for people we know. Warnings are
/// not counted here, and so whoever asks for codes all day long can't silence those.
fn may_send(app: &App, asker: &Asker, to: &str) -> bool {
    if let Asker::New(visitor) = asker {
        return plan().may_write(app, visitor, to);
    }
    let (all, theirs) =
        (app.post.codes(), if let Asker::One(user) = asker { format!("codes of {user}") } else { format!("codes to {to}") });
    if app.days.add(theirs) > CODES_TO_ONE {
        eprintln!("error: too many codes for one person today");
        return false;
    }
    if matches!(asker, Asker::Stranger) && app.days.add("codes for strangers".into()) > all / 4 * 3 {
        eprintln!("error: today's mails with codes for unknown devices are used up");
        return false;
    }
    if app.days.add("codes".into()) > all {
        eprintln!("error: today's mails with codes are used up");
        return false;
    }
    true
}
/// Begins a round. The mail goes out beside the answer. `letter`: another one instead of the code, or none.
fn ask(app: &App, asker: &Asker, about: About, to: String, letter: Result<For, Option<Letter>>) -> Answer {
    let (code, hash) = post::new_code()?;
    let (letter, hash) = match letter {
        Ok(why) => (Some(post::code(to.clone(), why, &code)), Some(hash)),
        Err(other) => (other, None),
    };
    let flow = secret::token("")?;
    let ends = matches!(about, About::SignIn { .. }).then(|| now() + QUICK);
    let expires = app.account.codes.put(flow.clone(), Asked { hash, tries: Arc::default(), ends, about })?;
    // Said to nobody but the log if there is none: whoever asks could be a stranger who tries which addresses are known
    if let Some(letter) = letter
        && may_send(app, asker, &to)
    {
        app.post.send(letter);
    }
    Ok(Json(json!({ "flow": flow, "expires": ends.unwrap_or(expires) })))
}
fn wrong() -> Fail {
    Fail::forbidden("This code is wrong or has expired")
}
/// The round behind a right code. It ends only with `used`, so a refused password can be typed anew.
fn read(app: &App, flow: &str, typed: &str) -> Result<About, Fail> {
    let refuse = || {
        app.refused.wrong(Kind::Signin);
        wrong()
    };
    let round = app.account.codes.peek(flow).filter(|r| r.open(now())).ok_or_else(refuse)?;
    // Counted before it is compared, so that many at once are no more than one after another
    if round.tries.fetch_add(1, Ordering::SeqCst) >= TRIES {
        app.account.codes.take(flow);
        return Err(refuse());
    }
    if round.hash != Some(secret::hash(&secret::read_short_code(typed))) {
        return Err(refuse());
    }
    round.tries.fetch_sub(1, Ordering::SeqCst);
    Ok(round.about)
}
/// As the last step of a change: two at once can't both get here.
fn used(app: &App, flow: &str) -> Result<(), Fail> {
    app.account.codes.take(flow).map(|_| ()).ok_or_else(wrong)
}

/// Gives the person this address. The one before keeps a code for seven days that takes the change back.
/// `sure`: something that does not lie on an unlocked phone confirmed it. Without that, a mailbox that "This wasn't me" has shut stays
/// shut, also when the address was away meanwhile.
pub fn set(t: &Transaction, app: &App, user: &str, address: &str, sure: bool) -> Result<(), Fail> {
    if !is_free(t, address, user)? {
        return Err(Fail::conflict("This address belongs to another account"));
    }
    let shut = if sure { 0 } else { shut_until(t, user, address)? };
    let before = with_shut(t, user)?.filter(|(b, _)| b != address);
    t.execute("DELETE FROM emails_before WHERE address = ?1", [address])?;
    t.execute(
        "INSERT INTO emails (user, address, since, shut) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (user) DO UPDATE SET address = excluded.address, since = excluded.since, shut = excluded.shut",
        params![user, address, now(), shut],
    )?;
    notice::tell(t, user, "email_set", "")?;
    app.post.warn(t, user, &Warning::AddressSet)?;
    before.map_or(Ok(()), |(b, shut)| gone(t, app, user, b, shut, sure))
}
/// Until when this address of the person is shut, also if it is the one from before. That one keeps it behind the hash of its code.
fn shut_until(t: &Transaction, user: &str, address: &str) -> Result<i64, Fail> {
    let now: Option<i64> =
        t.query_row("SELECT shut FROM emails WHERE user = ?1 AND address = ?2", [user, address], |r| r.get(0)).optional()?;
    let before: Option<Vec<u8>> = t
        .query_row("SELECT substr(code, 33) FROM emails_before WHERE user = ?1 AND address = ?2", [user, address], |r| r.get(0))
        .optional()?;
    let before = before.and_then(|b| b.try_into().ok()).map(i64::from_be_bytes);
    Ok(now.or(before).unwrap_or_default())
}
fn gone(t: &Transaction, app: &App, user: &str, address: String, shut: i64, sure: bool) -> Result<(), Fail> {
    let (code, hash) = post::new_code()?;
    let shut_now = shut > now();
    let hash = if shut_now { [hash.as_slice(), &shut.to_be_bytes()].concat() } else { hash.to_vec() };
    t.execute(
        "INSERT OR REPLACE INTO emails_before (address, user, until, code) VALUES (?1, ?2, ?3, ?4)",
        params![address, user, now() + 7 * DAY, hash],
    )?;
    // Somebody else reads the mailbox and would take the change back. But if only a mail confirmed it, that could be who changed it, and
    // the person has to hear of it
    if !(shut_now && sure) {
        app.post.send(post::address_gone(address, &code));
    }
    Ok(())
}
/// A password without an address can't be used to sign in, so both go.
/// `sure`: as in `set`.
pub fn take_away(t: &Transaction, app: &App, user: &str, sure: bool) -> Result<(), Fail> {
    let Some((address, shut)) = with_shut(t, user)? else { return Ok(()) };
    t.execute("DELETE FROM passwords WHERE user = ?1", [user])?;
    t.execute("DELETE FROM emails WHERE user = ?1", [user])?;
    later::forget_replaced(t, user)?;
    notice::tell(t, user, "email_removed", "")?;
    gone(t, app, user, address, shut, sure)
}
/// Puts a new password in the place of the others. One that is new only stands before the settled one, until nobody has objected, and one
/// that is only lent stands beside it for seven days: whoever calls this for a settled person asks `ways::stays_beside` first.
fn keep(t: &Transaction, app: &App, user: &str, hash: &str, back: Option<&str>, made: Option<&str>) -> Result<(), Fail> {
    let lent = matches!(made, Some("mail" | "google"));
    t.execute("DELETE FROM passwords WHERE user = ?1 AND (?2 OR back IS NOT NULL)", params![user, back.is_none() && !lent])?;
    if back.is_none() {
        ways::forget_signed_out(t, user)?;
    }
    if back.is_none() && !lent {
        later::forget_replaced(t, user)?;
    }
    t.execute(
        "INSERT INTO passwords (user, hash, created, back, proof) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![user, hash, now(), back, made],
    )?;
    notice::tell(t, user, "password_set", "")?;
    app.post.warn(t, user, &Warning::NewPassword)
}
/// Used by a new account, which nobody has to be told about.
pub fn first(t: &Transaction, app: &App, user: &str, address: &str, hash: Option<&str>) -> Result<(), Fail> {
    if !is_free(t, address, user)? {
        return Err(Fail::conflict("This address belongs to another account"));
    }
    t.execute("INSERT INTO emails (user, address, since) VALUES (?1, ?2, ?3)", params![user, address, now()])?;
    if let Some(hash) = hash {
        t.execute("INSERT INTO passwords (user, hash, created) VALUES (?1, ?2, ?3)", params![user, hash, now()])?;
    }
    app.post.warn(t, user, &Warning::AddressSet)
}
/// Checked, then made slow to guess.
async fn made(app: &App, typed: &str, address: &str, name: &str) -> Result<String, Fail> {
    let password = password::read(typed);
    if let Some(why) = password::weak(&password, address, name) {
        return Err(Fail::weak_password(why));
    }
    app.account.hasher.hash(&app.vault, password).await
}

/// The most that may come along with the wish for an account without an invite, in characters.
const SAID: usize = 1000;
#[derive(Deserialize)]
pub struct JoinAsk {
    /// Missing: an account without an invite, if the plan allows that. One that is wrong never becomes that.
    invite: Option<String>,
    address: String,
    #[serde(flatten)]
    said: Fields,
}
pub async fn join(State(app): S, visitor: Visitor, Body(b): Body<JoinAsk>) -> Answer {
    on(&app)?;
    visitor.door(&app, Kind::Join, 20)?;
    let address = address(&b.address)?;
    may_ask(&app, &visitor, &address)?;
    let invite = b.invite.ok_or(b.said);
    if let Err(said) = &invite {
        // It is kept until the code comes back, and a stranger chose it
        if serde_json::to_string(said)?.len() > SAID {
            return Err(Fail::invalid("Too much for one request"));
        }
        plan().may_join(&app, visitor.address(), said)?;
    }
    let (all, code, find) = (app.clone(), invite.clone().ok(), address.clone());
    let free = app
        .db
        .run(move |t| {
            match code {
                Some(code) => passkeys::new_person(t, &code)?,
                None => plan().has_room(t, &all)?,
            }
            is_free(t, &find, "")
        })
        .await
        .inspect_err(passkeys::wrong_invite(&app))?;
    let letter = if free { Ok(For::Join) } else { Err(Some(post::known_already(address.clone()))) };
    let asker = if invite.is_ok() { Asker::Stranger } else { Asker::New(visitor.address().to_owned()) };
    ask(&app, &asker, About::Join { invite, address: address.clone() }, address, letter)
}
#[derive(Deserialize)]
pub struct JoinFinish {
    flow: String,
    code: String,
    name: String,
    /// Without one, a code by mail opens the account each time.
    password: Option<String>,
    device: String,
    #[serde(default)]
    token: bool,
}
pub async fn join_finish(State(app): S, visitor: Visitor, headers: HeaderMap, Body(b): Body<JoinFinish>) -> Result<Response, Fail> {
    on(&app)?;
    visitor.door(&app, Kind::Join, 20)?;
    let device = passkeys::device_name(&b.device)?;
    let repeat = Repeat::of(&headers, &["join mail", &b.flow])?;
    if let Some((me, token)) = again(&app, &repeat).await? {
        return passkeys::session(&app, me, &token, b.token);
    }
    let About::Join { invite, address } = read(&app, &b.flow, &b.code)? else { return Err(wrong()) };
    // Asked anew: it may be full, or something else holds since the mail went out
    if let Err(said) = &invite {
        plan().may_join(&app, visitor.address(), said)?;
    }
    let hash = match &b.password {
        Some(password) => Some(made(&app, password, &address, &b.name).await?),
        None => None,
    };
    let here = auth::person(&app, &headers, &visitor).await?;
    let (all, from) = (app.clone(), visitor.address().to_owned());
    let (me, token) = app
        .db
        .run(move |t| {
            let user = webauthn_rs::prelude::Uuid::new_v4().to_string();
            let way = Way::Mail { app: &all, address: &address, hash: hash.as_deref() };
            let code = match &invite {
                Ok(code) => code.clone(),
                Err(_) => plan().has_room(t, &all).and_then(|()| passkeys::own_invite(t))?,
            };
            let (mut me, token) = passkeys::enter(t, &code, None, &user, &b.name, &device, &way, here.as_ref())?;
            if let Err(said) = &invite {
                plan().joined(t, &all, &from, &user, said)?;
                me = me::about(t, &user, &token)?;
            }
            used(&all, &b.flow)?;
            repeat.done(&all, &me)?;
            Ok((me, token))
        })
        .await
        .inspect_err(passkeys::wrong_invite(&app))?;
    passkeys::session(&app, me, &token, b.token)
}
async fn again(app: &Arc<App>, repeat: &Repeat) -> Result<Option<(Value, String)>, Fail> {
    let (all, repeat) = (app.clone(), repeat.clone());
    app.db.run(move |t| repeat.again(&all, t)).await
}

#[derive(Deserialize)]
pub struct WithPassword {
    address: String,
    password: String,
    device: String,
    known: Option<String>,
    #[serde(default)]
    token: bool,
}
/// Also confirms, where the same person is signed in already.
pub async fn sign_in(State(app): S, visitor: Visitor, headers: HeaderMap, Body(b): Body<WithPassword>) -> Result<Response, Fail> {
    on(&app)?;
    visitor.door(&app, Kind::Signin, 30)?;
    let device = passkeys::device_name(&b.device)?;
    let address = address(&b.address)?;
    let here = auth::person(&app, &headers, &visitor).await?;
    let (find, known, me) = (address.clone(), b.known.clone(), here.as_ref().map(|p| p.id.clone()));
    let found = app
        .db
        .run(move |t| {
            let user: Option<String> = t.query_row("SELECT user FROM emails WHERE address = ?1", [find], |r| r.get(0)).optional()?;
            let Some(user) = user else { return Ok(None) };
            let all = ways::passwords(t, &user)?;
            let known = me.as_ref() == Some(&user) || ways::is_known(t, known.as_deref(), &user)?;
            Ok((!all.is_empty()).then_some((user, all, known)))
        })
        .await?;
    // Before the slow part. Nobody can lock a person out of the devices they use, only strange ones wait
    app.hours.count(format!("password {} {address}", visitor.address()), 20)?;
    match &found {
        Some((user, _, true)) => app.days.count(format!("password known {user} {}", visitor.address()), STRANGE)?,
        _ => app.days.count(format!("password {address}"), STRANGE)?,
    }
    let (user, all) = found.map(|(user, all, _)| (user, all)).unwrap_or_default();
    let mut fits = None;
    // Always two when none fits: how long it takes must not tell that there is an account, nor that one of its passwords was replaced
    for n in 0..2 {
        let kept = all.get(n).cloned();
        let typed = password::read(&b.password);
        if app.account.hasher.fits(&app.vault, typed, kept.as_ref().map(|(_, hash)| hash.clone())).await? {
            fits = kept;
            break;
        }
    }
    let Some((id, hash)) = fits else {
        app.refused.wrong(Kind::Signin);
        return Err(Fail::forbidden("The address or the password is wrong"));
    };
    let all = app.clone();
    let done = app
        .db
        .run(move |t| {
            // It may have been changed a moment ago
            let still = ways::passwords(t, &user)?.iter().any(|(now, _)| *now == id);
            let (back, proof): (Option<String>, _) = t
                .query_row(
                    "SELECT r.id, p.proof, p.created FROM passwords p LEFT JOIN returns r ON r.id = p.back AND r.state = 'new' AND r.until > ?3
                     WHERE p.id = ?1 AND p.user = ?2 AND p.hash = ?4",
                    params![id, user, now(), hash],
                    |r| Ok((r.get(0)?, ways::worth("password", r.get::<_, Option<String>>(1)?.as_deref(), r.get(2)?))),
                )
                .optional()?
                .filter(|_| still)
                .ok_or_else(|| Fail::forbidden("The address or the password is wrong"))?;
            ways::come_in(t, &all, Shown { user: &user, how: "password", proof, device: &device, back, known: b.known.as_deref(), used: Some(secret::hash(&hash)) }, here.as_ref())
        })
        .await?;
    ways::answer(&app, done, b.token)
}

#[derive(Deserialize)]
pub struct AskCode {
    address: String,
    known: Option<String>,
}
/// Whose address this is, and whether the person's own device asks. After "This wasn't me" only that one gets in. One that is new
/// itself is not counted: whoever is in the mailbox may have found the password too, and must not end their own limits with it.
fn may_enter(t: &Transaction, address: &str, known: Option<&str>, here: Option<&Person>) -> Result<Option<(String, bool)>, Fail> {
    let found: Option<(String, i64)> =
        t.query_row("SELECT user, shut FROM emails WHERE address = ?1", [address], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
    let Some((user, shut)) = found else { return Ok(None) };
    let own = here.is_some_and(|p| p.id == user && p.back().is_none())
        || ways::known_device(t, known, &user)?.is_some_and(|device| device.back.is_none());
    Ok((own || shut <= now()).then_some((user, own)))
}
/// A code to sign in, or to confirm where the same person is signed in. The same answer whether somebody has this address or not.
pub async fn code(State(app): S, visitor: Visitor, headers: HeaderMap, Body(b): Body<AskCode>) -> Answer {
    on(&app)?;
    visitor.door(&app, Kind::Signin, 30)?;
    let address = address(&b.address)?;
    may_ask(&app, &visitor, &address)?;
    let here = auth::person(&app, &headers, &visitor).await?;
    let find = address.clone();
    let found = app.db.run(move |t| may_enter(t, &find, b.known.as_deref(), here.as_ref())).await?;
    let letter = if found.is_some() { Ok(For::Signin) } else { Err(None) };
    let asker = found.filter(|(_, own)| *own).map_or(Asker::Stranger, |(user, _)| Asker::One(user));
    ask(&app, &asker, About::SignIn { address: address.clone() }, address, letter)
}
#[derive(Deserialize)]
pub struct WithCode {
    flow: String,
    code: String,
    device: String,
    known: Option<String>,
    #[serde(default)]
    token: bool,
}
pub async fn code_finish(State(app): S, visitor: Visitor, headers: HeaderMap, Body(b): Body<WithCode>) -> Result<Response, Fail> {
    on(&app)?;
    visitor.door(&app, Kind::Signin, 30)?;
    let device = passkeys::device_name(&b.device)?;
    let repeat = Repeat::of(&headers, &["signin mail", &b.flow])?;
    if let Some((me, token)) = again(&app, &repeat).await? {
        return passkeys::session(&app, me, &token, b.token);
    }
    let About::SignIn { address } = read(&app, &b.flow, &b.code)? else { return Err(wrong()) };
    let here = auth::person(&app, &headers, &visitor).await?;
    let all = app.clone();
    let done = app
        .db
        .run(move |t| {
            // Asked anew: "This wasn't me" or another address may have come in between
            let (user, _) = may_enter(t, &address, b.known.as_deref(), here.as_ref())?.ok_or_else(wrong)?;
            used(&all, &b.flow)?;
            let shown =
                Shown { user: &user, how: "mail", proof: "mail", device: &device, back: None, known: b.known.as_deref(), used: None };
            let done = ways::come_in(t, &all, shown, here.as_ref())?;
            if done.1.is_some() {
                repeat.done(&all, &done.0)?;
            }
            Ok(done)
        })
        .await?;
    ways::answer(&app, done, b.token)
}

#[derive(Deserialize)]
pub struct Address {
    address: String,
}
/// A code for a new password. The same answer whether somebody has this address or not.
pub async fn forgot(State(app): S, visitor: Visitor, Body(b): Body<Address>) -> Answer {
    on(&app)?;
    visitor.door(&app, Kind::Signin, 30)?;
    let address = address(&b.address)?;
    may_ask(&app, &visitor, &address)?;
    let find = address.clone();
    let open = app.db.run(move |t| whose(t, &find)).await?.is_some();
    ask(&app, &Asker::Stranger, About::Password { address: address.clone() }, address, if open { Ok(For::Password) } else { Err(None) })
}
/// Not while the address is shut: somebody else was in the mailbox a few days ago.
fn whose(t: &Transaction, address: &str) -> Result<Option<(String, String)>, Fail> {
    Ok(t.query_row(
        "SELECT u.id, u.name FROM emails e JOIN users u ON u.id = e.user WHERE e.address = ?1 AND e.shut <= ?2",
        params![address, now()],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .optional()?)
}
#[derive(Deserialize)]
pub struct NewPassword {
    flow: String,
    code: String,
    password: String,
    device: String,
    #[serde(default)]
    token: bool,
}
/// Works at once, so what comes in like this is always new.
pub async fn forgot_finish(State(app): S, visitor: Visitor, headers: HeaderMap, Body(b): Body<NewPassword>) -> Result<Response, Fail> {
    on(&app)?;
    visitor.door(&app, Kind::Signin, 30)?;
    let device = passkeys::device_name(&b.device)?;
    let repeat = Repeat::of(&headers, &["password mail", &b.flow])?;
    if let Some((me, token)) = again(&app, &repeat).await? {
        return passkeys::session(&app, me, &token, b.token);
    }
    let About::Password { address } = read(&app, &b.flow, &b.code)? else { return Err(wrong()) };
    let find = address.clone();
    let (user, name) = app.db.run(move |t| whose(t, &find)).await?.ok_or_else(wrong)?;
    let hash = made(&app, &b.password, &address, &name).await?;
    let here = auth::person(&app, &headers, &visitor).await?;
    let all = app.clone();
    let done = app
        .db
        .run(move |t| {
            if whose(t, &address)?.is_none_or(|(now, _)| now != user) {
                return Err(wrong());
            }
            used(&all, &b.flow)?;
            let (here, somebody_else) = match here.as_ref() {
                Some(p) if p.id == user => (Some(p), None),
                other => (None, other),
            };
            // On a device that came in another way the mailbox is the second way: then nothing about it is new
            let mine = here.and_then(|p| p.back().map(|b| (p, b.to_owned())));
            let settled = match &mine {
                Some((p, _)) => ways::second_way(t, p, "mail")?,
                None => false,
            };
            // One that has long been in does not become new by this. The mailbox lies on it, so the password from before stays beside
            let beside = here.filter(|p| p.back().is_none());
            let back = if settled || beside.is_some() { None } else { back::begin(t, &user, "mail", &device, None)? };
            // Perhaps a thief's. What is older stays
            for id in ways::all_new(t, &user)? {
                if Some(&id) != back.as_ref() {
                    ways::end_new(t, &all, &user, &id, false)?;
                }
            }
            // A device that is in stays in, and this confirms nothing there: a phone lies beside its own mailbox
            let alive = match here {
                Some(p) => auth::alive(t, &user, &p.session)?,
                None => false,
            };
            match beside {
                Some(p) if alive => {
                    let old = ways::stays_beside(t, &user, Own::Password)?;
                    keep(t, &all, &user, &hash, None, Some("mail"))?;
                    if old {
                        later::put(t, &all, p, Step::OldPassword)?;
                    }
                }
                Some(_) => return Err(Fail::signed_out()),
                None => keep(t, &all, &user, &hash, back.as_deref(), None)?,
            }
            if let Some(here) = here.filter(|_| alive) {
                return Ok((me::about_session(t, &user, &here.session)?, None));
            }
            let (me, token) = ways::come_in(
                t,
                &all,
                Shown { user: &user, how: "mail", proof: "mail", device: &device, back, known: None, used: None },
                somebody_else,
            )?;
            repeat.done(&all, &me)?;
            Ok((me, token))
        })
        .await?;
    ways::answer(&app, done, b.token)
}

#[derive(Deserialize)]
pub struct Typed {
    flow: String,
    code: String,
}
/// Adds an address, or changes it.
pub async fn add(State(app): S, visitor: Visitor, EvenPaused(p): EvenPaused, Body(b): Body<Address>) -> Answer {
    on(&app)?;
    p.confirmed()?;
    let address = address(&b.address)?;
    may_ask(&app, &visitor, &address)?;
    let (find, user) = (address.clone(), p.id.clone());
    let free = app.db.run(move |t| is_free(t, &find, &user)).await?;
    let letter = if free { Ok(For::Address) } else { Err(Some(post::known_already(address.clone()))) };
    ask(&app, &Asker::One(p.id.clone()), About::Address { user: p.id, session: p.session, address: address.clone() }, address, letter)
}
pub async fn add_finish(State(app): S, visitor: Visitor, EvenPaused(p): EvenPaused, Body(b): Body<Typed>) -> Answer {
    on(&app)?;
    visitor.door(&app, Kind::Signin, 30)?;
    p.settled()?;
    let About::Address { user, session, address } = read(&app, &b.flow, &b.code)? else { return Err(wrong()) };
    if (&user, &session) != (&p.id, &p.session) {
        return Err(wrong());
    }
    let all = app.clone();
    app.db
        .run(move |t| {
            if !auth::alive(t, &p.id, &p.session)? {
                return Err(Fail::signed_out());
            }
            if p.only_lent() && of(t, &p.id)?.is_some_and(|now| now != address) {
                later::put(t, &all, &p, Step::Address(&address))?;
            } else {
                set(t, &all, &p.id, &address, !p.only_lent())?;
            }
            used(&all, &b.flow)?;
            me::about_session(t, &p.id, &p.session)
        })
        .await
        .map(Json)
}
/// The code from the mail to the address that was replaced. Nobody has to be signed in: whoever did it may have ended that.
#[derive(Deserialize)]
pub struct Undo {
    address: String,
    code: String,
}
pub async fn undo(State(app): S, visitor: Visitor, Body(b): Body<Undo>) -> Answer {
    on(&app)?;
    visitor.door(&app, Kind::Signin, 10)?;
    let (address, code) = (address(&b.address)?, secret::hash(&secret::read_short_code(&b.code)));
    let all = app.clone();
    let hit = app
        .db
        .run(move |t| {
            let Some((user, until)) = t
                .query_row(
                    "SELECT user, until FROM emails_before WHERE address = ?1 AND substr(code, 1, 32) = ?2 AND until > ?3",
                    params![address, code, now()],
                    |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)),
                )
                .optional()?
            else {
                return Ok(false);
            };
            // Whoever came in through the other mailbox since then goes as well
            let changed = until - 7 * DAY;
            let since: Vec<String> = t
                .prepare("SELECT id FROM returns WHERE user = ?1 AND how = 'mail' AND state = 'new' AND at >= ?2")?
                .query_map(params![user, changed], |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            for id in since {
                ways::end_new(t, &all, &user, &id, false)?;
            }
            // The other mailbox may be the right one, and the old one the stranger's
            if let Some(now) = of(t, &user)?.filter(|now| *now != address) {
                all.post.send(post::address_taken_back(now));
            }
            t.execute("DELETE FROM emails WHERE user = ?1", [&user])?;
            t.execute("DELETE FROM emails_before WHERE user = ?1 AND address <> ?2", [&user, &address])?;
            t.execute("DELETE FROM later WHERE user = ?1 AND what = 'address'", [&user])?;
            set(t, &all, &user, &address, false)?;
            Ok(true)
        })
        .await?;
    if hit {
        Ok(Json(json!({})))
    } else {
        app.refused.wrong(Kind::Signin);
        Err(wrong())
    }
}
pub async fn remove(State(app): S, EvenPaused(p): EvenPaused) -> Answer {
    p.confirmed()?;
    let all = app.clone();
    app.db
        .run(move |t| {
            if of(t, &p.id)?.is_none() {
                return Err(Fail::not_found());
            }
            if ways::may_remove(t, &p, Gone::Email)? {
                later::put(t, &all, &p, Step::Email)?;
            } else {
                take_away(t, &all, &p.id, !p.only_lent())?;
            }
            me::about_session(t, &p.id, &p.session)
        })
        .await
        .map(Json)
}
#[derive(Deserialize)]
pub struct Password {
    password: String,
}
pub async fn change(State(app): S, EvenPaused(p): EvenPaused, Body(b): Body<Password>) -> Answer {
    on(&app)?;
    p.confirmed()?;
    app.hours.count(format!("new password {}", p.id), 20)?;
    let user = p.id.clone();
    let address = app
        .db
        .run(move |t| of(t, &user))
        .await?
        .ok_or_else(|| Fail::invalid("Add your mail address first, or nobody could help you back in"))?;
    let hash = made(&app, &b.password, &address, &p.name).await?;
    let all = app.clone();
    app.db
        .run(move |t| {
            if !auth::alive(t, &p.id, &p.session)? {
                return Err(Fail::signed_out());
            }
            if of(t, &p.id)?.is_none() {
                return Err(Fail::not_found());
            }
            for id in ways::all_new(t, &p.id)? {
                ways::end_new(t, &all, &p.id, &id, false)?;
            }
            let beside = p.only_lent() && ways::stays_beside(t, &p.id, Own::Password)?;
            keep(t, &all, &p.id, &hash, None, ways::made_with(t, &p)?)?;
            if beside {
                later::put(t, &all, &p, Step::OldPassword)?;
            }
            me::about_session(t, &p.id, &p.session)
        })
        .await
        .map(Json)
}
/// A code to the person's own address, for a device that is new: a second way that was there before ends its limits.
pub async fn prove(State(app): S, visitor: Visitor, EvenPaused(p): EvenPaused) -> Answer {
    on(&app)?;
    let user = p.id.clone();
    let (address, open) = app
        .db
        .run(move |t| {
            let open = "SELECT address, shut <= ?2 FROM emails WHERE user = ?1";
            Ok(t.query_row(open, params![user, now()], |r| Ok((r.get::<_, String>(0)?, r.get::<_, bool>(1)?))).optional()?)
        })
        .await?
        .ok_or_else(Fail::not_found)?;
    if !open {
        return Err(Fail::new_sign_in(None));
    }
    may_ask(&app, &visitor, &address)?;
    // One that is new must not use up the codes of the person's own devices
    let asker = if p.back().is_some() { Asker::Stranger } else { Asker::One(p.id.clone()) };
    ask(&app, &asker, About::Prove { user: p.id, session: p.session }, address, Ok(For::Prove))
}
pub async fn prove_finish(State(app): S, visitor: Visitor, EvenPaused(p): EvenPaused, Body(b): Body<Typed>) -> Answer {
    on(&app)?;
    visitor.door(&app, Kind::Signin, 30)?;
    let About::Prove { user, session } = read(&app, &b.flow, &b.code)? else { return Err(wrong()) };
    if (&user, &session) != (&p.id, &p.session) {
        return Err(wrong());
    }
    let all = app.clone();
    app.db.run(move |t| proved(t, &all, &p, &b.flow)).await.map(Json)
}
fn proved(t: &Transaction, app: &App, p: &Person, flow: &str) -> Result<Value, Fail> {
    if !auth::alive(t, &p.id, &p.session)? {
        return Err(Fail::signed_out());
    }
    used(app, flow)?;
    if !ways::second_way(t, p, "mail")? {
        return Err(Fail::new_sign_in(p.new_until()));
    }
    me::about_session(t, &p.id, &p.session)
}
pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    t.execute("DELETE FROM emails_before WHERE until <= ?1", [now()])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_quick_code_ends_before_the_others() {
        let round = |ends| Asked { hash: None, tries: Arc::default(), ends, about: About::SignIn { address: String::new() } };
        assert!(round(Some(1000)).open(999) && !round(Some(1000)).open(1000) && round(None).open(1000));
    }
}
