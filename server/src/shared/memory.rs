//! Short-lived things that need not survive a restart: running sign-ins, pairing codes, consent pages.
use super::{fail::Fail, time::now};
use std::{
    collections::HashMap,
    sync::{Mutex, PoisonError},
};

const MOST: usize = 10_000;

pub struct Memory<T> {
    items: Mutex<HashMap<String, (i64, T)>>,
    life: i64,
}

impl<T> Memory<T> {
    pub fn new(life: i64) -> Self {
        Memory { items: Mutex::default(), life }
    }
    /// Returns when it runs out.
    pub fn put(&self, key: String, value: T) -> Result<i64, Fail> {
        let (mut items, at) = (self.items.lock().unwrap_or_else(PoisonError::into_inner), now());
        if items.len() >= MOST {
            items.retain(|_, (until, _)| *until > at);
        }
        // A flood from many addresses must not lock everybody else out, so the oldest one makes room
        if items.len() >= MOST
            && let Some(oldest) = items.iter().min_by_key(|(_, (until, _))| *until).map(|(k, _)| k.clone())
        {
            items.remove(&oldest);
        }
        items.insert(key, (at + self.life, value));
        Ok(at + self.life)
    }
    /// Takes it out, so everything in here works once.
    pub fn take(&self, key: &str) -> Option<T> {
        self.items.lock().unwrap_or_else(PoisonError::into_inner).remove(key).filter(|(until, _)| *until > now()).map(|(_, value)| value)
    }
    pub fn peek(&self, key: &str) -> Option<T>
    where
        T: Clone,
    {
        let items = self.items.lock().unwrap_or_else(PoisonError::into_inner);
        items.get(key).filter(|(until, _)| *until > now()).map(|(_, value)| value.clone())
    }
    pub fn tidy(&self) {
        let at = now();
        self.items.lock().unwrap_or_else(PoisonError::into_inner).retain(|_, (until, _)| *until > at);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_flood_pushes_out_the_oldest_and_never_the_newest() {
        let m = Memory::new(60_000);
        for n in 0..=MOST {
            m.put(n.to_string(), n).unwrap();
        }
        assert_eq!(m.take(&MOST.to_string()), Some(MOST));
        assert_eq!(m.items.lock().unwrap().len(), MOST - 1);
    }
    #[test]
    fn what_is_over_is_not_found_and_cleaned_up() {
        let m = Memory::new(60_000);
        let until = m.put("new".into(), 1).unwrap();
        assert!((59_000..=60_000).contains(&(until - now())));
        assert_eq!(m.items.lock().unwrap()["new"].0, until, "it ends when the answer says");
        m.items.lock().unwrap().insert("old".into(), (now() - 1, 2));
        assert_eq!((m.peek("new"), m.peek("old")), (Some(1), None));
        m.tidy();
        assert_eq!(m.items.lock().unwrap().keys().collect::<Vec<_>>(), ["new"]);
        m.items.lock().unwrap().insert("old".into(), (now() - 1, 2));
        assert_eq!((m.take("old"), m.take("new"), m.take("new")), (None, Some(1), None), "everything works once");
    }
}
