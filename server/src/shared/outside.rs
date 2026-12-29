//! How we talk to other servers: encrypted, briefly, and never on to where they send us.
use std::{sync::Arc, time::Duration};
use ureq::{
    Agent,
    tls::{RootCerts, TlsConfig},
};

#[allow(deprecated, reason = "ring has no protection against future quantum computers yet; the alternative needs more to build")]
pub fn encryption() -> Arc<rustls::crypto::CryptoProvider> {
    Arc::new(rustls::crypto::ring::default_provider())
}
pub fn agent(longest: Duration) -> Agent {
    let tls = TlsConfig::builder().root_certs(RootCerts::WebPki).unversioned_rustls_crypto_provider(encryption()).build();
    // Redirects are not followed: they could carry a key to another address
    Agent::config_builder()
        .tls_config(tls)
        .timeout_global(Some(longest))
        .max_redirects(0)
        .max_redirects_will_error(false)
        .http_status_as_error(false)
        .user_agent("Svalo")
        .build()
        .into()
}
