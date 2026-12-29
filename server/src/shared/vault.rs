//! Keeps other services' keys encrypted. The file with our own key lies beside the database and is not part of its backups,
//! so a stolen backup is useless for them. It does not help against someone who controls the running server.
use super::{db, fail::Fail, secret};
use aes_gcm::{
    Aes256Gcm, Nonce,
    aead::{Aead, KeyInit, Payload},
};
use sha2::{Digest, Sha256};
use std::{fs, io::Write, path::PathBuf};

const NONCE: usize = 12;

pub struct Vault(PathBuf);
impl Vault {
    pub fn new(file: PathBuf) -> Self {
        Vault(file)
    }
    fn key(&self) -> Result<Option<Aes256Gcm>, Fail> {
        match fs::read(&self.0) {
            Ok(k) => Aes256Gcm::new_from_slice(&k).map(Some).map_err(|_| Fail::server("the key file has the wrong length")),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(Fail::server(format!("the key file: {e}"))),
        }
    }
    /// Appears under its name complete or not at all, and never replaces one.
    fn make(&self) -> Result<(), Fail> {
        let half = self.0.with_extension(secret::id()?);
        let failed = |e: std::io::Error| Fail::server(format!("the key file: {e}"));
        db::private_file(&half).map_err(Fail::server)?;
        let mut f = fs::OpenOptions::new().write(true).open(&half).map_err(failed)?;
        f.write_all(&secret::random::<32>()?).and_then(|()| f.sync_all()).map_err(failed)?;
        let made = fs::hard_link(&half, &self.0);
        fs::remove_file(&half).map_err(failed)?;
        match made {
            Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => Err(failed(e)),
            _ => Ok(()),
        }
    }
    /// Mixed into passwords, so that a stolen database alone is no help for guessing them. `make`: also if there is no file yet.
    pub fn pepper(&self, make: bool) -> Result<Option<[u8; 32]>, Fail> {
        if make && self.key()?.is_none() {
            self.make()?;
        }
        if self.key()?.is_none() {
            return Ok(None);
        }
        let key = fs::read(&self.0).map_err(|e| Fail::server(format!("the key file: {e}")))?;
        Ok(Some(Sha256::new().chain_update(b"svalo passwords 1").chain_update(key).finalize().into()))
    }
    /// `owner` is bound into it, so it cannot be opened from another person's row.
    pub fn seal(&self, owner: &str, text: &str) -> Result<Vec<u8>, Fail> {
        if self.key()?.is_none() {
            self.make()?;
        }
        let key = self.key()?.ok_or_else(|| Fail::server("the key file is missing"))?;
        let nonce = secret::random::<NONCE>()?;
        let closed = key
            .encrypt(&Nonce::from(nonce), Payload { msg: text.as_bytes(), aad: owner.as_bytes() })
            .map_err(|_| Fail::server("encrypting failed"))?;
        Ok([nonce.as_slice(), &closed].concat())
    }
    /// Nothing if it cannot be opened, for example after moving to another machine without the key file.
    pub fn open(&self, owner: &str, sealed: &[u8]) -> Result<Option<String>, Fail> {
        let (Some(key), Some((nonce, closed))) = (self.key()?, sealed.split_first_chunk::<NONCE>()) else { return Ok(None) };
        Ok(key.decrypt(&Nonce::from(*nonce), Payload { msg: closed, aad: owner.as_bytes() }).ok().and_then(|b| String::from_utf8(b).ok()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn opens_only_for_its_owner_and_with_its_file() {
        let folder = std::env::temp_dir().join(format!("svalo-vault-{}", secret::id().unwrap()));
        fs::create_dir_all(&folder).unwrap();
        let v = Vault::new(folder.join("svalo.key"));
        assert_eq!(v.open("eva", &[0; 40]).unwrap(), None);
        let sealed = v.seal("eva", "my key").unwrap();
        assert!(!sealed.windows(6).any(|w| w == b"my key"));
        assert_eq!(v.open("eva", &sealed).unwrap().as_deref(), Some("my key"));
        assert_ne!(v.seal("eva", "my key").unwrap(), sealed);
        assert_eq!(v.open("petr", &sealed).unwrap(), None);
        let mut broken = sealed.clone();
        broken[20] ^= 1;
        assert_eq!(v.open("eva", &broken).unwrap(), None);
        assert_eq!(v.open("eva", &sealed[..5]).unwrap(), None);
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1, "nothing half-made stays");
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&fs::metadata(folder.join("svalo.key")).unwrap().permissions()) & 0o777, 0o600);
        fs::remove_file(folder.join("svalo.key")).unwrap();
        v.seal("eva", "new").unwrap();
        assert_eq!(v.open("eva", &sealed).unwrap(), None);
        fs::remove_dir_all(folder).unwrap();
    }
    /// Taken for a missing one, everybody would be told to connect again.
    #[test]
    fn a_key_file_that_cannot_be_read_is_an_error() {
        let folder = std::env::temp_dir().join(format!("svalo-vault-{}", secret::id().unwrap()));
        fs::create_dir_all(folder.join("svalo.key")).unwrap();
        let v = Vault::new(folder.join("svalo.key"));
        assert!(v.open("eva", &[0; 40]).is_err());
        assert!(v.seal("eva", "my key").is_err());
        fs::remove_dir(folder.join("svalo.key")).unwrap();
        fs::write(folder.join("svalo.key"), [1; 31]).unwrap();
        assert!(v.open("eva", &[0; 40]).is_err());
        fs::remove_dir_all(folder).unwrap();
    }
}
