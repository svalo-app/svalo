//! Steps that only a mail or Google confirmed and that somebody could not take back. They wait seven days, and any device can stop them.
use super::{
    mail, me, moved,
    ways::{self, Gone, Own},
};
use crate::{
    App, At,
    shared::{
        auth::{EvenPaused, Person},
        fail::{Answer, Fail},
        notice,
        post::Warning,
        secret,
        time::{DAY, now},
    },
};
use axum::{Json, extract::State};
use rusqlite::{OptionalExtension, Transaction, params};
use std::sync::Arc;

pub const WAIT: i64 = 7 * DAY;

#[derive(Clone, Copy)]
pub enum Step<'a> {
    Passkey(&'a str),
    Spare,
    /// A new one stands beside it already.
    OldSpare,
    OldPassword,
    Email,
    Address(&'a str),
    Leave,
}
/// Writes it down. The same step asked again starts anew.
pub fn put(t: &Transaction, app: &App, p: &Person, step: Step) -> Result<(), Fail> {
    let (what, arg, words) = match step {
        Step::Passkey(id) => ("passkey", id, "a passkey is removed from it"),
        Step::Spare => ("spare", "", "your spare key is removed from it"),
        Step::OldSpare => ("spare", REPLACED, "the spare key you had before stops working, and only the new one is left"),
        Step::OldPassword => ("password", REPLACED, "the password you had before stops working, and only the new one is left"),
        Step::Email => ("email", "", "your mail address is removed from it, and the password with it"),
        Step::Address(address) => ("address", address, "it gets another mail address"),
        Step::Leave => ("leave", "", "it is deleted with everything in it"),
    };
    let device: String = t.query_row("SELECT device FROM sessions WHERE id = ?1", [&p.session], |r| r.get(0))?;
    t.execute("DELETE FROM later WHERE user = ?1 AND what = ?2 AND (arg = ?3 OR what = 'address')", params![p.id, what, arg])?;
    t.execute(
        "INSERT INTO later (id, user, what, arg, device, at, due) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![secret::id()?, p.id, what, arg, device, now(), now() + WAIT],
    )?;
    notice::tell(t, &p.id, "later", what)?;
    app.post.warn(t, &p.id, &Warning::Later { what: words })
}
/// What `arg` says when it was not the person who asked, but whoever runs the server.
pub const OPERATOR: &str = "operator";
/// What `arg` says when a new one that only a mail or Google confirmed takes the place of the old one.
const REPLACED: &str = "replaced";
/// Nothing waits any more where one of the two is gone.
pub fn forget_replaced(t: &Transaction, user: &str) -> Result<(), Fail> {
    for (what, own) in [("spare", Own::Spare), ("password", Own::Password)] {
        if !ways::has_both(t, user, own)? {
            t.execute("DELETE FROM later WHERE user = ?1 AND what = ?2 AND arg = ?3", [user, what, REPLACED])?;
        }
    }
    Ok(())
}
/// Every hour. What has become impossible meanwhile is dropped.
pub fn run(t: &Transaction, app: &App) -> Result<(), Fail> {
    moved::remind(t, app)?;
    let due: Vec<(String, String, String)> = t
        .prepare("DELETE FROM later WHERE due <= ?1 RETURNING user, what, arg")?
        .query_map([now()], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<Result<_, _>>()?;
    for (user, what, arg) in due {
        // Deleted a moment ago by another step. An error here would come back every hour, and nothing would be tidied any more
        if !t.query_row("SELECT EXISTS (SELECT 1 FROM users WHERE id = ?1)", [&user], |r| r.get::<_, bool>(0))? {
            continue;
        }
        let stays = |gone| ways::left(t, &user, gone, false, true).map(|(ours, lent)| ours || lent);
        match what.as_str() {
            _ if arg == REPLACED => {
                if ways::end_replaced(t, &user)? {
                    let way = if what == "spare" { "the spare key you had before" } else { "the password you had before" };
                    app.post.warn(t, &user, &Warning::WayRemoved(way))?;
                }
            }
            "passkey" if stays(Gone::Passkey(&arg))? => {
                if t.execute("DELETE FROM passkeys WHERE id = ?1 AND user = ?2", [&arg, &user])? > 0 {
                    app.post.warn(t, &user, &Warning::WayRemoved("one of its passkeys"))?;
                }
            }
            "spare" if stays(Gone::Spare)? => {
                if t.execute("DELETE FROM spare_keys WHERE user = ?1", [&user])? > 0 {
                    app.post.warn(t, &user, &Warning::WayRemoved("your spare key"))?;
                }
            }
            "email" if stays(Gone::Email)? => mail::take_away(t, app, &user, false)?,
            "address" if mail::is_free(t, &arg, &user)? => mail::set(t, app, &user, &arg, false)?,
            "leave" | moved::LEAVES => {
                me::delete(t, &user)?;
                app.rooms.forget(&user);
            }
            _ => {}
        }
    }
    // Also where nothing was announced: one that a new sign-in made with a mail, and that is settled since
    let both: Vec<String> = t
        .prepare(
            "SELECT user FROM spare_keys WHERE back IS NULL GROUP BY user HAVING count(*) > 1
             UNION SELECT user FROM passwords WHERE back IS NULL GROUP BY user HAVING count(*) > 1",
        )?
        .query_map([], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    for user in both {
        ways::end_replaced(t, &user)?;
    }
    Ok(())
}
pub async fn stop(State(app): State<Arc<App>>, EvenPaused(p): EvenPaused, At(id): At<String>) -> Answer {
    app.db
        .run(move |t| {
            let (what, arg): (String, String) = t
                .query_row("DELETE FROM later WHERE id = ?1 AND user = ?2 RETURNING what, arg", params![id, p.id], |r| {
                    Ok((r.get(0)?, r.get(1)?))
                })
                .optional()?
                .ok_or_else(Fail::not_found)?;
            moved::taken_back(t, &p.id, &what)?;
            if arg == REPLACED {
                ways::take_new_one_back(t, &p.id, if what == "spare" { Own::Spare } else { Own::Password })?;
            }
            me::about_session(t, &p.id, &p.session)
        })
        .await
        .map(Json)
}
