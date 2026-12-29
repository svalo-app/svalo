//! What is written into the system's log about visitors who were turned away, for whoever runs the server.
//! Only the kind and the address: no code, name, id or path, and nothing of it goes into the database.
use super::time::{MINUTE, now};
use std::{
    collections::BTreeMap,
    io::Write,
    sync::{Mutex, PoisonError},
};

/// What somebody tried to get into.
#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub enum Kind {
    /// A sign-in or an AI's key.
    Key,
    Signin,
    /// An invite.
    Join,
    /// The code for another phone.
    Pair,
    /// Training together.
    Room,
}
impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Key => "key",
            Kind::Signin => "signin",
            Kind::Join => "join",
            Kind::Pair => "pair",
            Kind::Room => "room",
        }
    }
}
/// Lines a minute for each kind. With 5 kinds that is 60 for all, and nobody can hide one kind behind another.
const LINES: u32 = 12;

#[derive(Default)]
struct Tally {
    minute: i64,
    lines: u32,
    /// Lines that were too many, since the last `minute`.
    more: u64,
    /// Wrong tries since the last `hour`, also of those who stayed below the limit.
    wrong: u64,
}
pub struct Refused {
    on: bool,
    kinds: Mutex<BTreeMap<Kind, Tally>>,
}
impl Refused {
    pub fn new(on: bool) -> Self {
        Refused { on, kinds: Mutex::default() }
    }
    fn with<T>(&self, f: impl FnOnce(&mut BTreeMap<Kind, Tally>) -> T) -> T {
        f(&mut self.kinds.lock().unwrap_or_else(PoisonError::into_inner))
    }
    /// One wrong try.
    pub fn wrong(&self, kind: Kind) {
        self.with(|all| all.entry(kind).or_default().wrong += 1);
    }
    /// An address has just reached a limit. Called once for each address, kind and minute.
    pub fn passed(&self, kind: Kind, address: &str) {
        self.say(self.line(kind, address, now() / MINUTE));
    }
    fn line(&self, kind: Kind, address: &str, minute: i64) -> Option<String> {
        self.with(|all| {
            let t = all.entry(kind).or_default();
            if t.minute != minute {
                (t.minute, t.lines) = (minute, 0);
            }
            if t.lines >= LINES {
                t.more += 1;
                return None;
            }
            t.lines += 1;
            Some(format!("refused {} {address}", kind.name()))
        })
    }
    /// Every minute: how many addresses got no line.
    pub fn minute(&self) {
        self.say(self.counts("refused-more", |t| &mut t.more));
    }
    /// Every hour, and when the server stops.
    pub fn hour(&self) {
        self.minute();
        self.say(self.counts("refused-total", |t| &mut t.wrong));
    }
    fn counts(&self, word: &str, of: impl Fn(&mut Tally) -> &mut u64) -> Vec<String> {
        self.with(|all| {
            all.iter_mut()
                .map(|(kind, t)| (kind, std::mem::take(of(t))))
                .filter(|(_, n)| *n > 0)
                .map(|(kind, n)| format!("{word} {} {n}", kind.name()))
                .collect()
        })
    }
    /// Never while the counters are locked: a slow log must not hold up everybody.
    fn say(&self, lines: impl IntoIterator<Item = String>) {
        for line in lines.into_iter().filter(|_| self.on) {
            // Not eprintln!: it stops the request, or the task that tidies up, when the log can't be written
            let _ = writeln!(std::io::stderr(), "{line}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn one_kind_cannot_fill_the_log_or_hide_another() {
        let r = Refused::new(true);
        for n in 0..LINES {
            assert_eq!(r.line(Kind::Key, &format!("9.9.9.{n}"), 7), Some(format!("refused key 9.9.9.{n}")));
        }
        assert_eq!(r.line(Kind::Key, "9.9.9.99", 7), None);
        assert_eq!(r.line(Kind::Key, "9.9.9.98", 7), None);
        assert_eq!(r.line(Kind::Join, "2001:db8:1:2", 7).as_deref(), Some("refused join 2001:db8:1:2"));
        assert_eq!(r.line(Kind::Key, "9.9.9.99", 8).as_deref(), Some("refused key 9.9.9.99"), "a new minute");
        assert_eq!(r.counts("refused-more", |t| &mut t.more), ["refused-more key 2"]);
        assert!(r.counts("refused-more", |t| &mut t.more).is_empty(), "said once");
    }
    #[test]
    fn wrong_tries_are_counted_without_an_address() {
        let r = Refused::new(true);
        r.wrong(Kind::Room);
        r.wrong(Kind::Pair);
        r.wrong(Kind::Room);
        assert_eq!(r.counts("refused-total", |t| &mut t.wrong), ["refused-total pair 1", "refused-total room 2"]);
        assert!(r.counts("refused-total", |t| &mut t.wrong).is_empty());
    }
}
