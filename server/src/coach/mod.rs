//! Coaches. A coach may write a person's templates, and read their workouts only while the history switch is on.
//! There is no request here that changes a workout, and none that removes a template.
use crate::{
    App, Asked, At, Body,
    account::{self, rules},
    done,
    exercise::{
        catalog::Catalog,
        own::Known,
        plan::{self, Held, Template, Workout},
    },
    gym,
    shared::{
        auth::Person,
        db,
        fail::{Answer, Fail},
        notice, secret,
        share::{Share, Switch},
        text,
        time::{HOUR, now},
    },
    sync::store::{self, Budget, Kind},
    training::{self, Order},
};
use axum::{
    Json, Router,
    extract::State,
    response::Response,
    routing::{delete, get, patch, post, put},
};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

type S = State<Arc<App>>;

pub fn routes() -> Router<Arc<App>> {
    Router::new()
        .route("/coach", get(list))
        .route("/coach/invites", post(invite))
        .route("/coach/accept", post(accept))
        .route("/coach/coaches/{id}", patch(switch).delete(revoke))
        .route("/coach/clients/{id}", delete(step_down))
        .route("/coach/clients/{id}/templates", get(templates))
        .route("/coach/clients/{id}/templates/{template}", put(save))
        .route("/coach/clients/{id}/workouts", get(workouts))
}

const MOST_TEMPLATES: usize = 200;

/// The access itself. Every request of a coach goes through here, so taking it back works at once.
struct Access {
    person: String,
    share: Share,
    hurts: Option<i64>,
}
fn access(t: &Transaction, coach: &Person, id: &str) -> Result<Access, Fail> {
    // Another person's training is not for somebody who has just come back without the passkey
    coach.settled()?;
    t.query_row("SELECT person, history, weight, hurts_since FROM coaches WHERE id = ?1 AND coach = ?2", params![id, coach.id], |r| {
        Ok(Access { person: r.get(0)?, share: Share { history: r.get(1)?, weight: r.get(2)? }, hurts: r.get(3)? })
    })
    .optional()?
    .ok_or_else(Fail::not_found)
}

#[derive(Deserialize)]
struct Invite {
    #[serde(flatten)]
    share: Share,
    /// Whoever opens the link may also make an account with it, and is the coach at once. Only for people who may invite.
    #[serde(default)]
    newcomer: bool,
}
async fn invite(State(app): S, p: Person, Body(b): Body<Invite>) -> Answer {
    // Opens something for good, a borrowed unlocked phone must not be enough
    p.confirmed()?;
    let share = b.share.checked()?;
    app.limits.count(format!("coach invite {}", p.id), 10)?;
    app.db
        .run(move |t| {
            if b.newcomer {
                rules::may_invite(t, &p)?;
            }
            let n = b.newcomer.then(|| account::number(t)).transpose()?;
            let (code, expires) = (secret::token("")?, now() + account::INVITE_LIFE);
            t.execute(
                "INSERT INTO invites (hash, kind, user, maker, history, weight, expires, n) VALUES (?1, 'coach', ?2, ?2, ?3, ?4, ?5, ?6)",
                params![secret::hash(&code), p.id, share.history, share.weight, expires, n],
            )?;
            Ok(json!({ "code": code, "expires": expires, "newcomer": b.newcomer }))
        })
        .await
        .map(Json)
}
#[derive(Deserialize)]
struct Accept {
    code: String,
}
async fn accept(State(app): S, p: Person, Body(b): Body<Accept>) -> Answer {
    p.settled()?;
    app.limits.count(format!("coach accept {}", p.id), 10)?;
    app.db
        .run(move |t| {
            let (person, share): (String, Share) = t
                .query_row(
                    "DELETE FROM invites WHERE hash = ?1 AND kind = 'coach' AND expires > ?2 RETURNING user, history, weight",
                    params![secret::hash(&b.code), now()],
                    |r| Ok((r.get(0)?, Share { history: r.get(1)?, weight: r.get(2)? })),
                )
                .optional()?
                .ok_or_else(|| Fail::forbidden("This code was used already or has expired"))?;
            if person == p.id {
                return Err(Fail::invalid("You cannot be your own coach"));
            }
            crate::plan::still_here(t, &person)?;
            begin(t, &person, (&p.id, &p.name), share)?;
            clients(t, &p.id, Some(&person))?.pop().ok_or_else(Fail::not_found)
        })
        .await
        .map(Json)
}
/// From now on this coach plans for this person.
pub fn begin(t: &Transaction, person: &str, (coach, name): (&str, &str), share: Share) -> Result<(), Fail> {
    t.execute(
        "INSERT INTO coaches (id, person, coach, history, weight, since) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT (person, coach) DO UPDATE SET history = ?4, weight = ?5, hurts_since = CASE WHEN ?4 THEN hurts_since END",
        params![secret::id()?, person, coach, share.history, share.weight, now()],
    )?;
    notice::tell(t, person, "coach_joined", name)
}
fn clients(t: &Transaction, coach: &str, only: Option<&str>) -> Result<Vec<Value>, Fail> {
    Ok(t.prepare("SELECT c.id, u.name, c.history, c.weight, c.since, c.hurts_since IS NOT NULL FROM coaches c JOIN users u ON u.id = c.person WHERE c.coach = ?1 AND (?2 IS NULL OR c.person = ?2) ORDER BY u.name")?.query_map(params![coach, only], one)?.collect::<Result<_, _>>()?)
}
fn one(r: &rusqlite::Row) -> rusqlite::Result<Value> {
    Ok(
        json!({ "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "history": r.get::<_, bool>(2)?, "weight": r.get::<_, bool>(3)?, "since": r.get::<_, i64>(4)?, "hurts": r.get::<_, bool>(5)? }),
    )
}
async fn list(State(app): S, p: Person) -> Answer {
    app.db.run(move |t| {
        let coaches: Vec<Value> = t.prepare("SELECT c.id, u.name, c.history, c.weight, c.since, c.hurts_since IS NOT NULL FROM coaches c JOIN users u ON u.id = c.coach WHERE c.person = ?1 ORDER BY u.name")?.query_map([&p.id], one)?.collect::<Result<_, _>>()?;
        Ok(json!({ "coaches": coaches, "clients": if p.settled().is_ok() { clients(t, &p.id, None)? } else { vec![] }, "newcomers": true }))
    }).await.map(Json)
}
#[derive(Deserialize)]
struct Switches {
    #[serde(flatten)]
    share: Switch,
    /// What hurt that day. Asked for apart, when something hurts for the first time.
    hurts: Option<bool>,
}
async fn switch(State(app): S, p: Person, At(id): At<String>, Body(b): Body<Switches>) -> Result<Response, Fail> {
    b.share.may(&p, b.hurts)?;
    app.db
        .run(move |t| {
            let (had, since): (Share, Option<i64>) = t
                .query_row("SELECT history, weight, hurts_since FROM coaches WHERE id = ?1 AND person = ?2", params![id, p.id], |r| {
                    Ok((Share { history: r.get(0)?, weight: r.get(1)? }, r.get(2)?))
                })
                .optional()?
                .ok_or_else(Fail::not_found)?;
            let s = b.share.after(had)?;
            if b.hurts == Some(true) && !s.history {
                return Err(Fail::invalid("What hurt stands with the workouts. Share those first"));
            }
            // The day of the yes is kept, because it holds only from then on. Off and on again starts anew
            let hurts = if s.history && b.hurts.unwrap_or(since.is_some()) { since.or_else(|| Some(now())) } else { None };
            t.execute(
                "UPDATE coaches SET history = ?1, weight = ?2, hurts_since = ?3 WHERE id = ?4",
                params![s.history, s.weight, hurts, id],
            )?;
            if b.share.closes() { cancel_codes(t, &p.id) } else { Ok(()) }
        })
        .await?;
    Ok(done())
}
/// An unused code could still be with the same coach, and would open again what was just closed.
fn cancel_codes(t: &Transaction, person: &str) -> Result<(), Fail> {
    t.execute("DELETE FROM invites WHERE kind = 'coach' AND user = ?1", [person])?;
    Ok(())
}
async fn revoke(State(app): S, p: Person, At(id): At<String>) -> Result<Response, Fail> {
    let hit = app
        .db
        .run(move |t| {
            let hit = t.execute("DELETE FROM coaches WHERE id = ?1 AND person = ?2", params![id, p.id])?;
            if hit > 0 {
                cancel_codes(t, &p.id)?;
            }
            Ok(hit)
        })
        .await?;
    if hit == 0 { Err(Fail::not_found()) } else { Ok(done()) }
}
async fn step_down(State(app): S, p: Person, At(id): At<String>) -> Result<Response, Fail> {
    app.db
        .run(move |t| {
            let a = access(t, &p, &id)?;
            t.execute("DELETE FROM coaches WHERE id = ?1", [&id])?;
            notice::tell(t, &a.person, "coach_left", &p.name)
        })
        .await?;
    Ok(done())
}

/// The number of a version, as a coach sees it. The real one counts everything that the person saves, and so would tell how often
/// they log a workout. It is only ever compared.
fn number(t: &Transaction, person: &str, r: &store::Record) -> Result<i64, Fail> {
    let secret = db::secret_meta(t, "coach_numbers")?;
    let hash = secret::hash(&json!([secret, person, r.id, r.rev]).to_string());
    // As many bits as a number in JavaScript holds, and never 0, which means that there is none yet
    Ok(hash.iter().take(6).fold(1, |n, b| n << 8 | i64::from(*b)))
}
/// `undone`: the person took this coach's last change to the template back.
async fn templates(State(app): S, p: Person, At(id): At<String>) -> Answer {
    let state = app.clone();
    app.db.run(move |t| {
        let a = access(t, &p, &id)?;
        let mut list = vec![];
        for r in store::all(t, &a.person, Kind::Template)? {
            let Some(shown) = r.read_as::<Template>() else { continue };
            let undone: Option<bool> = t.query_row("SELECT undone FROM notices WHERE user = ?1 AND template = ?2 AND coach = ?3 ORDER BY id DESC LIMIT 1", params![a.person, r.id, p.id], |r| r.get(0)).optional()?;
            list.push(json!({ "kind": "template", "id": r.id, "rev": number(t, &a.person, &r)?, "body": shown, "by": r.by, "at": r.at, "undone": undone.unwrap_or(false) }));
        }
        let g = gym::pick(t, &state.catalog, &a.person, None)?;
        // What is there, so that the coach sees what cannot be done. Not the place: at home that is an address
        let (list, more) = store::cut(list);
        let own = Known::of(&state.catalog, t, &a.person)?.for_coach(&g);
        Ok(json!({ "templates": list, "more": more, "gym": g.without_place(), "own": own }))
    }).await.map(Json)
}
#[derive(Deserialize)]
struct Save {
    base: i64,
    body: Template,
}
async fn save(State(app): S, p: Person, At((id, template)): At<(String, String)>, Body(b): Body<Save>) -> Answer {
    text::id("The template", &template)?;
    let name = text::line("The name", &b.body.name, 80)?;
    let state = app.clone();
    app.db
        .run(move |t| {
            let a = access(t, &p, &id)?;
            account::moved::still_here(t, &a.person)?;
            crate::plan::still_here(t, &a.person)?;
            let now = store::get(t, &a.person, Kind::Template, &template)?;
            let items = plan::check(&Known::of(&state.catalog, t, &a.person)?, &Held::by(now.as_ref()), &b.body.items)?;
            let rev = now.as_ref().map_or(Ok(0), |r| number(t, &a.person, r))?;
            // Also when the person deleted it: a coach must not bring it back without them
            if now.as_ref().is_some_and(|r| r.body.is_none()) {
                return Err(Fail::conflict("The person deleted this template"));
            }
            let same = |r: &store::Record| -> Result<Value, Fail> {
                Ok(json!({ "kind": "template", "id": r.id, "rev": number(t, &a.person, r)?, "body": r.read_as::<Template>(), "by": r.by, "at": r.at }))
            };
            if let Some(now) = now.as_ref().filter(|_| rev != b.base) {
                return Err(Fail::conflict("The template was changed since").with(json!({ "current": same(now)? })));
            }
            if now.is_none() && b.base != 0 {
                return Err(Fail::not_found());
            }
            if now.is_none() && store::all(t, &a.person, Kind::Template)?.len() >= MOST_TEMPLATES {
                return Err(Fail::invalid("There are too many templates"));
            }
            let body = merged(now.as_ref(), &template, &name, &items)?;
            let after =
                store::write(t, &a.person, &mut Budget::coach(t, &a.person)?, Kind::Template, &template, Some(&body), "coach", None)?;
            notice::template_saved(
                t,
                &a.person,
                &p.name,
                &notice::Saved { coach: &p.id, template: &template, name: &name, before: now.as_ref().map(|r| r.rev), after },
            )?;
            let record = store::get(t, &a.person, Kind::Template, &template)?.ok_or_else(Fail::not_found)?;
            // The coach's app marks what the gym lacks by itself. The empty list belongs to the answer's shape
            Ok(json!({ "record": same(&record)?, "cannot": [] }))
        })
        .await
        .map(Json)
}
/// The new name and exercises in the person's template. Fields this server does not know stay as they were.
pub fn merged(now: Option<&store::Record>, id: &str, name: &str, items: &[plan::Planned]) -> Result<String, Fail> {
    let mut body = now.and_then(|r| r.read_as::<serde_json::Map<String, Value>>()).unwrap_or_default();
    body.insert("id".into(), json!(id));
    body.insert("name".into(), json!(name));
    body.insert("items".into(), json!(items));
    Ok(Value::Object(body).to_string())
}

#[derive(Deserialize)]
struct Before {
    before: Option<i64>,
}
async fn workouts(State(app): S, p: Person, At(id): At<String>, Asked(q): Asked<Before>) -> Answer {
    let state = app.clone();
    app.db
        .run(move |t| {
            let a = access(t, &p, &id)?;
            if !a.share.history {
                return Err(Fail::forbidden("This person has not shared their history"));
            }
            let mut page = store::Page::new(50);
            let sees = Sees { weight: a.share.weight, hurts: a.hurts.map(|since| (since, &state.catalog)) };
            history(t, &a.person, &sees, |w| if q.before.is_none_or(|b| w.start < b) { page.add(json!(w)) } else { true })?;
            let (list, more) = page.end();
            Ok(json!({ "workouts": list, "more": more }))
        })
        .await
        .map(Json)
}
/// What the reader may see beside the training. Whoever reads workouts has to say it.
pub struct Sees<'a> {
    pub weight: bool,
    /// What hurt, from this moment on. Never for an AI.
    pub hurts: Option<(i64, &'a Catalog)>,
}
/// The yes comes when the first such workout is finished, sometimes a little after its end, or after midnight.
const JUST_BEFORE: i64 = 12 * HOUR;
/// The joints a person can mark in the app. Beside them they can mark our muscles.
const JOINTS: [&str; 7] = ["shoulder", "elbow", "wrist", "lower_back", "hip", "knee", "ankle"];
impl Sees<'_> {
    fn hurt(&self, w: &Workout) -> Vec<String> {
        let Some((since, catalog)) = self.hurts else { return vec![] };
        if w.end.unwrap_or(w.start) < since - JUST_BEFORE {
            return vec![]; // perhaps written for another coach
        }
        let mut known: Vec<String> = vec![];
        for id in &w.hurt {
            if !known.contains(id) && (JOINTS.contains(&id.as_str()) || catalog.is_muscle(id)) {
                known.push(id.clone());
            }
        }
        known
    }
}
/// Finished workouts, newest first, with nothing in them but the training itself. Made-up ones never count, for a coach or an AI.
/// Body weight and what hurt are taken out here unless the person opened them, so that nobody who reads workouts can forget it.
/// One at a time, because all of them as objects take many times the memory. `f` says if it wants another one.
pub fn history(t: &Transaction, person: &str, sees: &Sees, mut f: impl FnMut(Workout) -> bool) -> Result<(), Fail> {
    let typed = if sees.weight { Typed::of(t, person)? } else { Typed::Never };
    training::finished(t, person, i64::MIN, Order::NewestFirst, |mut w| {
        w.body_kg = w.body_kg.filter(|kg| typed.counts(w.start, *kg));
        w.hurt = sees.hurt(&w);
        f(w)
    })
}
/// The app used to save this with every workout until the person typed their own.
const GUESS: f64 = 80.0;
/// Which body weights the person typed. The app's own guess must not look like a fact about them.
enum Typed {
    /// None may be shown
    Never,
    /// The guess was replaced at this moment. Exactly the guess, in a workout from before, was not typed
    Since(i64),
    /// Nobody can tell, so no exact guess counts
    Unknown,
}
impl Typed {
    fn of(t: &Transaction, person: &str) -> Result<Self, Fail> {
        let since = store::get(t, person, Kind::Settings, "me")?
            .and_then(|r| r.read_as::<Value>())
            .and_then(|s| s.get("guessedKg").and_then(Value::as_i64))
            .filter(|at| *at > 0);
        Ok(since.map_or(Typed::Unknown, Typed::Since))
    }
    fn counts(&self, start: i64, kg: f64) -> bool {
        match self {
            Typed::Never => false,
            Typed::Since(at) => kg != GUESS || start >= *at,
            Typed::Unknown => kg != GUESS,
        }
    }
}
