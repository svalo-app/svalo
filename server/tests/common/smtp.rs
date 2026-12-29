//! A mail service that is only pretended, encrypted or not. It speaks strictly, so that a mail that a real one would refuse fails here.
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    sync::{Arc, Mutex},
};
pub const USER: &str = "ocid1.user.oc1..x@ocid1.tenancy.oc1..y.zz.com";
pub const ABOUT: &str = "https://gym.example.com/privacy";
pub const PASSWORD: &str = "a$ b;\"{>";

#[derive(Clone, Default)]
pub struct Pretend {
    pub mails: Arc<Mutex<Vec<Value>>>,
    /// What it answers instead of the usual, first come first served: at which word, and the whole answer. Nothing: it hangs up.
    pub moods: Arc<Mutex<Vec<(&'static str, &'static str)>>>,
    /// Every line that came in.
    pub heard: Arc<Mutex<Vec<String>>>,
}
impl Pretend {
    /// Returns where it listens. Ends with the test.
    pub fn listen(&self, tls: Option<Arc<rustls::ServerConfig>>) -> String {
        let socket = TcpListener::bind("127.0.0.1:0").unwrap();
        let at = socket.local_addr().unwrap().to_string();
        let own = self.clone();
        std::thread::spawn(move || {
            for line in socket.incoming() {
                let (own, tls) = (own.clone(), tls.clone());
                std::thread::spawn(move || {
                    let line = line.unwrap();
                    match tls {
                        Some(tls) => own.talk(rustls::StreamOwned::new(rustls::ServerConnection::new(tls).unwrap(), line)),
                        None => own.talk(Plain(line)),
                    }
                });
            }
        });
        at
    }
    fn mood(&self, word: &str, usual: &'static str) -> &'static str {
        let mut moods = self.moods.lock().unwrap();
        if moods.first().is_some_and(|(at, _)| *at == word) { moods.remove(0).1 } else { usual }
    }
    fn talk(&self, line: impl Read + Write) {
        let mut line = BufReader::new(line);
        let greeting = self.mood("", "220 pretend ESMTP");
        if greeting.is_empty() || line.get_mut().write_all(format!("{greeting}\r\n").as_bytes()).is_err() {
            return;
        }
        let (mut signed_in, mut from, mut to) = (false, String::new(), String::new());
        loop {
            let mut said = String::new();
            if !matches!(line.read_line(&mut said), Ok(1..)) {
                return;
            }
            let said = said.strip_suffix("\r\n").expect("a line ends with both signs").to_owned();
            self.heard.lock().unwrap().push(said.clone());
            let word = said.split([' ', ':']).next().unwrap().to_owned();
            let in_brackets = || said.split_once('<').unwrap().1.strip_suffix('>').unwrap().to_owned();
            let usual = match word.as_str() {
                "EHLO" => "250-pretend\r\n250-SIZE 2000000\r\n250 AUTH PLAIN LOGIN",
                "AUTH" => {
                    let key = STANDARD.decode(said.strip_prefix("AUTH PLAIN ").unwrap()).unwrap();
                    signed_in = key == format!("\0{USER}\0{PASSWORD}").into_bytes();
                    if signed_in { "235 fine" } else { "535 Authentication credentials invalid" }
                }
                "MAIL" if signed_in => {
                    from = in_brackets();
                    "250 fine"
                }
                "RCPT" if signed_in => {
                    to = in_brackets();
                    "250 fine"
                }
                "DATA" if !to.is_empty() => "354 go on",
                "QUIT" => "221 bye",
                _ => "503 not now",
            };
            let answer = self.mood(&word, usual);
            if answer.is_empty() || line.get_mut().write_all(format!("{answer}\r\n").as_bytes()).is_err() || word == "QUIT" {
                return;
            }
            if word == "DATA" && answer.starts_with("354") {
                let mut mail = String::new();
                while !mail.ends_with("\r\n.\r\n") {
                    if !matches!(line.read_line(&mut mail), Ok(1..)) {
                        return;
                    }
                }
                let answer = self.mood("mail", "250 kept as 42");
                if answer.starts_with('2') {
                    self.mails.lock().unwrap().push(read(&mail, &from, &to));
                }
                if answer.is_empty() || line.get_mut().write_all(format!("{answer}\r\n").as_bytes()).is_err() {
                    return;
                }
            }
        }
    }
}
struct Plain(TcpStream);
impl Read for Plain {
    fn read(&mut self, into: &mut [u8]) -> std::io::Result<usize> {
        self.0.read(into)
    }
}
impl Write for Plain {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.write(bytes)
    }
    fn flush(&mut self) -> std::io::Result<()> {
        self.0.flush()
    }
}
/// Takes a mail apart as a mail program does.
fn read(mail: &str, from: &str, to: &str) -> Value {
    assert!(!mail.replace("\r\n", "").contains(['\r', '\n']) && mail.split("\r\n").all(|l| l.len() <= 998), "{mail:?}");
    let (head, body) = mail.strip_suffix(".\r\n").unwrap().split_once("\r\n\r\n").unwrap();
    let heads: Vec<(String, String)> =
        head.split("\r\n").map(|l| l.split_once(": ").unwrap()).map(|(a, b)| (a.to_lowercase(), b.to_owned())).collect();
    let one = |name: &str| {
        let all: Vec<_> = heads.iter().filter(|(n, _)| n == name).collect();
        assert_eq!(all.len(), 1, "{name}: {head}");
        all[0].1.clone()
    };
    assert_eq!((one("from"), one("to"), heads.len()), (format!("Svalo <{from}>"), format!("<{to}>"), 9), "{head}");
    // One that opens a page, the same for everybody, and that no mail program follows by itself: heads has no "-post"
    assert_eq!(one("list-unsubscribe"), format!("<{ABOUT}>"));
    assert!(heads.iter().all(|(n, _)| n != "list-unsubscribe-post"));
    assert!(one("date").ends_with(" +0000") && one("message-id").ends_with(&format!("@{}>", from.split('@').nth(1).unwrap())), "{head}");
    assert_eq!(one("auto-submitted"), "auto-generated");
    let border = one("content-type").strip_prefix("multipart/alternative; boundary=\"").unwrap().strip_suffix('"').unwrap().to_owned();
    assert!((20..=70).contains(&border.len()) && border.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_".contains(&c)), "{border}");
    let inside = body.strip_prefix(&format!("--{border}\r\n")).unwrap().strip_suffix(&format!("\r\n--{border}--\r\n")).unwrap();
    let parts: Vec<_> = inside.split(&format!("\r\n--{border}\r\n")).collect();
    assert_eq!(parts.len(), 2, "{body}");
    let (text, html) = (part(parts[0], "plain"), part(parts[1], "html"));
    // Both say the same
    let words = |s: &str| s.split_whitespace().map(str::to_owned).collect::<Vec<_>>();
    assert_eq!(words(&shown(&html)), words(&format!("Svalo {text}")));
    for loads in ["src=", "href", "url(", "http", "<script", "<form"] {
        assert!(!html.contains(loads), "{html}");
    }
    json!({ "sender": { "email": from }, "to": [{ "email": to }], "subject": one("subject"), "textContent": text, "htmlContent": html })
}
fn part(part: &str, kind: &str) -> String {
    let (head, body) = part.split_once("\r\n\r\n").unwrap();
    let coding = head.strip_prefix(&format!("Content-Type: text/{kind}; charset=utf-8\r\nContent-Transfer-Encoding: ")).unwrap();
    match coding {
        "7bit" => {
            assert!(body.is_ascii());
            body.split("\r\n").map(|l| l.strip_prefix('.').unwrap_or(l)).collect::<Vec<_>>().join("\n")
        }
        "base64" => String::from_utf8(STANDARD.decode(body.replace("\r\n", "")).unwrap()).unwrap().replace("\r\n", "\n"),
        other => panic!("{other}"),
    }
}
/// The words that somebody sees.
fn shown(html: &str) -> String {
    let body = html.split_once("<body").unwrap().1;
    let words: String = format!("<{body}").split('<').skip(1).map(|t| format!(" {}", t.split_once('>').unwrap().1)).collect();
    let signs = [("&nbsp;", " "), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&#39;", "'"), ("&amp;", "&")];
    signs.iter().fold(words, |w, (from, to)| w.replace(from, to))
}
