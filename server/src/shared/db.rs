//! The one database file. Every request does its work in one transaction: all of it happens, or nothing.
use super::{fail::Fail, secret};
use axum::{
    http::header,
    response::{IntoResponse, Response},
};
use rusqlite::{Connection, OpenFlags, OptionalExtension, Transaction, TransactionBehavior, params};
use serde_json::Value;
use std::{
    path::Path,
    sync::{Arc, Mutex, PoisonError},
    time::Duration,
};

const MIGRATIONS: &[&str] = &[
    include_str!("../../migrations/001-start.sql"),
    include_str!("../../migrations/002-feedback.sql"),
    include_str!("../../migrations/003-friends-hevy.sql"),
    include_str!("../../migrations/004-seen-machines.sql"),
    include_str!("../../migrations/005-movement.sql"),
    include_str!("../../migrations/006-body-weight.sql"),
    include_str!("../../migrations/007-gyms.sql"),
    include_str!("../../migrations/008-nameless.sql"),
    include_str!("../../migrations/009-hurts.sql"),
    include_str!("../../migrations/010-operator.sql"),
    include_str!("../../migrations/011-ways-back.sql"),
    include_str!("../../migrations/012-more-ways.sql"),
    include_str!("../../migrations/013-outside.sql"),
    include_str!("../../migrations/014-gym-care.sql"),
];

#[derive(Clone)]
pub struct Db(Arc<Mutex<Connection>>);

impl Db {
    pub fn open(path: &Path) -> Result<Self, String> {
        if path != Path::new(":memory:") && !path.exists() {
            private_file(path)?;
        }
        let mut c = Connection::open(path).map_err(|e| format!("cannot open the database: {e}"))?;
        prepare(&mut c).map_err(|e| format!("cannot prepare the database: {e}"))?;
        Ok(Db(Arc::new(Mutex::new(c))))
    }
    pub fn in_memory() -> Result<Self, String> {
        Self::open(Path::new(":memory:"))
    }

    /// Runs one piece of work. If it returns an error, nothing of it is kept. If whoever asked has gone before its turn came, it is not
    /// begun: when many phones wait and ask again, the work for those who gave up would keep everybody else waiting longer still.
    pub async fn run<T: Send + 'static>(&self, work: impl FnOnce(&Transaction) -> Result<T, Fail> + Send + 'static) -> Result<T, Fail> {
        let db = self.clone();
        let waits = Arc::new(());
        let asked = Arc::downgrade(&waits);
        // Nobody reads that answer, so it says nothing and leaves no line in the log
        let turn = move || db.now(|t| if asked.strong_count() == 0 { Err(Fail::too_many()) } else { work(t) });
        let done = tokio::task::spawn_blocking(turn).await;
        drop(waits);
        done.map_err(|_| Fail::server("a request stopped unexpectedly"))?
    }
    /// The same for an answer that can be large. It becomes text before the next request has its turn,
    /// because as objects it takes many times the memory.
    pub async fn answer(&self, work: impl FnOnce(&Transaction) -> Result<Value, Fail> + Send + 'static) -> Result<Response, Fail> {
        let text = self.run(|t| Ok(work(t)?.to_string())).await?;
        Ok(([(header::CONTENT_TYPE, "application/json")], text).into_response())
    }
    /// Only reads, so a running server can go on writing meanwhile.
    pub fn look<T>(&self, work: impl FnOnce(&Transaction) -> Result<T, Fail>) -> Result<T, Fail> {
        let mut c = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        work(&c.transaction()?)
    }
    pub fn now<T>(&self, work: impl FnOnce(&Transaction) -> Result<T, Fail>) -> Result<T, Fail> {
        let mut c = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let t = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let out = work(&t)?;
        t.commit()?;
        Ok(out)
    }
}

fn prepare(c: &mut Connection) -> Result<(), String> {
    let e = |e: rusqlite::Error| e.to_string();
    c.busy_timeout(Duration::from_secs(5)).map_err(e)?;
    // secure_delete: what is deleted is also overwritten in the file
    c.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA trusted_schema = OFF;").map_err(e)?;
    // What each sync asks is prepared once and kept
    c.set_prepared_statement_cache_capacity(64);
    let have: u32 = c.pragma_query_value(None, "user_version", |r| r.get(0)).map_err(e)?;
    if have as usize > MIGRATIONS.len() {
        return Err(format!("it was written by a newer version of this program ({have})"));
    }
    if have > 0 {
        crate::plan::is_ours(c)?;
    }
    for (sql, n) in MIGRATIONS.iter().zip(1u32..).skip(have as usize) {
        let t = c.transaction().map_err(e)?;
        t.execute_batch(sql).map_err(e)?;
        t.pragma_update(None, "user_version", n).map_err(e)?;
        t.commit().map_err(e)?;
    }
    let t = c.transaction().map_err(e)?;
    crate::plan::tables(&t)?;
    if meta(&t, "epoch").map_err(e)?.is_none() {
        new_epoch(&t).map_err(|_| "cannot write to it".to_owned())?;
    }
    t.commit().map_err(e)
}

pub fn meta(t: &Connection, key: &str) -> rusqlite::Result<Option<String>> {
    t.prepare_cached("SELECT value FROM meta WHERE key = ?1")?.query_row([key], |r| r.get(0)).optional()
}
pub fn set_meta(t: &Connection, key: &str, value: &str) -> rusqlite::Result<()> {
    t.execute("INSERT INTO meta VALUES (?1, ?2) ON CONFLICT DO UPDATE SET value = ?2", params![key, value]).map(|_| ())
}
/// A secret that this database makes for itself and that nobody is shown.
pub fn secret_meta(t: &Connection, key: &str) -> Result<String, Fail> {
    if let Some(there) = meta(t, key)? {
        return Ok(there);
    }
    let new = secret::token("")?;
    set_meta(t, key, &new)?;
    Ok(new)
}
/// Names this database's timeline. After a backup is put back it changes, and every phone sends its records again.
pub fn new_epoch(t: &Connection) -> Result<(), Fail> {
    Ok(set_meta(t, "epoch", &secret::id()?)?)
}

/// After an older copy took the place of the database. What was withdrawn since then would work again, so all access that
/// hangs on a code or a token ends: people sign in with their passkey, and connect their AI, coach, friends and Hevy anew.
/// Spare keys stay, or some could not come back at all. One that was replaced since works again, so the app offers a new one.
pub fn put_back(t: &Connection) -> Result<(), Fail> {
    t.execute_batch("DELETE FROM sessions; DELETE FROM invites; DELETE FROM ai_tokens; DELETE FROM ai_connections; DELETE FROM coaches; DELETE FROM friends; DELETE FROM hevy_keys;
         DELETE FROM known; DELETE FROM emails_before;
         UPDATE spare_keys SET doubtful = 1;")?;
    t.execute_batch(crate::account::moved::PUT_BACK)?;
    crate::plan::plan().put_back(t)?;
    new_epoch(t)
}

/// A complete copy while the server keeps running. It appears under its name only once it is finished.
pub fn backup(from: &Path, to: &Path) -> Result<(), String> {
    let half = to.with_extension("part");
    let _ = std::fs::remove_file(&half);
    private_file(&half)?;
    let c = Connection::open_with_flags(from, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(|e| format!("cannot open the database: {e}"))?;
    c.busy_timeout(Duration::from_secs(30)).map_err(|e| e.to_string())?;
    c.execute("VACUUM INTO ?1", [half.to_str().ok_or("the path is not readable text")?]).map_err(|e| format!("backup failed: {e}"))?;
    whole(&half)?;
    std::fs::rename(&half, to).map_err(|e| e.to_string())
}
/// Puts a backup in the place of the database. The server must not be running.
pub fn restore(from: &Path, to: &Path) -> Result<(), String> {
    if to.exists() {
        return Err(format!("{} exists. Move it away first, so that nothing is lost by mistake", to.display()));
    }
    // What a crash left of the old one would be played into the copy, and damage it
    for rest in ["-wal", "-shm", "-journal"] {
        let mut left = to.as_os_str().to_owned();
        left.push(rest);
        if Path::new(&left).exists() {
            return Err(format!("{} belongs to the old database. Move it away together with that", Path::new(&left).display()));
        }
    }
    whole(from)?;
    let half = to.with_extension("part");
    let _ = std::fs::remove_file(&half);
    private_file(&half)?;
    std::fs::copy(from, &half).map_err(|e| e.to_string())?;
    let c = Connection::open(&half).map_err(|e| e.to_string())?;
    put_back(&c).map_err(|_| "cannot write to the copy")?;
    c.close().map_err(|(_, e)| e.to_string())?;
    std::fs::rename(&half, to).map_err(|e| e.to_string())
}
fn whole(file: &Path) -> Result<(), String> {
    let c = Connection::open_with_flags(file, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| e.to_string())?;
    let result: String =
        c.query_row("PRAGMA integrity_check", [], |r| r.get(0)).map_err(|e| format!("{} is damaged: {e}", file.display()))?;
    if result == "ok" { Ok(()) } else { Err(format!("{} is damaged: {result}", file.display())) }
}
/// Health data: only the server's own user may read it.
pub fn private_file(file: &Path) -> Result<(), String> {
    let mut how = std::fs::OpenOptions::new();
    how.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut how, 0o600);
    how.open(file).map(|_| ()).map_err(|e| format!("{}: {e}", file.display()))
}
