//! Messages for the person about what others did.
use super::{
    fail::Fail,
    time::{MINUTE, now},
};
use rusqlite::{Params, Transaction, params};

/// Of one person. 100 are shown. Without a limit two people could fill the database, and every template looks through them.
const MOST: i64 = 500;
/// Runs what adds notices, then lets the oldest go of everybody who got one.
fn add(t: &Transaction, sql: &str, values: impl Params) -> Result<(), Fail> {
    let to: Vec<String> = t.prepare(&format!("{sql} RETURNING user"))?.query_map(values, |r| r.get(0))?.collect::<Result<_, _>>()?;
    for user in to {
        t.execute(
            "DELETE FROM notices WHERE user = ?1 AND id <= (SELECT id FROM notices WHERE user = ?1 ORDER BY id DESC LIMIT 1 OFFSET ?2)",
            params![user, MOST],
        )?;
    }
    Ok(())
}

/// A template a coach saved: its id, name, and the numbers of the versions before and after.
pub struct Saved<'a> {
    pub coach: &'a str,
    pub template: &'a str,
    pub name: &'a str,
    pub before: Option<i64>,
    pub after: i64,
}

pub fn tell(t: &Transaction, user: &str, kind: &str, who: &str) -> Result<(), Fail> {
    add(t, "INSERT INTO notices (user, at, kind, who) VALUES (?1, ?2, ?3, ?4)", params![user, now(), kind, who])
}
/// The owner hears about a new person whom somebody else invited.
pub fn joined_by_member(t: &Transaction, maker: Option<&str>, name: &str) -> Result<(), Fail> {
    add(
        t,
        "INSERT INTO notices (user, at, kind, who) SELECT o.id, ?2, 'person_joined', ?3 FROM users o JOIN users m ON m.id = ?1 WHERE o.owner = 1 AND m.owner = 0",
        params![maker, now(), name],
    )
}
/// The owner hears that there is something to read, once until they have looked.
pub fn feedback(t: &Transaction, from: &str, name: &str) -> Result<(), Fail> {
    add(
        t,
        "INSERT INTO notices (user, at, kind, who) SELECT id, ?2, 'feedback', ?3 FROM users o WHERE owner = 1 AND id <> ?1
         AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.user = o.id AND n.kind = 'feedback' AND n.read = 0)",
        params![from, now(), name],
    )
}
/// Something that only whoever owns this server can do something about.
pub fn owners(t: &Transaction, kind: &str, who: &str) -> Result<(), Fail> {
    add(t, "INSERT INTO notices (user, at, kind, who) SELECT id, ?1, ?2, ?3 FROM users WHERE owner = 1", params![now(), kind, who])
}
/// Lets a coach know that the person took a change back, so that they do not make it again.
pub fn change_undone(t: &Transaction, coach: &str, (user, person): (&str, &str), template: &str, name: &str) -> Result<(), Fail> {
    // Only one who still has access: the name of the template may be newer than their last look
    add(
        t,
        "INSERT INTO notices (user, at, kind, who, template, template_name) SELECT coach, ?2, 'change_undone', ?3, ?4, ?5 FROM coaches WHERE coach = ?1 AND person = ?6",
        params![coach, now(), person, template, name, user],
    )
}
/// Several saves of one template in a row become one unread notice, so undo goes back to before the first.
pub fn template_saved(t: &Transaction, user: &str, who: &str, s: &Saved) -> Result<(), Fail> {
    let joined = t.execute(
        "UPDATE notices SET at = ?1, template_name = ?2, rev_after = ?3 WHERE id = (SELECT max(id) FROM notices WHERE user = ?4 AND template = ?5)
         AND coach = ?6 AND read = 0 AND undone = 0 AND rev_after = ?7 AND at > ?8",
        params![now(), s.name, s.after, user, s.template, s.coach, s.before, now() - 10 * MINUTE])?;
    if joined == 0 {
        add(
            t,
            "INSERT INTO notices (user, at, kind, who, coach, template, template_name, rev_before, rev_after) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                user,
                now(),
                if s.before.is_some() { "coach_edit" } else { "coach_new" },
                who,
                s.coach,
                s.template,
                s.name,
                s.before,
                s.after
            ],
        )?;
    }
    Ok(())
}
pub fn unread(t: &Transaction, user: &str) -> Result<i64, Fail> {
    Ok(t.prepare_cached("SELECT count(*) FROM notices WHERE user = ?1 AND read = 0")?.query_row([user], |r| r.get(0))?)
}
