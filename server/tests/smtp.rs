//! Handing mails to a mail service: only to the one whose certificate it is, and what happens when it is slow, full, broken or lies.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
#[path = "common/smtp.rs"]
mod pretend;
use common::*;
use pretend::{ABOUT, PASSWORD, Pretend, USER};
use rcgen::{BasicConstraints, CertificateParams, IsCa, Issuer, KeyPair};
use std::{
    io::Write,
    net::TcpListener,
    sync::Arc,
    time::{Duration, Instant},
};
use svalo_server::{
    config::MailSettings,
    shared::{
        letter::{Letter, Part},
        outside,
        post::try_out,
        smtp::{Kind, Refused, send},
    },
};

const HOST: &str = "smtp.example.com";

/// Somebody who vouches for names, and what they gave to `name`.
struct Voucher {
    root: Vec<u8>,
    key: KeyPair,
    params: CertificateParams,
}
fn voucher() -> Voucher {
    let key = KeyPair::generate().unwrap();
    let mut params = CertificateParams::new(vec![]).unwrap();
    params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    Voucher { root: params.self_signed(&key).unwrap().der().to_vec(), key, params }
}
impl Voucher {
    fn give(&self, name: &str, year: i32) -> Arc<rustls::ServerConfig> {
        let key = KeyPair::generate().unwrap();
        let mut p = CertificateParams::new(vec![name.into()]).unwrap();
        p.not_after = rcgen::date_time_ymd(year, 1, 1);
        let c = p.signed_by(&key, &Issuer::from_params(&self.params, &self.key)).unwrap();
        let key = rustls::pki_types::PrivatePkcs8KeyDer::from(key.serialize_der()).into();
        let server = rustls::ServerConfig::builder_with_provider(outside::encryption()).with_safe_default_protocol_versions().unwrap();
        Arc::new(server.with_no_client_auth().with_single_cert(vec![c.der().clone()], key).unwrap())
    }
}
fn settings(connect: String, trust: Option<Vec<u8>>) -> MailSettings {
    let host = if trust.is_some() { HOST } else { "localhost" }.into();
    MailSettings {
        host,
        connect,
        user: USER.into(),
        password: PASSWORD.into(),
        from: "svalo@example.com".into(),
        about: ABOUT.into(),
        codes: 200,
        trust,
    }
}
fn letter(text: &str) -> Letter {
    Letter { to: "eva@example.com".into(), subject: "Your code", parts: vec![Part::words(text)] }
}
/// How it has to come out.
fn arrives(text: &str) -> String {
    format!("{text}\n\nSvalo writes only from addresses ending in @example.com.\n")
}
fn refused(m: &MailSettings) -> Refused {
    let r = send(m, &letter("x")).unwrap_err();
    assert!(!r.at.contains("eva@") && !r.at.contains("no words of theirs") && !r.at.contains(PASSWORD), "{}", r.at);
    r
}

#[test]
fn an_encrypted_mail_arrives_as_it_was_written() {
    let (post, v) = (Pretend::default(), voucher());
    let m = settings(post.listen(Some(v.give(HOST, 2100))), Some(v.root.clone()));
    // a line with a dot would end the mail, and one with another letter needs another way of writing
    for text in
        ["Hello\n\n.\n..two\n    7K3P0119", "Pepův telefon\n.\nkonec", &"š".repeat(400), "<b>&amp; \"5' > 4\"", &"long ".repeat(300)]
    {
        assert!(send(&m, &letter(text)).unwrap().contains("250 kept as 42"));
        assert_eq!(post.mails.lock().unwrap().pop().unwrap()["textContent"], arrives(text));
    }
    let heard = post.heard.lock().unwrap().clone();
    assert_eq!(
        (heard[0].as_str(), heard[2].as_str(), heard[3].as_str()),
        ("EHLO example.com", "MAIL FROM:<svalo@example.com>", "RCPT TO:<eva@example.com>")
    );
}
/// Whatever stands between us and the service: the password goes only to whoever has its certificate.
#[test]
fn the_password_goes_only_to_the_right_service() {
    let (good, other) = (voucher(), voucher());
    for (tls, trust) in
        [(good.give("smtp.evil.example", 2100), &good.root), (good.give(HOST, 2020), &good.root), (other.give(HOST, 2100), &good.root)]
    {
        let post = Pretend::default();
        let r = refused(&settings(post.listen(Some(tls)), Some(trust.clone())));
        assert_eq!((r.kind, r.at.as_str()), (Kind::Later, "no connection (encryption or certificate)"), "{}", r.said);
        assert!(post.heard.lock().unwrap().is_empty());
    }
    // one that does not encrypt at all
    let post = Pretend::default();
    assert_eq!(refused(&settings(post.listen(None), Some(good.root.clone()))).kind, Kind::Later);
    assert!(post.heard.lock().unwrap().iter().all(|l| !l.contains("AUTH")));
}
#[test]
fn what_is_tried_again_and_what_never() {
    let post = Pretend::default();
    let m = settings(post.listen(None), None);
    for (word, answer, kind, at) in [
        ("", "421 busy, no words of theirs", Kind::Later, "421 at the greeting"),
        ("", "554 go away", Kind::Never, "554 at the greeting"),
        ("AUTH", "454 later", Kind::Later, "454 at signing in"),
        ("AUTH", "535 wrong", Kind::Locked, "535 at signing in"),
        ("MAIL", "535 this address may not send", Kind::Locked, "535 at the sender"),
        ("MAIL", "455 the day's mails are used up", Kind::Later, "455 at the sender"),
        ("RCPT", "550 nobody, eva@example.com", Kind::Never, "550 at the address"),
        ("RCPT", "451 greylisted", Kind::Later, "451 at the address"),
        ("DATA", "250 not what was asked", Kind::Later, "250 at the mail"),
        ("mail", "552-too\r\n552 big", Kind::Never, "552 at the mail"),
        ("mail", "", Kind::Later, "no connection (the mail)"),
        ("EHLO", "HTTP/1.1 400 Bad Request", Kind::Later, "no connection (hello)"),
        ("EHLO", "999 what", Kind::Later, "no connection (hello)"),
        ("EHLO", "ěšč", Kind::Later, "no connection (hello)"),
    ] {
        post.moods.lock().unwrap().push((word, answer));
        let r = refused(&m);
        assert_eq!((r.kind, r.at.as_str()), (kind, at), "{word} {answer}");
        assert!(post.moods.lock().unwrap().is_empty() && post.mails.lock().unwrap().is_empty());
    }
    // it has the mail already, so a broken goodbye changes nothing
    post.moods.lock().unwrap().push(("QUIT", ""));
    send(&m, &letter("x")).unwrap();
    // nobody there
    let gone = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().to_string();
    assert_eq!(refused(&settings(gone, None)).at, "no connection (reaching it)");
}
#[test]
fn an_endless_answer_and_a_very_slow_one_end() {
    let speak = |part: &'static [u8], wait: Duration| {
        let socket = TcpListener::bind("127.0.0.1:0").unwrap();
        let at = socket.local_addr().unwrap().to_string();
        std::thread::spawn(move || {
            let (mut s, _) = socket.accept().unwrap();
            while s.write_all(part).is_ok() {
                std::thread::sleep(wait);
            }
        });
        at
    };
    let endless = refused(&settings(speak(b"220-and on\r\n", Duration::ZERO), None));
    assert!(endless.said.contains("endless"), "{}", endless.said);
    let without_an_end = refused(&settings(speak(b"220 aaaaaaaaaaaaaaaa", Duration::ZERO), None));
    assert!(without_an_end.said.contains("endless"), "{}", without_an_end.said);
    // a word each second never ends by itself: the whole has 30 seconds
    let began = Instant::now();
    assert_eq!(refused(&settings(speak(b"2", Duration::from_secs(1)), None)).kind, Kind::Later);
    assert!((29..35).contains(&began.elapsed().as_secs()), "{:?}", began.elapsed());
}
#[test]
fn nothing_brings_a_line_of_its_own_into_a_mail() {
    let post = Pretend::default();
    let m = settings(post.listen(None), None);
    for to in ["eva@example.com>\r\nRCPT TO:<x@example.com", "eva@example.com\nBcc: x@example.com", "a b@example.com", ""] {
        let r = send(&m, &Letter { to: to.into(), ..letter("x") }).unwrap_err();
        assert_eq!((r.kind, r.at.as_str()), (Kind::Never, "the mail itself is broken"));
    }
    send(&m, &letter("one\r\n.\r\nMAIL FROM:<x@example.com>\r\ntwo\rthree")).unwrap();
    let mail = post.mails.lock().unwrap().pop().unwrap();
    assert_eq!(mail["textContent"], arrives("one\n.\nMAIL FROM:<x@example.com>\ntwo\rthree"));
    assert!(post.heard.lock().unwrap().iter().filter(|l| l.starts_with("MAIL")).count() == 1);
}
#[test]
fn trying_it_out_sends_an_invented_code_and_shows_the_services_words() {
    let post = Pretend::default();
    let m = settings(post.listen(None), None);
    let r = try_out(Some(&m), "Eva@example.com").unwrap();
    assert!(r["sent"] == true && r["seconds"].is_f64() && r["answer"] == "250 kept as 42", "{r}");
    let mail = post.mails.lock().unwrap().pop().unwrap();
    assert!(mail["subject"] == "Svalo verification code to sign in" && mail["to"][0]["email"] == "eva@example.com");
    post.moods.lock().unwrap().push(("AUTH", "535 Authentication credentials invalid"));
    let why = try_out(Some(&m), "eva@example.com").unwrap_err();
    assert!(why.contains("535 at signing in") && why.contains("credentials invalid") && !why.contains(PASSWORD));
    assert!(try_out(Some(&m), "eva").is_err() && try_out(None, "eva@example.com").is_err());
}
/// A wrong password, asked again with each mail, would get this server shut out over there.
#[tokio::test]
async fn after_a_refused_password_no_mail_tries_again() {
    let post = Pretend::default();
    let mut c = config();
    c.mail = Some(MailSettings { password: "wrong".into(), ..settings(post.listen(None), None) });
    let s = server_with(c, Db::in_memory().unwrap());
    let eva = s.person("Eva");
    s.sql(&format!("INSERT INTO emails (user, address, since) VALUES ('{}', 'eva@example.com', 1)", eva.id));
    for _ in 0..4 {
        s.send("", "POST", "/api/signin/mail", json!({ "address": "eva@example.com" })).await.ok();
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    assert_eq!(post.heard.lock().unwrap().iter().filter(|l| l.starts_with("AUTH")).count(), 1);
}
