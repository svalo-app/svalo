//! Slows down guessing and floods. Counts per minute, hour or day, in memory.
use super::{
    fail::Fail,
    time::{MINUTE, now},
};
use axum::http::HeaderMap;
use std::{
    collections::HashMap,
    net::{IpAddr, SocketAddr},
    sync::{Arc, Mutex, PoisonError},
};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

pub struct Limits(i64, Mutex<(i64, HashMap<String, u32>)>);
impl Default for Limits {
    fn default() -> Self {
        Self::per(MINUTE)
    }
}
impl Limits {
    pub fn per(time: i64) -> Self {
        Limits(time, Mutex::default())
    }
    pub fn seen(&self, who: &str) -> u32 {
        let state = self.1.lock().unwrap_or_else(PoisonError::into_inner);
        if state.0 == now() / self.0 { state.1.get(who).copied().unwrap_or(0) } else { 0 }
    }
    /// How many it are now, with this one.
    pub fn add(&self, who: String) -> u32 {
        let mut state = self.1.lock().unwrap_or_else(PoisonError::into_inner);
        let turn = now() / self.0;
        if state.0 != turn {
            *state = (turn, HashMap::new());
        }
        let seen = state.1.entry(who).or_default();
        *seen += 1;
        *seen
    }
    pub fn count(&self, who: String, most: u32) -> Result<(), Fail> {
        if self.add(who) > most { Err(Fail::too_many()) } else { Ok(()) }
    }
}
/// How many requests of one address may be under way at the same time, also half-sent ones. A gym full of phones shares an address.
const OPEN: usize = 128;
/// The same for all addresses together. Each takes about 20 KB beside what was sent of it.
const OPEN_ALL: usize = 3000;
#[derive(Default)]
pub struct Open(Mutex<HashMap<String, usize>>);
/// Counts as open until it is dropped.
pub struct Entered<'a>(&'a Open, String);

impl Open {
    /// `always`: also when the server is full, only not from an address that has too many itself.
    pub fn enter(&self, address: String, always: bool) -> Option<Entered<'_>> {
        let mut all = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if !always && all.values().sum::<usize>() >= OPEN_ALL {
            return None;
        }
        let n = all.entry(address.clone()).or_default();
        if *n >= OPEN {
            return None;
        }
        *n += 1;
        Some(Entered(self, address))
    }
}
impl Drop for Entered<'_> {
    fn drop(&mut self) {
        let mut all = self.0.0.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(n) = all.get_mut(&self.1) {
            *n -= 1;
            if *n == 0 {
                all.remove(&self.1);
            }
        }
    }
}
/// How many requests of one person are worked on at the same time. The rest wait, before their content is read:
/// nobody can use up the memory, or stand in front of everybody else.
const TURNS: usize = 2;
#[derive(Default)]
pub struct Turns(Mutex<HashMap<String, Arc<Semaphore>>>);
pub type Turn = Arc<OwnedSemaphorePermit>;

impl Turns {
    pub async fn wait(&self, user: &str) -> Result<Turn, Fail> {
        self.one_of(TURNS, user).await
    }
    /// The same with another number, for something that is not a person.
    pub async fn one_of(&self, most: usize, who: &str) -> Result<Turn, Fail> {
        let theirs = self
            .0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .entry(who.into())
            .or_insert_with(|| Arc::new(Semaphore::new(most)))
            .clone();
        theirs.acquire_owned().await.map(Arc::new).map_err(Fail::server)
    }
    pub fn tidy(&self) {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).retain(|_, s| Arc::strong_count(s) > 1);
    }
}
/// The visitor's address. The header counts only when the request comes from a web server on this machine,
/// and then only its last entry, because the earlier ones are whatever the visitor sent.
pub fn address(peer: Option<SocketAddr>, headers: &HeaderMap) -> String {
    let own = peer.is_none_or(|p| p.ip().is_loopback());
    let told = headers
        .get_all("x-forwarded-for")
        .iter()
        .next_back()
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.rsplit(',').next())
        .and_then(|v| v.trim().parse().ok());
    match told.filter(|_| own).or(peer.map(|p| p.ip())) {
        // one household gets a whole /64 of IPv6 addresses
        Some(IpAddr::V6(a)) if a.to_ipv4_mapped().is_none() => {
            let s = a.segments();
            format!("{:x}:{:x}:{:x}:{:x}", s[0], s[1], s[2], s[3])
        }
        Some(a) => a.to_canonical().to_string(),
        None => "unknown".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_the_last_forwarded_address_counts() {
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", "1.1.1.1, 2.2.2.2".parse().unwrap());
        assert_eq!(address(Some("127.0.0.1:5".parse().unwrap()), &h), "2.2.2.2");
        assert_eq!(address(Some("9.9.9.9:5".parse().unwrap()), &h), "9.9.9.9");
        h.insert("x-forwarded-for", "2001:db8:1:2:3:4:5:6".parse().unwrap());
        assert_eq!(address(Some("127.0.0.1:5".parse().unwrap()), &h), "2001:db8:1:2");
        // an old address in the new way of writing is one house, not the whole old internet
        assert_eq!(address(Some("[::ffff:9.9.9.9]:5".parse().unwrap()), &HeaderMap::new()), "9.9.9.9");
        assert_eq!(address(None, &HeaderMap::new()), "unknown");
    }
    #[test]
    fn open_requests_are_counted_by_address_and_forgotten_when_they_end() {
        let o = Open::default();
        let mut held: Vec<_> = (0..OPEN).map(|_| o.enter("a".into(), false).unwrap()).collect();
        assert!(o.enter("a".into(), false).is_none());
        assert!(o.enter("b".into(), false).is_some());
        held.pop();
        assert!(o.enter("a".into(), false).is_some());
        held.clear();
        assert!(o.0.lock().unwrap().is_empty());
        let mut held: Vec<_> = (0..OPEN_ALL).map(|n| o.enter(format!("{}", n / 100), false).unwrap()).collect();
        assert!(o.enter("new".into(), false).is_none(), "the server is full");
        assert!(o.enter("new".into(), true).is_some(), "and still says that it is there");
        held.pop();
        assert!(o.enter("new".into(), false).is_some());
    }
    #[test]
    fn stops_after_the_limit() {
        let l = Limits::default();
        for _ in 0..3 {
            l.count("a".into(), 3).unwrap();
        }
        assert!(l.count("a".into(), 3).is_err());
        l.count("b".into(), 3).unwrap();
    }
    #[tokio::test]
    async fn only_people_without_a_request_are_cleaned_up() {
        let t = Turns::default();
        let held = t.wait("eva").await.unwrap();
        drop(t.wait("petr").await.unwrap());
        t.tidy();
        assert_eq!(t.0.lock().unwrap().keys().collect::<Vec<_>>(), ["eva"], "or a third request would not have to wait");
        drop(held);
        t.tidy();
        assert!(t.0.lock().unwrap().is_empty());
    }
}
