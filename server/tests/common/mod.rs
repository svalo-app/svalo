//! A server in memory, people who use it, and a passkey that signs like a phone.
#![allow(dead_code, clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
use axum::{
    Router,
    body::Body,
    http::{HeaderMap, Request, StatusCode},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use http_body_util::BodyExt;
use p256::ecdsa::{Signature, SigningKey, signature::Signer};
pub use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, sync::Arc};
pub use svalo_server::{App, account, config::Config, shared::db::Db};
use tower::ServiceExt;

pub const ORIGIN: &str = "https://gym.example.com";
pub const AI_BACK: &str = "https://claude.ai/api/mcp/auth_callback";

pub struct Server {
    pub app: Arc<App>,
    router: Router,
}
pub fn config() -> Config {
    Config {
        origin: ORIGIN.parse().unwrap(),
        above: None,
        database: ":memory:".into(),
        listen: String::new(),
        catalog: None,
        web: None,
        ai_hosts: svalo_server::config::AI_ADDRESSES.split_whitespace().map(str::to_owned).collect(),
        shells: vec!["https://localhost".into()],
        hosted: false,
        gym_list: false,
        rules: None,
        open_reports: false,
        open_pictures: false,
        log_refused: false,
        hevy: None,
        mail: None,
        google: None,
        app_link: None,
        news: None,
        key_file: std::env::temp_dir().join(format!("svalo-test-{}.key", svalo_server::shared::secret::id().unwrap())),
    }
}
/// What the gym of these tests has.
const HAS: &str =
    "dumbbells bench barbell flat-rack rack kettlebells cable lat-seat row-seat single-handle hack-squat pull-up-bar dip-stand";
/// With one shared gym, which a real server begins without.
pub fn server() -> Server {
    server_with(config(), Db::in_memory().unwrap())
}
pub fn server_with(config: Config, db: Db) -> Server {
    server_of(App::new(config, db).unwrap())
}
pub fn server_of(app: Arc<App>) -> Server {
    let gym = json!({ "id": "hall", "name": "Iron Hall", "removed": false, "answers": HAS.split(' ').map(|p| (p, "here")).collect::<BTreeMap<_, _>>(), "bars": [
        { "id": "barbell", "part": "barbell", "kg": 20 }, { "id": "ez-bar", "part": "ez-bar", "kg": 10 }, { "id": "trap-bar", "part": "trap-bar", "kg": 25 }
    ] });
    let add = "INSERT INTO gyms SELECT 'hall', 1, ?1 WHERE NOT EXISTS (SELECT 1 FROM gyms)";
    app.db.now(|t| Ok(t.execute(add, [gym.to_string()])?)).unwrap();
    Server { router: svalo_server::router(app.clone()), app }
}

/// Removes a test's folder. Windows refuses that while a file in it is open, so on Linux this looks for open ones itself.
#[track_caller]
pub fn remove(folder: &std::path::Path) {
    if let Ok(open) = std::fs::read_dir("/proc/self/fd") {
        let left: Vec<_> = open.flatten().filter_map(|f| std::fs::read_link(f.path()).ok()).filter(|f| f.starts_with(folder)).collect();
        assert!(left.is_empty(), "still open: {left:?}");
    }
    std::fs::remove_dir_all(folder).unwrap();
}

pub struct Reply {
    pub status: StatusCode,
    pub headers: HeaderMap,
    pub text: String,
    pub bytes: Vec<u8>,
}
impl Reply {
    pub fn json(&self) -> Value {
        serde_json::from_str(&self.text).unwrap_or_else(|_| panic!("not JSON: {} {}", self.status, self.text))
    }
    #[track_caller]
    pub fn ok(&self) -> Value {
        assert!(self.status.is_success(), "{} {}", self.status, self.text);
        self.json()
    }
    #[track_caller]
    pub fn fails(&self, code: &str) -> Value {
        let v = self.json();
        assert_eq!(v["error"]["code"], code, "{} {}", self.status, self.text);
        assert!(!self.status.is_success());
        v
    }
}

impl Server {
    pub async fn raw(&self, method: &str, path: &str, headers: &[(&str, &str)], body: String) -> Reply {
        let mut r = Request::builder().method(method).uri(path);
        for (n, v) in headers {
            r = r.header(*n, *v);
        }
        let reply = self.router.clone().oneshot(r.body(Body::from(body)).unwrap()).await.unwrap();
        let (parts, body) = reply.into_parts();
        let bytes = body.collect().await.unwrap().to_bytes().to_vec();
        Reply { status: parts.status, headers: parts.headers, text: String::from_utf8_lossy(&bytes).into_owned(), bytes }
    }
    pub async fn send(&self, token: &str, method: &str, path: &str, body: Value) -> Reply {
        let bearer = format!("Bearer {token}");
        let mut h = vec![("content-type", "application/json"), ("x-svalo", "1")];
        if !token.is_empty() {
            h.push(("authorization", &bearer));
        }
        self.raw(method, path, &h, if body.is_null() { String::new() } else { body.to_string() }).await
    }
    /// Someone signed in, without the detour over a passkey.
    pub fn person(&self, name: &str) -> Person<'_> {
        let (id, token) = account::plain_person(&self.app.db, name).unwrap();
        Person { server: self, id, token }
    }
    pub fn sql(&self, sql: &str) {
        self.app.db.now(|t| Ok(t.execute_batch(sql)?)).unwrap();
    }
    pub fn count(&self, sql: &str) -> i64 {
        self.app.db.now(|t| Ok(t.query_row(sql, [], |r| r.get(0))?)).unwrap()
    }
    pub fn invite(&self, kind: &str, user: Option<&str>, owner: bool) -> String {
        let link = self
            .app
            .db
            .now(|t| {
                Ok(match user {
                    Some(id) => account::operator::recover(t, &self.app.config, id, true)?["link"].as_str().unwrap().to_owned(),
                    None => account::invite(t, &self.app.config, None, owner)?.0,
                })
            })
            .unwrap();
        assert_eq!(kind == "recover", user.is_some());
        link.split_once("#join=").unwrap().1.to_owned()
    }
    pub async fn mcp(&self, key: &str, method: &str, params: Value) -> Reply {
        let bearer = format!("Bearer {key}");
        self.raw(
            "POST",
            "/mcp",
            &[("content-type", "application/json"), ("authorization", &bearer), ("mcp-protocol-version", "2025-11-25")],
            json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }).to_string(),
        )
        .await
    }
    /// Calls a tool. Ok is its result, Err the reason it gave.
    pub async fn tool(&self, key: &str, name: &str, arguments: Value) -> Result<Value, String> {
        let r = self.mcp(key, "tools/call", json!({ "name": name, "arguments": arguments })).await.ok();
        let r = &r["result"];
        if r["isError"] == true {
            Err(r["content"][0]["text"].as_str().unwrap().into())
        } else {
            assert_eq!(r["content"][0]["text"].as_str().unwrap(), r["structuredContent"].to_string());
            Ok(r["structuredContent"].clone())
        }
    }
}

pub struct Person<'a> {
    pub server: &'a Server,
    pub id: String,
    pub token: String,
}
impl Person<'_> {
    pub async fn get(&self, path: &str) -> Reply {
        self.server.send(&self.token, "GET", path, Value::Null).await
    }
    pub async fn post(&self, path: &str, body: Value) -> Reply {
        self.server.send(&self.token, "POST", path, body).await
    }
    pub async fn send(&self, method: &str, path: &str, body: Value) -> Reply {
        self.server.send(&self.token, method, path, body).await
    }
    pub async fn sync(&self, cursor: Value, changes: Value) -> Value {
        self.post("/api/sync", json!({ "v": 1, "cursor": cursor, "changes": changes })).await.ok()
    }
    /// Saves one new record and returns its number.
    pub async fn save(&self, kind: &str, id: &str, base: i64, body: Value) -> i64 {
        let r = self.sync(Value::Null, json!([{ "kind": kind, "id": id, "base": base, "body": body }])).await;
        assert_eq!(r["results"][0]["ok"], true, "{r}");
        r["results"][0]["rev"].as_i64().unwrap()
    }
    pub async fn key(&self, history: bool) -> String {
        self.post("/api/ai/keys", json!({ "name": "Test AI", "history": history })).await.ok()["key"].as_str().unwrap().into()
    }
    /// The number of a client's template as this coach sees it.
    pub async fn number(&self, client: &str, template: &str) -> i64 {
        let all = self.get(&format!("/api/coach/clients/{client}/templates")).await.ok();
        all["templates"].as_array().unwrap().iter().find(|t| t["id"] == template).unwrap()["rev"].as_i64().unwrap()
    }
    /// Makes `coach` this person's coach and returns the id the coach uses.
    pub async fn coached_by(&self, coach: &Person<'_>, history: bool) -> String {
        let code = self.post("/api/coach/invites", json!({ "history": history })).await.ok()["code"].clone();
        coach.post("/api/coach/accept", json!({ "code": code })).await.ok()["id"].as_str().unwrap().into()
    }
}

pub fn template(id: &str, name: &str, exercises: &[&str]) -> Value {
    json!({ "id": id, "name": name, "items": exercises.iter().map(|e| json!({ "ex": e, "sets": 3 })).collect::<Vec<_>>() })
}
pub fn workout(id: &str, start: i64, exercise: &str) -> Value {
    json!({ "id": id, "name": "Upper", "start": start, "end": start + 3_600_000, "gym": "hall", "bodyKg": 81.5, "secretField": "private",
        "items": [{ "id": "i1", "ex": exercise, "coach": "slow", "sets": [{ "kg": 20, "n": 8, "done": start + 1 }, { "kg": 20, "n": 6, "rir": 1, "done": start + 2 }] }] })
}

/// A passkey in software. `tamper` lets tests lie about single things.
pub struct Passkey {
    key: SigningKey,
    pub id: Vec<u8>,
    pub user: Vec<u8>,
    pub counter: u32,
}
pub struct Lies<'a> {
    pub origin: &'a str,
    pub host: &'a str,
    pub flags: u8,
}
impl Default for Lies<'_> {
    fn default() -> Self {
        Lies { origin: ORIGIN, host: "gym.example.com", flags: 0x05 }
    }
} // present and verified

impl Passkey {
    pub fn new(seed: u8) -> Self {
        Passkey { key: SigningKey::from_slice(&[seed; 32]).unwrap(), id: vec![seed; 16], user: vec![], counter: 0 }
    }
    fn client_data(kind: &str, options: &Value, origin: &str) -> Vec<u8> {
        json!({ "type": kind, "challenge": options["challenge"], "origin": origin, "crossOrigin": false }).to_string().into_bytes()
    }
    pub fn create(&mut self, options: &Value, lies: &Lies) -> Value {
        self.user = B64.decode(options["user"]["id"].as_str().unwrap()).unwrap();
        let point = self.key.verifying_key().to_sec1_point(false);
        let mut auth = Sha256::digest(lies.host).to_vec();
        auth.push(lies.flags | 0x40);
        auth.extend(self.counter.to_be_bytes());
        auth.extend([0; 16]);
        auth.extend((self.id.len() as u16).to_be_bytes());
        auth.extend(&self.id);
        // COSE key: {1: 2, 3: -7, -1: 1, -2: x, -3: y}
        auth.extend([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]);
        auth.extend(point.x().unwrap());
        auth.extend([0x22, 0x58, 0x20]);
        auth.extend(point.y().unwrap());
        // {"fmt": "none", "attStmt": {}, "authData": …}
        let mut object = vec![0xa3, 0x63];
        object.extend(b"fmt");
        object.push(0x64);
        object.extend(b"none");
        object.push(0x67);
        object.extend(b"attStmt");
        object.extend([0xa0, 0x68]);
        object.extend(b"authData");
        object.push(0x59);
        object.extend((auth.len() as u16).to_be_bytes());
        object.extend(&auth);
        json!({ "id": B64.encode(&self.id), "rawId": B64.encode(&self.id), "type": "public-key", "clientExtensionResults": {}, "authenticatorAttachment": "platform",
            "response": { "clientDataJSON": B64.encode(Self::client_data("webauthn.create", options, lies.origin)), "attestationObject": B64.encode(object), "transports": ["internal"] } })
    }
    pub fn sign(&mut self, options: &Value, lies: &Lies) -> Value {
        let data = Self::client_data("webauthn.get", options, lies.origin);
        let mut auth = Sha256::digest(lies.host).to_vec();
        auth.push(lies.flags);
        auth.extend(self.counter.to_be_bytes());
        let mut signed = auth.clone();
        signed.extend(Sha256::digest(&data));
        let signature: Signature = self.key.sign(&signed);
        json!({ "id": B64.encode(&self.id), "rawId": B64.encode(&self.id), "type": "public-key", "clientExtensionResults": {},
            "response": { "clientDataJSON": B64.encode(data), "authenticatorData": B64.encode(auth), "signature": B64.encode(signature.to_der()), "userHandle": B64.encode(&self.user) } })
    }
    /// Joins and returns the session token.
    pub async fn join(&mut self, s: &Server, invite: &str, name: &str) -> Reply {
        let start = s.send("", "POST", "/api/join/start", json!({ "invite": invite, "name": name })).await;
        if !start.status.is_success() {
            return start;
        }
        let start = start.json();
        let credential = self.create(&start["options"], &Lies::default());
        s.send("", "POST", "/api/join/finish", json!({ "flow": start["flow"], "credential": credential, "device": "Phone", "token": true }))
            .await
    }
    pub async fn sign_in(&mut self, s: &Server, token: &str, lies: &Lies<'_>) -> Reply {
        let start = s.send("", "POST", "/api/signin/start", json!({})).await.ok();
        let credential = self.sign(&start["options"], lies);
        s.send(
            token,
            "POST",
            "/api/signin/finish",
            json!({ "flow": start["flow"], "credential": credential, "device": "Laptop", "token": true }),
        )
        .await
    }
}
