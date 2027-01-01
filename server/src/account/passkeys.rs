//! Joining and signing in. The checks of the passkey itself are done by webauthn-rs.
use super::{
    back,
    later::{self, Step},
    mail, me,
    ways::{self, Gone},
};
use crate::{
    App, At, Body, coach,
    config::Config,
    done,
    plan::{Invited, add, is_over, plan},
    shared::{
        auth::{self, EvenPaused, Visitor},
        db,
        fail::Fail,
        post::Warning,
        refused::Kind,
        secret,
        share::Share,
        text,
        time::{MINUTE, now},
    },
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, header},
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;
use webauthn_rs::prelude::{
    CreationChallengeResponse, CredentialID, DiscoverableKey, Passkey, PasskeyRegistration, PublicKeyCredential,
    RegisterPublicKeyCredential, Uuid,
};

type S = State<Arc<App>>;

const DOMAIN: &str = "passkey_domain";
/// Passkeys work only for the domain they were made for. A line lost from the settings would lock everybody out, and those who
/// came meanwhile when it is put back, so the server does not start then. A database that names none used the host.
pub fn same_domain(t: &Transaction, config: &Config) -> Result<(), Fail> {
    let now = config.passkey_domain().map_err(Fail::invalid)?;
    let made_for = db::meta(t, DOMAIN)?.or_else(|| config.origin.host_str().map(str::to_owned)).unwrap_or_default();
    if made_for != now && t.query_row("SELECT EXISTS (SELECT 1 FROM passkeys) OR EXISTS (SELECT 1 FROM spare_keys)", [], |r| r.get(0))? {
        return Err(Fail::invalid(format!(
            "The passkeys here were made for {made_for} and are useless for {now}. Look at SVALO_ORIGIN and SVALO_PASSKEY_DOMAIN. \
             If the server moved on purpose, run \"svalo-server moved\", then make a link with \"recover\" for each person"
        )));
    }
    Ok(db::set_meta(t, DOMAIN, now)?)
}
/// The address changed on purpose. Phones make another value out of a spare key for another domain, so the old ones are useless too.
pub fn moved(t: &Transaction, config: &Config) -> Result<(), Fail> {
    t.execute("DELETE FROM spare_keys", [])?;
    Ok(db::set_meta(t, DOMAIN, config.passkey_domain().map_err(Fail::invalid)?)?)
}
/// `code` is checked again at the end, because only then it is used up.
pub struct Joining {
    code: String,
    user: Uuid,
    name: String,
    state: PasskeyRegistration,
}
const MOST: usize = 20;
const TOO_MANY: &str = "20 passkeys are the most. Remove one first";
pub struct Adding {
    user: String,
    session: String,
    state: PasskeyRegistration,
}

/// webauthn-rs leaves it to the device whether the passkey can be found without a user name. We sign in without names, so it has to be.
fn options(challenge: &CreationChallengeResponse) -> Result<Value, Fail> {
    let mut o = serde_json::to_value(&challenge.public_key)?;
    let choice = o.as_object_mut().map(|o| o.entry("authenticatorSelection").or_insert_with(|| json!({})));
    if let Some(Value::Object(choice)) = choice {
        choice.insert("residentKey".into(), json!("required"));
        choice.insert("requireResidentKey".into(), json!(true));
    }
    Ok(o)
}
fn known(t: &Transaction, user: &str) -> Result<Vec<CredentialID>, Fail> {
    t.prepare("SELECT data FROM passkeys WHERE user = ?1")?
        .query_map([user], |r| r.get::<_, String>(0))?
        .map(|data| Ok(serde_json::from_str::<Passkey>(&data?)?.cred_id().clone()))
        .collect()
}
/// Where a plan lets people join without one: an invite for `enter` in the same step, that nobody else ever sees. No maker and no
/// number, so it is in no list, counts for nobody, and tells the owner nothing.
pub fn own_invite(t: &Transaction) -> Result<String, Fail> {
    let code = secret::token("")?;
    t.execute("INSERT INTO invites (hash, kind, owner, expires) VALUES (?1, 'join', 0, ?2)", params![secret::hash(&code), now() + MINUTE])?;
    Ok(code)
}
/// Somebody came with an invite that opens nothing.
pub fn wrong_invite(app: &App) -> impl Fn(&Fail) {
    |e| {
        if e.code == "forbidden" {
            app.refused.wrong(Kind::Join);
        }
    }
}
/// What an unused invite opens.
enum Opens {
    /// An account that is there already, for whoever lost every way in.
    Back { user: String },
    /// A new one. `plans_for`: the new person becomes the coach of whoever made the link.
    New { owner: bool, plans_for: Option<(String, Share)> },
}
/// Before its time it says nothing but when that is: no name, and no passkeys. A coach's code opens an account only if it has a
/// number, see `rules::may_invite`. In that row `user` is the client, and never somebody whose account it opens.
fn find_invite(t: &Transaction, code: &str) -> Result<Opens, Fail> {
    let gone = || Fail::forbidden("This invite was used already or has expired");
    let (kind, user, owner, share, starts): (String, Option<String>, bool, Share, i64) = t
        .query_row(
            "SELECT kind, user, owner, history, weight, coalesce(starts, 0) FROM invites
             WHERE hash = ?1 AND (kind IN ('join', 'recover') OR n IS NOT NULL) AND expires > ?2 AND stopped = 0",
            params![secret::hash(code), now()],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, Share { history: r.get(3)?, weight: r.get(4)? }, r.get(5)?)),
        )
        .optional()?
        .ok_or_else(gone)?;
    if starts > now() {
        return Err(Fail::not_yet(starts));
    }
    match (kind.as_str(), user) {
        ("join", None) => Ok(Opens::New { owner, plans_for: None }),
        // A link of somebody whose time is over changes nothing of theirs
        ("coach", Some(client)) if is_over(t, &client)? => Err(gone()),
        ("coach", Some(client)) => Ok(Opens::New { owner: false, plans_for: Some((client, share)) }),
        ("recover", Some(user)) => Ok(Opens::Back { user }),
        _ => Err(gone()),
    }
}
fn save(t: &Transaction, user: &str, name: &str, passkey: &Passkey, back: Option<&str>, made: Option<&str>) -> Result<(), Fail> {
    let id = URL_SAFE_NO_PAD.encode(passkey.cred_id());
    let fresh = t.execute(
        "INSERT INTO passkeys (id, user, name, data, created, back, proof) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT DO NOTHING",
        params![id, user, name, serde_json::to_string(passkey)?, now(), back, made],
    )?;
    if fresh == 0 {
        return Err(Fail::invalid("This passkey is already in use"));
    }
    Ok(())
}
/// Is this an invite for somebody new? A link to get back in is for one of the ways that say who made them.
pub fn new_person(t: &Transaction, code: &str) -> Result<(), Fail> {
    match find_invite(t, code)? {
        Opens::New { .. } => Ok(()),
        Opens::Back { .. } => Err(Fail::invalid("With this link, take a passkey or a spare key")),
    }
}
/// What somebody will sign in with from now on.
pub enum Way<'a> {
    Passkey(&'a Passkey),
    Key(&'a [u8; 32]),
    /// Only for a new person, as is Google: whoever comes back with a link takes a passkey or a spare key.
    /// `hash`: of a password, if they chose one. Without it a code by mail opens the account each time.
    Mail {
        app: &'a App,
        address: &'a str,
        hash: Option<&'a str>,
    },
    Google(&'a str),
}
/// Uses an invite up and signs in: a new person, or the one a link was made for. `meant`: whom its passkey was made for.
#[allow(clippy::too_many_arguments)]
pub fn enter(
    t: &Transaction,
    code: &str,
    meant: Option<&str>,
    user: &str,
    name: &str,
    device: &str,
    way: &Way,
    here: Option<&auth::Person>,
) -> Result<(Value, String), Fail> {
    let (invited, owner, plans_for) = match find_invite(t, code)? {
        Opens::Back { user } => (Some(user), false, None),
        Opens::New { owner, plans_for } => (None, owner, plans_for),
    };
    let (maker, expires): (Option<String>, i64) =
        t.query_row("DELETE FROM invites WHERE hash = ?1 RETURNING maker, expires", [secret::hash(code)], |r| Ok((r.get(0)?, r.get(1)?)))?;
    let at = now();
    let (user, back) = if let Some(invited) = &invited {
        if meant.is_some_and(|m| m != invited) {
            return Err(Fail::forbidden("This invite is for someone else"));
        }
        (invited.as_str(), back::begin(t, invited, "link", device, None)?)
    } else {
        let name = text::line("The name", name, 40)?;
        t.execute("INSERT INTO users (id, name, owner, created) VALUES (?1, ?2, ?3, ?4)", params![user, name, owner, at])?;
        crate::shared::notice::joined_by_member(t, maker.as_deref(), &name)?;
        if let Some((client, share)) = &plans_for {
            coach::begin(t, client, (user, &name), *share)?;
        }
        plan().invited(t, &Invited { user, owner, by_coach: plans_for.is_some(), made: expires - super::INVITE_LIFE })?;
        (user, None)
    };
    if invited.is_some() {
        crate::shared::notice::tell(t, user, "device_joined", device)?;
    }
    match way {
        Way::Passkey(passkey) => save(t, user, device, passkey, back.as_deref(), None)?,
        Way::Key(hash) => back::keep(t, user, hash, back.as_deref(), None)?,
        Way::Mail { .. } | Way::Google(_) if invited.is_some() => {
            return Err(Fail::invalid("With this link, take a passkey or a spare key"));
        }
        Way::Mail { app, address, hash } => mail::first(t, app, user, address, *hash)?,
        Way::Google(sub) => {
            let fresh =
                t.execute("INSERT INTO googles (sub, user, since) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING", params![sub, user, at])?;
            if fresh == 0 {
                return Err(Fail::conflict("Another account here uses this Google account"));
            }
        }
    }
    auth::end_replaced(t, here)?;
    let token = auth::new_session(t, user, device, Some(at), back.as_deref())?;
    match way {
        Way::Passkey(_) => {}
        Way::Key(_) => {
            ways::came_by(t, &token, "spare")?;
        }
        Way::Mail { hash, .. } => ways::came_by(t, &token, if hash.is_some() { "password" } else { "mail" })?,
        Way::Google(_) => ways::came_by(t, &token, "google")?,
    }
    Ok((me::about(t, user, &token)?, token))
}
/// The answer after signing in. Without a token somebody only confirmed that it is still them.
pub fn entered(app: &App, me: Value, token: Option<&str>, in_answer: bool) -> Result<Response, Fail> {
    match token {
        Some(token) => session(app, me, token, in_answer),
        None => Ok(Json(json!({ "me": me })).into_response()),
    }
}
/// Hands the new sign-in over: in a cookie for the web, in the answer for the phone app.
pub fn session(app: &App, me: Value, token: &str, in_answer: bool) -> Result<Response, Fail> {
    if in_answer {
        return Ok(Json(json!({ "me": me, "token": token })).into_response());
    }
    Ok(([(header::SET_COOKIE, auth::cookie(app, Some(token))?)], Json(json!({ "me": me }))).into_response())
}
pub fn device_name(name: &str) -> Result<String, Fail> {
    text::line("The device name", name, 60)
}

#[derive(Deserialize)]
pub struct JoinStart {
    invite: String,
    name: String,
}
pub async fn join_start(State(app): S, visitor: Visitor, Body(b): Body<JoinStart>) -> Result<Json<Value>, Fail> {
    visitor.door(&app, Kind::Join, 20)?;
    let code = b.invite.clone();
    let (invited, known) = app
        .db
        .run(move |t| {
            let Opens::Back { user } = find_invite(t, &code)? else { return Ok((None, vec![])) };
            let name: String = t.query_row("SELECT name FROM users WHERE id = ?1", [&user], |r| r.get(0))?;
            let known = known(t, &user)?;
            Ok((Some((user, name)), known))
        })
        .await
        .inspect_err(wrong_invite(&app))?;
    let (user, name) = match invited {
        Some((id, name)) => (Uuid::parse_str(&id).map_err(Fail::server)?, name),
        None => (Uuid::new_v4(), text::line("The name", &b.name, 40)?),
    };
    let (challenge, state) = app.webauthn.start_passkey_registration(user, &name, &name, Some(known)).map_err(Fail::server)?;
    let flow = secret::token("")?;
    let answer = json!({ "flow": flow, "options": options(&challenge)? });
    app.account.joins.put(flow, Joining { code: b.invite, user, name, state })?;
    Ok(Json(answer))
}

#[derive(Deserialize)]
pub struct Finish<C> {
    flow: String,
    credential: C,
    device: String,
    #[serde(default)]
    token: bool,
}
pub async fn join_finish(
    State(app): S,
    visitor: Visitor,
    headers: HeaderMap,
    Body(b): Body<Finish<RegisterPublicKeyCredential>>,
) -> Result<Response, Fail> {
    visitor.door(&app, Kind::Join, 20)?;
    let j = app.account.joins.take(&b.flow).ok_or_else(|| Fail::forbidden("This took too long, start again"))?;
    let device = device_name(&b.device)?;
    let passkey =
        app.webauthn.finish_passkey_registration(&b.credential, &j.state).map_err(|_| Fail::forbidden("The passkey was not accepted"))?;
    let here = auth::person(&app, &headers, &visitor).await?;
    let (me, token) = app
        .db
        .run(move |t| {
            let user = j.user.to_string();
            enter(t, &j.code, Some(&user), &user, &j.name, &device, &Way::Passkey(&passkey), here.as_ref())
        })
        .await
        .inspect_err(wrong_invite(&app))?;
    session(&app, me, &token, b.token)
}

/// What a code is for and who made it, before it is used.
#[derive(Deserialize)]
pub struct Look {
    code: String,
}
pub async fn look(State(app): S, visitor: Visitor, Body(b): Body<Look>) -> Result<Json<Value>, Fail> {
    visitor.door(&app, Kind::Join, 20)?;
    app.db.run(move |t| {
        let (starts, owner, mut about) = t.query_row("SELECT i.kind, i.history, i.weight, i.expires, u.name, coalesce(i.starts, 0), i.n IS NOT NULL, i.owner FROM invites i LEFT JOIN users u ON u.id = i.maker WHERE i.hash = ?1 AND i.expires > ?2 AND i.stopped = 0", params![secret::hash(&b.code), now()],
            |r| Ok((r.get::<_, i64>(5)?, r.get::<_, bool>(7)?, json!({ "kind": r.get::<_, String>(0)?, "history": r.get::<_, bool>(1)?, "weight": r.get::<_, bool>(2)?, "expires": r.get::<_, i64>(3)?, "from": r.get::<_, Option<String>>(4)?, "joins": r.get::<_, bool>(6)? })))).optional()?
            .ok_or_else(|| Fail::forbidden("This invite was used already or has expired"))?;
        if starts > now() {
            return Err(Fail::not_yet(starts));
        }
        let kind = about.get("kind").and_then(Value::as_str).unwrap_or_default();
        if kind != "recover" {
            let made = about.get("expires").and_then(Value::as_i64).unwrap_or_default() - super::INVITE_LIFE;
            let more = plan().about_invite(t, &Invited { user: "", owner, by_coach: kind == "coach", made })?;
            add(&mut about, more);
        }
        Ok(about)
    }).await.inspect_err(wrong_invite(&app)).map(Json)
}

pub async fn signin_start(State(app): S, visitor: Visitor) -> Result<Json<Value>, Fail> {
    visitor.door(&app, Kind::Signin, 30)?;
    let (challenge, state) = app.webauthn.start_discoverable_authentication().map_err(Fail::server)?;
    let flow = secret::token("")?;
    app.account.signins.put(flow.clone(), state)?;
    Ok(Json(json!({ "flow": flow, "options": challenge.public_key })))
}
/// Also used to confirm: when the same person is already signed in here, their sign-in is refreshed instead of adding another.
pub async fn signin_finish(
    State(app): S,
    visitor: Visitor,
    headers: HeaderMap,
    Body(b): Body<Finish<PublicKeyCredential>>,
) -> Result<Response, Fail> {
    visitor.door(&app, Kind::Signin, 30)?;
    let refused = || {
        app.refused.wrong(Kind::Signin);
        Fail::forbidden("The passkey was not accepted")
    };
    let state = app.account.signins.take(&b.flow).ok_or_else(|| Fail::forbidden("This took too long, start again"))?;
    let device = device_name(&b.device)?;
    let here = auth::person(&app, &headers, &visitor).await?;
    let (told, credential) = app.webauthn.identify_discoverable_authentication(&b.credential).map_err(|_| refused())?;
    let id = URL_SAFE_NO_PAD.encode(credential);
    let find = id.clone();
    let (user, data): (String, String) = app
        .db
        .run(move |t| {
            Ok(t.query_row("SELECT user, data FROM passkeys WHERE id = ?1", [find], |r| Ok((r.get(0)?, r.get(1)?))).optional()?)
        })
        .await?
        .ok_or_else(refused)?;
    if told.to_string() != user {
        return Err(refused());
    }
    let mut passkey: Passkey = serde_json::from_str(&data)?;
    // This also refuses a counter that did not go up, the sign of a copied passkey
    let result =
        app.webauthn.finish_discoverable_authentication_v2(&b.credential, state, DiscoverableKey::from(&passkey)).map_err(|_| refused())?;
    if !result.user_verified() {
        return Err(refused());
    }
    passkey.update_credential(&result);
    let (me, token) = app
        .db
        .run(move |t| {
            let at = now();
            // The passkey may have been removed a moment ago
            if t.execute(
                "UPDATE passkeys SET data = ?1, used = ?2 WHERE id = ?3 AND user = ?4",
                params![serde_json::to_string(&passkey)?, at, id, user],
            )? == 0
            {
                return Err(Fail::forbidden("The passkey was not accepted"));
            }
            let (back, proof): (Option<String>, _) = t.query_row(
                "SELECT r.id, p.proof, p.created FROM passkeys p LEFT JOIN returns r ON r.id = p.back AND r.state = 'new' AND r.until > ?2 WHERE p.id = ?1",
                params![id, at],
                |r| Ok((r.get(0)?, ways::worth("passkey", r.get::<_, Option<String>>(1)?.as_deref(), r.get(2)?))),
            )?;
            if let Some(here) = here.as_ref().filter(|p| p.id == user) {
                ways::confirm(t, here, proof, back.as_deref(), at)?;
                return Ok((me::about_session(t, &user, &here.session)?, None));
            }
            let token = auth::new_session(t, &user, &device, Some(at), back.as_deref())?;
            ways::came_by(t, &token, proof)?;
            auth::end_replaced(t, here.as_ref())?;
            crate::shared::notice::tell(t, &user, "device_joined", &device)?;
            Ok((me::about(t, &user, &token)?, Some(token)))
        })
        .await?;
    entered(&app, me, token.as_deref(), b.token)
}

pub async fn add_start(State(app): S, EvenPaused(p): EvenPaused) -> Result<Json<Value>, Fail> {
    p.proved()?;
    let user = p.id.clone();
    let known = app.db.run(move |t| known(t, &user)).await?;
    if known.len() >= MOST {
        return Err(Fail::invalid(TOO_MANY));
    }
    let (challenge, state) = app
        .webauthn
        .start_passkey_registration(Uuid::parse_str(&p.id).map_err(Fail::server)?, &p.name, &p.name, Some(known))
        .map_err(Fail::server)?;
    let flow = secret::token("")?;
    let answer = json!({ "flow": flow, "options": options(&challenge)? });
    app.account.adds.put(flow, Adding { user: p.id, session: p.session, state })?;
    Ok(Json(answer))
}
#[derive(Deserialize)]
pub struct AddFinish {
    flow: String,
    credential: RegisterPublicKeyCredential,
    name: String,
}
pub async fn add_finish(State(app): S, EvenPaused(p): EvenPaused, Body(b): Body<AddFinish>) -> Result<Json<Value>, Fail> {
    p.proved()?;
    let a = app
        .account
        .adds
        .take(&b.flow)
        .filter(|a| a.user == p.id && a.session == p.session)
        .ok_or_else(|| Fail::forbidden("This took too long, start again"))?;
    let name = text::line("The name", &b.name, 60)?;
    let passkey =
        app.webauthn.finish_passkey_registration(&b.credential, &a.state).map_err(|_| Fail::forbidden("The passkey was not accepted"))?;
    let all = app.clone();
    app.db
        .run(move |t| {
            // Both can have changed since this began
            if !auth::alive(t, &p.id, &p.session)? {
                return Err(Fail::signed_out());
            }
            if known(t, &p.id)?.len() >= MOST {
                return Err(Fail::invalid(TOO_MANY));
            }
            save(t, &p.id, &name, &passkey, p.back(), ways::made_with(t, &p)?)?;
            all.post.warn(t, &p.id, &Warning::WayAdded("another passkey"))?;
            me::about_session(t, &p.id, &p.session)
        })
        .await
        .map(Json)
}
pub async fn remove(State(app): S, EvenPaused(p): EvenPaused, At(id): At<String>) -> Result<Response, Fail> {
    p.proved()?;
    let all = app.clone();
    app.db
        .run(move |t| {
            let mine = "SELECT EXISTS (SELECT 1 FROM passkeys WHERE id = ?1 AND back = ?2)";
            if let Some(back) = p.back()
                && !t.query_row(mine, [&id, back], |r| r.get(0))?
            {
                p.settled()?;
            }
            let waits = ways::may_remove(t, &p, Gone::Passkey(&id))?;
            if !t.query_row("SELECT EXISTS (SELECT 1 FROM passkeys WHERE id = ?1 AND user = ?2)", [&id, &p.id], |r| r.get(0))? {
                return Err(Fail::not_found());
            }
            if waits {
                return later::put(t, &all, &p, Step::Passkey(&id));
            }
            if t.execute("DELETE FROM passkeys WHERE id = ?1 AND user = ?2", params![id, p.id])? == 0 {
                return Err(Fail::not_found());
            }
            all.post.warn(t, &p.id, &Warning::WayRemoved("one of its passkeys"))
        })
        .await?;
    Ok(done())
}
