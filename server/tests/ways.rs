//! E-mail with a code or a password, Google, and the Android app through the browser, against a stand-in for the mail service and one for
//! Google. Nothing here talks to a real one. The attackers: somebody with the password, with the mailbox, with the Google account,
//! with the unlocked phone, and somebody who sends links.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
#[path = "common/smtp.rs"]
mod smtp;
use axum::{
    Router,
    body::{Body, Bytes},
    extract::Request,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use common::*;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use svalo_server::{
    account::operator,
    config::{GoogleSettings, MailSettings},
    shared::{
        secret::{challenge, id},
        time::{DAY, now},
    },
};

const EVA: &str = "eva@example.com";
const GOOD: &str = "seven green lamps on a hill";
const NEXT: &str = "a purple boat under the bridge";

/// Mails that went out, and what Google says next.
struct World {
    s: Server,
    mails: Arc<Mutex<Vec<Value>>>,
    /// The mail service, where it is told to answer something else.
    post: smtp::Pretend,
    google: Arc<Mutex<Google>>,
}
#[derive(Default)]
struct Google {
    /// The person who is signed in there.
    sub: String,
    /// What is put in the place of the right claims.
    lies: Value,
    /// nonce and challenge by code
    rounds: HashMap<String, (String, String)>,
    asked: Vec<HashMap<String, String>>,
}
async fn listen(answer: impl Fn(String, String, Bytes) -> Response + Clone + Send + Sync + 'static) -> url::Url {
    let socket = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", socket.local_addr().unwrap()).parse().unwrap();
    let handler = move |r: Request<Body>| {
        let answer = answer.clone();
        async move {
            let (head, body) = r.into_parts();
            let body = http_body_util::BodyExt::collect(body).await.unwrap().to_bytes();
            let key = head.headers.get("api-key").and_then(|k| k.to_str().ok()).unwrap_or_default().to_owned();
            answer(format!("{} {}", head.method, head.uri), key, body)
        }
    };
    tokio::spawn(async move { axum::serve(socket, Router::new().fallback(handler)).await.unwrap() });
    url
}
/// On this machine, as `localhost`: what is encrypted has tests of its own in `smtp.rs`.
fn at(post: &smtp::Pretend) -> MailSettings {
    MailSettings {
        host: "localhost".into(),
        connect: post.listen(None),
        user: smtp::USER.into(),
        password: smtp::PASSWORD.into(),
        from: "svalo@example.com".into(),
        about: smtp::ABOUT.into(),
        codes: 200,
        trust: None,
    }
}
async fn world_with(change: impl FnOnce(&mut Config), db: Db) -> World {
    let (post, google) = (smtp::Pretend::default(), Arc::new(Mutex::new(Google::default())));
    let g = google.clone();
    let token = listen(move |to, _, body| {
        assert_eq!(to, "POST /token");
        let form: HashMap<String, String> = url::form_urlencoded::parse(&body).into_owned().collect();
        let mut g = g.lock().unwrap();
        g.asked.push(form.clone());
        let Some((nonce, proof)) = g.rounds.remove(&form["code"]) else { return StatusCode::BAD_REQUEST.into_response() };
        if challenge(&form["code_verifier"]) != proof || form["client_secret"] != "google-secret" {
            return StatusCode::BAD_REQUEST.into_response();
        }
        let mut claims =
            json!({ "iss": "https://accounts.google.com", "aud": "our-number", "nonce": nonce, "exp": now() / 1000 + 3600, "sub": g.sub });
        if let Some(lies) = g.lies.as_object() {
            claims.as_object_mut().unwrap().extend(lies.clone());
        }
        axum::Json(json!({ "access_token": "x", "id_token": format!("e30.{}.c2ln", B64.encode(claims.to_string())) })).into_response()
    })
    .await;
    let mut c = config();
    c.mail = Some(at(&post));
    c.google = Some(GoogleSettings {
        page: "https://accounts.google.com".parse().unwrap(),
        token,
        id: "our-number".into(),
        secret: "google-secret".into(),
    });
    c.app_link = Some("https://svalo.example/app".parse().unwrap());
    change(&mut c);
    World { s: server_with(c, db), mails: post.mails.clone(), post, google }
}
async fn world() -> World {
    world_with(|_| {}, Db::in_memory().unwrap()).await
}
fn token(r: &Value) -> String {
    r["token"].as_str().unwrap_or_else(|| panic!("no token: {r}")).to_owned()
}
impl World {
    /// The next mail to this address whose subject holds the words. They go out beside the answer.
    async fn mail(&self, to: &str, subject: &str) -> String {
        for _ in 0..300 {
            {
                let mut all = self.mails.lock().unwrap();
                let hit = all.iter().position(|m| m["to"][0]["email"] == to && m["subject"].as_str().unwrap().contains(subject));
                if let Some(n) = hit {
                    let m = all.remove(n);
                    assert_eq!(m["sender"]["email"], "svalo@example.com");
                    return m["textContent"].as_str().unwrap().to_owned();
                }
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("no mail to {to} about {subject}: {:?}", self.mails.lock().unwrap());
    }
    async fn code(&self, to: &str) -> String {
        code_in(&self.mail(to, "code").await)
    }
    /// Everything that was still on its way has arrived.
    async fn quiet(&self) -> Vec<String> {
        tokio::time::sleep(Duration::from_millis(150)).await;
        self.mails
            .lock()
            .unwrap()
            .drain(..)
            .map(|m| format!("{} {}", m["to"][0]["email"].as_str().unwrap(), m["subject"].as_str().unwrap()))
            .collect()
    }
    /// Somebody who joined with an address and a password.
    async fn joined(&self, name: &str, address: &str, password: &str) -> Person<'_> {
        let invite = self.s.invite("join", None, false);
        let ask = self.s.send("", "POST", "/api/join/mail", json!({ "invite": invite, "address": address })).await.ok();
        let code = self.code(address).await;
        let r = self
            .s
            .send(
                "",
                "POST",
                "/api/join/mail/finish",
                json!({ "flow": ask["flow"], "code": code, "name": name, "password": password, "device": "Phone", "token": true }),
            )
            .await
            .ok();
        self.quiet().await;
        Person { server: &self.s, id: r["me"]["id"].as_str().unwrap().into(), token: token(&r) }
    }
    async fn enter(&self, address: &str, password: &str, known: Option<&str>, token: &str) -> Reply {
        let body = json!({ "address": address, "password": password, "device": "Laptop", "known": known, "token": true });
        self.s.send(token, "POST", "/api/signin/password", body).await
    }
    fn at(&self, r: &Value) -> Person<'_> {
        Person { server: &self.s, id: r["me"]["id"].as_str().unwrap().into(), token: token(r) }
    }
    /// Asks for a new password from a device and sets it with the code from the mailbox.
    async fn reset(&self, address: &str, password: &str, token: &str) -> Reply {
        let ask = self.s.send(token, "POST", "/api/password/forgot", json!({ "address": address })).await.ok();
        let code = self.code(address).await;
        let body = json!({ "flow": ask["flow"], "code": code, "password": password, "device": "Tablet", "token": true });
        self.s.send(token, "POST", "/api/password/forgot/finish", body).await
    }
    /// A round through Google in one browser. Gives the ticket and the browser's cookie.
    async fn google(&self, person: &str, token: &str, start: Value) -> (String, String) {
        let (state, cookie, code) = self.at_google(person, token, start).await;
        let r = self.back(&state, &cookie, &code).await;
        (r.strip_prefix(&format!("{ORIGIN}/#google=")).unwrap().to_owned(), cookie)
    }
    async fn at_google(&self, person: &str, token: &str, start: Value) -> (String, String, String) {
        let r = self.s.send(token, "POST", "/api/google/start", start).await;
        let url: url::Url = r.ok()["url"].as_str().unwrap().parse().unwrap();
        let q: HashMap<String, String> = url.query_pairs().into_owned().collect();
        assert_eq!((url.host_str(), url.path()), (Some("accounts.google.com"), "/o/oauth2/v2/auth"));
        assert_eq!((q["scope"].as_str(), q["prompt"].as_str(), q["code_challenge_method"].as_str()), ("openid", "select_account", "S256"));
        assert_eq!(q["redirect_uri"], format!("{ORIGIN}/api/google/back"));
        let cookie = r.headers["set-cookie"].to_str().unwrap().to_owned();
        assert!(
            cookie.starts_with("__Host-svalo-google=") && cookie.ends_with("; Path=/; HttpOnly; SameSite=Lax; Max-Age=600; Secure"),
            "{cookie}"
        );
        let code = id().unwrap();
        let mut g = self.google.lock().unwrap();
        g.sub = person.into();
        g.rounds.insert(code.clone(), (q["nonce"].clone(), q["code_challenge"].clone()));
        (q["state"].clone(), cookie.split(';').next().unwrap().to_owned(), code)
    }
    async fn back(&self, state: &str, cookie: &str, code: &str) -> String {
        let r = self.s.raw("GET", &format!("/api/google/back?state={state}&code={code}"), &[("cookie", cookie)], String::new()).await;
        assert_eq!(r.status, StatusCode::SEE_OTHER);
        r.headers["location"].to_str().unwrap().to_owned()
    }
    async fn finish(&self, (ticket, cookie): &(String, String), token: &str, more: Value) -> Reply {
        let mut body = json!({ "ticket": ticket, "device": "Browser", "token": true });
        body.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        let bearer = format!("Bearer {token}");
        let mut h = vec![("content-type", "application/json"), ("x-svalo", "1"), ("cookie", cookie.as_str())];
        if !token.is_empty() {
            h.push(("authorization", &bearer));
        }
        self.s.raw("POST", "/api/google/finish", &h, body.to_string()).await
    }
    async fn by_google(&self, person: &str, token: &str) -> Reply {
        let round = self.google(person, token, json!({ "what": "signin" })).await;
        self.finish(&round, token, json!({})).await
    }
    async fn add_google(&self, p: &Person<'_>, person: &str) -> Reply {
        let round = self.google(person, &p.token, json!({ "what": "add" })).await;
        self.finish(&round, &p.token, json!({})).await
    }
}
fn code_in(mail: &str) -> String {
    mail.lines().find_map(|l| l.strip_prefix("    ")).unwrap_or_else(|| panic!("no code in {mail}")).to_owned()
}
fn spare(seed: u8) -> String {
    B64.encode([seed; 32])
}
/// Time passes for what is new and what waits.
fn days(s: &Server, n: i64) {
    let ms = n * DAY;
    s.sql(&format!(
        "UPDATE returns SET at = at - {ms}, until = until - {ms}; UPDATE later SET at = at - {ms}, due = due - {ms};
         UPDATE emails_before SET until = until - {ms}; UPDATE emails SET shut = max(0, shut - {ms}); UPDATE googles SET shut = max(0, shut - {ms})"
    ));
}
async fn returns(p: &Person<'_>) -> Vec<(String, bool)> {
    let me = p.get("/api/me").await.ok();
    me["returns"].as_array().unwrap().iter().map(|r| (r["how"].as_str().unwrap().to_owned(), r["refused"] == true)).collect()
}
async fn refuse_all(p: &Person<'_>) {
    let me = p.get("/api/me").await.ok();
    let id = me["returns"].as_array().unwrap().iter().find(|r| r["refused"] == false).unwrap()["id"].as_str().unwrap().to_owned();
    p.post(&format!("/api/returns/{id}/refuse"), json!({})).await.ok();
}

// ---- off until somebody sets it up

#[tokio::test]
async fn without_settings_none_of_it_is_there() {
    let s = server();
    assert_eq!(
        s.send("", "GET", "/api/ways", Value::Null).await.ok(),
        json!({ "mail": false, "password": false, "google": false, "app": false })
    );
    let eva = s.person("Eva");
    let c = challenge("x");
    for (path, body) in [
        ("/api/join/mail", json!({ "invite": "x", "address": EVA })),
        ("/api/signin/password", json!({ "address": EVA, "password": GOOD, "device": "x" })),
        ("/api/signin/mail", json!({ "address": EVA })),
        ("/api/signin/mail/finish", json!({ "flow": "x", "code": "x", "device": "x" })),
        ("/api/password/forgot", json!({ "address": EVA })),
        ("/api/email", json!({ "address": EVA })),
        ("/api/password", json!({ "password": GOOD })),
        ("/api/google/start", json!({ "what": "signin" })),
        ("/api/google/finish", json!({ "ticket": "x", "device": "x" })),
        ("/api/app/start", json!({ "challenge": c })),
        ("/api/app/let-in", json!({ "challenge": c })),
        ("/api/app/finish", json!({ "code": "x", "secret": "x", "device": "x" })),
    ] {
        eva.post(path, body).await.fails("not_found");
    }
    eva.get("/api/google/back?state=x&code=x").await.fails("not_found");
    let w = world().await;
    assert_eq!(
        w.s.send("", "GET", "/api/ways", Value::Null).await.ok(),
        json!({ "mail": true, "password": true, "google": true, "app": true })
    );
}

// ---- joining

#[tokio::test]
async fn joining_with_an_address_and_a_password() {
    let w = world().await;
    let invite = w.s.invite("join", None, false);
    let ask = |address: &str| {
        let (invite, address) = (invite.clone(), address.to_owned());
        let w = &w;
        async move { w.s.send("", "POST", "/api/join/mail", json!({ "invite": invite, "address": address })).await }
    };
    ask("not an address").await.fails("invalid");
    w.s.send("", "POST", "/api/join/mail", json!({ "invite": "wrong", "address": EVA })).await.fails("forbidden");
    let asked = ask(" Eva@Example.com ").await.ok();
    let mail = w.mail(EVA, "code").await;
    assert!(mail.contains("give this code to nobody") && !mail.contains("http"));
    let finish = |code: String, password: &str| {
        let body = json!({ "flow": asked["flow"], "code": code, "name": "Eva", "password": password, "device": "Phone", "token": true });
        let w = &w;
        async move { w.s.send("", "POST", "/api/join/mail/finish", body).await }
    };
    finish("00000000".into(), GOOD).await.fails("forbidden");
    let code = code_in(&mail);
    for (password, why) in
        [("short", "short"), ("eva@example.com!", "address"), ("CorrectHorseBatteryStaple", "leaked"), ("Eva Eva Eva 12345", "address")]
    {
        assert_eq!(finish(code.clone(), password).await.fails("weak_password")["error"]["why"], why, "{password}");
    }
    // the refused ones used nothing up. Typed in small letters and without the dash it fits as well
    let r = finish(code.to_lowercase().replace('-', " "), GOOD).await.ok();
    assert_eq!((&r["me"]["name"], &r["me"]["email"]["address"], &r["me"]["returns"]), (&json!("Eva"), &json!(EVA), &json!([])));
    assert!(r["me"]["password"]["created"].is_i64() && !r.to_string().contains("argon2"));
    finish(code, GOOD).await.fails("forbidden");
    assert_eq!(w.quiet().await, [format!("{EVA} This address belongs to your Svalo now")]);
    ask(EVA).await.fails("forbidden");

    // somebody who asks with a known address learns nothing, the owner of the address does
    let other = w.s.invite("join", None, false);
    let asked = w.s.send("", "POST", "/api/join/mail", json!({ "invite": other, "address": EVA })).await.ok();
    assert!(asked["flow"].is_string() && asked["expires"].is_i64());
    assert!(!w.mail(EVA, "has a Svalo account already").await.contains("    "));
    // a link to get back in is no invite
    let back = w.s.invite("recover", r["me"]["id"].as_str(), false);
    w.quiet().await;
    w.s.send("", "POST", "/api/join/mail", json!({ "invite": back, "address": "x@example.com" })).await.fails("invalid");
    assert!(w.quiet().await.is_empty());
}
#[tokio::test]
async fn a_code_has_five_tries_and_belongs_to_the_device_that_asked() {
    let w = world().await;
    w.joined("Eva", EVA, GOOD).await;
    let ask = w.s.send("", "POST", "/api/password/forgot", json!({ "address": EVA })).await.ok();
    let code = w.code(EVA).await;
    let with = |flow: Value, code: String| {
        let w = &w;
        async move {
            w.s.send(
                "",
                "POST",
                "/api/password/forgot/finish",
                json!({ "flow": flow, "code": code, "password": NEXT, "device": "x", "token": true }),
            )
            .await
        }
    };
    // the code alone, as somebody who sees the mail has it
    let own = w.s.send("", "POST", "/api/password/forgot", json!({ "address": "nobody@example.com" })).await.ok();
    with(own["flow"].clone(), code.clone()).await.fails("forbidden");
    with(json!("guessed"), code.clone()).await.fails("forbidden");
    for _ in 0..5 {
        with(ask["flow"].clone(), "AAAAAAAA".into()).await.fails("forbidden");
    }
    with(ask["flow"].clone(), code).await.fails("forbidden");
    // a code for one thing is none for another
    let ask = w.s.send("", "POST", "/api/password/forgot", json!({ "address": EVA })).await.ok();
    let code = w.code(EVA).await;
    let invite = json!({ "flow": ask["flow"], "code": code, "name": "Mallory", "password": NEXT, "device": "x", "token": true });
    w.s.send("", "POST", "/api/join/mail/finish", invite).await.fails("forbidden");
}
#[tokio::test]
async fn an_answer_that_got_lost_can_be_asked_for_again() {
    let w = world().await;
    let invite = w.s.invite("join", None, false);
    let ask = w.s.send("", "POST", "/api/join/mail", json!({ "invite": invite, "address": EVA })).await.ok();
    let body = json!({ "flow": ask["flow"], "code": w.code(EVA).await, "name": "Eva", "password": GOOD, "device": "Phone", "token": true })
        .to_string();
    let key = "k".repeat(40);
    let h = [("content-type", "application/json"), ("x-svalo", "1"), ("idempotency-key", key.as_str())];
    let one = w.s.raw("POST", "/api/join/mail/finish", &h, body.clone()).await.ok();
    let two = w.s.raw("POST", "/api/join/mail/finish", &h, body.clone()).await.ok();
    assert_eq!(one["me"]["id"], two["me"]["id"]);
    assert_eq!((w.s.count("SELECT count(*) FROM users"), w.s.count("SELECT count(*) FROM sessions")), (1, 1));
    w.s.send(&token(&one), "GET", "/api/me", Value::Null).await.fails("signed_out");
    w.s.send(&token(&two), "GET", "/api/me", Value::Null).await.ok();
    w.s.raw("POST", "/api/join/mail/finish", &h[..2], body).await.fails("forbidden");
}

/// Many at once are no more than one after another.
#[tokio::test(flavor = "multi_thread")]
async fn a_code_is_used_once_and_guessed_five_times_also_all_at_once() {
    let w = Arc::new(world().await);
    let invite = w.s.invite("join", None, false);
    let ask = w.s.send("", "POST", "/api/join/mail", json!({ "invite": invite, "address": EVA })).await.ok();
    let code = w.code(EVA).await;
    let all = |code: String| {
        let (w, flow) = (w.clone(), ask["flow"].clone());
        tokio::spawn(async move {
            let body = json!({ "flow": flow, "code": code, "name": "Eva", "password": GOOD, "device": "x", "token": true });
            w.s.send("", "POST", "/api/join/mail/finish", body).await.status.as_u16()
        })
    };
    let mut done = vec![];
    for r in [all(code.clone()), all(code.clone()), all(code.clone())] {
        done.push(r.await.unwrap());
    }
    done.sort_unstable();
    assert_eq!((done, w.s.count("SELECT count(*) FROM users")), (vec![200, 403, 403], 1));
    w.quiet().await;
    let ask = w.s.send("", "POST", "/api/password/forgot", json!({ "address": EVA })).await.ok();
    let code = w.code(EVA).await;
    let tries: Vec<_> = (0..12)
        .map(|_| {
            let (w, flow) = (w.clone(), ask["flow"].clone());
            tokio::spawn(async move {
                let body = json!({ "flow": flow, "code": "AAAAAAAA", "password": NEXT, "device": "x" });
                w.s.send("", "POST", "/api/password/forgot/finish", body).await.fails("forbidden");
            })
        })
        .collect();
    for t in tries {
        t.await.unwrap();
    }
    let body = json!({ "flow": ask["flow"], "code": code, "password": NEXT, "device": "x" });
    w.s.send("", "POST", "/api/password/forgot/finish", body).await.fails("forbidden");
}

// ---- the password

#[tokio::test]
async fn nobody_learns_whether_an_address_is_known() {
    let w = world().await;
    w.joined("Eva", EVA, GOOD).await;
    let (a, b) = (w.enter(EVA, NEXT, None, "").await, w.enter("nobody@example.com", NEXT, None, "").await);
    assert_eq!((a.status, &a.text), (b.status, &b.text));
    a.fails("forbidden");
    let (a, b) = (
        w.s.send("", "POST", "/api/password/forgot", json!({ "address": EVA })).await.ok(),
        w.s.send("", "POST", "/api/password/forgot", json!({ "address": "nobody@example.com" })).await.ok(),
    );
    assert_eq!(a.as_object().unwrap().keys().collect::<Vec<_>>(), b.as_object().unwrap().keys().collect::<Vec<_>>());
    assert_eq!(w.quiet().await, [format!("{EVA} Svalo verification code for a new password")]);
    // the limit is the same for both as well, and stands before the slow part
    for address in [EVA, "nobody@example.com"] {
        w.s.sql("SELECT 1");
        w.s.app.days.count(format!("password {address}"), 1).ok();
        for _ in 0..100 {
            w.s.app.days.add(format!("password {address}"));
        }
        w.enter(address, GOOD, None, "").await.fails("too_many");
    }
}
#[tokio::test]
async fn a_password_on_a_strange_device_is_new_and_on_a_known_one_not() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    let known = eva.post("/api/known", json!({})).await.ok()["known"].as_str().unwrap().to_owned();
    let thief = w.at(&w.enter(EVA, GOOD, None, "").await.ok());
    let mail = w.mail(EVA, "New sign-in").await;
    assert!(mail.contains("with your password") && mail.contains("Laptop"));
    assert_eq!(returns(&eva).await, [("password".into(), false)]);
    for (method, path, body) in [
        ("DELETE", "/api/me", Value::Null),
        ("DELETE", "/api/email", Value::Null),
        ("POST", "/api/email", json!({ "address": "thief@example.com" })),
        ("POST", "/api/password", json!({ "password": NEXT })),
        ("POST", "/api/google/start", json!({ "what": "add" })),
    ] {
        thief.send(method, path, body).await.fails("new_sign_in");
    }
    // the same way once more proves nothing new, and it does not open the older device either
    w.enter(EVA, GOOD, None, &thief.token).await.ok();
    assert_eq!(returns(&thief).await.len(), 1);

    // the person signs out and in again on a phone that is known
    eva.post("/api/signout", json!({})).await.ok();
    w.quiet().await;
    let eva = w.at(&w.enter(EVA, GOOD, Some(&known), "").await.ok());
    assert!(eva.get("/api/me").await.ok()["returns"][0]["mine"] == false && w.quiet().await.is_empty());
    eva.post("/api/invites", json!({})).await.fails("forbidden"); // not for members here, but not as somebody new
    // and says that it wasn't them: the password goes too, because somebody knows it
    w.enter(EVA, GOOD, None, "").await.ok();
    refuse_all(&eva).await;
    thief.get("/api/me").await.fails("signed_out");
    w.enter(EVA, GOOD, None, "").await.fails("forbidden");
    assert_eq!(w.s.count("SELECT count(*) FROM sessions"), 1, "the second visit with it ended as well");
    let me = eva.get("/api/me").await.ok();
    assert_eq!((&me["password"], &me["email"]["address"]), (&Value::Null, &json!(EVA)));
}
#[tokio::test]
async fn the_mark_of_a_known_device_opens_nothing_and_ends_with_the_device() {
    let w = world().await;
    let (eva, petr) = (w.joined("Eva", EVA, GOOD).await, w.joined("Petr", "petr@example.com", NEXT).await);
    let mark = |p: &Person| {
        let (s, token) = (&w.s, p.token.clone());
        async move { s.send(&token, "POST", "/api/known", json!({})).await.ok()["known"].as_str().unwrap().to_owned() }
    };
    let known = mark(&eva).await;
    w.s.send(&known, "GET", "/api/me", Value::Null).await.fails("signed_out");
    w.enter(EVA, NEXT, Some(&known), "").await.fails("forbidden");
    // Petr's mark is no mark for Eva
    let r = w.enter(EVA, GOOD, Some(&mark(&petr).await), "").await.ok();
    assert_eq!(r["me"]["returns"][0]["mine"], true);
    // sent away by the person: strange from then on
    w.s.sql("DELETE FROM returns");
    let second = w.at(&w.enter(EVA, GOOD, Some(&known), "").await.ok());
    let id =
        w.s.app.db.now(|t| Ok(t.query_row("SELECT session FROM known WHERE user = ?1", [&eva.id], |r| r.get::<_, String>(0))?)).unwrap();
    eva.send("DELETE", &format!("/api/devices/{id}"), Value::Null).await.ok();
    second.get("/api/me").await.fails("signed_out");
    assert_eq!(w.enter(EVA, GOOD, Some(&known), "").await.ok()["me"]["returns"][0]["mine"], true);
}
#[tokio::test]
async fn a_mark_lasts_as_long_as_the_device_is_used_and_180_days_more() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    let known = w.mark(&eva).await;
    let pass = |n: i64| w.s.sql(&format!("UPDATE known SET used = used - {0}; UPDATE sessions SET used = used - {0}", n * DAY));
    // in use for most of a year, then signed out for a while
    for _ in 0..3 {
        pass(100);
        eva.get("/api/me").await.ok();
    }
    eva.post("/api/signout", json!({})).await.ok();
    pass(100);
    w.s.app.tidy().await;
    let eva = w.at(&w.enter(EVA, GOOD, Some(&known), "").await.ok());
    assert!(returns(&eva).await.is_empty());
    // nobody else's mark is renewed by that
    let petr = w.joined("Petr", "petr@example.com", NEXT).await;
    w.mark(&petr).await;
    pass(100);
    eva.get("/api/me").await.ok();
    assert_eq!(w.s.count(&format!("SELECT count(*) FROM known WHERE used < {}", now() - 99 * DAY)), 1);
    // too long ago
    petr.get("/api/me").await.ok();
    eva.post("/api/signout", json!({})).await.ok();
    pass(100);
    petr.get("/api/me").await.ok();
    pass(81);
    w.s.app.tidy().await;
    assert_eq!(w.s.count("SELECT count(*) FROM known"), 1);
    assert_eq!(returns(&w.at(&w.enter(EVA, GOOD, Some(&known), "").await.ok())).await.len(), 1);
}
#[tokio::test]
async fn a_strangers_tries_never_lock_out_a_known_device() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    let known = eva.post("/api/known", json!({})).await.ok()["known"].as_str().unwrap().to_owned();
    for _ in 0..150 {
        w.s.app.days.add(format!("password {EVA}"));
    }
    w.enter(EVA, GOOD, None, "").await.fails("too_many");
    w.enter(EVA, GOOD, Some(&known), "").await.ok();
    w.enter(EVA, GOOD, None, &eva.token).await.ok();
}
#[tokio::test]
async fn typing_the_password_confirms_for_ten_minutes() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    w.s.sql("UPDATE sessions SET passkey_at = 1");
    eva.post("/api/password", json!({ "password": NEXT })).await.fails("confirm");
    let r = w.enter(EVA, GOOD, None, &eva.token).await.ok();
    assert!(r.get("token").is_none() && r["me"]["returns"] == json!([]));
    eva.post("/api/password", json!({ "password": GOOD })).await.ok();
    assert!(w.quiet().await.contains(&format!("{EVA} Your Svalo password was changed")));
    // somebody else's password signs in, it confirms nothing
    w.joined("Petr", "petr@example.com", NEXT).await;
    let r = w.enter("petr@example.com", NEXT, None, &eva.token).await.ok();
    assert_eq!(r["me"]["name"], "Petr");
}
#[tokio::test]
async fn an_owners_steps_ask_for_a_passkey_or_the_spare_key() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    w.s.sql("UPDATE users SET owner = 1");
    for (method, path, body) in
        [("GET", "/api/server", Value::Null), ("GET", "/api/feedback/all", Value::Null), ("POST", "/api/invites", json!({}))]
    {
        assert_eq!(eva.send(method, path, body).await.fails("confirm")["error"]["with"], "passkey", "{path}");
    }
    let code = eva.post("/api/pair", json!({})).await.ok()["code"].clone();
    let paired = token(&w.s.send("", "POST", "/api/pair/finish", json!({ "code": code, "device": "Other", "token": true })).await.ok());
    assert_eq!(w.s.send(&paired, "GET", "/api/server", Value::Null).await.fails("confirm")["error"]["with"], "passkey");
    eva.post("/api/spare-key", json!({ "value": spare(1) })).await.ok();
    w.s.send(&eva.token, "POST", "/api/signin/key", json!({ "value": spare(1), "device": "x" })).await.ok();
    eva.get("/api/server").await.ok();
    eva.post("/api/invites", json!({})).await.ok();
    // the password typed again keeps the pages open, but makes no invite
    w.enter(EVA, GOOD, None, &eva.token).await.ok();
    eva.get("/api/server").await.ok();
    eva.post("/api/invites", json!({})).await.fails("confirm");
}

// ---- a code by mail, each time

impl World {
    /// Somebody who joined with nothing but an address.
    async fn joined_by_code(&self, name: &str, address: &str) -> Person<'_> {
        let invite = self.s.invite("join", None, false);
        let ask = self.s.send("", "POST", "/api/join/mail", json!({ "invite": invite, "address": address })).await.ok();
        let body = json!({ "flow": ask["flow"], "code": self.code(address).await, "name": name, "device": "Phone", "token": true });
        let r = self.s.send("", "POST", "/api/join/mail/finish", body).await.ok();
        self.quiet().await;
        self.at(&r)
    }
    async fn ask_code(&self, address: &str, known: Option<&str>, token: &str) -> Value {
        // Each time from another house: what one visitor may ask for has a test of its own
        let house = format!("10.9.0.{}", self.s.app.days.add("houses".into()));
        let bearer = format!("Bearer {token}");
        let mut h = vec![("content-type", "application/json"), ("x-svalo", "1"), ("x-forwarded-for", house.as_str())];
        if !token.is_empty() {
            h.push(("authorization", &bearer));
        }
        let body = json!({ "address": address, "known": known }).to_string();
        self.s.raw("POST", "/api/signin/mail", &h, body).await.ok()["flow"].clone()
    }
    async fn type_code(&self, flow: &Value, code: &str, known: Option<&str>, token: &str) -> Reply {
        let body = json!({ "flow": flow, "code": code, "device": "Laptop", "known": known, "token": true });
        self.s.send(token, "POST", "/api/signin/mail/finish", body).await
    }
    async fn by_code(&self, address: &str, known: Option<&str>, token: &str) -> Reply {
        let flow = self.ask_code(address, known, token).await;
        let code = self.code(address).await;
        self.type_code(&flow, &code, known, token).await
    }
    async fn mark(&self, p: &Person<'_>) -> String {
        p.post("/api/known", json!({})).await.ok()["known"].as_str().unwrap().to_owned()
    }
}
#[tokio::test]
async fn somebody_with_nothing_but_an_address() {
    let w = world().await;
    let eva = w.joined_by_code("Eva", EVA).await;
    let me = eva.get("/api/me").await.ok();
    assert_eq!((&me["password"], &me["passkeys"], &me["email"]["address"]), (&Value::Null, &json!([]), &json!(EVA)));
    w.enter(EVA, GOOD, None, "").await.fails("forbidden");
    // it is their only way
    eva.send("DELETE", "/api/email", Value::Null).await.fails("invalid");
    let known = w.mark(&eva).await;
    eva.post("/api/signout", json!({})).await.ok();
    // in again on the same device: nothing new, and no warning
    let flow = w.ask_code(" EVA@example.com", Some(&known), "").await;
    let mail = w.mail(EVA, "Svalo verification code to sign in").await;
    assert!(mail.contains("ten minutes") && mail.contains("only on the device that asked") && !mail.contains("http"), "{mail}");
    let r = w.type_code(&flow, &code_in(&mail).to_lowercase().replace('-', ""), Some(&known), "").await.ok();
    let eva = w.at(&r);
    assert!(returns(&eva).await.is_empty() && w.quiet().await.is_empty());
    // on another one it is, and the older one hears of it
    let other = w.at(&w.by_code(EVA, None, "").await.ok());
    assert_eq!((returns(&other).await, returns(&eva).await.len()), (vec![("mail".into(), false)], 1));
    assert!(w.mail(EVA, "New sign-in").await.contains("with a code from this mailbox"));
    other.post("/api/email", json!({ "address": "thief@example.com" })).await.fails("new_sign_in");
    other.send("DELETE", "/api/me", Value::Null).await.fails("new_sign_in");
    // more of the same mailbox proves nothing
    w.by_code(EVA, None, &other.token).await.ok();
    assert_eq!(returns(&other).await.len(), 1);
    days(&w.s, 7);
    w.s.app.tidy().await;
    assert!(returns(&other).await.is_empty());
}
#[tokio::test]
async fn a_sign_in_code_works_ten_minutes_once_and_only_where_it_was_asked_for() {
    let w = world().await;
    w.joined_by_code("Eva", EVA).await;
    let asked = w.s.send("", "POST", "/api/signin/mail", json!({ "address": EVA })).await.ok();
    let left = asked["expires"].as_i64().unwrap() - now();
    assert!((9 * 60_000..=10 * 60_000).contains(&left), "{left}");
    let code = w.code(EVA).await;
    // the code alone, as somebody has it who looks over a shoulder, with a round of their own
    let own = w.ask_code("nobody@example.com", None, "").await;
    w.type_code(&own, &code, None, "").await.fails("forbidden");
    w.type_code(&json!("guessed"), &code, None, "").await.fails("forbidden");
    // it is no code for anything else, and others are none for this
    let body = json!({ "flow": asked["flow"], "code": code, "password": NEXT, "device": "x" });
    w.s.send("", "POST", "/api/password/forgot/finish", body).await.fails("forbidden");
    w.type_code(&asked["flow"], &code, None, "").await.ok();
    w.type_code(&asked["flow"], &code, None, "").await.fails("forbidden");
    w.quiet().await;
    let forgot = w.s.send("", "POST", "/api/password/forgot", json!({ "address": EVA })).await.ok();
    let code = w.code(EVA).await;
    w.type_code(&forgot["flow"], &code, None, "").await.fails("forbidden");
    // five tries, also with the right one after them
    let flow = w.ask_code(EVA, None, "").await;
    let code = w.code(EVA).await;
    for _ in 0..5 {
        w.type_code(&flow, "AAAAAAAA", None, "").await.fails("forbidden");
    }
    w.type_code(&flow, &code, None, "").await.fails("forbidden");
}
#[tokio::test(flavor = "multi_thread")]
async fn a_sign_in_code_opens_one_door_also_all_at_once_and_a_lost_answer_the_same() {
    let w = Arc::new(world().await);
    w.joined_by_code("Eva", EVA).await;
    let flow = w.ask_code(EVA, None, "").await;
    let code = w.code(EVA).await;
    let all: Vec<_> = (0..6)
        .map(|_| {
            let (w, flow, code) = (w.clone(), flow.clone(), code.clone());
            tokio::spawn(async move { w.type_code(&flow, &code, None, "").await.status.as_u16() })
        })
        .collect();
    let mut done = vec![];
    for one in all {
        done.push(one.await.unwrap());
    }
    done.sort_unstable();
    assert_eq!((done, w.s.count("SELECT count(*) FROM sessions")), (vec![200, 403, 403, 403, 403, 403], 2));
    w.quiet().await;
    let flow = w.ask_code(EVA, None, "").await;
    let body = json!({ "flow": flow, "code": w.code(EVA).await, "device": "Tablet", "token": true }).to_string();
    let key = "k".repeat(40);
    let h = [("content-type", "application/json"), ("x-svalo", "1"), ("idempotency-key", key.as_str())];
    let one = w.s.raw("POST", "/api/signin/mail/finish", &h, body.clone()).await.ok();
    let two = w.s.raw("POST", "/api/signin/mail/finish", &h, body.clone()).await.ok();
    assert_eq!(w.s.count("SELECT count(*) FROM sessions"), 3);
    w.s.send(&token(&one), "GET", "/api/me", Value::Null).await.fails("signed_out");
    w.s.send(&token(&two), "GET", "/api/me", Value::Null).await.ok();
    w.s.raw("POST", "/api/signin/mail/finish", &h[..2], body).await.fails("forbidden");
}
#[tokio::test]
async fn asking_for_a_code_tells_nobody_whether_an_address_is_known() {
    let w = world().await;
    w.joined_by_code("Eva", EVA).await;
    let mut answers = vec![];
    for address in [EVA, "nobody@example.com"] {
        let r = w.s.send("", "POST", "/api/signin/mail", json!({ "address": address })).await;
        let (a, mut names) = (r.ok(), vec![]);
        names.extend(a.as_object().unwrap().keys().cloned());
        let wrong = w.type_code(&a["flow"], "AAAAAAAA", None, "").await;
        answers.push((r.status, names, a["flow"].as_str().unwrap().len(), wrong.status, wrong.text));
        // Eva has asked once before, to join
        for _ in 0..if address == EVA { 3 } else { 4 } {
            w.s.send("", "POST", "/api/signin/mail", json!({ "address": address })).await.ok();
        }
        w.s.send("", "POST", "/api/signin/mail", json!({ "address": address })).await.fails("too_many");
    }
    assert_eq!(answers[0], answers[1]);
    let mails = w.quiet().await;
    assert!(mails.len() == 4 && mails.iter().all(|m| m.starts_with(EVA)), "{mails:?}");
}
/// The visitor's own limits are not what is tried here, so each comes from another house.
async fn from(w: &World, house: u32, address: &str, known: Option<&str>) {
    let ip = format!("10.{}.{}.1", house / 250, house % 250);
    let h = [("content-type", "application/json"), ("x-svalo", "1"), ("x-forwarded-for", ip.as_str())];
    w.s.raw("POST", "/api/signin/mail", &h, json!({ "address": address, "known": known }).to_string()).await.ok();
}
#[tokio::test]
async fn strangers_use_up_neither_the_persons_codes_nor_the_warnings() {
    let w = world().await;
    let eva = w.joined_by_code("Eva", EVA).await;
    let known = w.mark(&eva).await;
    for house in 0..30 {
        from(&w, house, EVA, None).await;
    }
    assert_eq!(w.quiet().await.len(), 9, "with the one for joining, a mailbox gets ten a day because of strangers");
    from(&w, 40, EVA, Some(&known)).await;
    w.code(EVA).await;
    w.by_code(EVA, None, &eva.token).await.ok();
    // Petr's mark is a stranger's here
    let petr = w.joined_by_code("Petr", "petr@example.com").await;
    let his = w.mark(&petr).await;
    from(&w, 41, EVA, Some(&his)).await;
    assert!(w.quiet().await.is_empty());
    // many strangers with many addresses: half of the day's mails, then only devices that are known
    for _ in 0..150 {
        w.s.app.days.add("codes for strangers".into());
    }
    from(&w, 42, "petr@example.com", None).await;
    assert!(w.quiet().await.is_empty());
    from(&w, 43, "petr@example.com", Some(&his)).await;
    w.code("petr@example.com").await;
    // and when all codes are gone, warnings still go out
    for _ in 0..200 {
        w.s.app.days.add("codes".into());
    }
    from(&w, 44, "petr@example.com", Some(&his)).await;
    assert!(w.quiet().await.is_empty());
    petr.post("/api/spare-key", json!({ "value": spare(7) })).await.ok();
    w.mail("petr@example.com", "A new way into your Svalo").await;
    // a known device has an end too
    w.s.app.days.add(format!("codes of {}", eva.id));
    for house in 50..70 {
        from(&w, house, EVA, Some(&known)).await;
    }
    assert!(w.quiet().await.is_empty());
}
#[tokio::test]
async fn after_this_wasnt_me_the_mailbox_opens_only_the_persons_own_devices() {
    let w = world().await;
    let eva = w.joined_by_code("Eva", EVA).await;
    let known = w.mark(&eva).await;
    let thief = w.at(&w.by_code(EVA, None, "").await.ok());
    let theirs = w.mark(&thief).await;
    w.quiet().await;
    // one more that they asked for before the person said so
    let flow = w.ask_code(EVA, None, "").await;
    let code = w.code(EVA).await;
    refuse_all(&eva).await;
    thief.get("/api/me").await.fails("signed_out");
    w.type_code(&flow, &code, None, "").await.fails("forbidden");
    w.quiet().await;
    w.ask_code(EVA, None, "").await;
    w.ask_code(EVA, Some(&theirs), "").await;
    assert!(w.quiet().await.is_empty(), "their mark went with them");
    // the person confirms, signs out and comes in again
    w.by_code(EVA, None, &eva.token).await.ok();
    eva.post("/api/signout", json!({})).await.ok();
    let eva = w.at(&w.by_code(EVA, Some(&known), "").await.ok());
    assert!(!returns(&eva).await.iter().any(|(_, refused)| !refused));
    days(&w.s, 7);
    w.by_code(EVA, None, "").await.ok();
}
/// Somebody who holds the unlocked phone, and with it the mailbox, throws the person out.
#[tokio::test]
async fn what_only_a_mail_confirmed_waits_seven_days() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    eva.post("/api/spare-key", json!({ "value": spare(1) })).await.ok();
    w.s.sql("UPDATE sessions SET passkey_at = 1");
    eva.send("DELETE", "/api/me", Value::Null).await.fails("confirm");
    let r = w.by_code(EVA, None, &eva.token).await.ok();
    assert!(r.get("token").is_none());
    assert_eq!(eva.send("DELETE", "/api/me", Value::Null).await.ok(), json!({ "waits": true }));
    let me = change(&w, &eva, "thief@example.com").await;
    assert_eq!((&me["email"]["address"], me["later"].as_array().unwrap().len()), (&json!(EVA), 2));
    // the password or spare key goes at once only while another one of the person's own is left
    eva.post("/api/password", json!({ "password": NEXT })).await.ok();
    let me = eva.send("DELETE", "/api/spare-key", Value::Null).await.ok();
    assert!(me["spareKey"].is_object(), "the new password came by the same mailbox a moment ago");
    // and the new password is worth no more than the mailbox
    w.enter(EVA, NEXT, None, &eva.token).await.ok();
    assert_eq!(eva.send("DELETE", "/api/me", Value::Null).await.ok(), json!({ "waits": true }));
    // the spare key is
    w.s.send(&eva.token, "POST", "/api/signin/key", json!({ "value": spare(1), "device": "x" })).await.ok();
    assert!(eva.send("DELETE", "/api/me", Value::Null).await.ok().get("waits").is_none());
}
#[tokio::test]
async fn an_address_is_a_way_in_and_what_it_made_a_moment_ago_is_not_yet_a_better_one() {
    let w = world().await;
    let eva = w.joined_by_code("Eva", EVA).await;
    let passkey = |id: &str, proof: &str| {
        w.s.sql(&format!(
            "INSERT INTO passkeys (id, user, name, data, created, proof) VALUES ('{id}', '{}', 'x', '{{}}', {}, {proof})",
            eva.id,
            now()
        ));
    };
    // two of the person's own for each kind: one that the mailbox made a moment ago, and an old spare key that is to go
    for (made, waits) in [("'mail'", true), ("'google'", true), ("NULL", false)] {
        w.s.sql("DELETE FROM passkeys; DELETE FROM spare_keys; DELETE FROM later");
        eva.post("/api/spare-key", json!({ "value": spare(1) })).await.ok();
        passkey("one", made);
        let me = eva.send("DELETE", "/api/spare-key", Value::Null).await.ok();
        assert_eq!((me["spareKey"].is_object(), me["later"].as_array().unwrap().len()), (waits, usize::from(waits)), "{made}");
    }
    w.s.sql("DELETE FROM passkeys; DELETE FROM later");
    eva.post("/api/spare-key", json!({ "value": spare(1) })).await.ok(); // made with the mailbox as well
    passkey("two", "NULL");
    // the last passkey goes at once for whoever shows more than the mailbox, and the address is left
    w.s.sql("UPDATE spare_keys SET proof = NULL; UPDATE sessions SET proof = 'spare'");
    eva.send("DELETE", "/api/passkeys/two", Value::Null).await.ok();
    eva.send("DELETE", "/api/spare-key", Value::Null).await.ok();
    assert_eq!(w.s.count("SELECT (SELECT count(*) FROM passkeys) + (SELECT count(*) FROM spare_keys) + (SELECT count(*) FROM later)"), 0);
    eva.send("DELETE", "/api/email", Value::Null).await.fails("invalid");
}
#[tokio::test]
async fn a_mail_never_opens_the_owners_pages() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    w.s.sql("UPDATE users SET owner = 1");
    let known = w.mark(&eva).await;
    eva.post("/api/spare-key", json!({ "value": spare(1) })).await.ok();
    let back = w.at(&w.by_code(EVA, Some(&known), "").await.ok());
    assert!(returns(&back).await.is_empty());
    assert_eq!(back.get("/api/server").await.fails("confirm")["error"]["with"], "passkey");
    assert_eq!(back.post("/api/invites", json!({})).await.fails("confirm")["error"]["with"], "passkey");
    // neither does what it makes: another password or a way of their own
    back.post("/api/password", json!({ "password": NEXT })).await.ok();
    w.enter(EVA, NEXT, None, &back.token).await.ok();
    back.get("/api/server").await.fails("confirm");
    back.post("/api/spare-key", json!({ "value": spare(2) })).await.ok();
    w.s.send(&back.token, "POST", "/api/signin/key", json!({ "value": spare(2), "device": "x" })).await.ok();
    back.get("/api/server").await.fails("confirm");
}
#[tokio::test]
async fn joining_without_a_password_and_choosing_one_later() {
    let w = world().await;
    let eva = w.joined_by_code("Eva", EVA).await;
    eva.post("/api/password", json!({ "password": GOOD })).await.ok();
    w.enter(EVA, GOOD, None, "").await.ok();
    w.by_code(EVA, None, "").await.ok();
    assert_eq!(w.s.count("SELECT count(*) FROM passwords"), 1, "a code changes no password");
    // a code in a browser where Petr is signed in ends his sign-in there
    let petr = w.s.person("Petr");
    w.quiet().await;
    assert_eq!(w.by_code(EVA, None, &petr.token).await.ok()["me"]["name"], "Eva");
    petr.get("/api/me").await.fails("signed_out");
}
/// The thief changes the address, comes in through their own mailbox, and the person takes the change back.
#[tokio::test]
async fn taking_an_address_back_ends_who_came_in_by_a_code() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    change(&w, &eva, "thief@example.com").await;
    let code = code_in(&w.mail(EVA, "Your address at Svalo was changed").await);
    w.quiet().await;
    let inside = w.at(&w.by_code("thief@example.com", None, "").await.ok());
    let flow = w.ask_code("thief@example.com", None, "").await;
    let late = w.code("thief@example.com").await;
    w.s.send("", "POST", "/api/email/undo", json!({ "address": EVA, "code": code })).await.ok();
    inside.get("/api/me").await.fails("signed_out");
    w.type_code(&flow, &late, None, "").await.fails("forbidden");
}

// ---- a new password by mail

#[tokio::test]
async fn a_new_password_by_mail_works_at_once_and_is_new() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    let thief = w.at(&w.enter(EVA, GOOD, None, "").await.ok());
    let r = w.reset(EVA, NEXT, "").await.ok();
    let back = w.at(&r);
    assert_eq!(returns(&back).await, [("mail".into(), false)]);
    assert!(w.quiet().await.contains(&format!("{EVA} Your Svalo password was changed")));
    thief.get("/api/me").await.fails("signed_out"); // what was still new ends
    eva.get("/api/me").await.ok(); // what is older stays
    w.enter(EVA, GOOD, None, "").await.fails("forbidden");
    // a sign-in with the new password is as new as that, and it confirms nothing on the older device
    let other = w.at(&w.enter(EVA, NEXT, None, "").await.ok());
    assert_eq!(returns(&other).await, [("mail".into(), false)]);
    w.enter(EVA, NEXT, None, &eva.token).await.fails("new_sign_in");
    back.post("/api/password", json!({ "password": GOOD })).await.fails("new_sign_in");
    // another mail is the same mailbox
    let prove = back.post("/api/email/prove", json!({})).await.ok();
    let code = w.code(EVA).await;
    back.post("/api/email/prove/finish", json!({ "flow": prove["flow"], "code": code })).await.fails("new_sign_in");

    // "This wasn't me": the old password is back, and the mailbox brings no new one for seven days
    refuse_all(&eva).await;
    back.get("/api/me").await.fails("signed_out");
    other.get("/api/me").await.fails("signed_out");
    w.enter(EVA, NEXT, None, "").await.fails("forbidden");
    w.enter(EVA, GOOD, None, &eva.token).await.ok();
    assert!(eva.get("/api/me").await.ok()["email"]["shut"].is_i64());
    w.quiet().await;
    w.s.send("", "POST", "/api/password/forgot", json!({ "address": EVA })).await.ok();
    assert!(w.quiet().await.is_empty());
    days(&w.s, 7);
    w.reset(EVA, NEXT, "").await.ok();
}
#[tokio::test]
async fn after_seven_days_the_new_password_is_the_only_one() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    let back = w.at(&w.reset(EVA, NEXT, "").await.ok());
    assert_eq!(w.s.count("SELECT count(*) FROM passwords"), 2);
    days(&w.s, 7);
    w.s.app.tidy().await;
    assert_eq!((w.s.count("SELECT count(*) FROM passwords"), w.s.count("SELECT count(*) FROM returns WHERE state = 'new'")), (1, 0));
    w.enter(EVA, NEXT, None, &eva.token).await.ok();
    back.send("DELETE", "/api/me", Value::Null).await.ok();
}
#[tokio::test]
async fn with_nobody_signed_in_for_a_month_a_mail_opens_everything() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    eva.post("/api/signout", json!({})).await.ok();
    w.s.sql("UPDATE users SET last_day = 1, signed_out = 1");
    let back = w.at(&w.reset(EVA, NEXT, "").await.ok());
    assert!(returns(&back).await.is_empty());
    assert_eq!(w.s.count("SELECT count(*) FROM passwords"), 1);
    back.post("/api/password", json!({ "password": GOOD })).await.ok();
}
/// Somebody forgot the password on a phone that is signed in. A thief holds such a phone together with its mailbox.
#[tokio::test]
async fn a_mail_confirms_nothing_on_a_device_that_is_signed_in() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    w.s.sql("UPDATE sessions SET passkey_at = 1");
    let r = w.reset(EVA, NEXT, &eva.token).await.ok();
    assert!(r.get("token").is_none());
    eva.send("DELETE", "/api/me", Value::Null).await.fails("confirm");
    // typing the new one is worth no more than the mail, and the old one still works for seven days
    w.enter(EVA, NEXT, None, &eva.token).await.ok();
    assert_eq!(eva.send("DELETE", "/api/me", Value::Null).await.ok(), json!({ "waits": true }));
    assert!(eva.get("/api/me").await.ok()["password"]["before"].is_object());
    let back = w.at(&w.enter(EVA, GOOD, None, "").await.ok());
    assert_eq!(returns(&back).await, [("password".into(), false)]);
    assert_eq!(w.s.count("SELECT count(*) FROM sessions"), 2);
    // in a browser where Petr was signed in, his sign-in ends: the cookie is Eva's now
    let petr = w.s.person("Petr");
    w.quiet().await;
    assert_eq!(w.reset(EVA, GOOD, &petr.token).await.ok()["me"]["name"], "Eva");
    petr.get("/api/me").await.fails("signed_out");
}

// ---- two different ways end the limits

#[tokio::test]
async fn a_second_way_that_was_there_before_ends_the_limits() {
    // came in with, shows then, over?
    for (came, shows, over) in [
        ("password", "mail", true),
        ("password", "spare", true),
        ("password", "google", true),
        ("mail", "spare", true),
        ("mail", "google", false),
        ("code", "password", true),
        ("code", "spare", true),
        ("code", "google", false),
        ("code", "mail", false),
        ("password", "code", true),
        ("spare", "code", true),
        ("google", "code", false),
        ("google", "password", true),
        ("google", "spare", true),
        ("google", "mail", false),
        ("spare", "password", true),
        ("spare", "google", true),
        ("spare", "mail", true),
        ("password", "password", false),
        ("google", "google", false),
    ] {
        let w = world().await;
        let eva = w.joined("Eva", EVA, GOOD).await;
        eva.post("/api/spare-key", json!({ "value": spare(1) })).await.ok();
        w.add_google(&eva, "g-eva").await.ok();
        let show = |how: &str, token: String| {
            let (w, how) = (&w, how.to_owned());
            async move {
                match how.as_str() {
                    "password" => w.enter(EVA, GOOD, None, &token).await,
                    "google" => w.by_google("g-eva", &token).await,
                    "code" => {
                        w.quiet().await;
                        w.by_code(EVA, None, &token).await
                    }
                    "spare" => {
                        w.s.send(&token, "POST", "/api/signin/key", json!({ "value": spare(1), "device": "x", "token": true })).await
                    }
                    _ if token.is_empty() => w.reset(EVA, NEXT, "").await,
                    _ => {
                        w.quiet().await;
                        let r = w.s.send(&token, "POST", "/api/email/prove", json!({})).await.ok();
                        let code = w.code(EVA).await;
                        w.s.send(&token, "POST", "/api/email/prove/finish", json!({ "flow": r["flow"], "code": code })).await
                    }
                }
            }
        };
        let back = w.at(&show(came, String::new()).await.ok());
        assert_eq!(returns(&back).await, [(if came == "code" { "mail" } else { came }.into(), false)], "{came}");
        show(shows, back.token.clone()).await;
        assert_eq!(returns(&back).await.is_empty(), over, "{came}, then {shows}");
    }
}
/// A new password by mail on a phone that came back with the spare key: two ways, so nothing of it is new.
#[tokio::test]
async fn a_new_password_on_a_device_with_the_spare_key_settles_both() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    eva.post("/api/spare-key", json!({ "value": spare(1) })).await.ok();
    let r = w.s.send("", "POST", "/api/signin/key", json!({ "value": spare(1), "device": "New phone", "token": true })).await.ok();
    let back = w.at(&r);
    assert!(w.reset(EVA, NEXT, &back.token).await.ok().get("token").is_none());
    assert!(returns(&back).await.is_empty());
    w.enter(EVA, NEXT, None, &eva.token).await.ok();
}

// ---- the address

#[tokio::test]
async fn an_address_counts_once_its_code_came_back() {
    let w = world().await;
    let (eva, petr) = (w.s.person("Eva"), w.joined("Petr", "petr@example.com", NEXT).await);
    eva.post("/api/password", json!({ "password": GOOD })).await.fails("invalid");
    let ask = eva.post("/api/email", json!({ "address": EVA })).await.ok();
    let mail = w.mail(EVA, "code").await;
    assert!(mail.contains("Whoever can open this mailbox can get into your Svalo"));
    assert_eq!(eva.get("/api/me").await.ok()["email"], Value::Null);
    // Mails up to 1.1.32 had a dash in the middle, and some people type one
    let code = code_in(&mail);
    let done = json!({ "flow": ask["flow"], "code": format!("{}-{}", &code[..4], code[4..].to_lowercase()) });
    petr.post("/api/email/finish", done.clone()).await.fails("forbidden");
    assert_eq!(eva.post("/api/email/finish", done).await.ok()["email"]["address"], EVA);
    eva.post("/api/password", json!({ "password": GOOD })).await.ok();
    // Petr's address: the answer is the same, but no code ever comes
    w.quiet().await;
    eva.post("/api/email", json!({ "address": "petr@example.com" })).await.ok();
    assert_eq!(w.quiet().await, ["petr@example.com This address has a Svalo account already"]);
    // nobody else sees it
    assert!(!petr.get("/api/export").await.text.contains(EVA) && !petr.get("/api/me").await.text.contains(EVA));
    let export = eva.get("/api/export").await;
    assert_eq!(export.json()["email"][0]["address"], EVA);
    assert!(!export.text.contains("argon2") && export.json()["password"][0]["created"].is_i64());
}
async fn change(w: &World, p: &Person<'_>, to: &str) -> Value {
    let ask = p.post("/api/email", json!({ "address": to })).await.ok();
    let code = w.code(to).await;
    p.post("/api/email/finish", json!({ "flow": ask["flow"], "code": code })).await.ok()
}
/// Somebody with the unlocked phone and the password changes the address and throws the person out.
#[tokio::test]
async fn the_old_address_can_take_a_change_back_for_seven_days() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    change(&w, &eva, "thief@example.com").await;
    let code = code_in(&w.mail(EVA, "Your address at Svalo was changed").await);
    let inside = w.at(&w.reset("thief@example.com", NEXT, "").await.ok());
    // nobody else can take the old one meanwhile
    let petr = w.s.person("Petr");
    petr.post("/api/email", json!({ "address": EVA })).await.ok();
    w.mail(EVA, "has a Svalo account already").await;
    let undo = |code: &str| {
        let body = json!({ "address": EVA, "code": code });
        let w = &w;
        async move { w.s.send("", "POST", "/api/email/undo", body).await }
    };
    undo("AAAAAAAA").await.fails("forbidden");
    undo(&code).await.ok();
    assert_eq!(eva.get("/api/me").await.ok()["email"]["address"], EVA);
    inside.get("/api/me").await.fails("signed_out");
    w.enter(EVA, GOOD, None, "").await.ok(); // the password from before
    undo(&code).await.fails("forbidden");
    w.quiet().await;
    w.s.send("", "POST", "/api/password/forgot", json!({ "address": "thief@example.com" })).await.ok();
    assert!(w.quiet().await.is_empty());
    // too late
    change(&w, &eva, "new@example.com").await;
    let code = code_in(&w.mail(EVA, "Your address at Svalo was changed").await);
    days(&w.s, 7);
    undo(&code).await.fails("forbidden");
    w.s.app.tidy().await;
    assert_eq!(w.s.count("SELECT count(*) FROM emails_before"), 0);
}
#[tokio::test]
async fn nobody_removes_their_last_way() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    eva.send("DELETE", "/api/email", Value::Null).await.fails("invalid");
    eva.post("/api/spare-key", json!({ "value": spare(1) })).await.ok();
    let me = eva.send("DELETE", "/api/email", Value::Null).await.ok();
    assert_eq!((&me["email"], &me["password"]), (&Value::Null, &Value::Null));
    eva.send("DELETE", "/api/spare-key", Value::Null).await.fails("invalid");
    // it can be taken back like a change
    let code = code_in(&w.mail(EVA, "Your address at Svalo was changed").await);
    w.s.send("", "POST", "/api/email/undo", json!({ "address": EVA, "code": code })).await.ok();
    assert_eq!(eva.get("/api/me").await.ok()["email"]["address"], EVA);
}

// ---- Google

#[tokio::test]
async fn joining_and_signing_in_with_google() {
    let w = world().await;
    let invite = w.s.invite("join", None, false);
    w.by_google("g-eva", "").await.fails("no_account");
    w.s.send("", "POST", "/api/google/start", json!({ "what": "join", "invite": "wrong" })).await.fails("forbidden");
    let round = w.google("g-eva", "", json!({ "what": "join", "invite": invite })).await;
    let r = w.finish(&round, "", json!({ "name": "Eva" })).await.ok();
    assert_eq!((&r["me"]["name"], &r["me"]["returns"]), (&json!("Eva"), &json!([])));
    assert!(r["me"]["google"]["since"].is_i64() && !r.to_string().contains("g-eva"));
    w.finish(&round, "", json!({ "name": "Eva" })).await.fails("forbidden");
    let eva = w.at(&r);
    assert_eq!(eva.get("/api/export").await.json()["google"][0]["number"], "g-eva");
    // on another device it is new
    let other = w.at(&w.by_google("g-eva", "").await.ok());
    assert_eq!(returns(&other).await, [("google".into(), false)]);
    // nothing about the invite or the person went to Google
    for asked in &w.google.lock().unwrap().asked {
        let mut names: Vec<_> = asked.keys().map(String::as_str).collect();
        names.sort_unstable();
        assert_eq!(names, ["client_id", "client_secret", "code", "code_verifier", "grant_type", "redirect_uri"]);
    }
    // "This wasn't me" shuts it for strange devices, but the person can still confirm with it, or they would be locked in
    refuse_all(&eva).await;
    other.get("/api/me").await.fails("signed_out");
    w.by_google("g-eva", "").await.fails("new_sign_in");
    w.by_google("g-eva", &eva.token).await.ok();
    days(&w.s, 7);
    w.by_google("g-eva", "").await.ok();
}
#[tokio::test]
async fn a_round_ends_only_in_the_browser_where_it_began() {
    let w = world().await;
    let eva = w.s.person("Eva");
    w.add_google(&eva, "g-eva").await.ok();
    let failed = format!("{ORIGIN}/#google=failed");
    // Mallory's own link, opened by somebody else
    let (state, cookie, code) = w.at_google("g-mallory", "", json!({ "what": "signin" })).await;
    assert_eq!(w.back(&state, "", &code).await, failed);
    assert_eq!(w.back(&state, &cookie, &code).await, failed, "used up");
    let (state, _, code) = w.at_google("g-mallory", "", json!({ "what": "signin" })).await;
    let (_, others, _) = w.at_google("g-eva", "", json!({ "what": "signin" })).await;
    assert_eq!(w.back(&state, &others, &code).await, failed);
    // Mallory's finished round, as a page address
    let (ticket, _) = w.google("g-eva", "", json!({ "what": "signin" })).await;
    w.finish(&(ticket.clone(), String::new()), "", json!({})).await.fails("forbidden");
    w.finish(&(ticket, others), "", json!({})).await.fails("forbidden");
    // what Google says instead of a code
    let (state, cookie, _) = w.at_google("g-eva", "", json!({ "what": "signin" })).await;
    let r = w.s.raw("GET", &format!("/api/google/back?state={state}&error=access_denied"), &[("cookie", &cookie)], String::new()).await;
    assert_eq!(r.headers["location"], format!("{ORIGIN}/#google=cancelled"));
    // a foreign code, whose verifier does not fit
    let (state, cookie, _) = w.at_google("g-eva", "", json!({ "what": "signin" })).await;
    let (_, _, code) = w.at_google("g-mallory", "", json!({ "what": "signin" })).await;
    assert_eq!(w.back(&state, &cookie, &code).await, failed);
}
#[tokio::test]
async fn googles_answer_must_be_meant_for_us_and_for_this_round() {
    let w = world().await;
    let eva = w.s.person("Eva");
    w.add_google(&eva, "g-eva").await.ok();
    for lies in [
        json!({ "iss": "https://evil.example" }),
        json!({ "aud": "them" }),
        json!({ "nonce": "another" }),
        json!({ "exp": 1 }),
        json!({ "sub": null }),
    ] {
        w.google.lock().unwrap().lies = lies.clone();
        assert_eq!(w.google("g-eva", "", json!({ "what": "signin" })).await.0, "failed", "{lies}");
    }
}
#[tokio::test]
async fn google_is_connected_only_from_inside_and_only_once() {
    let w = world().await;
    let (eva, petr) = (w.s.person("Eva"), w.s.person("Petr"));
    w.s.send("", "POST", "/api/google/start", json!({ "what": "add" })).await.fails("signed_out");
    // begun by Eva, finished while Petr is signed in
    let round = w.google("g-eva", &eva.token, json!({ "what": "add" })).await;
    w.finish(&round, &petr.token, json!({})).await.fails("other_person");
    w.finish(&round, "", json!({})).await.fails("other_person");
    w.finish(&round, &eva.token, json!({})).await.ok();
    w.add_google(&petr, "g-eva").await.fails("conflict");
    w.add_google(&eva, "g-other").await.fails("invalid");
    // to confirm, it has to be the same person
    w.add_google(&petr, "g-petr").await.ok();
    let round = w.google("g-petr", &eva.token, json!({ "what": "confirm" })).await;
    w.finish(&round, &eva.token, json!({})).await.fails("other_person");
    eva.get("/api/me").await.ok();
    eva.send("DELETE", "/api/google", Value::Null).await.fails("invalid");
    eva.post("/api/spare-key", json!({ "value": spare(1) })).await.ok();
    assert_eq!(eva.send("DELETE", "/api/google", Value::Null).await.ok()["google"], Value::Null);
}
/// Google can't be asked to make somebody prove themselves anew, so it could be whoever holds the unlocked phone.
#[tokio::test]
async fn what_only_google_confirmed_waits_seven_days() {
    let w = world().await;
    let invite = w.s.invite("join", None, false);
    let round = w.google("g-eva", "", json!({ "what": "join", "invite": invite })).await;
    let eva = w.at(&w.finish(&round, "", json!({ "name": "Eva" })).await.ok());
    // adding works at once
    change(&w, &eva, EVA).await;
    eva.post("/api/password", json!({ "password": GOOD })).await.ok();
    eva.post("/api/spare-key", json!({ "value": spare(1) })).await.ok();
    w.s.sql("UPDATE passwords SET created = 1; UPDATE spare_keys SET created = 1"); // a week later
    // the password is no way back in: whoever has the mailbox sets a new one. So the spare key waits
    assert_eq!(eva.send("DELETE", "/api/spare-key", Value::Null).await.ok()["later"][0]["what"], "spare");
    w.s.sql("DELETE FROM later; DELETE FROM spare_keys");
    w.quiet().await;
    let me = eva.send("DELETE", "/api/email", Value::Null).await.ok();
    assert_eq!((&me["email"]["address"], &me["later"][0]["what"]), (&json!(EVA), &json!("email")));
    assert!(w.mail(EVA, "in seven days").await.contains("Any device of yours can stop that"));
    change(&w, &eva, "new@example.com").await;
    assert_eq!(eva.send("DELETE", "/api/me", Value::Null).await.ok(), json!({ "waits": true }));
    let me = eva.get("/api/me").await.ok();
    assert_eq!((me["later"].as_array().unwrap().len(), &me["email"]["address"]), (3, &json!(EVA)));
    // any device can stop it, without a confirmation, and nobody else's
    w.s.sql("UPDATE sessions SET passkey_at = 1");
    let leave = me["later"].as_array().unwrap().iter().find(|l| l["what"] == "leave").unwrap()["id"].as_str().unwrap().to_owned();
    w.s.person("Petr").post(&format!("/api/later/{leave}/stop"), json!({})).await.fails("not_found");
    eva.post(&format!("/api/later/{leave}/stop"), json!({})).await.ok();
    w.s.app.tidy().await;
    assert_eq!(eva.get("/api/me").await.ok()["email"]["address"], EVA, "not before its time");
    let removal = me["later"].as_array().unwrap().iter().find(|l| l["what"] == "email").unwrap()["id"].as_str().unwrap().to_owned();
    eva.post(&format!("/api/later/{removal}/stop"), json!({})).await.ok();
    days(&w.s, 7);
    w.s.app.tidy().await;
    let me = eva.get("/api/me").await.ok();
    assert_eq!((&me["email"]["address"], &me["later"]), (&json!("new@example.com"), &json!([])));
    // with the password it is at once, and with Google the account goes after seven days
    w.by_google("g-eva", &eva.token).await.ok();
    eva.send("DELETE", "/api/me", Value::Null).await.ok();
    days(&w.s, 7);
    w.s.app.tidy().await;
    eva.get("/api/me").await.fails("signed_out");
    assert_eq!(w.s.count("SELECT count(*) FROM users WHERE name = 'Eva'"), 0);
}

// ---- the Android app through the browser

struct Round {
    secret: String,
    challenge: String,
}
async fn round(w: &World) -> Round {
    let secret = B64.encode(svalo_server::shared::secret::random::<32>().unwrap());
    let challenge = challenge(&secret);
    w.s.send("", "POST", "/api/app/start", json!({ "challenge": challenge })).await.ok();
    Round { secret, challenge }
}
async fn let_in(p: &Person<'_>, r: &Round) -> String {
    let link = p.post("/api/app/let-in", json!({ "challenge": r.challenge })).await.ok()["link"].as_str().unwrap().to_owned();
    link.strip_prefix("https://svalo.example/app#code=").unwrap().to_owned()
}
async fn into_app(w: &World, code: &str, secret: &str, token: &str, who: Option<&str>) -> Reply {
    w.s.send(token, "POST", "/api/app/finish", json!({ "code": code, "secret": secret, "device": "Android", "as": who, "token": true }))
        .await
}
#[tokio::test]
async fn the_app_gets_in_with_the_code_and_its_own_secret() {
    let w = world().await;
    let eva = w.s.person("Eva");
    w.s.sql("UPDATE sessions SET passkey_at = passkey_at - 1000"); // or it could be the same millisecond as the round
    w.s.send("", "POST", "/api/app/start", json!({ "challenge": "short" })).await.fails("invalid");
    eva.post("/api/app/let-in", json!({ "challenge": challenge("never begun") })).await.fails("forbidden");
    let r = round(&w).await;
    w.s.send("", "POST", "/api/app/let-in", json!({ "challenge": r.challenge })).await.fails("signed_out");
    let code = let_in(&eva, &r).await;
    into_app(&w, &code, &round(&w).await.secret, "", None).await.fails("forbidden");
    into_app(&w, "wrong", &r.secret, "", None).await.fails("forbidden");
    into_app(&w, &code, &r.secret, "", Some("somebody else")).await.fails("other_person");
    let one = into_app(&w, &code, &r.secret, "", None).await.ok();
    // the answer got lost: the same sign-in, another token
    let two = into_app(&w, &code, &r.secret, "", None).await.ok();
    assert_eq!(w.s.count("SELECT count(*) FROM sessions"), 2);
    w.s.send(&token(&one), "GET", "/api/me", Value::Null).await.fails("signed_out");
    let app = w.at(&two);
    // Eva confirmed before the round began, so the app has to ask again
    app.send("DELETE", "/api/me", Value::Null).await.fails("confirm");
    // the browser signed out in between
    let r = round(&w).await;
    let code = let_in(&eva, &r).await;
    eva.post("/api/signout", json!({})).await.ok();
    into_app(&w, &code, &r.secret, "", None).await.fails("forbidden");
}
#[tokio::test]
async fn the_app_is_as_new_and_as_confirmed_as_the_browser() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    let r = round(&w).await;
    let thief = w.at(&w.enter(EVA, GOOD, None, "").await.ok());
    let app = w.at(&into_app(&w, &let_in(&thief, &r).await, &r.secret, "", None).await.ok());
    assert_eq!(returns(&app).await, [("password".into(), false)]);
    app.send("DELETE", "/api/me", Value::Null).await.fails("new_sign_in");
    app.post("/api/pair", json!({})).await.ok(); // confirmed in this very round
    refuse_all(&eva).await;
    app.get("/api/me").await.fails("signed_out");
}
#[tokio::test]
async fn confirming_through_the_browser_needs_the_same_person() {
    let w = world().await;
    let (eva, petr) = (w.joined("Eva", EVA, GOOD).await, w.joined("Petr", "petr@example.com", NEXT).await);
    let app = w.s.app.db.now(|t| svalo_server::shared::auth::new_session(t, &eva.id, "Android", None, None)).unwrap();
    let r = round(&w).await;
    petr.post("/api/app/let-in", json!({ "challenge": r.challenge, "as": eva.id })).await.fails("other_person");
    let code = let_in(&petr, &r).await;
    into_app(&w, &code, &r.secret, &app, Some(&eva.id)).await.fails("other_person");
    w.s.send(&app, "GET", "/api/me", Value::Null).await.ok();
    // not confirmed in this round
    let r = round(&w).await;
    w.s.sql("UPDATE sessions SET passkey_at = passkey_at - 1000");
    into_app(&w, &let_in(&eva, &r).await, &r.secret, &app, Some(&eva.id)).await.fails("confirm");
    let r = round(&w).await;
    w.enter(EVA, GOOD, None, &eva.token).await.ok();
    let done = into_app(&w, &let_in(&eva, &r).await, &r.secret, &app, Some(&eva.id)).await.ok();
    assert!(done.get("token").is_none());
    w.s.send(&app, "POST", "/api/pair", json!({})).await.ok();
}

// ---- whoever runs the server, and the mail service

#[tokio::test]
async fn signing_somebody_out_everywhere_ends_every_way() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    w.add_google(&eva, "g-eva").await.ok();
    eva.post("/api/known", json!({})).await.ok();
    let report = w.s.app.db.now(operator::report).unwrap();
    assert_eq!((&report["people"][0]["password"], &report["people"][0]["google"]), (&json!(true), &json!(true)));
    assert!(!report.to_string().contains(EVA) && !report.to_string().contains("g-eva"));
    let ask = w.s.send("", "POST", "/api/password/forgot", json!({ "address": EVA })).await.ok();
    let code = w.code(EVA).await;
    w.s.app.db.now(|t| operator::sign_out(t, &eva.id, true)).unwrap();
    w.enter(EVA, GOOD, None, "").await.fails("forbidden");
    w.by_google("g-eva", "").await.fails("no_account");
    let body = json!({ "flow": ask["flow"], "code": code, "password": NEXT, "device": "x", "token": true });
    w.s.send("", "POST", "/api/password/forgot/finish", body).await.fails("forbidden");
    for table in ["sessions", "emails", "emails_before", "passwords", "googles", "known", "later"] {
        assert_eq!(w.s.count(&format!("SELECT count(*) FROM {table}")), 0, "{table}");
    }
}
#[tokio::test]
async fn a_link_of_whoever_runs_the_server_is_told_by_mail() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    let link = w.s.app.db.now(|t| operator::recover(t, &w.s.app.config, &eva.id, false)).unwrap()["link"].as_str().unwrap().to_owned();
    let mail = w.mail(EVA, "way back into your Svalo").await;
    assert!(mail.contains("three days") && !mail.contains(link.split('=').next_back().unwrap()));
}
#[tokio::test]
async fn a_mail_service_that_says_no_holds_nothing_up() {
    let w = world().await;
    w.joined("Eva", EVA, GOOD).await;
    w.post.moods.lock().unwrap().push(("RCPT", "550 no such mailbox"));
    w.s.send("", "POST", "/api/password/forgot", json!({ "address": EVA })).await.ok();
    assert!(w.quiet().await.is_empty());
    // codes stop before the day's free mails are used up, warnings do not
    for _ in 0..200 {
        w.s.app.days.add("codes".into());
    }
    w.s.send("", "POST", "/api/password/forgot", json!({ "address": EVA })).await.ok();
    assert!(w.quiet().await.is_empty());
    w.enter(EVA, GOOD, None, "").await.ok();
    assert_eq!(w.quiet().await, [format!("{EVA} New sign-in to your Svalo")]);
}

// ---- what a look at security added

/// Google is open on the phone that lies there unlocked. What it can make with that is worth no more than Google itself.
#[tokio::test]
async fn a_way_made_with_google_alone_is_worth_no_more_for_seven_days() {
    let w = world().await;
    let invite = w.s.invite("join", None, false);
    let mut own = Passkey::new(1);
    let eva = w.at(&own.join(&w.s, &invite, "Eva").await.ok());
    change(&w, &eva, EVA).await;
    w.add_google(&eva, "g-eva").await.ok();
    let google = || async { w.by_google("g-eva", &eva.token).await.ok() };
    let leave = || async { eva.send("DELETE", "/api/me", Value::Null).await.ok() };
    google().await;
    // a password
    eva.post("/api/password", json!({ "password": GOOD })).await.ok();
    w.enter(EVA, GOOD, None, &eva.token).await.ok();
    assert_eq!(leave().await, json!({ "waits": true }), "password");
    // a password on another device, and from there into the app
    let known = eva.post("/api/known", json!({})).await.ok()["known"].as_str().unwrap().to_owned();
    let other = w.at(&w.enter(EVA, GOOD, Some(&known), "").await.ok());
    assert_eq!(other.send("DELETE", "/api/me", Value::Null).await.ok(), json!({ "waits": true }), "password elsewhere");
    let r = round(&w).await;
    w.enter(EVA, GOOD, None, &other.token).await.ok();
    let app = w.at(&into_app(&w, &let_in(&other, &r).await, &r.secret, "", None).await.ok());
    assert_eq!(app.send("DELETE", "/api/me", Value::Null).await.ok(), json!({ "waits": true }), "through the browser");
    // a passkey
    google().await;
    let mut thief = Passkey::new(2);
    let start = eva.post("/api/passkeys/start", json!({})).await.ok();
    let made = thief.create(&start["options"], &Lies::default());
    eva.post("/api/passkeys/finish", json!({ "flow": start["flow"], "credential": made, "name": "x" })).await.ok();
    thief.sign_in(&w.s, &eva.token, &Lies::default()).await.ok();
    assert_eq!(leave().await, json!({ "waits": true }), "passkey");
    let elsewhere = w.at(&thief.sign_in(&w.s, "", &Lies::default()).await.ok());
    assert_eq!(elsewhere.send("DELETE", "/api/me", Value::Null).await.ok(), json!({ "waits": true }), "passkey elsewhere");
    // and it does not make the old ones superfluous
    eva.send("DELETE", "/api/email", Value::Null).await.ok();
    let id: String = w.s.app.db.now(|t| Ok(t.query_row("SELECT id FROM passkeys ORDER BY created LIMIT 1", [], |r| r.get(0))?)).unwrap();
    eva.send("DELETE", &format!("/api/passkeys/{id}"), Value::Null).await.ok();
    assert_eq!(w.s.count("SELECT count(*) FROM passkeys"), 2);
    // the person's own passkey counts in full, and the new one does after a week
    own.sign_in(&w.s, &eva.token, &Lies::default()).await.ok();
    eva.post("/api/invites", json!({})).await.fails("forbidden");
    w.s.sql("UPDATE passkeys SET created = created - 604800001");
    thief.sign_in(&w.s, &eva.token, &Lies::default()).await.ok();
    assert_eq!(leave().await, json!({}));
}
#[tokio::test]
async fn an_owner_with_a_passkey_is_not_opened_by_what_a_password_made() {
    let w = world().await;
    let mut own = Passkey::new(1);
    let eva = w.at(&own.join(&w.s, &w.s.invite("join", None, true), "Eva").await.ok());
    change(&w, &eva, EVA).await;
    eva.post("/api/password", json!({ "password": GOOD })).await.ok();
    let known = eva.post("/api/known", json!({})).await.ok()["known"].as_str().unwrap().to_owned();
    let inside = w.at(&w.enter(EVA, GOOD, Some(&known), "").await.ok());
    inside.get("/api/server").await.fails("confirm");
    inside.post("/api/spare-key", json!({ "value": spare(3) })).await.ok();
    let r = w.s.send(&inside.token, "POST", "/api/signin/key", json!({ "value": spare(3), "device": "x", "token": true })).await.ok();
    w.s.sql("UPDATE returns SET state = 'settled'");
    assert_eq!(w.at(&r).get("/api/server").await.fails("confirm")["error"]["with"], "passkey");
    // the door for others needs more than the password typed on the owner's own device
    w.enter(EVA, GOOD, None, &eva.token).await.ok();
    eva.get("/api/server").await.ok();
    eva.send("PATCH", "/api/server", json!({ "inviting": "everyone" })).await.fails("confirm");
}
/// Two steps of one person fall due in the same hour.
#[tokio::test]
async fn steps_of_somebody_who_is_gone_do_not_stop_the_tidying() {
    for second in ["leave", "address"] {
        let w = world().await;
        let round = w.google("g-eva", "", json!({ "what": "join", "invite": w.s.invite("join", None, false) })).await;
        let eva = w.at(&w.finish(&round, "", json!({ "name": "Eva" })).await.ok());
        eva.send("DELETE", "/api/me", Value::Null).await.ok();
        if second == "leave" {
            w.s.app.db.now(|t| operator::delete(t, &w.s.app.config, &eva.id)).unwrap();
        } else {
            w.s.sql(&format!("INSERT INTO later VALUES ('zz', '{}', 'address', 'new@example.com', '', 1, 2)", eva.id));
            w.s.sql("UPDATE later SET id = 'aa', due = 1 WHERE what = 'leave'");
        }
        days(&w.s, 8);
        w.s.app.tidy().await;
        assert_eq!((w.s.count("SELECT count(*) FROM users"), w.s.count("SELECT count(*) FROM later")), (0, 0), "{second}");
    }
}
#[tokio::test]
async fn whoever_loses_an_address_to_the_old_mailbox_is_told() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    change(&w, &eva, "new@example.com").await;
    let code = code_in(&w.mail(EVA, "Your address at Svalo was changed").await);
    w.quiet().await;
    w.s.send("", "POST", "/api/email/undo", json!({ "address": EVA, "code": code })).await.ok();
    assert!(w.mail("new@example.com", "changed back").await.contains("set your address again"));
}
#[tokio::test]
async fn one_person_cannot_use_up_the_mails() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    for n in 0..60 {
        eva.post("/api/spare-key", json!({ "value": spare(n) })).await.ok();
    }
    let n = w.quiet().await.len();
    assert!((20..=30).contains(&n), "{n}");
}
/// The server could write nothing meanwhile, if the mail went out before the command has saved.
#[test]
fn a_command_saves_first_and_sends_then() {
    let socket = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let mut c = config();
    let post = smtp::Pretend::default();
    c.mail = Some(MailSettings { connect: socket.local_addr().unwrap().to_string(), ..at(&post) });
    let db = Db::in_memory().unwrap();
    let id = "11111111-1111-4111-8111-111111111111";
    db.now(|t| {
        t.execute("INSERT INTO users (id, name, created) VALUES (?1, 'Eva', 1)", [id])?;
        Ok(t.execute("INSERT INTO emails (user, address, since) VALUES (?1, 'eva@example.com', 1)", [id])?)
    })
    .unwrap();
    socket.set_nonblocking(true).unwrap();
    db.now(|t| operator::delete(t, &c, id)).unwrap();
    assert!(socket.accept().is_err(), "nothing goes out while the database is held");
    socket.set_nonblocking(false).unwrap();
    let service = std::thread::spawn(move || {
        use std::io::{Read, Write};
        let (mut s, _) = socket.accept().unwrap();
        s.write_all(b"554 closed\r\n").unwrap();
        s.read_to_end(&mut vec![]).unwrap()
    });
    svalo_server::shared::post::send_waiting();
    assert_eq!(service.join().unwrap(), 0, "it came by, and said nothing to one that is closed");
}
/// Whoever holds the mailbox and the Google account in it holds one thing, in whatever order they show the two.
#[tokio::test]
async fn a_mailbox_with_its_google_account_never_ends_the_limits() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    w.add_google(&eva, "g-eva").await.ok();
    let a = w.at(&w.by_google("g-eva", "").await.ok());
    let b = w.at(&w.reset(EVA, NEXT, &a.token).await.ok());
    w.by_google("g-eva", &b.token).await.ok();
    w.enter(EVA, NEXT, None, &b.token).await.ok();
    let c = w.at(&w.by_google("g-eva", "").await.ok());
    w.enter(EVA, NEXT, None, &c.token).await.fails("new_sign_in");
    let d = w.at(&w.enter(EVA, NEXT, None, "").await.ok());
    w.by_google("g-eva", &d.token).await.ok();
    b.post("/api/spare-key", json!({ "value": spare(5) })).await.ok();
    w.s.send(&c.token, "POST", "/api/signin/key", json!({ "value": spare(5), "device": "x" })).await.fails("new_sign_in");
    for p in [&b, &c, &d] {
        assert!(!returns(p).await.is_empty());
        p.send("DELETE", "/api/me", Value::Null).await.fails("new_sign_in");
        p.send("DELETE", "/api/email", Value::Null).await.fails("new_sign_in");
        p.post("/api/password", json!({ "password": GOOD })).await.fails("new_sign_in");
    }
    // two ends both, and the password from before is back
    refuse_all(&eva).await;
    refuse_all(&eva).await;
    for p in [&b, &c, &d] {
        p.get("/api/me").await.fails("signed_out");
    }
    w.enter(EVA, NEXT, None, "").await.fails("forbidden");
    w.by_google("g-eva", "").await.fails("new_sign_in");
    w.enter(EVA, GOOD, None, &eva.token).await.ok();
}
/// All at once: one ticket and one code open one door.
#[tokio::test]
async fn tickets_and_codes_open_one_door_also_all_at_once() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    w.add_google(&eva, "g-eva").await.ok();
    let ticket = w.google("g-eva", "", json!({ "what": "signin" })).await;
    let before = w.s.count("SELECT count(*) FROM sessions");
    let all = futures_join(8, || w.finish(&ticket, "", json!({}))).await;
    assert_eq!((all, w.s.count("SELECT count(*) FROM sessions")), (1, before + 1));
    let r = round(&w).await;
    let code = let_in(&eva, &r).await;
    futures_join(8, || into_app(&w, &code, &r.secret, "", None)).await;
    assert_eq!(w.s.count("SELECT count(*) FROM sessions"), before + 2);
}
async fn futures_join<F: Future<Output = Reply>>(n: usize, f: impl Fn() -> F) -> usize {
    let mut all: Vec<_> = (0..n).map(|_| Box::pin(f())).collect();
    let mut good = 0;
    std::future::poll_fn(|c| {
        all.retain_mut(|x| match x.as_mut().poll(c) {
            std::task::Poll::Ready(r) => {
                good += usize::from(r.status == StatusCode::OK);
                false
            }
            std::task::Poll::Pending => true,
        });
        if all.is_empty() { std::task::Poll::Ready(()) } else { std::task::Poll::Pending }
    })
    .await;
    good
}
/// Whoever is in the mailbox often finds the password as well. After "This wasn't me" the two together end no limits.
#[tokio::test]
async fn what_was_shut_ends_no_limits_of_a_new_device() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    w.add_google(&eva, "g-eva").await.ok();
    let known = w.mark(&eva).await;
    w.by_code(EVA, None, "").await.ok();
    refuse_all(&eva).await;
    w.by_google("g-eva", "").await.ok();
    refuse_all(&eva).await;
    let thief = w.at(&w.enter(EVA, GOOD, None, "").await.ok());
    let theirs = w.mark(&thief).await;
    w.quiet().await;
    w.ask_code(EVA, None, &thief.token).await;
    w.ask_code(EVA, Some(&theirs), "").await;
    assert!(w.quiet().await.is_empty());
    w.by_google("g-eva", &thief.token).await.fails("new_sign_in");
    assert!(returns(&thief).await.iter().any(|(_, refused)| !refused));
    // the person's own devices still get in
    w.by_google("g-eva", &eva.token).await.ok();
    w.by_code(EVA, Some(&known), "").await.ok();
}
/// A new device asks as a stranger does.
#[tokio::test]
async fn a_new_device_does_not_use_up_the_persons_codes() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    let known = w.mark(&eva).await;
    let thief = w.at(&w.enter(EVA, GOOD, None, "").await.ok());
    let theirs = w.mark(&thief).await;
    for house in 0..12 {
        from(&w, house, EVA, Some(&theirs)).await;
    }
    w.quiet().await;
    from(&w, 90, EVA, Some(&known)).await;
    w.code(EVA).await;
}
/// Somebody holds the unlocked phone with its mailbox: the last way of the person's own works seven days longer, and "Stop" keeps it.
#[tokio::test]
async fn a_mail_alone_never_takes_the_last_own_way_at_once() {
    let w = world().await;
    let mut own = Passkey::new(1);
    let eva = w.at(&own.join(&w.s, &w.s.invite("join", None, false), "Eva").await.ok());
    change(&w, &eva, EVA).await;
    eva.post("/api/password", json!({ "password": GOOD })).await.ok();
    eva.post("/api/spare-key", json!({ "value": spare(1) })).await.ok();
    let other = w.at(&own.sign_in(&w.s, "", &Lies::default()).await.ok());
    w.s.sql("UPDATE sessions SET passkey_at = 1; UPDATE passkeys SET created = 1; UPDATE passwords SET created = 1; UPDATE spare_keys SET created = 1");
    w.quiet().await;
    // the thief confirms with nothing but the mailbox
    w.by_code(EVA, None, &eva.token).await.ok();
    let me = eva.get("/api/me").await.ok();
    let id = me["passkeys"][0]["id"].as_str().unwrap().to_owned();
    // a key is left, so the passkey goes. A password is not enough to let the key go: the mailbox gives a new one
    eva.send("DELETE", &format!("/api/passkeys/{id}"), Value::Null).await.ok();
    let me = eva.send("DELETE", "/api/spare-key", Value::Null).await.ok();
    assert_eq!((me["later"].as_array().unwrap().len(), &me["later"][0]["what"]), (1, &json!("spare")));
    w.s.send("", "POST", "/api/signin/key", json!({ "value": spare(1), "device": "x" })).await.ok();
    w.quiet().await;
    // but replacing it does not
    eva.post("/api/password", json!({ "password": NEXT })).await.ok();
    for d in me["devices"].as_array().unwrap().iter().filter(|d| d["current"] == false) {
        eva.send("DELETE", &format!("/api/devices/{}", d["id"].as_str().unwrap()), Value::Null).await.fails("confirm");
    }
    assert!(w.mail(EVA, "in seven days").await.contains("password you had before"));
    let step = other.get("/api/me").await.ok()["password"]["before"].clone();
    assert!(step["due"].as_i64().unwrap() > now() + 6 * DAY);
    // the new one works, and the old one beside it
    w.enter(EVA, NEXT, None, &eva.token).await.ok();
    let back = w.at(&w.enter(EVA, GOOD, None, "").await.ok());
    back.post(&format!("/api/later/{}/stop", step["id"].as_str().unwrap()), json!({})).await.ok();
    w.enter(EVA, NEXT, None, "").await.fails("forbidden");
    w.enter(EVA, GOOD, None, "").await.ok();
    assert_eq!(back.get("/api/me").await.ok()["password"]["before"], Value::Null);
}
/// The same by "forgotten password", in the app on that phone or in another browser on it.
#[tokio::test]
async fn a_forgotten_password_never_shuts_out_somebody_with_a_key() {
    for inside in [true, false] {
        let w = world().await;
        let eva = w.joined("Eva", EVA, GOOD).await;
        eva.post("/api/spare-key", json!({ "value": spare(1) })).await.ok();
        w.s.sql("UPDATE sessions SET passkey_at = 1; UPDATE passwords SET created = 1; UPDATE spare_keys SET created = 1");
        w.by_code(EVA, None, &eva.token).await.ok();
        let me = eva.send("DELETE", "/api/spare-key", Value::Null).await.ok();
        assert_eq!(me["later"][0]["what"], "spare");
        w.reset(EVA, NEXT, if inside { &eva.token } else { "" }).await.ok();
        if inside {
            w.enter(EVA, GOOD, None, "").await.ok();
        }
        // the owner comes back with the key and keeps it
        let r = w.s.send("", "POST", "/api/signin/key", json!({ "value": spare(1), "device": "x", "token": true })).await.ok();
        let back = w.at(&r);
        let step = me["later"][0]["id"].as_str().unwrap();
        back.post(&format!("/api/later/{step}/stop"), json!({})).await.ok();
        assert!(back.get("/api/me").await.ok()["spareKey"].is_object());
    }
}
/// The last other device that could press "Stop" is not sent away by whoever has nothing but the phone and its mailbox.
#[tokio::test]
async fn the_last_device_that_could_stop_it_stays() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    let known = w.mark(&eva).await;
    let laptop = w.at(&w.enter(EVA, GOOD, Some(&known), "").await.ok());
    w.s.sql("UPDATE sessions SET passkey_at = 1; UPDATE passwords SET created = 1");
    let id = async |p: &Person<'_>| {
        let me = p.get("/api/me").await.ok();
        me["devices"].as_array().unwrap().iter().find(|d| d["current"] == true).unwrap()["id"].as_str().unwrap().to_owned()
    };
    let laptop = id(&laptop).await;
    let away = async |id: &str| eva.send("DELETE", &format!("/api/devices/{id}"), Value::Null).await;
    w.by_code(EVA, None, &eva.token).await.ok();
    let me = eva.post("/api/password", json!({ "password": NEXT })).await.ok();
    let tablet = id(&w.at(&w.enter(EVA, GOOD, None, "").await.ok())).await; // new, so it does not count as the other one
    assert_eq!(away(&laptop).await.fails("confirm")["error"]["with"], "own");
    // with the old password it goes
    w.enter(EVA, GOOD, None, &eva.token).await.ok();
    away(&laptop).await.ok();
    // and where nothing waits, nobody asks
    eva.post(&format!("/api/later/{}/stop", me["password"]["before"]["id"].as_str().unwrap()), json!({})).await.ok();
    w.s.sql("UPDATE sessions SET passkey_at = 1");
    away(&tablet).await.ok();
}
/// Seven days later only the new one is left, or at once when something better confirms it.
#[tokio::test]
async fn after_seven_days_only_the_new_one_is_left() {
    for sure in [false, true] {
        let w = world().await;
        let eva = w.joined("Eva", EVA, GOOD).await;
        eva.post("/api/spare-key", json!({ "value": spare(1) })).await.ok();
        w.s.sql("UPDATE sessions SET passkey_at = 1; UPDATE passwords SET created = 1; UPDATE spare_keys SET created = 1");
        w.by_code(EVA, None, &eva.token).await.ok();
        // twice: the one from before is still the old one, not the one of a moment ago
        for (n, password) in [(2, "a third one that nobody guesses"), (3, NEXT)] {
            eva.post("/api/password", json!({ "password": password })).await.ok();
            eva.post("/api/spare-key", json!({ "value": spare(n) })).await.ok();
        }
        let me = eva.get("/api/me").await.ok();
        // the password's step stands apart, because older apps don't know it
        assert_eq!(me["later"].as_array().unwrap().len(), 1);
        assert_eq!((&me["later"][0]["what"], &me["later"][0]["arg"]), (&json!("spare"), &json!("replaced")));
        assert!(me["password"]["before"].is_object());
        assert_eq!(w.s.count("SELECT (SELECT count(*) FROM passwords) * 10 + (SELECT count(*) FROM spare_keys)"), 22);
        if sure {
            w.enter(EVA, GOOD, None, &eva.token).await.ok();
            eva.post("/api/password", json!({ "password": NEXT })).await.ok();
            eva.post("/api/spare-key", json!({ "value": spare(3) })).await.ok();
        } else {
            days(&w.s, 7);
            w.s.sql(&format!("UPDATE passwords SET created = created - {0}; UPDATE spare_keys SET created = created - {0}", 7 * DAY));
            w.quiet().await;
            w.s.app.tidy().await;
            assert!(w.mail(EVA, "was removed").await.contains("you had before"));
        }
        let me = eva.get("/api/me").await.ok();
        assert_eq!((&me["later"], &me["password"]["before"]), (&json!([]), &Value::Null), "{sure}");
        w.enter(EVA, GOOD, None, "").await.fails("forbidden");
        w.enter(EVA, NEXT, None, "").await.ok();
        let key = async |n: u8| w.s.send("", "POST", "/api/signin/key", json!({ "value": spare(n), "device": "x", "token": true })).await;
        key(1).await.fails("forbidden");
        key(3).await.ok();
    }
}
/// "This wasn't me" takes only the password that the stranger knew.
#[tokio::test]
async fn refusing_takes_only_the_password_that_was_used() {
    for (used, left) in [(GOOD, NEXT), (NEXT, GOOD)] {
        let w = world().await;
        let eva = w.joined("Eva", EVA, GOOD).await;
        w.s.sql("UPDATE sessions SET passkey_at = 1; UPDATE passwords SET created = 1");
        w.by_code(EVA, None, &eva.token).await.ok();
        eva.post("/api/password", json!({ "password": NEXT })).await.ok();
        w.enter(EVA, used, None, "").await.ok();
        refuse_all(&eva).await;
        w.enter(EVA, used, None, "").await.fails("forbidden");
        assert_eq!(eva.get("/api/me").await.ok()["password"]["before"], Value::Null, "nothing is left to wait for");
        w.enter(EVA, left, None, "").await.ok();
    }
}
/// The smallest form of it.
#[tokio::test]
async fn replacing_the_only_spare_key_leaves_the_old_one_for_seven_days() {
    let w = world().await;
    let r =
        w.s.send(
            "",
            "POST",
            "/api/join/key",
            json!({ "invite": w.s.invite("join", None, false), "name": "Eva", "value": spare(1), "device": "Phone", "token": true }),
        )
        .await
        .ok();
    let eva = w.at(&r);
    change(&w, &eva, EVA).await;
    w.s.sql("UPDATE sessions SET passkey_at = 1; UPDATE spare_keys SET created = 1");
    w.quiet().await;
    w.by_code(EVA, None, &eva.token).await.ok();
    let me = eva.send("DELETE", "/api/spare-key", Value::Null).await.ok();
    assert_eq!(me["later"][0]["what"], "spare", "removing waits");
    eva.post("/api/spare-key", json!({ "value": spare(2) })).await.ok();
    w.s.send("", "POST", "/api/signin/key", json!({ "value": spare(1), "device": "x" })).await.ok();
    let me = eva.get("/api/me").await.ok();
    let step = me["later"].as_array().unwrap().iter().find(|l| l["arg"] == "replaced").unwrap()["id"].as_str().unwrap();
    eva.post(&format!("/api/later/{step}/stop"), json!({})).await.ok();
    w.s.send("", "POST", "/api/signin/key", json!({ "value": spare(2), "device": "x" })).await.fails("forbidden");
    w.s.send("", "POST", "/api/signin/key", json!({ "value": spare(1), "device": "x" })).await.ok();
}
/// Whoever came in with the password cannot keep the person from saying "This wasn't me".
#[tokio::test]
async fn a_new_sign_in_cannot_keep_the_person_from_refusing_it() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    let thief = w.at(&w.enter(EVA, GOOD, None, "").await.ok());
    let id = eva.get("/api/me").await.ok()["returns"][0]["id"].as_str().unwrap().to_owned();
    // not across the change of a minute
    while now() % 60_000 > 40_000 {
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    for _ in 0..300 {
        thief.post("/api/later/x/stop", json!({})).await;
    }
    thief.get("/api/me").await.fails("too_many");
    eva.post(&format!("/api/returns/{id}/refuse"), json!({})).await.ok();
    thief.get("/api/me").await.fails("signed_out");
}
/// two requests whose body never ends hold nobody else up.
#[tokio::test]
async fn half_sent_requests_of_a_new_sign_in_hold_nobody_up() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    let thief = w.at(&w.enter(EVA, GOOD, None, "").await.ok());
    let id = eva.get("/api/me").await.ok()["returns"][0]["id"].as_str().unwrap().to_owned();
    let router = svalo_server::router(w.s.app.clone());
    let held: Vec<_> = (0..2)
        .map(|_| {
            let r = Request::builder()
                .method("POST")
                .uri("/api/password")
                .header("authorization", format!("Bearer {}", thief.token))
                .header("x-svalo", "1")
                .header("content-type", "application/json")
                .body(Body::new(Endless))
                .unwrap();
            tokio::spawn(tower::ServiceExt::oneshot(router.clone(), r))
        })
        .collect();
    tokio::time::sleep(Duration::from_millis(300)).await;
    let path = format!("/api/returns/{id}/refuse");
    tokio::time::timeout(Duration::from_secs(3), eva.post(&path, json!({}))).await.expect("she waits").ok();
    for h in held {
        h.abort();
    }
}
struct Endless;
impl http_body::Body for Endless {
    type Data = Bytes;
    type Error = std::convert::Infallible;
    fn poll_frame(
        self: std::pin::Pin<&mut Self>,
        _: &mut std::task::Context<'_>,
    ) -> std::task::Poll<Option<Result<http_body::Frame<Bytes>, Self::Error>>> {
        std::task::Poll::Pending
    }
}
/// The mailbox was shut by "This wasn't me". The person moves to another address, and the stranger cannot take that back.
#[tokio::test]
async fn a_shut_mailbox_never_takes_the_new_address_back() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    w.by_code(EVA, None, "").await.ok(); // the stranger in the mailbox
    refuse_all(&eva).await;
    assert!(eva.get("/api/me").await.ok()["email"]["shut"].is_i64());
    w.quiet().await;
    w.enter(EVA, GOOD, None, &eva.token).await.ok();
    change(&w, &eva, "safe@example.com").await;
    assert_eq!(w.quiet().await, ["safe@example.com This address belongs to your Svalo now"]);
    w.by_code("safe@example.com", None, &eva.token).await.ok();
}
/// Whoever holds the unlocked phone could shut the mailbox and move away from it. So the person gets the code if only a mail confirmed
/// the change, but what it brings back is as shut as it was.
#[tokio::test]
async fn an_undone_change_leaves_a_shut_mailbox_shut() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    w.by_code(EVA, None, "").await.ok();
    refuse_all(&eva).await;
    let shut = eva.get("/api/me").await.ok()["email"]["shut"].as_i64().unwrap();
    w.s.sql("UPDATE sessions SET proof = 'mail'");
    assert_eq!(change(&w, &eva, "thief@example.com").await["later"][0]["what"], "address");
    w.s.sql("UPDATE later SET due = 1");
    w.quiet().await;
    w.s.app.tidy().await;
    let code = code_in(&w.mail(EVA, "Your address at Svalo was changed").await);
    w.s.send("", "POST", "/api/email/undo", json!({ "address": EVA, "code": code })).await.ok();
    let me = eva.get("/api/me").await.ok();
    assert_eq!((&me["email"]["address"], &me["email"]["shut"]), (&json!(EVA), &json!(shut)));
    w.quiet().await;
    w.ask_code(EVA, None, "").await;
    assert!(w.quiet().await.is_empty(), "no code for a stranger");
    // the same address once more, by the same means, opens nothing either. With the password it does
    for (proof, still) in [("mail", json!(shut)), ("password", Value::Null)] {
        w.s.sql(&format!("UPDATE sessions SET proof = '{proof}'"));
        assert_eq!(change(&w, &eva, EVA).await["email"]["shut"], still, "{proof}");
    }
}
/// A mark made on the borrowed phone, without any confirmation. Signing out hides it, so it ends with what the person does.
#[tokio::test]
async fn a_mark_without_a_device_ends_with_what_the_person_does() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    w.s.sql("UPDATE sessions SET passkey_at = 1");
    let mark = w.mark(&eva).await; // by the borrower, in a moment
    let inside = w.at(&w.by_code(EVA, Some(&mark), "").await.ok());
    assert!(returns(&inside).await.is_empty(), "not new");
    inside.post("/api/signout", json!({})).await.ok();
    let there = || w.s.count("SELECT count(*) FROM known");
    assert_eq!(there(), 1);
    let here = w.mark(&eva).await;
    let another = || {
        let hash = id().unwrap().bytes().map(|b| format!("{b:02x}")).collect::<String>();
        w.s.sql(&format!("INSERT INTO known VALUES (x'{hash}', '{}', 'gone', {}, NULL)", eva.id, now()));
        assert_eq!(there(), 2);
    };
    w.quiet().await;
    w.by_code(EVA, None, "").await.ok();
    refuse_all(&eva).await;
    assert_eq!(there(), 1, "her own device keeps its mark");
    another();
    w.enter(EVA, GOOD, None, &eva.token).await.ok();
    eva.post("/api/password", json!({ "password": NEXT })).await.ok();
    assert_eq!(there(), 1);
    let laptop = w.at(&w.enter(EVA, NEXT, Some(&here), "").await.ok());
    another();
    let me = laptop.get("/api/me").await.ok();
    let old = me["devices"].as_array().unwrap().iter().find(|d| d["current"] == false).unwrap()["id"].as_str().unwrap().to_owned();
    laptop.send("DELETE", &format!("/api/devices/{old}"), Value::Null).await.ok();
    assert_eq!(there(), 1);
    // and the borrower is a stranger
    w.quiet().await;
    w.ask_code(EVA, Some(&mark), "").await;
    assert!(w.quiet().await.is_empty(), "the mailbox is shut");
}
/// On the owner's unlocked phone a mail lets another device in for good, but not to the owner's pages.
#[tokio::test]
async fn a_mail_on_the_owners_phone_opens_the_owners_pages_nowhere() {
    let w = world().await;
    let mut own = Passkey::new(1);
    let eva = w.at(&own.join(&w.s, &w.s.invite("join", None, true), "Eva").await.ok());
    change(&w, &eva, EVA).await;
    w.s.sql("UPDATE sessions SET passkey_at = 1");
    let r = round(&w).await;
    w.quiet().await;
    w.by_code(EVA, None, &eva.token).await.ok();
    let code = eva.post("/api/pair", json!({})).await.ok()["code"].clone();
    let thief = w.at(&w.s.send("", "POST", "/api/pair/finish", json!({ "code": code, "device": "x", "token": true })).await.ok());
    assert_eq!(thief.get("/api/server").await.fails("confirm")["error"]["with"], "passkey");
    let app = w.at(&into_app(&w, &let_in(&eva, &r).await, &r.secret, "", None).await.ok());
    app.get("/api/server").await.fails("confirm");
    // control: the same mail on a device of its own does not
    let mark = w.mark(&eva).await;
    w.quiet().await;
    w.at(&w.by_code(EVA, Some(&mark), "").await.ok()).get("/api/server").await.fails("confirm");
}
/// `email/prove` of a new device does not count as the person's own codes.
#[tokio::test]
async fn proving_never_uses_up_the_persons_own_codes() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    let known = w.mark(&eva).await;
    let thief = w.at(&w.enter(EVA, GOOD, None, "").await.ok());
    let bearer = format!("Bearer {}", thief.token);
    for house in 0..11 {
        let from = format!("10.0.1.{house}");
        let h = [
            ("content-type", "application/json"),
            ("x-svalo", "1"),
            ("authorization", bearer.as_str()),
            ("x-forwarded-for", from.as_str()),
        ];
        w.s.raw("POST", "/api/email/prove", &h, "{}".into()).await.ok();
    }
    w.quiet().await;
    w.by_code(EVA, Some(&known), "").await.ok();
}

/// One link makes the account and the coach (from 0.3.1), with an address as well as with a passkey.
#[tokio::test]
async fn a_coach_joins_by_mail_with_the_clients_link() {
    let w = world().await;
    let eva = w.s.person("Eva");
    w.s.sql(&format!("UPDATE users SET owner = 1 WHERE id = '{}'", eva.id));
    let made = eva.post("/api/coach/invites", json!({ "history": true, "newcomer": true })).await.ok();
    let ask = w.s.send("", "POST", "/api/join/mail", json!({ "invite": made["code"], "address": "jana@example.com" })).await.ok();
    let code = w.code("jana@example.com").await;
    let body = json!({ "flow": ask["flow"], "code": code, "name": "Jana", "password": null, "device": "Phone", "token": true });
    let r = w.s.send("", "POST", "/api/join/mail/finish", body).await.ok();
    let clients = w.at(&r).get("/api/coach").await.ok()["clients"].clone();
    assert_eq!((clients.as_array().unwrap().len(), &clients[0]["name"], &clients[0]["history"]), (1, &json!("Eva"), &json!(true)));
    // a plain code opens nothing here
    let plain = eva.post("/api/coach/invites", json!({ "history": true })).await.ok();
    w.s.send("", "POST", "/api/join/mail", json!({ "invite": plain["code"], "address": "petr@example.com" })).await.fails("forbidden");
}

/// The address of the new server is not in it: a mail program would make a link of it, and whoever holds the phone could write it.
#[tokio::test]
async fn a_move_is_told_by_mail_and_once_more_after_a_month() {
    let w = world().await;
    let eva = w.joined("Eva", EVA, GOOD).await;
    w.quiet().await;
    let to = json!({ "to": "https://evil.example.net" });
    eva.post("/api/me/moved", to.clone()).await.ok();
    let first = w.mail(EVA, "moved to another server").await;
    assert!(first.contains("Nothing is deleted.") && !first.contains("evil"), "{first}");
    for later in 0..3 {
        w.s.sql("UPDATE later SET at = at - 2678400000, due = due - 2678400000");
        w.s.app.tidy().await;
        let mails = w.quiet().await;
        assert_eq!(mails.len(), usize::from(later == 0), "{mails:?}");
    }
    eva.post("/api/me/moved", json!({ "to": "https://evil.example.net", "delete": true })).await.ok();
    let last = w.mail(EVA, "moved to another server").await;
    assert!(last.contains("in 30 days it is deleted") && !last.contains("evil"), "{last}");
}
