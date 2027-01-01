//! One person's records. Every change to them, by whoever, goes through `write`, which keeps the version before.
use super::run;
use crate::{
    exercise::own,
    shared::{
        fail::Fail,
        text,
        time::{DAY, now},
    },
};
use rusqlite::{OptionalExtension, Row, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashSet;

/// How long a replaced or deleted version can be brought back.
const KEEP: i64 = 30 * DAY;
const MOST_VERSIONS: i64 = 50;
const MOST_COACH_VERSIONS: i64 = 20;
const MOST_RECORDS: i64 = 20_000;
/// Records that new sign-ins may add to an account together. A deleted record keeps its row, so a stranger could otherwise use
/// up all of them, and the person could never log again.
const MOST_WHILE_NEW: i64 = 2_000;
/// Everything of one person together, old versions included. Years of training take a few MB.
const ROOM: i64 = 20 << 20;
/// What coaches wrote of it, old versions included.
const COACH_ROOM: i64 = 4 << 20;
/// What a row takes besides its text.
const ROW: i64 = 100;
/// Freed beyond what is needed, so that the next few thousand changes need not measure everything again.
const SPARE: i64 = 1 << 20;
pub const LARGEST: usize = 256 << 10;
/// One answer. Small, because a machine with little memory builds several at a time.
pub const ANSWER: usize = 1 << 20;

/// Stored by name. A name is never reused for something else (code rule G5).
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Workout,
    Template,
    Note,
    Favourite,
    Settings,
    Gym,
    /// An exercise the person added themselves.
    Own,
    /// A run beside the training, for the person alone.
    Run,
}
impl Kind {
    fn name(self) -> &'static str {
        match self {
            Kind::Workout => "workout",
            Kind::Template => "template",
            Kind::Note => "note",
            Kind::Favourite => "favourite",
            Kind::Settings => "settings",
            Kind::Gym => "gym",
            Kind::Own => "own",
            Kind::Run => "run",
        }
    }
}

#[derive(Deserialize)]
pub struct Change {
    kind: Kind,
    id: String,
    pub base: i64,
    pub body: Option<Value>,
}

pub struct Record {
    pub kind: String,
    pub id: String,
    pub rev: i64,
    pub body: Option<String>,
    pub by: String,
    pub at: i64,
    base: i64,
    session: Option<String>,
}
impl Record {
    fn read(r: &Row) -> rusqlite::Result<Self> {
        Ok(Record {
            kind: r.get(0)?,
            id: r.get(1)?,
            rev: r.get(2)?,
            body: r.get(3)?,
            by: r.get(4)?,
            at: r.get(5)?,
            base: r.get(6)?,
            session: r.get(7)?,
        })
    }
    pub fn json(&self) -> Result<Value, Fail> {
        Ok(
            json!({ "kind": self.kind, "id": self.id, "rev": self.rev, "body": self.body.as_deref().map(serde_json::from_str::<Value>).transpose()?, "by": self.by, "at": self.at }),
        )
    }
    /// The content as one of our types, or nothing when it is deleted or does not fit.
    pub fn read_as<T: serde::de::DeserializeOwned>(&self) -> Option<T> {
        serde_json::from_str(self.body.as_deref()?).ok()
    }
}
const COLUMNS: &str = "kind, id, rev, body, by, at, base, session";

pub fn get(t: &Transaction, user: &str, kind: Kind, id: &str) -> Result<Option<Record>, Fail> {
    Ok(t.prepare_cached(&format!("SELECT {COLUMNS} FROM records WHERE user = ?1 AND kind = ?2 AND id = ?3"))?
        .query_row(params![user, kind.name(), id], Record::read)
        .optional()?)
}
/// All that exist now, the latest change first.
pub fn all(t: &Transaction, user: &str, kind: Kind) -> Result<Vec<Record>, Fail> {
    Ok(t.prepare(&format!("SELECT {COLUMNS} FROM records WHERE user = ?1 AND kind = ?2 AND body IS NOT NULL ORDER BY rev DESC"))?
        .query_map(params![user, kind.name()], Record::read)?
        .collect::<Result<_, _>>()?)
}
/// The same one after the other, for when there can be many MB of them.
pub fn each(t: &Transaction, user: &str, kind: Kind, mut f: impl FnMut(Record)) -> Result<(), Fail> {
    let mut q =
        t.prepare(&format!("SELECT {COLUMNS} FROM records WHERE user = ?1 AND kind = ?2 AND body IS NOT NULL ORDER BY rev DESC"))?;
    let mut rows = q.query(params![user, kind.name()])?;
    while let Some(row) = rows.next()? {
        f(Record::read(row)?);
    }
    Ok(())
}
/// As many from the front as fit into one answer, at least one, and whether some are missing.
pub fn cut(list: impl IntoIterator<Item = Value>) -> (Vec<Value>, bool) {
    let mut page = Page::new(usize::MAX);
    for v in list {
        if !page.add(v) {
            break;
        }
    }
    page.end()
}
/// The same for a list that is only looked up until it is full.
pub struct Page {
    list: Vec<Value>,
    size: usize,
    most: usize,
    more: bool,
}
impl Page {
    pub fn new(most: usize) -> Self {
        Page { list: vec![], size: 0, most, more: false }
    }
    /// False when it did not fit any more.
    pub fn add(&mut self, v: Value) -> bool {
        self.size += v.to_string().len();
        self.more |= self.list.len() >= self.most || self.size > ANSWER && !self.list.is_empty();
        if !self.more {
            self.list.push(v);
        }
        !self.more
    }
    pub fn end(self) -> (Vec<Value>, bool) {
        (self.list, self.more)
    }
}
pub fn count(t: &Transaction, user: &str) -> Result<Value, Fail> {
    let found = t
        .prepare("SELECT kind, count(*) FROM records WHERE user = ?1 AND body IS NOT NULL GROUP BY kind")?
        .query_map([user], |r| Ok((r.get::<_, String>(0)?, json!(r.get::<_, i64>(1)?))))?
        .collect::<Result<serde_json::Map<_, _>, _>>()?;
    Ok(Value::Object(found))
}
pub fn seq(t: &Transaction, user: &str) -> Result<i64, Fail> {
    Ok(t.prepare_cached("SELECT seq FROM users WHERE id = ?1")?.query_row([user], |r| r.get(0))?)
}

/// Versions that an open notice offers to go back to. They stay until the person has decided or their time is over.
const WANTED: &str = "(versions.kind = 'template' AND (versions.id, versions.rev) IN (SELECT n.template, n.rev_before FROM notices n WHERE n.user = ?1 AND n.undone = 0 AND n.template IS NOT NULL AND n.rev_before IS NOT NULL))";

/// What a record held right before somebody changed it who had just come back without the passkey (`returns`). Nothing may push
/// it out, or a stranger could remove a workout for good by changing it often. It stays 30 days after the sign-in stopped being new.
const BEFORE: &str = "EXISTS (SELECT 1 FROM return_records w JOIN returns x ON x.id = w.back WHERE x.user = versions.user AND w.kind = versions.kind AND w.id = versions.id AND w.rev = versions.rev)";
/// A new sign-in itself pushes out nothing at all that is older than it.
const OLDER: &str = "versions.rev <= (SELECT coalesce(max(x.seq), 0) FROM returns x WHERE x.user = versions.user AND x.state = 'new')";

/// How much text may still be added for a person. `write` asks for it, so no way of adding text can forget the limit.
/// Someone's own changes push out their oldest old versions. A coach's never do, and have a smaller limit of their own.
pub struct Budget {
    left: i64,
    coach: Option<i64>,
    /// The new sign-in that writes, if it is one.
    back: Option<String>,
    /// How many records there are, once somebody had to know. Counted anew for each of thousands, a large import takes minutes.
    records: Option<i64>,
}
impl Budget {
    pub fn own(t: &Transaction, user: &str, back: Option<&str>) -> Result<Self, Fail> {
        Ok(Budget { left: ROOM - used(t, user)?, coach: None, back: back.map(str::to_owned), records: None })
    }
    /// Old versions that this may not push out.
    fn stays(&self) -> String {
        if self.back.is_some() { format!("({BEFORE} OR {OLDER})") } else { BEFORE.into() }
    }
    pub fn coach(t: &Transaction, user: &str) -> Result<Self, Fail> {
        Ok(Budget { coach: Some(COACH_ROOM - used_by_coaches(t, user)?), ..Self::own(t, user, None)? })
    }
    /// The last one may reach over the edge, so a record near the limit is not split hairs over.
    fn take(&mut self, t: &Transaction, user: &str, size: i64) -> Result<(), Fail> {
        if self.coach.is_some_and(|left| left <= 0) {
            push_out(t, user, size, true, &self.stays())?;
            let left = COACH_ROOM - used_by_coaches(t, user)?;
            if left <= 0 {
                return Err(Fail::invalid("There are too many changes by coaches"));
            }
            *self = Budget { coach: Some(left), ..Self::own(t, user, None)? };
        }
        if self.left <= 0 {
            if self.coach.is_none() {
                push_out(t, user, size, false, &self.stays())?;
            }
            self.left = ROOM - used(t, user)?;
            if self.left <= 0 {
                return Err(Fail::full());
            }
        }
        self.left -= size;
        self.coach = self.coach.map(|left| left - size);
        Ok(())
    }
}
/// How much of their storage a person uses.
pub fn used(t: &Transaction, user: &str) -> Result<i64, Fail> {
    Ok(t.prepare_cached("SELECT (SELECT coalesce(sum(coalesce(octet_length(body), 0) + ?2), 0) FROM records WHERE user = ?1) + (SELECT coalesce(sum(coalesce(octet_length(body), 0) + ?2), 0) FROM versions WHERE user = ?1)
         + (SELECT coalesce(sum(octet_length(items) + octet_length(reason) + coalesce(octet_length(detail), 0) + ?2), 0) FROM proposals WHERE user = ?1)")?.query_row(params![user, ROW], |r| r.get(0))?)
}
fn used_by_coaches(t: &Transaction, user: &str) -> Result<i64, Fail> {
    Ok(t.query_row("SELECT (SELECT coalesce(sum(coalesce(octet_length(body), 0) + ?2), 0) FROM records WHERE user = ?1 AND by = 'coach') + (SELECT coalesce(sum(coalesce(octet_length(body), 0) + ?2), 0) FROM versions WHERE user = ?1 AND by = 'coach')", params![user, ROW], |r| r.get(0))?)
}
/// Removes the oldest old versions until the limit is met again with `size` and something more to spare.
fn push_out(t: &Transaction, user: &str, size: i64, coaches: bool, stays: &str) -> Result<(), Fail> {
    let mut over = if coaches { used_by_coaches(t, user)? - COACH_ROOM } else { used(t, user)? - ROOM } + size + SPARE;
    let mut old: Vec<(String, String, i64)> = vec![];
    let mut q = t.prepare(&format!("SELECT kind, id, rev, coalesce(octet_length(body), 0) FROM versions WHERE user = ?1 AND (by = 'coach' OR NOT ?2) AND NOT {WANTED} AND NOT {stays} ORDER BY replaced, rev"))?;
    let mut rows = q.query(params![user, coaches])?;
    while over >= 0
        && let Some(r) = rows.next()?
    {
        old.push((r.get(0)?, r.get(1)?, r.get(2)?));
        over -= r.get::<_, i64>(3)? + ROW;
    }
    for (kind, id, rev) in old {
        t.execute("DELETE FROM versions WHERE user = ?1 AND kind = ?2 AND id = ?3 AND rev = ?4", params![user, kind, id, rev])?;
    }
    Ok(())
}
/// Saves unconditionally and returns the new number. Callers check first whether the change is allowed and up to date.
#[allow(clippy::too_many_arguments, reason = "one for each column, and the budget")]
pub fn write(
    t: &Transaction,
    user: &str,
    budget: &mut Budget,
    kind: Kind,
    id: &str,
    body: Option<&str>,
    by: &str,
    from: Option<(&str, i64)>,
) -> Result<i64, Fail> {
    if body.is_some_and(|b| b.len() > LARGEST) {
        return Err(Fail::invalid("The record is larger than 256 KB"));
    }
    if let Some(b) = body {
        budget.take(t, user, b.len() as i64 + ROW)?;
    }
    let at = now();
    if let Some(back) = &budget.back {
        t.execute(
            "INSERT INTO return_records (back, kind, id, rev) VALUES (?1, ?2, ?3, coalesce((SELECT rev FROM records WHERE user = ?4 AND kind = ?2 AND id = ?3), 0)) ON CONFLICT DO NOTHING",
            params![back, kind.name(), id, user],
        )?;
    }
    let rev: i64 = t.prepare_cached("UPDATE users SET seq = seq + 1 WHERE id = ?1 RETURNING seq")?.query_row([user], |r| r.get(0))?;
    let kept = t
        .prepare_cached(
            "INSERT INTO versions SELECT user, kind, id, rev, body, by, at, ?4 FROM records WHERE user = ?1 AND kind = ?2 AND id = ?3",
        )?
        .execute(params![user, kind.name(), id, at])?;
    if kept == 0 {
        let there = match budget.records {
            Some(n) => n,
            None => t.prepare_cached("SELECT count(*) FROM records WHERE user = ?1")?.query_row([user], |r| r.get(0))?,
        };
        if there >= MOST_RECORDS {
            return Err(Fail::invalid("There are too many records"));
        }
        budget.records = Some(there + 1);
    }
    if kept == 0 && budget.back.is_some() {
        let added: i64 = t.query_row(
            "SELECT count(*) FROM return_records w JOIN returns x ON x.id = w.back WHERE x.user = ?1 AND x.state <> 'settled' AND w.rev = 0",
            [user],
            |r| r.get(0),
        )?;
        if added > MOST_WHILE_NEW {
            return Err(Fail::invalid("This device is too new to add so many records. An older device or passkey can end that"));
        }
    }
    let (session, base) = from.map_or((None, 0), |(s, b)| (Some(s), b));
    t.prepare_cached(
        "INSERT INTO records (user, kind, id, rev, base, body, by, session, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
        ON CONFLICT DO UPDATE SET rev = ?4, base = ?5, body = ?6, by = ?7, session = ?8, at = ?9",
    )?
    .execute(params![user, kind.name(), id, rev, base, body, by, session, at])?;
    if let (Kind::Workout, Some(body)) = (kind, body) {
        // After a new sign-in had its hands on it, erasing waits until nobody can object any more
        let waits = t
            .prepare_cached("UPDATE return_records SET hurt = 1 WHERE kind = 'workout' AND id = ?2 AND back IN (SELECT id FROM returns WHERE user = ?1 AND state = 'new')")?
            .execute([user, id])?;
        if waits == 0 {
            forget_hurt(t, user, id, body)?;
        }
    }
    // A record that is new here has no old versions
    if kept == 0 {
        return Ok(rev);
    }
    // Counted apart, so that a coach who saves often cannot push out what the person wrote
    let stays = budget.stays();
    for (coach, most) in [(true, MOST_COACH_VERSIONS), (false, MOST_VERSIONS)] {
        t.prepare_cached(
            &format!("DELETE FROM versions WHERE user = ?1 AND kind = ?2 AND id = ?3 AND (by = 'coach') = ?4 AND NOT {WANTED} AND NOT {stays}
                AND rev <= (SELECT rev FROM versions WHERE user = ?1 AND kind = ?2 AND id = ?3 AND (by = 'coach') = ?4 ORDER BY rev DESC LIMIT 1 OFFSET ?5)"),
        )?
        .execute(params![user, kind.name(), id, coach, most])?;
    }
    Ok(rev)
}

/// What was taken out by a sign-in that is no longer new.
pub fn forget_what_waited(t: &Transaction, user: &str, back: &str) -> Result<(), Fail> {
    let now: Vec<(String, String)> = t
        .prepare(
            "SELECT r.id, r.body FROM return_records w JOIN records r ON r.user = ?1 AND r.kind = w.kind AND r.id = w.id
             WHERE w.back = ?2 AND w.hurt = 1 AND r.body IS NOT NULL",
        )?
        .query_map([user, back], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<_, _>>()?;
    for (id, body) in now {
        forget_hurt(t, user, &id, &body)?;
    }
    Ok(())
}
/// Every record that a refused sign-in changed becomes again what it was right before. One that it created goes.
pub fn put_back(t: &Transaction, user: &str, back: &str) -> Result<(), Fail> {
    let changed: Vec<(Kind, String, i64)> = t
        .prepare("SELECT kind, id, rev FROM return_records WHERE back = ?1")?
        .query_map([back], |r| Ok((r.get::<_, String>(0)?, r.get(1)?, r.get(2)?)))?
        .map(|row| {
            let (kind, id, rev) = row?;
            Ok((serde_json::from_value(Value::String(kind))?, id, rev))
        })
        .collect::<Result<_, Fail>>()?;
    // It all fitted before. What the stranger wrote is pushed out by the next change, if there is too much now
    let mut budget = Budget { left: i64::MAX, coach: None, back: None, records: None };
    for (kind, id, rev) in changed {
        let before: Option<String> = t
            .query_row(
                "SELECT body FROM versions WHERE user = ?1 AND kind = ?2 AND id = ?3 AND rev = ?4",
                params![user, kind.name(), id, rev],
                |r| r.get(0),
            )
            .optional()?
            .flatten();
        if get(t, user, kind, &id)?.and_then(|r| r.body) != before {
            write(t, user, &mut budget, kind, &id, before.as_deref(), "me", None)?;
        }
        // A later new sign-in found what this one had left there. That is gone now and must not come back with it
        t.execute(
            "DELETE FROM return_records WHERE kind = ?2 AND id = ?3 AND rev > ?4 AND back IN (SELECT id FROM returns WHERE user = ?1)",
            params![user, kind.name(), id, rev],
        )?;
    }
    Ok(())
}
/// What a person takes out of "what hurt" goes out of the workout's old versions too, not only out of sight.
fn forget_hurt(t: &Transaction, user: &str, id: &str, body: &str) -> Result<(), Fail> {
    let old: Vec<(i64, String)> = t
        .prepare_cached("SELECT rev, json_extract(body, '$.hurt') FROM versions WHERE user = ?1 AND kind = 'workout' AND id = ?2 AND json_type(body, '$.hurt') = 'array'")?
        .query_map([user, id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<_, _>>()?;
    if old.is_empty() {
        return Ok(());
    }
    let list = |v: Option<Value>| v.and_then(|v| v.as_array().cloned()).unwrap_or_default();
    let now = list(serde_json::from_str::<Value>(body)?.get("hurt").cloned());
    for (rev, hurt) in old {
        let had = list(serde_json::from_str(&hurt).ok());
        let left: Vec<&Value> = had.iter().filter(|h| now.contains(h)).collect();
        if left.len() < had.len() {
            let to = if left.is_empty() { "json_remove(body, '$.hurt')" } else { "json_set(body, '$.hurt', json(?4))" };
            t.execute(
                &format!(
                    "UPDATE versions SET body = {to} WHERE user = ?1 AND kind = 'workout' AND id = ?2 AND rev = ?3 AND ?4 IS NOT NULL"
                ),
                params![user, id, rev, json!(left).to_string()],
            )?;
        }
    }
    Ok(())
}

pub enum Pushed {
    Saved(i64),
    Outdated(Record),
}
/// A change from one of the person's own devices.
pub fn push(t: &Transaction, user: &str, session: &str, budget: &mut Budget, c: Change) -> Result<Pushed, Fail> {
    text::id("The record", &c.id)?;
    if c.kind == Kind::Settings && c.id != "me" {
        return Err(Fail::invalid("Settings have the id \"me\""));
    }
    if c.body.as_ref().is_some_and(|b| !b.is_object()) {
        return Err(Fail::invalid("The body must be an object"));
    }
    let (user_wants, current) = (c.body, get(t, user, c.kind, &c.id)?);
    if let (Kind::Own, Some(body)) = (c.kind, &user_wants) {
        own::check(&c.id, body)?;
        let there = "SELECT count(*) FROM records WHERE user = ?1 AND kind = 'own' AND body IS NOT NULL AND id <> ?2";
        if t.query_row(there, [user, &c.id], |r| r.get::<_, i64>(0))? >= own::MOST as i64 {
            return Err(Fail::invalid(format!("There are {} own exercises already", own::MOST)));
        }
    }
    if let (Kind::Run, Some(body)) = (c.kind, &user_wants) {
        run::check(&c.id, body)?;
        let there = "SELECT count(*) FROM records WHERE user = ?1 AND kind = 'run' AND body IS NOT NULL";
        let new = current.as_ref().is_none_or(|r| r.body.is_none());
        if new && t.query_row(there, [user], |r| r.get::<_, i64>(0))? >= run::MOST {
            return Err(Fail::invalid(format!("There are {} runs already", run::MOST)));
        }
    }
    if let Some(now) = &current {
        let same = now.json()?.get("body") == Some(&user_wants.clone().unwrap_or(Value::Null));
        if same {
            return Ok(Pushed::Saved(now.rev));
        } // sent twice, or two phones agree
        // The answer to this device's last change was lost, so it still builds on the version before it
        let own_echo = now.session.as_deref() == Some(session) && now.base == c.base;
        let gone = now.body.is_none() && c.base == 0;
        if now.rev != c.base && !own_echo && !gone {
            return current.map(Pushed::Outdated).ok_or_else(Fail::not_found);
        }
    } else if user_wants.is_none() {
        return Ok(Pushed::Saved(0));
    } // deleted before the server ever saw it
    let body = user_wants.map(|b| b.to_string());
    write(t, user, budget, c.kind, &c.id, body.as_deref(), "me", Some((session, c.base))).map(Pushed::Saved)
}

/// What changed after `from`, without the changes this request brought itself, and how far that reaches.
pub fn since(t: &Transaction, user: &str, from: i64, end: i64, own: &HashSet<i64>) -> Result<(Vec<Value>, i64), Fail> {
    let mut q = t.prepare_cached(&format!(
        "SELECT {COLUMNS} FROM records WHERE user = ?1 AND rev > ?2 AND (?2 > 0 OR body IS NOT NULL) ORDER BY rev"
    ))?;
    let mut rows = q.query(params![user, from])?;
    let (mut out, mut size) = (vec![], 0);
    let mut reached = from;
    while let Some(row) = rows.next()? {
        let r = Record::read(row)?;
        size += r.body.as_ref().map_or(0, String::len) + 100;
        if !out.is_empty() && (size > ANSWER || out.len() >= 500) {
            return Ok((out, reached));
        }
        reached = r.rev;
        if !own.contains(&r.rev) {
            out.push(r.json()?);
        }
    }
    Ok((out, end))
}

pub fn versions(t: &Transaction, user: &str, kind: Kind, id: &str) -> Result<Vec<Value>, Fail> {
    let mut out = vec![];
    if let Some(now) = get(t, user, kind, id)? {
        out.push(now.json()?);
    }
    let old = t
        .prepare("SELECT kind, id, rev, body, by, at, 0, NULL FROM versions WHERE user = ?1 AND kind = ?2 AND id = ?3 ORDER BY rev DESC")?
        .query_map(params![user, kind.name(), id], Record::read)?
        .collect::<Result<Vec<_>, _>>()?;
    let mut size = 0;
    for r in old {
        size += r.body.as_ref().map_or(0, String::len);
        if size > 4 * ANSWER {
            break; // only something that is not a workout gets here
        }
        out.push(r.json()?);
    }
    if out.is_empty() { Err(Fail::not_found()) } else { Ok(out) }
}
/// What a record held at one of its numbers, now or earlier.
pub fn body_at(t: &Transaction, user: &str, kind: Kind, id: &str, rev: i64) -> Result<Option<String>, Fail> {
    Ok(t.query_row("SELECT body FROM records WHERE user = ?1 AND kind = ?2 AND id = ?3 AND rev = ?4 UNION ALL SELECT body FROM versions WHERE user = ?1 AND kind = ?2 AND id = ?3 AND rev = ?4", params![user, kind.name(), id, rev], |r| r.get(0)).optional()?.flatten())
}
/// The last content of deleted records, the latest deletion first. `at` is when it was deleted, `rev` the number of the deletion.
pub fn deleted(t: &Transaction, user: &str, kind: Option<Kind>, before: Option<i64>) -> Result<(Vec<Value>, bool), Fail> {
    let mut q = t.prepare(
        "SELECT r.kind, r.id, r.rev, v.body, r.by, r.at, 0, NULL FROM records r JOIN versions v ON v.user = r.user AND v.kind = r.kind AND v.id = r.id
         WHERE r.user = ?1 AND r.body IS NULL AND v.body IS NOT NULL AND (?2 IS NULL OR r.kind = ?2) AND (?3 IS NULL OR r.rev < ?3)
         AND v.rev = (SELECT max(rev) FROM versions w WHERE w.user = r.user AND w.kind = r.kind AND w.id = r.id AND w.body IS NOT NULL) ORDER BY r.rev DESC",
    )?;
    let mut rows = q.query(params![user, kind.map(Kind::name), before])?;
    let (mut out, mut size) = (vec![], 0);
    while let Some(row) = rows.next()? {
        let r = Record::read(row)?;
        size += r.body.as_ref().map_or(0, String::len) + 100;
        if !out.is_empty() && (size > ANSWER || out.len() >= 500) {
            return Ok((out, true));
        }
        out.push(r.json()?);
    }
    Ok((out, false))
}
/// Brings a deleted record back as it was last, and returns its new number. Nothing happens if it exists or is no longer kept.
/// The old version becomes the record instead of being copied, so bringing back everything takes no more room than before.
pub fn undelete(t: &Transaction, user: &str, budget: &mut Budget, kind: Kind, id: &str) -> Result<Option<i64>, Fail> {
    match get(t, user, kind, id)? {
        None => return Ok(None),
        Some(r) if r.body.is_some() => return Ok(Some(r.rev)),
        Some(_) => {}
    }
    let last: Option<(String, i64)> = t
        .query_row(
            "SELECT body, rev FROM versions WHERE user = ?1 AND kind = ?2 AND id = ?3 AND body IS NOT NULL ORDER BY rev DESC LIMIT 1",
            params![user, kind.name(), id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((body, rev)) = last else { return Ok(None) };
    let stays = budget.stays();
    let moved = t.execute(
        &format!("DELETE FROM versions WHERE user = ?1 AND kind = ?2 AND id = ?3 AND rev = ?4 AND NOT {WANTED} AND NOT {stays}"),
        params![user, kind.name(), id, rev],
    )?;
    if moved > 0 {
        budget.left += body.len() as i64 + ROW;
    }
    write(t, user, budget, kind, id, Some(&body), "me", None).map(Some)
}
pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    t.execute(&format!("DELETE FROM versions WHERE replaced < ?1 AND NOT {BEFORE}"), [now() - KEEP])?;
    Ok(())
}
