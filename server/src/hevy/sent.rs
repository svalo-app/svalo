//! Hevy cannot delete a workout, so sending one twice would leave a double for good. Every sending is noted before it leaves.
use super::client::{Call, Ended};
use crate::{
    App,
    shared::{
        fail::Fail,
        secret,
        time::{DAY, SECOND, now},
    },
};
use rusqlite::{OptionalExtension, Transaction, params};

/// Longer than waiting for a slot and the call itself can take together.
const RUNNING: i64 = 40 * SECOND;
/// Answers of one person that are kept at a time, enough for years of workouts sent in one day.
const ROOM: i64 = 4 << 20;

enum Before {
    New,
    Done(String),
}
pub async fn once(app: &App, key: &str, user: &str, repeat: &str, body: String) -> Result<String, Fail> {
    let (u, r, hash) = (user.to_owned(), repeat.to_owned(), secret::hash(&body));
    if let Before::Done(answer) = app.db.run(move |t| begin(t, &u, &r, &hash)).await? {
        return Ok(answer);
    }
    let ended = app.hevy.call(key, Call::Post("workouts".into(), body)).await;
    let (u, r) = (user.to_owned(), repeat.to_owned());
    app.db
        .run(move |t| {
            match &ended {
                Ok(answer) => {
                    t.execute("UPDATE hevy_sent SET answer = ?3 WHERE user = ?1 AND repeat = ?2", params![u, r, answer])?;
                }
                Err(Ended::Unsure) => {}
                // Certainly not there, so the same one may be sent again
                Err(_) => {
                    t.execute("DELETE FROM hevy_sent WHERE user = ?1 AND repeat = ?2", params![u, r])?;
                }
            }
            Ok(ended)
        })
        .await?
        .map_err(|e| if matches!(e, Ended::Unsure) { Fail::hevy_unsure() } else { e.fail() })
}
fn begin(t: &Transaction, user: &str, repeat: &str, hash: &[u8; 32]) -> Result<Before, Fail> {
    let found: Option<(Vec<u8>, i64, Option<String>)> = t
        .query_row("SELECT body, at, answer FROM hevy_sent WHERE user = ?1 AND repeat = ?2", params![user, repeat], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })
        .optional()?;
    match found {
        Some((body, _, _)) if body != hash => Err(Fail::invalid("This Idempotency-Key was used for another workout")),
        Some((_, _, Some(answer))) => Ok(Before::Done(answer)),
        Some((_, at, None)) if now() - at < RUNNING => Err(Fail::hevy_busy(Some((RUNNING / SECOND) as u64))),
        Some(_) => Err(Fail::hevy_unsure()),
        None => {
            let used: i64 =
                t.query_row("SELECT coalesce(sum(octet_length(answer)), 0) FROM hevy_sent WHERE user = ?1", [user], |r| r.get(0))?;
            if used > ROOM {
                return Err(Fail::hevy_busy(Some(3600)));
            }
            t.execute("INSERT INTO hevy_sent VALUES (?1, ?2, ?3, ?4, NULL)", params![user, repeat, hash, now()])?;
            Ok(Before::New)
        }
    }
}
pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    t.execute("DELETE FROM hevy_sent WHERE at < ?1", [now() - DAY])?;
    Ok(())
}
