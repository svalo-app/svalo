//! The only place that talks to Hevy. The key goes into one header, and never into a message or the log.
use crate::shared::{fail::Fail, outside};
use std::{sync::Arc, time::Duration};
use tokio::sync::Semaphore;
use ureq::{Agent, Error, Timeout, http::Response};
use url::Url;

const LONGEST: Duration = Duration::from_secs(15);
/// Together, whoever asks: each one holds a thread and up to `LARGEST` of memory.
const AT_ONCE: usize = 8;
const LARGEST: u64 = 4 << 20;

pub struct Client {
    agent: Agent,
    base: Option<Url>,
    slots: Arc<Semaphore>,
}
pub enum Call {
    Get(String),
    Put(String, String),
    Post(String, String),
}
/// How a call ended when it did not work out.
pub enum Ended {
    Key,
    Busy(Option<u64>),
    NotFound,
    Refused,
    /// Nothing reached Hevy.
    Unreached,
    /// Hevy may or may not have done it.
    Unsure,
}
impl Ended {
    pub fn fail(self) -> Fail {
        match self {
            Ended::Key => Fail::hevy_key(),
            Ended::Busy(seconds) => Fail::hevy_busy(seconds),
            Ended::NotFound => Fail::not_found(),
            Ended::Refused => Fail::hevy_refused(),
            Ended::Unreached | Ended::Unsure => Fail::hevy_down(),
        }
    }
}

impl Client {
    pub fn new(base: Option<Url>) -> Self {
        Client { agent: outside::agent(LONGEST), base, slots: Arc::new(Semaphore::new(AT_ONCE)) }
    }
    pub fn on(&self) -> bool {
        self.base.is_some()
    }
    /// Hevy's answer as it came, checked to be JSON.
    pub async fn call(&self, key: &str, call: Call) -> Result<String, Ended> {
        let slot = tokio::time::timeout(LONGEST, self.slots.clone().acquire_owned()).await;
        let (Ok(Ok(slot)), Some(base)) = (slot, &self.base) else { return Err(Ended::Busy(None)) };
        let (agent, key, start) = (self.agent.clone(), key.to_owned(), format!("{}v1/", base));
        tokio::task::spawn_blocking(move || {
            let _slot = slot;
            let json = "application/json";
            let answer = match call {
                Call::Get(path) => agent.get(start + &path).header("api-key", key).header("accept", json).call(),
                Call::Put(path, body) => agent.put(start + &path).header("api-key", key).header("content-type", json).send(body),
                Call::Post(path, body) => agent.post(start + &path).header("api-key", key).header("content-type", json).send(body),
            };
            read(answer.map_err(ended)?)
        })
        .await
        .unwrap_or(Err(Ended::Unsure))
    }
}
fn ended(e: Error) -> Ended {
    match e {
        Error::HostNotFound | Error::ConnectionFailed | Error::Tls(_) | Error::Rustls(_) => Ended::Unreached,
        Error::Timeout(Timeout::Resolve | Timeout::Connect) => Ended::Unreached,
        // Only this one: the other network errors can also come after the workout was sent
        Error::Io(e) if e.kind() == std::io::ErrorKind::ConnectionRefused => Ended::Unreached,
        _ => Ended::Unsure,
    }
}
fn read(mut r: Response<ureq::Body>) -> Result<String, Ended> {
    match r.status().as_u16() {
        200..=299 => {
            let text = r.body_mut().with_config().limit(LARGEST).read_to_string().map_err(|_| Ended::Unsure)?;
            serde_json::from_str::<serde::de::IgnoredAny>(&text).map_err(|_| Ended::Unsure)?;
            Ok(text)
        }
        401 | 403 => Err(Ended::Key),
        404 => Err(Ended::NotFound),
        429 => Err(Ended::Busy(r.headers().get("retry-after").and_then(|v| v.to_str().ok()?.trim().parse().ok()))),
        400..=499 => Err(Ended::Refused),
        status => {
            eprintln!("error: Hevy answered {status}");
            Err(Ended::Unsure)
        }
    }
}
