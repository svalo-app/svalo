//! Random codes. The database only ever holds their hashes, so a stolen copy of it lets nobody in.
use super::fail::Fail;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use sha2::{Digest, Sha256};

/// Digits and letters that are hard to mix up, 32 of them, so each random byte gives one without bias.
const CLEAR: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

pub fn random<const N: usize>() -> Result<[u8; N], Fail> {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).map_err(|e| Fail::server(format!("random numbers: {e}")))?;
    Ok(bytes)
}
/// 256 random bits. The prefix says what it is for and lets secret scanners find a leaked one.
pub fn token(prefix: &str) -> Result<String, Fail> {
    Ok(format!("{prefix}{}", URL_SAFE_NO_PAD.encode(random::<32>()?)))
}
/// An id that is not secret but should not be guessable either.
pub fn id() -> Result<String, Fail> {
    Ok(URL_SAFE_NO_PAD.encode(random::<12>()?))
}
/// Eight characters to type by hand: 32^8 = about 10^12 possibilities, for five minutes.
pub fn short_code() -> Result<String, Fail> {
    Ok(random::<8>()?.iter().filter_map(|b| CLEAR.get(usize::from(b & 31))).map(|c| char::from(*c)).collect())
}
/// What the person typed, with spaces, dashes and look-alike letters forgiven.
pub fn read_short_code(typed: &str) -> String {
    typed
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(20)
        .map(|c| match c.to_ascii_uppercase() {
            'O' => '0',
            'I' | 'L' => '1',
            c => c,
        })
        .collect()
}
pub fn hash(secret: &str) -> [u8; 32] {
    Sha256::digest(secret.as_bytes()).into()
}
/// The PKCE check of OAuth: the challenge is the hash of the verifier.
pub fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(hash(verifier))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn typed_codes() {
        assert_eq!(read_short_code(" 7k3p-oil9 "), "7K3P0119");
    }
    #[test]
    fn pkce_example_from_the_standard() {
        assert_eq!(challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }
    #[test]
    fn codes_differ() {
        let a = short_code().unwrap();
        assert_eq!(a.len(), 8);
        assert_eq!(read_short_code(&a), a);
        assert_ne!(token("x").unwrap(), token("x").unwrap());
    }
}
