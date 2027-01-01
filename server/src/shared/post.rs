//! Mails: codes, and warnings when a way into an account changes. Never news, and never a link: mail services rewrite links and
//! scanners open them. Sent beside the request, so the time an answer takes tells nobody whether an address is known here.
use super::{
    fail::Fail,
    letter::{Letter, Part},
    limit::Limits,
    secret,
    smtp::{self, Kind},
    time::DAY,
};
use crate::config::MailSettings;
use rusqlite::{OptionalExtension, Transaction};
use serde_json::{Value, json};
use std::{
    sync::{
        Arc, Mutex, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};
use tokio::{runtime::Handle, sync::Semaphore};

/// What to do once a mail went out.
pub type Went = Box<dyn FnOnce() + Send>;
/// Then it is tried again, twice. A restart in between loses the mail; the person can ask again.
const AGAIN: [Duration; 2] = [Duration::from_secs(20), Duration::from_secs(300)];
const AT_ONCE: usize = 4;
/// To one person in a day. Or somebody who makes one spare key after another would use up everybody's mails.
const WARNINGS: u32 = 30;
/// What a command wants to send. It goes out once the change is saved: the server could write nothing while the service is slow.
static WAITING: Mutex<Vec<(Arc<MailSettings>, Letter)>> = Mutex::new(Vec::new());
pub struct Post {
    settings: Option<Arc<MailSettings>>,
    gate: Arc<Semaphore>,
    /// The service refused our password. Nothing goes out until a restart: only other settings help, and whoever goes on asking is
    /// shut out over there.
    locked: Arc<AtomicBool>,
    warned: Limits,
}
impl Post {
    pub fn new(settings: Option<MailSettings>) -> Self {
        Post { settings: settings.map(Arc::new), gate: Arc::new(Semaphore::new(AT_ONCE)), locked: Arc::default(), warned: Limits::per(DAY) }
    }
    pub fn on(&self) -> bool {
        self.settings.is_some()
    }
    /// How many mails with codes may go out in a day.
    pub fn codes(&self) -> u32 {
        self.settings.as_ref().map_or(0, |s| s.codes)
    }
    /// Hands it over and returns at once. Without a running server (a command) it waits for `send_waiting`.
    pub fn send(&self, letter: Letter) {
        self.send_then(letter, None);
    }
    /// `went`: once the mail service has taken it. Never called by a command.
    fn send_then(&self, letter: Letter, went: Option<Went>) {
        let Some(settings) = self.settings.clone() else { return };
        let (gate, locked) = (self.gate.clone(), self.locked.clone());
        let Ok(runtime) = Handle::try_current() else {
            WAITING.lock().unwrap_or_else(PoisonError::into_inner).push((settings, letter));
            return;
        };
        let letter = Arc::new(letter);
        runtime.spawn(async move {
            for wait in std::iter::once(Duration::ZERO).chain(AGAIN) {
                tokio::time::sleep(wait).await;
                let Ok(_place) = gate.acquire().await else { return };
                if locked.load(Ordering::SeqCst) {
                    return;
                }
                let (settings, letter) = (settings.clone(), letter.clone());
                let Ok(said) = tokio::task::spawn_blocking(move || smtp::send(&settings, &letter)).await else { return };
                let Err(refused) = said else {
                    if let Some(went) = went {
                        went();
                    }
                    return;
                };
                // Neither the address nor the service's words go into the log
                eprintln!("error: the mail service did not take a mail: {}", refused.at);
                match refused.kind {
                    Kind::Later => {}
                    Kind::Never => return,
                    Kind::Locked => {
                        // Said once, also when several were under way
                        if !locked.swap(true, Ordering::SeqCst) {
                            eprintln!(
                                "error: no mail goes out until a restart: SVALO_MAIL_USER, SVALO_MAIL_PASSWORD or SVALO_MAIL_FROM is refused"
                            );
                        }
                        return;
                    }
                }
            }
            eprintln!("error: a mail could not be sent");
        });
    }
    /// Tells the person at their address, if there is one. As the last step of a change: what is not saved must not be told.
    pub fn warn(&self, t: &Transaction, user: &str, warning: &Warning) -> Result<(), Fail> {
        self.write(t, user, |to| warning.letter(to))
    }
    /// The same for a letter that is not about a way in.
    pub fn write(&self, t: &Transaction, user: &str, letter: impl FnOnce(String) -> Letter) -> Result<(), Fail> {
        self.write_then(t, user, letter, None)
    }
    /// The same where something may only happen if the letter went out: `went` is called once the mail service has taken it.
    pub fn write_then(&self, t: &Transaction, user: &str, letter: impl FnOnce(String) -> Letter, went: Option<Went>) -> Result<(), Fail> {
        if self.on()
            && let Some(to) = t.query_row("SELECT address FROM emails WHERE user = ?1", [user], |r| r.get(0)).optional()?
        {
            if self.warned.add(user.to_owned()) > WARNINGS {
                eprintln!("error: too many warnings to one person today");
            } else {
                self.send_then(letter(to), went);
            }
        }
        Ok(())
    }
}
/// At the end of a command.
pub fn send_waiting() {
    let all = std::mem::take(&mut *WAITING.lock().unwrap_or_else(PoisonError::into_inner));
    for (settings, letter) in all {
        if let Err(refused) = smtp::send(&settings, &letter) {
            eprintln!("error: the mail about this could not be sent: {}", refused.at);
            if refused.kind == Kind::Locked {
                return;
            }
        }
    }
}
/// For whoever sets it up: the mail that somebody would get who signs in, with a code that opens nothing. No account is looked at.
pub fn try_out(settings: Option<&MailSettings>, to: &str) -> Result<Value, String> {
    let settings = settings.ok_or("No mail service is set up here")?;
    let to = address(to).ok_or("This is not a mail address")?;
    let (invented, _) = new_code().map_err(|e| e.message)?;
    let began = Instant::now();
    let said = smtp::send(settings, &code(to, For::Signin, &invented)).map_err(|r| format!("Not sent: {}\n{}", r.at, r.said))?;
    Ok(json!({ "sent": true, "seconds": (began.elapsed().as_secs_f64() * 10.0).round() / 10.0, "answer": said }))
}

/// An address as we keep it. Only plain letters: two that look the same could belong to two people.
pub fn address(typed: &str) -> Option<String> {
    let a = typed.trim().to_ascii_lowercase();
    let (name, domain) = a.rsplit_once('@')?;
    let good = |c: u8| c.is_ascii_alphanumeric() || b"!#$%&'*+-/=?^_`{|}~.".contains(&c);
    let part = |p: &str| !p.is_empty() && p.len() <= 63 && !p.starts_with('-') && !p.ends_with('-');
    let fits = (1..=64).contains(&name.len())
        && a.len() <= 254
        && name.bytes().all(good)
        && domain.contains('.')
        && domain.split('.').all(part)
        && domain.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'.');
    fits.then_some(a)
}

/// Why somebody gets a code.
pub enum For {
    Join,
    Address,
    Password,
    Prove,
    Signin,
}
pub fn code(to: String, why: For, code: &str) -> Letter {
    // "verification code", and the code right after it: mail programs that offer to copy it seem to look for that.
    // What it is for stands before it and in the subject, so that whoever never asked sees what somebody tried
    let (subject, first) = match why {
        For::Join => ("Svalo verification code to join", "To join Svalo with this address, type this code."),
        For::Address => ("Svalo verification code for this address", "To use this address for your Svalo, type this code."),
        For::Password => ("Svalo verification code for a new password", "To choose a new password for Svalo, type this code."),
        For::Signin => ("Svalo verification code to sign in", "To sign in to your Svalo, type this code."),
        For::Prove => ("Svalo verification code for a new device", "To show that your new device is yours, type this code."),
    };
    let time = if matches!(why, For::Signin) { "ten minutes" } else { "one hour" };
    let mut rules = format!("It works for {time}, once, and only on the device that asked for it.");
    if matches!(why, For::Signin) {
        rules.push_str(" If you asked more than once, only the newest code fits.");
    }
    let mut parts = vec![Part::words(first), Part::words("Your verification code is:"), Part::Code(code.to_owned()), Part::Words(rules)];
    if matches!(why, For::Address) {
        parts.push(Part::words("Whoever can open this mailbox can get into your Svalo from then on."));
    }
    parts
        .push(Part::soft("If you didn't ask for it, do nothing and give this code to nobody. Nobody from Svalo will ever ask you for it."));
    Letter { to, subject, parts }
}
/// Instead of a code, for an address that has an account already. Whoever asked is told nothing.
pub fn known_already(to: String) -> Letter {
    let parts = vec![
        Part::words("Somebody wanted to use this address for a Svalo account, but it belongs to one already."),
        Part::words("If that was you: open Svalo and sign in with this address."),
        Part::words("If it wasn't you, do nothing."),
    ];
    Letter { to, subject: "This address has a Svalo account already", parts }
}
/// To the address that was replaced or removed. The code takes that back.
pub fn address_gone(to: String, code: &str) -> Letter {
    let parts = vec![
        Part::words("This address no longer belongs to your Svalo account. Somebody who was signed in there changed or removed it."),
        Part::words("If that was you, do nothing."),
        Part::words(
            "If it wasn't you, open Svalo, choose \"My address was changed\" where you sign in, and type this code within seven days:",
        ),
        Part::Code(code.to_owned()),
        Part::words("Then this address is back, and you can sign in with it."),
    ];
    Letter { to, subject: "Your address at Svalo was changed", parts }
}

/// To the address that had to go again, because somebody took the change back with the code in the other mailbox.
pub fn address_taken_back(to: String) -> Letter {
    let parts = vec![
        Part::words(
            "This address no longer belongs to your Svalo account: somebody with the code from the mailbox you used before took the change back.",
        ),
        Part::words("If that was you, do nothing."),
        Part::words(
            "If it wasn't you, somebody else can read that mailbox. Open Svalo on a device that you used before and set your address again. \
             If you have no such device, write to whoever runs your Svalo.",
        ),
    ];
    Letter { to, subject: "Your address at Svalo was changed back", parts }
}

pub enum Warning<'a> {
    SignedIn {
        how: &'a str,
        device: &'a str,
    },
    NewPassword,
    AddressSet,
    WayAdded(&'a str),
    WayRemoved(&'a str),
    Link {
        starts: Option<i64>,
    },
    Later {
        what: &'a str,
    },
    /// Whoever runs the server was asked to delete the account.
    Leave,
    /// The person went to another server. Not where to: a mail program would turn that into a link, and anybody with the phone could write it.
    Moved {
        deleted: bool,
    },
    /// A month after that, where nobody confirmed that the copy may go.
    StillHere,
}
impl Warning<'_> {
    fn letter(&self, to: String) -> Letter {
        let (subject, what) = match self {
            Warning::SignedIn { how, device } => {
                let how = match *how {
                    "password" => "with your password",
                    "mail" => "with a code from this mailbox",
                    "google" => "with Google",
                    _ => "with your spare key",
                };
                // Chosen by whoever signed in, so nothing that a mail program would turn into a link
                let device: String = device.chars().filter(|c| c.is_alphanumeric() || *c == ' ').take(40).collect();
                ("New sign-in to your Svalo", format!("Somebody signed in to your Svalo {how}, on a device that is new there: {}.", device))
            }
            Warning::NewPassword => ("Your Svalo password was changed", "Your Svalo has a new password.".into()),
            Warning::AddressSet => {
                ("This address belongs to your Svalo now", "Your Svalo now uses this address, to sign in and to warn you.".into())
            }
            Warning::WayAdded(way) => ("A new way into your Svalo", format!("Your Svalo can now also be opened with {way}.")),
            Warning::WayRemoved(way) => ("A way into your Svalo was removed", format!("Your Svalo can no longer be opened with {way}.")),
            Warning::Link { starts } => (
                "Somebody asked for a way back into your Svalo",
                format!(
                    "Whoever runs your Svalo made a link that lets somebody back into your account. {}",
                    if starts.is_some() {
                        "It works in three days, and any device of yours can stop it until then."
                    } else {
                        "It works now."
                    }
                ),
            ),
            Warning::Leave => (
                "Your Svalo account is deleted in seven days",
                "Somebody asked whoever runs your Svalo to delete your account. In seven days it goes with everything in it. \
                 Any device of yours can stop that until then."
                    .into(),
            ),
            Warning::Moved { deleted } => (
                "Your Svalo moved to another server",
                format!(
                    "Somebody said in your Svalo that you moved to another server. The copy here can't be changed any more{}",
                    if *deleted {
                        ", and in 30 days it is deleted with everything in it. Any device of yours can stop that until then."
                    } else {
                        ". Nothing is deleted. Any device of yours can open it again."
                    }
                ),
            ),
            Warning::StillHere => (
                "A copy of your training is still here",
                "A month ago you moved to another Svalo server. The copy here is locked and stays until you delete your account in the app.".into(),
            ),
            Warning::Later { what } => (
                "Something changes in your Svalo in seven days",
                format!("In seven days, {what}. Any device of yours can stop that until then."),
            ),
        };
        let parts = vec![
            Part::Words(what),
            Part::words("If that was you, do nothing."),
            Part::words(
                "If it wasn't you, open Svalo on a device that you used before and look at the messages there. \
                 If you have no such device, write to whoever runs your Svalo.",
            ),
        ];
        Letter { to, subject, parts }
    }
}
/// A code to type, and what we keep of it.
pub fn new_code() -> Result<(String, [u8; 32]), Fail> {
    let code = secret::short_code()?;
    let hash = secret::hash(&code);
    Ok((code, hash))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn addresses() {
        assert_eq!(address(" Eva.N+gym@Example.COM ").as_deref(), Some("eva.n+gym@example.com"));
        let long = format!("{}@example.com", "a".repeat(65));
        for bad in [
            "",
            "eva",
            "@example.com",
            "eva@",
            "eva@home",
            "eva@a..com",
            "eva@-a.com",
            "e va@example.com",
            "eva@exämple.com",
            "еva@example.com",
            "eva@example.com\nbcc: x@example.com",
            "\"eva\"@example.com",
            "<eva@example.com>",
            "a@b@example.com,c@example.com",
            &long,
        ] {
            assert_eq!(address(bad), None, "{bad}");
        }
    }
    #[test]
    fn a_stranger_puts_no_link_into_a_mail() {
        let l = Warning::SignedIn { how: "password", device: "Click https://evil.example/now\nor call" }.letter("eva@example.com".into());
        let text = l.text("example.com");
        assert!(text.contains("Click httpsevilexamplenowor call"), "{text}");
        for l in [
            l,
            code("a@example.com".into(), For::Password, "7K3P0119"),
            code("a@example.com".into(), For::Signin, "7K3P0119"),
            known_already("a@example.com".into()),
            address_gone("a@example.com".into(), "7K3P0119"),
            address_taken_back("a@example.com".into()),
        ] {
            let text = l.text("example.com");
            assert!(l.subject.is_ascii() && !text.contains("://") && !text.contains("www."), "{text}");
        }
    }
}
