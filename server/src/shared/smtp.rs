//! Hands one mail to a mail service in the way that all of them understand (SMTP), so that changing the service takes other
//! settings and no other program. Encrypted from the first byte: nothing can talk it down to plain text.
use super::{letter::Letter, outside, secret};
use crate::config::MailSettings;
use base64::{Engine, engine::general_purpose::STANDARD};
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned, pki_types::ServerName};
use std::{
    io::{self, Read, Write},
    net::{TcpStream, ToSocketAddrs},
    sync::Arc,
    time::{Duration, Instant},
};

/// For everything together, however slowly the other side speaks.
const LONGEST: Duration = Duration::from_secs(30);
const TO_CONNECT: Duration = Duration::from_secs(10);
/// All that a service may say in one answer. The usual is a few hundred bytes.
const LONGEST_ANSWER: usize = 16 * 1024;

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Kind {
    /// Worth another try.
    Later,
    /// The same again would get the same answer.
    Never,
    /// Wrong user or password, or an address that may not send. Asked again and again, a service shuts us out altogether.
    Locked,
}
/// `at`: for our log, without the address and without the words of the service. `said`: those words, only for whoever tries it out.
#[derive(Debug)]
pub struct Refused {
    pub kind: Kind,
    pub at: String,
    pub said: String,
}
fn broken(at: &str, why: &impl ToString) -> Refused {
    Refused { kind: Kind::Later, at: format!("no connection ({at})"), said: why.to_string() }
}

/// Every read and write gets only the time that is left of the whole.
struct Limited {
    line: TcpStream,
    ends: Instant,
}
impl Limited {
    fn left(&self) -> io::Result<Option<Duration>> {
        let left = self.ends.saturating_duration_since(Instant::now());
        if left.is_zero() { Err(io::ErrorKind::TimedOut.into()) } else { Ok(Some(left)) }
    }
}
impl Read for Limited {
    fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
        self.line.set_read_timeout(self.left()?)?;
        self.line.read(into)
    }
}
impl Write for Limited {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.line.set_write_timeout(self.left()?)?;
        self.line.write(bytes)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.line.flush()
    }
}
enum Stream {
    Locked(Box<StreamOwned<ClientConnection, Limited>>),
    /// Only to this very machine, see `config.rs`.
    Plain(Limited),
}
impl Read for Stream {
    fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
        match self {
            Stream::Locked(s) => s.read(into),
            Stream::Plain(s) => s.read(into),
        }
    }
}
impl Write for Stream {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        match self {
            Stream::Locked(s) => s.write(bytes),
            Stream::Plain(s) => s.write(bytes),
        }
    }
    fn flush(&mut self) -> io::Result<()> {
        match self {
            Stream::Locked(s) => s.flush(),
            Stream::Plain(s) => s.flush(),
        }
    }
}

fn connect(settings: &MailSettings) -> Result<Stream, Refused> {
    let ends = Instant::now() + LONGEST;
    let mut last = io::Error::from(io::ErrorKind::NotFound);
    let mut line = None;
    for address in settings.connect.to_socket_addrs().map_err(|e| broken("name", &e))? {
        match TcpStream::connect_timeout(
            &address,
            TO_CONNECT.min(ends.saturating_duration_since(Instant::now()).max(Duration::from_millis(1))),
        ) {
            Ok(l) => {
                line = Some(l);
                break;
            }
            Err(e) => last = e,
        }
    }
    let line = Limited { line: line.ok_or_else(|| broken("reaching it", &last))?, ends };
    if settings.plain() {
        return Ok(Stream::Plain(line));
    }
    let mut roots = RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.to_vec() };
    if let Some(more) = &settings.trust {
        roots.add(more.clone().into()).map_err(|e| broken("certificate", &e))?;
    }
    let client = ClientConfig::builder_with_provider(outside::encryption())
        .with_safe_default_protocol_versions()
        .map_err(|e| broken("encryption", &e))?
        .with_root_certificates(roots)
        .with_no_client_auth();
    // The name of the service, not the address we connect to: a pass-through in between can't pretend to be it
    let name = ServerName::try_from(settings.host.clone()).map_err(|e| broken("name", &e))?;
    let mut stream = StreamOwned::new(ClientConnection::new(Arc::new(client), name).map_err(|e| broken("encryption", &e))?, line);
    // Before anything is said, so that a wrong certificate is called that in the log
    while stream.conn.is_handshaking() {
        stream.conn.complete_io(&mut stream.sock).map_err(|e| {
            let what = if e.get_ref().is_some_and(|e| e.is::<rustls::Error>()) { "encryption or certificate" } else { "encryption" };
            broken(what, &e)
        })?;
    }
    Ok(Stream::Locked(Box::new(stream)))
}

struct Talk {
    stream: Stream,
    /// Read, but not yet used.
    rest: Vec<u8>,
}
impl Talk {
    /// One whole answer: its number and its words.
    fn answer(&mut self, at: &'static str) -> Result<(u16, String), Refused> {
        let (mut all, mut size) = (String::new(), 0);
        loop {
            while let Some(end) = self.rest.iter().position(|b| *b == b'\n') {
                let line: Vec<u8> = self.rest.drain(..=end).collect();
                size += line.len();
                let line = String::from_utf8_lossy(&line).trim_end().to_owned();
                let number = line.get(..3).and_then(|n| n.parse::<u16>().ok()).filter(|n| (200..600).contains(n));
                let number = number.ok_or_else(|| broken(at, &"this is not a mail service"))?;
                all.push_str(&line);
                all.push('\n');
                if line.as_bytes().get(3) != Some(&b'-') {
                    return Ok((number, all.trim_end().to_owned()));
                }
            }
            if size + self.rest.len() > LONGEST_ANSWER {
                return Err(broken(at, &"an endless answer"));
            }
            let mut part = [0; 2048];
            let n = self.stream.read(&mut part).map_err(|e| broken(at, &e))?;
            if n == 0 {
                return Err(broken(at, &"it hung up"));
            }
            self.rest.extend_from_slice(part.get(..n).unwrap_or_default());
        }
    }
    fn say(&mut self, words: &[u8], at: &'static str) -> Result<(u16, String), Refused> {
        self.stream.write_all(words).and_then(|()| self.stream.flush()).map_err(|e| broken(at, &e))?;
        self.answer(at)
    }
}
fn must(at: &str, wanted: u16, (number, said): (u16, String)) -> Result<String, Refused> {
    if number / 100 == wanted {
        return Ok(said);
    }
    let kind = match number {
        530 | 534 | 535 => Kind::Locked,
        500..=599 => Kind::Never,
        // Also 455, which some services say when a minute's or a day's mails are used up
        _ => Kind::Later,
    };
    Err(Refused { kind, at: format!("{number} at {at}"), said })
}

/// Returns what the service said at the end.
pub fn send(settings: &MailSettings, letter: &Letter) -> Result<String, Refused> {
    let broken_letter = || Refused { kind: Kind::Never, at: "the mail itself is broken".into(), said: String::new() };
    let mail = written(settings, letter).ok_or_else(broken_letter)?;
    let mut talk = Talk { stream: connect(settings)?, rest: vec![] };
    let said = talk.answer("the greeting")?;
    must("the greeting", 2, said)?;
    let said = talk.say(format!("EHLO {}\r\n", domain(&settings.from)).as_bytes(), "hello")?;
    must("hello", 2, said)?;
    let key = STANDARD.encode(format!("\0{}\0{}", settings.user, settings.password));
    let said = talk.say(format!("AUTH PLAIN {key}\r\n").as_bytes(), "signing in")?;
    must("signing in", 2, said)?;
    let said = talk.say(format!("MAIL FROM:<{}>\r\n", settings.from).as_bytes(), "the sender")?;
    must("the sender", 2, said)?;
    let said = talk.say(format!("RCPT TO:<{}>\r\n", letter.to).as_bytes(), "the address")?;
    must("the address", 2, said)?;
    let said = talk.say(b"DATA\r\n", "the mail")?;
    must("the mail", 3, said)?;
    let said = talk.say(mail.as_bytes(), "the mail")?;
    let said = must("the mail", 2, said)?;
    // It has the mail now, whatever comes of this
    let _ = talk.say(b"QUIT\r\n", "goodbye");
    Ok(said)
}
fn domain(address: &str) -> &str {
    address.rsplit_once('@').map_or(address, |(_, domain)| domain)
}
/// The mail as it goes over the line, with its end. Nothing if something in it could bring in a line of its own.
fn written(settings: &MailSettings, letter: &Letter) -> Option<String> {
    let plain = |s: &str| !s.is_empty() && s.bytes().all(|c| (b' '..=b'~').contains(&c));
    let bare = |a: &str| plain(a) && !a.contains(['<', '>', ' ']);
    if !bare(&settings.from) || !bare(&letter.to) || !plain(letter.subject) {
        return None;
    }
    let date = jiff::fmt::rfc2822::to_string(&jiff::Timestamp::now().to_zoned(jiff::tz::TimeZone::UTC)).ok()?;
    let id = secret::token("").ok()?;
    // Without an address of ours in it, some mail services add a button to unsubscribe, and whoever taps it never gets a code again. This one opens
    // a page. It says nothing about who got the mail, and no "-Post" line lets a mail program do anything by itself.
    let about = &settings.about;
    if !bare(about) {
        return None;
    }
    let domain = domain(&settings.from);
    // The same words twice: as they are, and with the look. A mail program shows the last one it understands
    let border = secret::token("").ok()?;
    let part = |kind: &str, words: &str| {
        let (coding, body) = coded(words);
        format!("--{border}\r\nContent-Type: text/{kind}; charset=utf-8\r\nContent-Transfer-Encoding: {coding}\r\n\r\n{body}\r\n")
    };
    Some(format!(
        "From: Svalo <{from}>\r\nTo: <{to}>\r\nSubject: {subject}\r\nDate: {date}\r\nMessage-ID: <{id}@{domain}>\r\n\
         List-Unsubscribe: <{about}>\r\nAuto-Submitted: auto-generated\r\nMIME-Version: 1.0\r\n\
         Content-Type: multipart/alternative; boundary=\"{border}\"\r\n\r\n{text}{html}--{border}--\r\n.\r\n",
        from = settings.from,
        to = letter.to,
        subject = letter.subject,
        text = part("plain", &letter.text(domain)),
        html = part("html", &letter.html(domain)),
    ))
}
/// How a part is written, and its lines. None of them can end the mail.
fn coded(words: &str) -> (&'static str, String) {
    let lines: Vec<&str> = words.lines().collect();
    if lines.iter().all(|l| l.len() <= 900 && l.bytes().all(|c| c == b'\t' || (b' '..=b'~').contains(&c))) {
        // A line that begins with a dot would end the mail
        return ("7bit", lines.iter().map(|l| if l.starts_with('.') { format!(".{l}\r\n") } else { format!("{l}\r\n") }).collect());
    }
    let packed: Vec<char> = STANDARD.encode(lines.join("\r\n") + "\r\n").chars().collect();
    ("base64", packed.chunks(76).map(|l| l.iter().collect::<String>() + "\r\n").collect())
}
