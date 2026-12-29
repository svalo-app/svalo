//! Passwords: which ones are refused, and how they are kept. Nothing here knows about requests or the database.
use crate::shared::{fail::Fail, secret, vault::Vault};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use sha2::{Digest, Sha256};
use std::{collections::HashSet, sync::Arc, time::Duration};
use tokio::sync::Semaphore;
use unicode_normalization::UnicodeNormalization;

const SHORTEST: usize = 15;
const LONGEST: usize = 128;
/// So many signs must be left that nobody can foretell.
const OWN: usize = 8;
/// OWASP's setting for Argon2id: 19 MiB, 2 passes. Written into each hash, so it can be raised later.
const COST: [u32; 3] = [19 * 1024, 2, 1];
/// Together 38 MiB at most.
const AT_ONCE: usize = 2;
const PATIENCE: Duration = Duration::from_secs(5);
/// See tools/leaked.py.
static LEAKED: &[u8] = include_bytes!("../../data/leaked.bin");
const PIECE: usize = 5;
const ROWS: &[&str] = &[
    "qwertyuiop",
    "qwertzuiop",
    "azertyuiop",
    "asdfghjkl",
    "zxcvbnm",
    "yxcvbnm",
    "1234567890",
    "!@#$%^&*()",
    "abcdefghijklmnopqrstuvwxyz",
    "1qaz",
    "2wsx",
    "3edc",
    "4rfv",
    "5tgb",
    "6yhn",
    "7ujm",
];

/// The same password whatever keyboard it is typed on. Spaces stay.
pub fn read(typed: &str) -> String {
    // Longer than any that is allowed: no need to look at all of it
    typed.nfc().take(LONGEST + 1).collect()
}
fn leaked(low: &str) -> bool {
    let hash = Sha256::digest(low.as_bytes());
    let Some(piece) = hash.get(..PIECE) else { return false };
    let (all, _) = LEAKED.as_chunks::<PIECE>();
    all.binary_search_by(|x| x.as_slice().cmp(piece)).is_ok()
}
/// "abcabcabcabcabc", or fewer than five different signs.
fn repeated(text: &[char]) -> bool {
    let again = |by: usize| text.iter().zip(text.iter().skip(by)).all(|(a, b)| a == b);
    text.iter().collect::<HashSet<_>>().len() < 5 || (1..=text.len() / 2).any(again)
}
/// Signs that don't just follow from the one before.
fn own(text: &[char]) -> usize {
    let follows = |a: char, b: char| {
        a == b || ROWS.iter().any(|row| row.chars().zip(row.chars().skip(1)).any(|(x, y)| (x, y) == (a, b) || (y, x) == (a, b)))
    };
    usize::from(!text.is_empty()) + text.iter().zip(text.iter().skip(1)).filter(|(a, b)| !follows(**a, **b)).count()
}
/// Why this one cannot be taken, in a word that the app explains.
pub fn weak(password: &str, address: &str, name: &str) -> Option<&'static str> {
    let low = password.to_lowercase();
    let signs: Vec<char> = low.chars().collect();
    match password.chars().count() {
        ..SHORTEST => return Some("short"),
        SHORTEST..=LONGEST => {}
        _ => return Some("long"),
    }
    if repeated(&signs) {
        return Some("repeated");
    }
    if own(&signs) < OWN {
        return Some("keyboard");
    }
    if leaked(&low) {
        return Some("leaked");
    }
    let name = read(name).to_lowercase();
    let known =
        [("address", address), ("address", address.split('@').next().unwrap_or_default()), ("svalo", "svalo"), ("name", name.as_str())];
    let known = known.into_iter().chain(name.split_whitespace().map(|n| ("name", n))).filter(|(_, word)| word.chars().count() >= 3);
    let (mut rest, mut found) = (low, None);
    for (why, word) in known {
        if rest.contains(word) {
            rest = rest.replace(word, "");
            found.get_or_insert(why);
        }
    }
    let rest: Vec<char> = rest.chars().collect();
    found.filter(|_| own(&rest) < OWN || repeated(&rest))
}

pub struct Hasher(Arc<Semaphore>);
impl Default for Hasher {
    fn default() -> Self {
        Hasher(Arc::new(Semaphore::new(AT_ONCE)))
    }
}
impl Hasher {
    /// Runs one at a time in each place. A place stays taken until its work is done, also when the visitor has left.
    async fn run<T: Send + 'static>(&self, work: impl FnOnce() -> Result<T, Fail> + Send + 'static) -> Result<T, Fail> {
        let place =
            tokio::time::timeout(PATIENCE, self.0.clone().acquire_owned()).await.map_err(|_| Fail::too_many())?.map_err(Fail::server)?;
        let done = tokio::task::spawn_blocking(move || {
            let _place = place;
            work()
        });
        done.await.map_err(|_| Fail::server("a password check stopped unexpectedly"))?
    }
    pub async fn hash(&self, vault: &Vault, password: String) -> Result<String, Fail> {
        let pepper = vault.pepper(true)?.ok_or_else(|| Fail::server("the key file is missing"))?;
        self.run(move || {
            let salt = secret::random::<16>()?;
            let sum = slow(&password, &salt, &pepper, COST)?;
            let [m, t, p] = COST;
            Ok(format!("argon2id.{m}.{t}.{p}.{}.{}", URL_SAFE_NO_PAD.encode(salt), URL_SAFE_NO_PAD.encode(sum)))
        })
        .await
    }
    /// `kept`: nothing for an address that nobody has. That takes as long as a wrong password.
    pub async fn fits(&self, vault: &Vault, password: String, kept: Option<String>) -> Result<bool, Fail> {
        // Without the key file no password fits any more. A new one by mail does then
        let pepper = vault.pepper(false)?;
        self.run(move || {
            let known = kept.as_deref().and_then(parts);
            let there = known.is_some() && pepper.is_some();
            let (cost, salt, sum) = known.unwrap_or((COST, vec![0; 16], vec![0; 32]));
            let now = slow(&password, &salt, &pepper.unwrap_or_default(), cost)?;
            let differ = now.iter().zip(&sum).fold(now.len() ^ sum.len(), |d, (a, b)| d | usize::from(a ^ b));
            Ok(there && differ == 0)
        })
        .await
    }
}
fn parts(kept: &str) -> Option<([u32; 3], Vec<u8>, Vec<u8>)> {
    let p: Vec<&str> = kept.split('.').collect();
    let ["argon2id", m, t, l, salt, sum] = p.as_slice() else { return None };
    let bytes = |s: &str| URL_SAFE_NO_PAD.decode(s).ok();
    Some(([m.parse().ok()?, t.parse().ok()?, l.parse().ok()?], bytes(salt)?, bytes(sum)?))
}
fn slow(password: &str, salt: &[u8], pepper: &[u8; 32], [m, t, p]: [u32; 3]) -> Result<[u8; 32], Fail> {
    let failed = |e: argon2::Error| Fail::server(format!("argon2: {e}"));
    let mut sum = [0; 32];
    let cost = Params::new(m, t, p, Some(sum.len())).map_err(failed)?;
    let argon = Argon2::new_with_secret(pepper, Algorithm::Argon2id, Version::V0x13, cost).map_err(failed)?;
    argon.hash_password_into(password.as_bytes(), salt, &mut sum).map_err(failed)?;
    Ok(sum)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn what_is_refused_and_why() {
        let weak = |p: &str| weak(&read(p), "eva.novak@example.com", "Eva Nováková");
        for (password, why) in [
            ("fourteen signs", "short"),
            ("aaaaaaaaaaaaaaaaaaaa", "repeated"),
            ("horse7horse7horse7", "repeated"),
            ("112211221122112", "repeated"),
            ("qwertyuiopasdfgh", "keyboard"),
            ("123456789012345", "keyboard"),
            ("abcdefghijklmnopqrstuvwxyz", "keyboard"),
            ("1qaz2wsx3edc4rfv", "keyboard"),
            ("eva.novak@example.com", "address"),
            ("Eva.Novak2025!!!", "address"),
            ("Svalo-svalo-2025", "svalo"),
            ("Eva Nováková 1990", "name"),
        ] {
            assert_eq!(weak(password), Some(why), "{password}");
        }
        assert_eq!(weak(&"x7Qk ".repeat(26)), Some("long"));
        for good in [
            "correct horse svalo battery",
            "Zelený traktor na kopci",
            "vK3#pq9!LmZ2wTe",
            "eva has seven green lamps",
            "日本語日本晴山川海空森林火水木金",
        ] {
            assert_eq!(weak(good), None, "{good}");
        }
    }
    #[test]
    fn leaked_ones_are_found_in_any_case() {
        assert_eq!(LEAKED.len() % PIECE, 0);
        assert!(LEAKED.as_chunks::<PIECE>().0.is_sorted());
        for p in ["iloveyousomuch", "correct horse svalo battery"] {
            assert!(!leaked(p));
        }
        assert_eq!(weak("CorrectHorseBatteryStaple", "a@b.cz", "A"), Some("leaked"));
    }
    #[tokio::test]
    async fn only_the_same_password_fits() {
        let folder = std::env::temp_dir().join(format!("svalo-password-{}", secret::id().unwrap()));
        std::fs::create_dir_all(&folder).unwrap();
        let (v, h) = (Vault::new(folder.join("svalo.key")), Hasher::default());
        let (one, two) = (read("Zelen\u{fd} traktor 7"), read("Zeleny\u{301} traktor 7"));
        let kept = h.hash(&v, one.clone()).await.unwrap();
        assert!(!kept.contains("traktor") && kept.starts_with("argon2id.19456.2.1."));
        assert_ne!(h.hash(&v, one.clone()).await.unwrap(), kept);
        assert!(h.fits(&v, two, Some(kept.clone())).await.unwrap(), "the same letters made in another way");
        assert!(!h.fits(&v, one.clone() + " ", Some(kept.clone())).await.unwrap());
        assert!(!h.fits(&v, one.clone(), None).await.unwrap());
        assert!(!h.fits(&v, one.clone(), Some("argon2id.19456.2.1..".into())).await.unwrap_or(false));
        std::fs::remove_file(folder.join("svalo.key")).unwrap();
        assert!(!h.fits(&v, one.clone(), Some(kept.clone())).await.unwrap(), "a stolen database alone is no help for guessing");
        h.hash(&v, one.clone()).await.unwrap();
        assert!(!h.fits(&v, one, Some(kept)).await.unwrap());
        std::fs::remove_dir_all(folder).unwrap();
    }
}
