//! Accounts that were deleted must not come back with an older copy of the database. So their ids, random and nothing else, are kept for
//! a while: in the database, and in a small file beside it, because the database itself is what gets replaced.
use super::me;
use crate::shared::{
    db::{self, Db},
    fail::Fail,
    time::{DAY, now},
};
use rusqlite::Transaction;
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};

/// Longer than any copy is kept.
const KEEP: i64 = 35;
const KEY: &str = "gone";

/// The days since 1970 on which these accounts ended, by their ids.
type Gone = BTreeMap<String, i64>;

/// One line each: the day and the id. What does not look like that is no reason to forget the others.
fn read(text: &str) -> Gone {
    text.lines()
        .filter_map(|l| l.split_once(' '))
        .filter_map(|(day, id)| Some((id.to_owned(), day.parse().ok()?)))
        .filter(|(id, _)| (1..=40).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'))
        .collect()
}
fn written(all: &Gone) -> String {
    all.iter().map(|(id, day)| format!("{day} {id}\n")).collect()
}
fn still(all: Gone) -> Gone {
    let today = now() / DAY;
    all.into_iter().filter(|(_, day)| today - day <= KEEP).collect()
}
fn kept(t: &Transaction) -> Result<Gone, Fail> {
    Ok(read(&db::meta(t, KEY)?.unwrap_or_default()))
}
fn keep(t: &Transaction, all: Gone) -> Result<(), Fail> {
    let new = written(&still(all));
    if db::meta(t, KEY)?.unwrap_or_default() != new {
        db::set_meta(t, KEY, &new)?;
    }
    Ok(())
}
/// In the same step as the deletion, so that nobody stands in it whose account is still there.
pub fn note(t: &Transaction, user: &str) -> Result<(), Fail> {
    let mut all = kept(t)?;
    all.entry(user.to_owned()).or_insert_with(|| now() / DAY);
    keep(t, all)
}

/// So that nobody stands in it longer than promised, also when no one else leaves.
pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    let all = kept(t)?;
    keep(t, all)
}

pub fn file(database: &Path) -> PathBuf {
    database.with_extension("gone")
}
/// None: there is no such file yet.
fn on_disk(file: &Path) -> Result<Option<Gone>, String> {
    match std::fs::read_to_string(file) {
        Ok(text) => Ok(Some(read(&text))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{}: {e}", file.display())),
    }
}
/// Every minute. What only the file knows stays in it: somebody may have put a copy back and forgotten to say so.
/// It is written only when something changed, because each change of it is sent away.
pub fn to_disk(db: &Db, database: &Path) -> Result<(), String> {
    if database == Path::new(":memory:") {
        return Ok(());
    }
    let file = file(database);
    let there = on_disk(&file)?;
    let mut all = there.clone().unwrap_or_default();
    for (id, day) in db.look(kept).map_err(|e| e.message)? {
        all.entry(id).or_insert(day);
    }
    let all = still(all);
    if all == there.unwrap_or_default() {
        return Ok(());
    }
    let half = file.with_extension("gone.part");
    let _ = std::fs::remove_file(&half);
    db::private_file(&half)?;
    std::fs::write(&half, written(&all)).and_then(|()| std::fs::rename(&half, &file)).map_err(|e| format!("{}: {e}", file.display()))
}
/// After an older copy took the place of the database: deletes again who had been deleted since. Says how many.
pub fn again(db: &Db, database: &Path) -> Result<usize, String> {
    let Some(gone) = on_disk(&file(database))? else { return Ok(0) };
    db.now(|t| {
        let mut n = 0;
        for id in gone.keys() {
            if t.query_row("SELECT EXISTS (SELECT 1 FROM users WHERE id = ?1)", [id], |r| r.get(0))? {
                me::delete(t, id)?;
                n += 1;
            }
        }
        let mut all = kept(t)?;
        all.extend(gone);
        keep(t, all)?;
        Ok(n)
    })
    .map_err(|e| e.message)
}
/// Who has asked to be deleted and still waits. Putting a copy back forgets that, because they may have changed their mind since it was made.
pub fn asked(t: &Transaction) -> Result<Vec<String>, Fail> {
    Ok(t.prepare("SELECT DISTINCT user FROM later WHERE what = 'leave' ORDER BY user")?
        .query_map([], |r| r.get(0))?
        .collect::<Result<_, _>>()?)
}
