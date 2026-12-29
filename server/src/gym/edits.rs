//! Changing a shared gym. Adding something counts at once. What would take something away, or make it another gym, waits for a
//! second person or for 30 days in which nobody says otherwise. Until then it is a doubt that everybody sees.
//! Every way in follows these rules, also undo: otherwise undo would be the way around them.
use super::{Field, Gym, S, coarse, find, same, save};
use crate::{
    At, Body,
    exercise::catalog::Catalog,
    shared::{
        auth::Person,
        fail::{Answer, Fail},
        secret, text,
        time::{DAY, now},
    },
};
use axum::{Json, extract::State};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeSet;

/// Kept of one person in one gym.
const MOST_EDITS: i64 = 1000;
/// So many changes of one person in one gym count on their word alone within 24 hours.
const ALONE: i64 = 5;
/// What nobody spoke against passes after this time.
const QUIET: i64 = 30 * DAY;
/// Who added a gym sets it up freely for so long, while nobody else has changed it.
const SETTING_UP: i64 = 7 * DAY;
/// Younger accounts are no second person on a public server, and never count for shutting somebody out.
const KNOWN: i64 = 7 * DAY;
/// Claims of one person that may wait in one gym.
const MOST_WAITING: i64 = 100;
/// The same for "this is somebody's home", in all gyms together: it hides a gym from strangers at once.
const MOST_HOMES: i64 = 3;
/// Three people undid everything by the same person within this time: that person is shut out for as long.
const SHUT: i64 = 90 * DAY;

/// `from` is what the person saw. If something else is there by now, the edit is refused.
#[derive(Deserialize)]
pub struct Edit {
    id: String,
    field: Field,
    #[serde(default)]
    key: Option<String>,
    from: Value,
    to: Value,
}
impl Edit {
    /// A phone may know its pin more exactly than we keep it. That is no other place.
    fn coarse(mut self) -> Self {
        if self.field == Field::At {
            for v in [&mut self.from, &mut self.to] {
                if let Ok(at) = serde_json::from_value::<[f64; 2]>(v.clone()) {
                    *v = json!(coarse(at));
                }
            }
        }
        self
    }
}
enum Outcome {
    Done,
    Waits,
    /// Something else is there by now
    Conflict(Value),
}
#[derive(Clone, Copy, PartialEq)]
enum How {
    Usual,
    /// One's own fresh word taken back
    Own,
    /// Part of undoing everything by somebody: what waits then never passes by time
    Slow,
}

/// What the rules have to know about the person who changes this gym.
struct Who<'a> {
    id: &'a str,
    /// Nobody could be a second person, or the person is still setting up their own gym
    free: bool,
    /// Counts as a second person
    known: bool,
    /// How many changes still count alone today
    left: i64,
    /// Added this gym or owns the server: may say at once that it is somebody's home
    hides: bool,
    /// Came back without the passkey and is new until then
    new: Option<i64>,
}
fn who<'a>(t: &Transaction, hosted: bool, p: &'a Person, gym: &str) -> Result<Who<'a>, Fail> {
    let user = p.id.as_str();
    let at = now();
    let first: Option<(Option<String>, i64)> = t
        .query_row(
            "SELECT user, at FROM gym_edits WHERE n = (SELECT min(n) FROM gym_edits WHERE gym = ?1) AND field = 'removed' AND was = 'true'",
            [gym],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let added = first.filter(|(u, _)| u.as_deref() == Some(user)).map(|(_, at)| at);
    let yes = |sql: &str, p: &[&dyn rusqlite::ToSql]| t.query_row(sql, p, |r| r.get::<_, bool>(0));
    let hides = added.is_some() || p.owner_only().is_ok();
    if !hides && yes("SELECT EXISTS (SELECT 1 FROM gym_undone WHERE gym = ?1 AND against = ?2 AND shut > ?3)", &[&gym, &user, &at])? {
        return Err(Fail::forbidden("Several people undid your changes here. You can change this gym again later"));
    }
    let alone = !yes("SELECT EXISTS (SELECT 1 FROM users WHERE id <> ?1)", &[&user])?;
    let setting_up = added.is_some_and(|a| a > at - SETTING_UP)
        && !yes("SELECT EXISTS (SELECT 1 FROM gym_edits WHERE gym = ?1 AND user IS NOT ?2 AND state = 'done')", &[&gym, &user])?;
    let known = !hosted || yes("SELECT created <= ?2 FROM users WHERE id = ?1", &[&user, &(at - KNOWN)])?;
    let used: i64 = t.query_row(
        "SELECT count(*) FROM gym_edits WHERE gym = ?1 AND user = ?2 AND at > ?3 AND how IN ('alone', 'agreed')",
        params![gym, user, at - DAY],
        |r| r.get(0),
    )?;
    Ok(Who { id: user, free: alone || setting_up, known, left: ALONE - used, hides, new: p.new_until() })
}

/// Who added a gym. Nobody: the account is gone, or it was there before anybody.
pub fn adder(t: &Transaction, gym: &str) -> Result<Option<String>, Fail> {
    let first = "SELECT user FROM gym_edits WHERE n = (SELECT min(n) FROM gym_edits WHERE gym = ?1) AND field = 'removed' AND was = 'true'";
    Ok(t.query_row(first, [gym], |r| r.get(0)).optional()?.flatten())
}
/// A new gym: its list of edits begins with who added it, and undo takes it away again.
pub fn added(t: &Transaction, user: &str, gym: &str) -> Result<(), Fail> {
    let e = Edit { id: secret::id()?, field: Field::Removed, key: None, from: json!(true), to: json!(false) };
    log(t, user, gym, &e, None, (&json!(true), &json!(false)), ("done", "free"))
}
fn log(
    t: &Transaction,
    user: &str,
    gym: &str,
    e: &Edit,
    key: Option<&str>,
    (was, to): (&Value, &Value),
    (state, how): (&str, &str),
) -> Result<(), Fail> {
    t.execute(
        "INSERT INTO gym_edits (id, gym, user, at, field, key, was, now, state, how) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![e.id, gym, user, now(), name(e.field)?, key, was.to_string(), to.to_string(), state, how],
    )?;
    Ok(())
}
fn name(field: Field) -> Result<String, Fail> {
    serde_json::to_value(field)?.as_str().map(str::to_owned).ok_or_else(|| Fail::server("a field without a name"))
}

struct Waiting {
    n: i64,
    user: Option<String>,
    to: Value,
}
fn waiting(t: &Transaction, gym: &str, field: Field, key: Option<&str>) -> Result<Vec<Waiting>, Fail> {
    let rows: Vec<(i64, Option<String>, String)> = t
        .prepare("SELECT n, user, now FROM gym_edits WHERE state = 'waits' AND gym = ?1 AND field = ?2 AND key IS ?3 ORDER BY n")?
        .query_map(params![gym, name(field)?, key], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<Result<_, _>>()?;
    rows.into_iter().map(|(n, user, to)| Ok(Waiting { n, user, to: serde_json::from_str(&to)? })).collect()
}
/// The value is `there` now: who said so was right, and everything else about it no longer waits.
fn settle(t: &Transaction, all: &[Waiting], there: &Value) -> Result<(), Fail> {
    for w in all {
        let sql = if same(&w.to, there) {
            "UPDATE gym_edits SET state = 'done', how = 'agreed' WHERE n = ?1"
        } else {
            "UPDATE gym_edits SET state = 'dropped' WHERE n = ?1"
        };
        t.execute(sql, [w.n])?;
    }
    Ok(())
}
/// Two entries of one gym: exactly one step from the one to the other, never a circle or a chain.
fn may_be_same(t: &Transaction, gym: &Gym, to: &Value) -> Result<(), Fail> {
    let Some(other) = to.as_str() else { return Ok(()) };
    // What points here is not open, so it cannot be the other one
    if other != gym.id && find(t, other)?.is_some_and(|(o, _)| o.open()) {
        Ok(())
    } else {
        Err(Fail::invalid("This cannot be the same gym"))
    }
}
/// What else changes when something about `gym` is done.
fn after_done(t: &Transaction, gym: &Gym, field: Field) -> Result<(), Fail> {
    match field {
        Field::Same => follow(t, gym),
        Field::Home if gym.home => forget_where(t, &gym.id),
        // The pin went with the address. What somebody said about it would still tell where it was
        Field::Address if gym.address.is_none() => {
            t.execute("UPDATE gym_edits SET state = 'dropped' WHERE gym = ?1 AND field = 'at' AND state = 'waits'", [&gym.id])?;
            Ok(())
        }
        _ => Ok(()),
    }
}
/// Where somebody lives must not stay readable in the list of edits. The rows stay without their values, because the first one
/// of a gym says who added it.
fn forget_where(t: &Transaction, gym: &str) -> Result<(), Fail> {
    t.execute(
        "UPDATE gym_edits SET was = 'null', now = 'null', undone = 1, state = CASE state WHEN 'waits' THEN 'dropped' ELSE state END
         WHERE gym = ?1 AND field IN ('place', 'address', 'at')",
        [gym],
    )?;
    Ok(())
}
fn may_claim_home(t: &Transaction, who: &Who) -> Result<(), Fail> {
    if !who.known {
        return Err(Fail::forbidden("Your account is too new for this. Write to the owner of the server"));
    }
    let many: i64 =
        t.query_row("SELECT count(*) FROM gym_edits WHERE state = 'waits' AND field = 'home' AND user = ?1", [who.id], |r| r.get(0))?;
    if many >= MOST_HOMES {
        return Err(Fail::invalid("Too many gyms wait because you said that they are a home. Write to the owner of the server"));
    }
    Ok(())
}
/// What the owner has to look at: gyms that somebody calls a home. The longest waiting first.
pub async fn homes(State(app): S, p: Person) -> Answer {
    p.owner_only()?;
    app.db
        .run(|t| {
            let rows: Vec<(String, i64)> = t
                .prepare("SELECT gym, min(at) FROM gym_edits WHERE state = 'waits' AND field = 'home' GROUP BY gym ORDER BY min(at)")?
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect::<Result<_, _>>()?;
            let mut list = vec![];
            for (id, since) in rows {
                if let Some((g, _)) = find(t, &id)?.filter(|(g, _)| !g.removed) {
                    list.push(json!({ "id": id, "name": g.name, "address": g.value(Field::Address, ""), "since": since }));
                }
            }
            Ok(json!({ "homes": list }))
        })
        .await
        .map(Json)
}
/// Gyms of which somebody says that they are a home. Until that is settled, strangers do not get them.
pub fn perhaps_homes(t: &Transaction) -> Result<BTreeSet<String>, Fail> {
    Ok(t.prepare("SELECT DISTINCT gym FROM gym_edits WHERE state = 'waits' AND field = 'home'")?
        .query_map([], |r| r.get(0))?
        .collect::<Result<_, _>>()?)
}
/// `gym` now goes on as another one. What pointed at it follows, so that it stays one step.
fn follow(t: &Transaction, gym: &Gym) -> Result<(), Fail> {
    let Some(other) = &gym.same else { return Ok(()) };
    let pointing: Vec<String> = t
        .prepare("SELECT id FROM gyms WHERE json_extract(body, '$.same') = ?1")?
        .query_map([&gym.id], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    for id in pointing {
        if let Some((mut g, _)) = find(t, &id)? {
            g.same = Some(other.clone());
            save(t, &g)?;
        }
    }
    Ok(())
}
/// Would somebody lose something, or find another gym than before?
fn takes_away(catalog: &Catalog, field: Field, key: &str, before: &Gym, after: &Gym) -> bool {
    match field {
        // A wrong number hides no exercise, and the next one repairs it
        Field::Bar | Field::Empty | Field::Ratio => false,
        Field::Part => catalog.has(key, &before.equipment()) && !catalog.has(key, &after.equipment()),
        Field::Name | Field::Removed | Field::Closed | Field::Same | Field::Home => true,
        Field::Place | Field::Address | Field::At => !before.value(field, "").is_null(),
    }
}

/// Does one edit, or writes down that it waits. `gym` changes only when it is done.
fn apply(t: &Transaction, catalog: &Catalog, who: &mut Who, gym: &mut Gym, e: &Edit, how: How) -> Result<Outcome, Fail> {
    text::id("The edit", &e.id)?;
    let keyed = matches!(e.field, Field::Part | Field::Bar | Field::Empty | Field::Ratio);
    let key = match (&e.key, keyed) {
        (Some(k), true) => k.as_str(),
        (None, true) => return Err(Fail::invalid("key is missing")),
        (_, false) => "",
    };
    let its = keyed.then_some(key);
    let known: Option<(String, Option<String>, String)> = t
        .query_row("SELECT gym, user, state FROM gym_edits WHERE id = ?1", [&e.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .optional()?;
    if let Some((g, u, state)) = known {
        return match () {
            () if g != gym.id || u.as_deref() != Some(who.id) => Err(Fail::invalid("This edit id is taken")),
            () if state == "waits" => Ok(Outcome::Waits),
            () => Ok(Outcome::Done),
        };
    }
    // It deletes an address for good, or brings one out. Nobody could take that back with "This wasn't me"
    if e.field == Field::Home && who.new.is_some() {
        return Err(Fail::new_sign_in(who.new));
    }
    if gym.home && (e.field.is_where() || (e.field == Field::Home && e.to == false)) {
        // Otherwise a stranger could put the address back a minute later
        if !who.hides {
            return Err(Fail::forbidden("This gym is at somebody's home. Only who added it can give it an address"));
        }
        if e.field.is_where() {
            return Err(Fail::invalid("This gym is at somebody's home. Say first that it is not"));
        }
    }
    if e.field == Field::Place && gym.address.is_some() {
        // An older app. It sees the address as one line, and cannot say which part of it changed
        let line = json!(gym.place_line());
        return Ok(if same(&line, &e.to) { Outcome::Done } else { Outcome::Conflict(line) });
    }
    let there = gym.value(e.field, key);
    let mut all = waiting(t, &gym.id, e.field, its)?;
    let mine = |w: &Waiting| w.user.as_deref() == Some(who.id);
    // A phone shows its person their own word. Going back from that is no word about what others said
    if !same(&there, &e.from)
        && let Some(own) = all.iter().find(|w| mine(w) && same(&w.to, &e.from)).map(|w| w.n)
    {
        if same(&e.from, &e.to) || (e.field == Field::Part && e.from == "gone" && e.to.is_null()) {
            return Ok(Outcome::Waits); // the same word once more. It keeps its place and its day
        }
        t.execute("UPDATE gym_edits SET state = 'dropped' WHERE n = ?1", [own])?;
        all.retain(|w| w.n != own);
        if same(&there, &e.to) {
            return Ok(Outcome::Done);
        }
    } else if same(&there, &e.to) {
        // "Still here": whoever says so speaks against every doubt about it
        settle(t, &all, &there)?;
        if e.field == Field::Part {
            t.execute("DELETE FROM gym_fresh WHERE gym = ?1 AND part = ?2 AND user IS NOT ?3", params![gym.id, key, who.id])?;
        }
        return Ok(Outcome::Done);
    } else if !same(&there, &e.from) {
        return Ok(Outcome::Conflict(there));
    }
    if e.field == Field::Same {
        may_be_same(t, gym, &e.to)?;
    }
    let free =
        who.free || how == How::Own || (e.field == Field::Home && who.hides) || matches!(e.field, Field::Bar | Field::Empty | Field::Ratio);
    // Older apps clear a part instead of saying "gone". For a second person both are the same word
    let gone = json!("gone");
    let to = if e.field == Field::Part && e.to.is_null() && !free { &gone } else { &e.to };
    let mut after = gym.clone();
    after.set(e.field, key, to)?;
    let to = after.value(e.field, key);
    if same(&there, &to) {
        return Ok(Outcome::Done);
    }
    let second = who.known && all.iter().any(|w| !mine(w) && same(&w.to, &to));
    if !free && !second {
        if all.iter().any(|w| mine(w) && same(&w.to, &to)) {
            return Ok(Outcome::Waits); // one person is one voice
        }
        let slow = how == How::Slow || who.left <= 0;
        if (who.left <= 0 && how == How::Usual) || takes_away(catalog, e.field, key, gym, &after) {
            for w in all.iter().filter(|w| mine(w)) {
                t.execute("UPDATE gym_edits SET state = 'dropped' WHERE n = ?1", [w.n])?;
            }
            let many: i64 = t.query_row(
                "SELECT count(*) FROM gym_edits WHERE state = 'waits' AND gym = ?1 AND user = ?2",
                params![gym.id, who.id],
                |r| r.get(0),
            )?;
            if many >= MOST_WAITING {
                return Err(Fail::invalid("Too many of your changes wait for a second person here"));
            }
            if e.field == Field::Home {
                may_claim_home(t, who)?;
            }
            log(t, who.id, &gym.id, e, its, (&there, &to), ("waits", if slow { "slow" } else { "alone" }))?;
            who.left -= i64::from(!slow);
            return Ok(Outcome::Waits);
        }
        who.left -= 1;
    }
    let said = match () {
        () if free => "free",
        () if second => "agreed",
        () => "alone",
    };
    *gym = after;
    after_done(t, gym, e.field)?;
    settle(t, &all, &to)?;
    log(t, who.id, &gym.id, e, its, (&there, &to), ("done", said))?;
    if e.field == Field::Part {
        t.execute("DELETE FROM gym_fresh WHERE gym = ?1 AND part = ?2", params![gym.id, key])?;
        if said == "alone" && to == "here" {
            t.execute("INSERT INTO gym_fresh VALUES (?1, ?2, ?3)", params![gym.id, key, who.id])?;
        }
    }
    Ok(Outcome::Done)
}

/// Once an hour: what waited long enough, and nobody said anything else about, is done.
/// Never that a gym is a home: it deletes the address for good, so one person and time are not enough.
pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    type Row = (i64, String, String, Option<String>, String, String);
    let due: Vec<Row> = t
        .prepare(
            "SELECT n, gym, field, key, was, now FROM gym_edits e WHERE state = 'waits' AND how = 'alone' AND field <> 'home' AND at <= ?1
             AND NOT EXISTS (SELECT 1 FROM gym_edits o WHERE o.state = 'waits' AND o.gym = e.gym AND o.field = e.field AND o.key IS e.key AND o.now <> e.now)
             ORDER BY n",
        )?
        .query_map([now() - QUIET], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))?
        .collect::<Result<_, _>>()?;
    for (n, id, field, key, was, to) in due {
        let Some((mut gym, _)) = find(t, &id)? else { continue };
        let (field, was, to): (Field, Value, Value) =
            (serde_json::from_value(json!(field))?, serde_json::from_str(&was)?, serde_json::from_str(&to)?);
        let of = key.as_deref().unwrap_or_default();
        let good = same(&gym.value(field, of), &was)
            && (field != Field::Same || may_be_same(t, &gym, &to).is_ok())
            && gym.set(field, of, &to).is_ok();
        if !good {
            t.execute("UPDATE gym_edits SET state = 'dropped' WHERE n = ?1", [n])?;
            continue;
        }
        t.execute("UPDATE gym_edits SET state = 'done' WHERE n = ?1", [n])?;
        settle(t, &waiting(t, &id, field, key.as_deref())?, &to)?;
        if field == Field::Part {
            t.execute("DELETE FROM gym_fresh WHERE gym = ?1 AND part = ?2", params![id, of])?;
        }
        after_done(t, &gym, field)?;
        save(t, &gym)?;
    }
    empty_shut(t)?;
    t.execute("DELETE FROM gym_undone WHERE at <= ?1 AND shut <= ?2", params![now() - SHUT, now()])?;
    Ok(())
}

/// The gym as this person gets it, with what waits. Who said it stands only in the list of edits.
pub fn shown(t: &Transaction, user: &str, gym: &Gym, rev: i64) -> Result<Value, Fail> {
    if gym.shut.is_some() {
        return Ok(gym.json(rev));
    }
    let rows: Vec<(String, Option<String>, String, i64, bool)> = t
        .prepare(
            "SELECT field, key, now, min(at), max(user IS ?2) FROM gym_edits WHERE state = 'waits' AND gym = ?1
             AND NOT EXISTS (SELECT 1 FROM gym_hidden h WHERE h.user = ?2 AND h.against = gym_edits.user)
             GROUP BY field, key, now ORDER BY min(n) LIMIT 500",
        )?
        .query_map([&gym.id, user], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?
        .collect::<Result<_, _>>()?;
    let doubts = rows
        .into_iter()
        .map(|(field, key, to, at, mine)| {
            let mut v =
                json!({ "field": field, "to": serde_json::from_str::<Value>(&to)?, "since": at - at.rem_euclid(DAY), "mine": mine });
            if let (Some(k), Some(o)) = (key, v.as_object_mut()) {
                o.insert("key".into(), json!(k));
            }
            Ok(v)
        })
        .collect::<Result<Vec<_>, Fail>>()?;
    let fresh: Vec<String> = t
        .prepare("SELECT part FROM gym_fresh WHERE gym = ?1 ORDER BY part")?
        .query_map([&gym.id], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    let mine = adder(t, &gym.id)?.as_deref() == Some(user);
    let hides = mine || t.query_row("SELECT EXISTS (SELECT 1 FROM users WHERE id = ?1 AND owner = 1)", [user], |r| r.get(0))?;
    let mut v = gym.json(rev);
    if let Some(o) = v.as_object_mut() {
        if mine {
            o.insert("mine".into(), json!(true));
        }
        if hides {
            o.insert("mayHide".into(), json!(true));
        }
        if !doubts.is_empty() {
            o.insert("doubts".into(), json!(doubts));
        }
        if !fresh.is_empty() {
            o.insert("fresh".into(), json!(fresh));
        }
    }
    Ok(v)
}
/// A person's own word about equipment counts for them at once, on their phone, and so also for their coach and AI.
pub fn as_they_see(t: &Transaction, user: &str, gyms: &mut [Gym]) -> Result<(), Fail> {
    let said: Vec<(String, String, String)> = t
        .prepare(
            "SELECT gym, key, now FROM gym_edits WHERE state = 'waits' AND user = ?1 AND field = 'part' AND key IS NOT NULL ORDER BY n",
        )?
        .query_map([user], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<Result<_, _>>()?;
    for (id, key, to) in said {
        if let Some(g) = gyms.iter_mut().find(|g| g.id == id) {
            g.set(Field::Part, &key, &serde_json::from_str(&to)?)?;
        }
    }
    Ok(())
}

/// A gym that people can change. For one that the owner took away apps go on as for one that never was, and keep syncing.
fn still_there(t: &Transaction, id: &str) -> Result<(Gym, i64), Fail> {
    find(t, id)?.filter(|(g, _)| g.shut.is_none()).ok_or_else(Fail::not_found)
}
#[derive(Deserialize)]
pub struct Edits {
    edits: Vec<Value>,
}
pub async fn edit(State(app): S, p: Person, At(id): At<String>, Body(b): Body<Edits>) -> Answer {
    if b.edits.len() > 500 {
        return Err(Fail::invalid("At most 500 edits at once"));
    }
    let state = app.clone();
    app.db
        .run(move |t| {
            let (mut gym, mut rev) = still_there(t, &id)?;
            let mut who = who(t, state.config.hosted, &p, &id)?;
            let mut results = vec![];
            for e in b.edits {
                let result = serde_json::from_value::<Edit>(e)
                    .map_err(|e| Fail::invalid(e.to_string()))
                    .and_then(|e| apply(t, &state.catalog, &mut who, &mut gym, &e.coarse(), How::Usual));
                results.push(match result {
                    Ok(Outcome::Done) => json!({ "ok": true }),
                    Ok(Outcome::Waits) => json!({ "ok": true, "state": "waits" }),
                    Ok(Outcome::Conflict(now)) => json!({ "ok": false, "code": "conflict", "now": now }),
                    Err(e) if matches!(e.code, "invalid" | "forbidden") => json!({ "ok": false, "code": e.code, "message": e.message }),
                    Err(e) => return Err(e),
                });
            }
            // Also when it only waits: every phone gets the doubt
            if results.iter().any(|r| r.get("ok") == Some(&json!(true))) {
                rev = save(t, &gym)?;
            }
            forget(t, &p.id, &id)?;
            Ok(json!({ "results": results, "gym": shown(t, &p.id, &gym, rev)? }))
        })
        .await
        .map(Json)
}
/// The list must not grow without end. Counted for each person, so nobody can push out what others did.
/// The first entry says who added the gym, and stays. So does what still waits, and what the owner was told about.
fn forget(t: &Transaction, user: &str, gym: &str) -> Result<(), Fail> {
    t.execute(
        "DELETE FROM gym_edits WHERE gym = ?1 AND user = ?2 AND state <> 'waits' AND n > (SELECT min(n) FROM gym_edits WHERE gym = ?1) AND id NOT IN (SELECT edit FROM gym_reports WHERE gym = ?1 AND edit IS NOT NULL AND done = 0) AND n <= (SELECT n FROM gym_edits WHERE gym = ?1 AND user = ?2 ORDER BY n DESC LIMIT 1 OFFSET ?3)",
        params![gym, user, MOST_EDITS],
    )?;
    Ok(())
}
pub async fn list(State(app): S, p: Person, At(id): At<String>) -> Answer {
    let named = !app.config.hosted;
    app.db.run(move |t| {
        if find(t, &id)?.ok_or_else(Fail::not_found)?.0.shut.is_some() {
            return Ok(json!({ "edits": [] }));
        }
        type Row = (String, String, Option<String>, String, String, bool, i64, Option<String>, String, bool);
        let rows: Vec<Row> = t.prepare("SELECT e.id, e.field, e.key, e.was, e.now, e.undone, e.at, u.name, e.state, e.user IS ?2 FROM gym_edits e LEFT JOIN users u ON u.id = e.user WHERE e.gym = ?1 AND NOT (e.was = 'null' AND e.now = 'null') AND NOT EXISTS (SELECT 1 FROM gym_hidden h WHERE h.user = ?2 AND h.against = e.user) AND e.n IN (SELECT n FROM (SELECT n, row_number() OVER (PARTITION BY user ORDER BY n DESC) AS k FROM gym_edits WHERE gym = ?1) WHERE k <= 100) ORDER BY e.n DESC LIMIT 200")?
            .query_map([&id, &p.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?, r.get(9)?)))?.collect::<Result<_, _>>()?;
        let list = rows.into_iter().map(|(id, field, key, was, now, undone, at, by, state, mine)| {
            let mut v = json!({ "id": id, "field": field, "key": key, "from": serde_json::from_str::<Value>(&was)?, "to": serde_json::from_str::<Value>(&now)?, "undone": undone, "at": at, "state": state, "mine": mine });
            if let Some(o) = v.as_object_mut().filter(|_| named) {
                o.insert("by".into(), json!(by.unwrap_or_default()));
            }
            Ok(v)
        }).collect::<Result<Vec<_>, Fail>>()?;
        Ok(json!({ "edits": list }))
    }).await.map(Json)
}

/// An edit as it was written down.
struct Row {
    id: String,
    user: Option<String>,
    at: i64,
    field: Field,
    key: Option<String>,
    was: Value,
    now: Value,
    undone: bool,
    state: String,
    how: String,
}
const ROW: &str = "SELECT id, user, at, field, key, was, now, undone, state, how FROM gym_edits WHERE gym = ?1";
const ROW_ANY: &str = "SELECT id, user, at, field, key, was, now, undone, state, how FROM gym_edits";
fn row(r: &rusqlite::Row) -> rusqlite::Result<Result<Row, Fail>> {
    let texts: (String, String, String) = (r.get(3)?, r.get(5)?, r.get(6)?);
    let rest = (r.get(0)?, r.get(1)?, r.get(2)?, r.get(4)?, r.get(7)?, r.get(8)?, r.get(9)?);
    Ok((|| {
        let (id, user, at, key, undone, state, how) = rest;
        let (field, was, now) = (serde_json::from_value(json!(texts.0))?, serde_json::from_str(&texts.1)?, serde_json::from_str(&texts.2)?);
        Ok(Row { id, user, at, field, key, was, now, undone, state, how })
    })())
}
impl Row {
    fn back(&self, id: String) -> Edit {
        Edit { id, field: self.field, key: self.key.clone(), from: self.now.clone(), to: self.was.clone() }
    }
    /// Only this person's word stands behind it, so that they can take it back.
    fn unconfirmed(&self, t: &Transaction, gym: &str) -> Result<bool, Fail> {
        if self.how != "alone" {
            return Ok(false);
        }
        if self.field != Field::Part || self.now != "here" {
            return Ok(self.at > now() - DAY);
        }
        Ok(t.query_row(
            "SELECT EXISTS (SELECT 1 FROM gym_fresh WHERE gym = ?1 AND part = ?2 AND user IS ?3)",
            params![gym, self.key, self.user],
            |r| r.get(0),
        )?)
    }
}

#[derive(Deserialize)]
pub struct Undo {
    id: String,
}
pub async fn undo(State(app): S, p: Person, At((id, edit)): At<(String, String)>, Body(b): Body<Undo>) -> Answer {
    let state = app.clone();
    app.db
        .run(move |t| {
            let (mut gym, rev) = still_there(t, &id)?;
            let mut who = who(t, state.config.hosted, &p, &id)?;
            let r = t.query_row(&format!("{ROW} AND id = ?2"), params![id, edit], row).optional()?.ok_or_else(Fail::not_found)??;
            if r.undone || r.state == "dropped" {
                return shown(t, &p.id, &gym, rev);
            }
            if r.state == "waits" {
                // Taken back, or somebody else says that it is not so
                t.execute("UPDATE gym_edits SET state = 'dropped' WHERE id = ?1", [&r.id])?;
                let rev = save(t, &gym)?;
                return shown(t, &p.id, &gym, rev);
            }
            // Otherwise it would count as that other edit sent twice, and do nothing
            if t.query_row("SELECT EXISTS (SELECT 1 FROM gym_edits WHERE id = ?1)", [&b.id], |r| r.get(0))? {
                return Err(Fail::invalid("This edit id is taken"));
            }
            let own = r.user.as_deref() == Some(&p.id) && r.unconfirmed(t, &id)?;
            match apply(t, &state.catalog, &mut who, &mut gym, &r.back(b.id), if own { How::Own } else { How::Usual })? {
                Outcome::Conflict(there) => return Err(Fail::conflict("It was changed again since").with(json!({ "now": there }))),
                Outcome::Done => {
                    t.execute("UPDATE gym_edits SET undone = 1 WHERE id = ?1", [&r.id])?;
                }
                Outcome::Waits => {}
            }
            let rev = save(t, &gym)?;
            forget(t, &p.id, &id)?;
            shown(t, &p.id, &gym, rev)
        })
        .await
        .map(Json)
}
#[derive(Deserialize)]
pub struct Whose {
    edit: String,
}
/// Everything by the person behind this edit. At once goes only what nobody else confirmed; the rest waits for a second person.
pub async fn undo_all(State(app): S, p: Person, At(id): At<String>, Body(b): Body<Whose>) -> Answer {
    let state = app.clone();
    app.db
        .run(move |t| {
            let (mut gym, _) = still_there(t, &id)?;
            let mut who = who(t, state.config.hosted, &p, &id)?;
            let whose: Option<String> = t
                .query_row("SELECT user FROM gym_edits WHERE gym = ?1 AND id = ?2", [&id, &b.edit], |r| r.get(0))
                .optional()?
                .ok_or_else(Fail::not_found)?;
            let whose = whose.ok_or_else(|| Fail::invalid("This person is no longer here"))?;
            if whose != p.id {
                against(t, &id, &whose, &p.id)?;
            }
            let rows: Vec<Row> = t
                .prepare(&format!(
                    "{ROW} AND user = ?2 AND undone = 0 AND state <> 'dropped' AND NOT (field = 'removed' AND was = 'true') ORDER BY n DESC"
                ))?
                .query_map([&id, &whose], row)?
                .collect::<Result<Result<Vec<_>, _>, _>>()??;
            for r in rows {
                if r.state == "waits" {
                    t.execute("UPDATE gym_edits SET state = 'dropped' WHERE id = ?1", [&r.id])?;
                    continue;
                }
                let how = if r.unconfirmed(t, &id)? { How::Own } else { How::Slow };
                match apply(t, &state.catalog, &mut who, &mut gym, &r.back(secret::id()?), how) {
                    Ok(Outcome::Done) => {
                        t.execute("UPDATE gym_edits SET undone = 1 WHERE id = ?1", [&r.id])?;
                    }
                    // Changed again since, or it waits, or it cannot go back: the others still can
                    Ok(_) => {}
                    Err(e) if matches!(e.code, "invalid" | "forbidden") => {}
                    Err(e) => return Err(e),
                }
            }
            let rev = save(t, &gym)?;
            forget(t, &p.id, &id)?;
            shown(t, &p.id, &gym, rev)
        })
        .await
        .map(Json)
}
/// Writes down who undid everything by whom, and shuts that one out when three known people did.
fn against(t: &Transaction, gym: &str, whose: &str, by: &str) -> Result<(), Fail> {
    let at = now();
    let mine: i64 =
        t.query_row("SELECT count(*) FROM gym_undone WHERE gym = ?1 AND by = ?2 AND at > ?3", params![gym, by, at - DAY], |r| r.get(0))?;
    if mine >= 3 {
        return Err(Fail::invalid("Three times a day is the most"));
    }
    t.execute("INSERT INTO gym_undone (gym, against, by, at) VALUES (?1, ?2, ?3, ?4)", params![gym, whose, by, at])?;
    let people: i64 = t.query_row(
        "SELECT count(DISTINCT x.by) FROM gym_undone x JOIN users u ON u.id = x.by WHERE x.gym = ?1 AND x.against = ?2 AND x.at > ?3 AND u.created <= ?4",
        params![gym, whose, at - SHUT, at - KNOWN],
        |r| r.get(0),
    )?;
    if people >= 3 {
        t.execute(
            "UPDATE gym_undone SET shut = ?1 WHERE gym = ?2 AND against = ?3 AND by = ?4 AND at = ?5",
            params![at + SHUT, gym, whose, by, at],
        )?;
    }
    Ok(())
}

/// One change for the owner, who was told about it. null: it is no longer in the list.
pub fn one(t: &Transaction, id: &str) -> Result<Value, Fail> {
    let found = t.query_row(&format!("{ROW_ANY} WHERE id = ?1"), [id], row).optional()?.transpose()?;
    Ok(found.map_or(Value::Null, |r| {
        json!({ "id": r.id, "field": r.field, "key": r.key, "from": r.was, "to": r.now, "at": r.at, "undone": r.undone || r.state == "dropped" })
    }))
}
/// The owner takes back what was reported, at once. Words also leave the list of edits, or everybody could go on reading them there.
pub fn undo_as_owner(t: &Transaction, catalog: &Catalog, owner: &str, id: &str, edit: &str) -> Result<(), Fail> {
    let (mut gym, _) = still_there(t, id)?;
    let r = t.query_row(&format!("{ROW} AND id = ?2"), params![id, edit], row).optional()?.ok_or_else(Fail::not_found)??;
    if r.field == Field::Removed && r.was == true {
        return shut(t, owner, id); // adding it was the change
    }
    let words = r.field == Field::Name || r.field.is_where();
    if r.state == "waits" {
        t.execute("UPDATE gym_edits SET state = 'dropped' WHERE id = ?1", [&r.id])?;
    } else if r.state == "done" && !r.undone {
        let mut who = Who { id: owner, free: true, known: true, left: ALONE, hides: true, new: None };
        // Somebody may have put something else there since. Then the words are gone from the gym, and only the list still has them
        if (!words || same(&gym.value(r.field, ""), &r.now))
            && let Outcome::Conflict(there) = apply(t, catalog, &mut who, &mut gym, &r.back(secret::id()?), How::Usual)?
        {
            return Err(Fail::conflict("It was changed again since").with(json!({ "now": there })));
        }
        t.execute("UPDATE gym_edits SET undone = 1 WHERE id = ?1", [&r.id])?;
    }
    if words {
        forget_words(t, &mut gym, &r)?;
    }
    save(t, &gym)?;
    Ok(())
}
fn forget_words(t: &Transaction, gym: &mut Gym, r: &Row) -> Result<(), Fail> {
    const BLANK: &str =
        "UPDATE gym_edits SET was = 'null', now = 'null', undone = 1, state = CASE state WHEN 'waits' THEN 'dropped' ELSE state END";
    if r.now.is_null() {
        return Ok(());
    }
    let bad = r.now.to_string();
    t.execute(&format!("{BLANK} WHERE gym = ?1 AND field = ?2 AND (was = ?3 OR now = ?3)"), params![gym.id, name(r.field)?, bad])?;
    if r.field != Field::Address {
        return Ok(());
    }
    // The pin and the line that the same person set after it would still say where it was
    let after = "gym = ?1 AND user IS ?2 AND at >= ?3";
    let there = gym.value(Field::At, "").to_string();
    let theirs = format!("SELECT EXISTS (SELECT 1 FROM gym_edits WHERE {after} AND field = 'at' AND state = 'done' AND now = ?4)");
    if r.state == "done" && t.query_row(&theirs, params![gym.id, r.user, r.at, there], |r| r.get(0))? {
        gym.set(Field::At, "", &Value::Null)?;
    }
    t.execute(&format!("{BLANK} WHERE {after} AND field IN ('at', 'place')"), params![gym.id, r.user, r.at])?;
    Ok(())
}
/// So long the owner can bring back what they took away. Then nothing of it is kept but its id, for phones that come late.
const RESTORABLE: i64 = 30 * DAY;
/// The owner takes a gym away for everybody, at once. Unlike one that people agreed to remove, nobody can read it or bring it back.
pub fn shut(t: &Transaction, owner: &str, id: &str) -> Result<(), Fail> {
    let (mut gym, _) = find(t, id)?.ok_or_else(Fail::not_found)?;
    if gym.shut.is_some() {
        return Ok(());
    }
    if !gym.removed {
        removed(t, owner, id, true)?;
    }
    t.execute("UPDATE gym_edits SET state = 'dropped' WHERE gym = ?1 AND state = 'waits'", [id])?;
    (gym.removed, gym.shut) = (true, Some(now()));
    save(t, &gym)?;
    Ok(())
}
pub fn open_again(t: &Transaction, owner: &str, id: &str) -> Result<(), Fail> {
    let (mut gym, _) = find(t, id)?.ok_or_else(Fail::not_found)?;
    if gym.shut.is_none() || gym.name.is_empty() {
        return Err(Fail::invalid("There is nothing to bring back"));
    }
    removed(t, owner, id, false)?;
    (gym.removed, gym.shut) = (false, None);
    save(t, &gym)?;
    Ok(())
}
fn removed(t: &Transaction, owner: &str, gym: &str, to: bool) -> Result<(), Fail> {
    let e = Edit { id: secret::id()?, field: Field::Removed, key: None, from: json!(!to), to: json!(to) };
    log(t, owner, gym, &e, None, (&e.from, &e.to), ("done", "free"))
}
fn empty_shut(t: &Transaction) -> Result<(), Fail> {
    let old: Vec<String> = t
        .prepare("SELECT id FROM gyms WHERE json_extract(body, '$.shut') <= ?1 AND json_extract(body, '$.name') <> ''")?
        .query_map([now() - RESTORABLE], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    for id in old {
        let Some((gym, _)) = find(t, &id)? else { continue };
        save(t, &gym.emptied())?;
        t.execute("DELETE FROM gym_fresh WHERE gym = ?1", [&id])?;
        // The first one says who added it, and holds no words
        t.execute("UPDATE gym_edits SET key = NULL, was = 'null', now = 'null' WHERE gym = ?1 AND field <> 'removed'", [&id])?;
    }
    Ok(())
}
