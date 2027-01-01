//! Settings, read from the environment once at the start.
use std::path::PathBuf;
use url::Url;

/// Where Claude and ChatGPT take people back to, from their documentation (checked 2026-12-24).
pub const AI_ADDRESSES: &str = "claude.ai/api/mcp/auth_callback claude.com/api/mcp/auth_callback \
    chatgpt.com/connector_platform_oauth_redirect chatgpt.com/connector/oauth/";

#[derive(Clone)]
pub struct Config {
    /// Where people open the app, for example `https://gym.example.com`.
    pub origin: Url,
    /// Passkeys belong to this domain above the host of `origin`, so that they survive a move below it. Without it, to the host.
    pub above: Option<String>,
    pub database: PathBuf,
    pub listen: String,
    /// Replaces the built-in exercise list.
    pub catalog: Option<PathBuf>,
    /// Folder with the app's files, for a setup without another web server.
    pub web: Option<PathBuf>,
    /// AI services we know: a host with a path, with everything below it if it ends in `/`, or a whole host.
    /// Others may connect too, but the consent page warns about them.
    pub ai_hosts: Vec<String>,
    /// Pages that may call the interface from another origin, always without cookies: the phone app's shell.
    pub shells: Vec<String>,
    /// A server with subscribers: only its owner ever invites, and that cannot be switched.
    pub hosted: bool,
    /// The list for finding a gym is open to everybody, also without an account.
    pub gym_list: bool,
    /// Folder with what people are asked to accept before they share a gym. Without it nobody is asked. Read when the server
    /// starts and not here, so that a mistake in it never stops a backup.
    pub rules: Option<PathBuf>,
    /// Reports are taken from people without an account here, for the server of those who make the app.
    pub open_reports: bool,
    /// Those may bring a picture along.
    pub open_pictures: bool,
    /// Addresses that were turned away go to the system's log.
    pub log_refused: bool,
    /// Where Hevy answers, or nothing: then no connection to it exists.
    pub hevy: Option<Url>,
    /// The mail service. Without it nobody can sign in with an address here.
    pub mail: Option<MailSettings>,
    /// Our number at Google. Without it there is no button for it.
    pub google: Option<GoogleSettings>,
    /// The verified link that opens the Android app. Without it people type a code there, as before.
    pub app_link: Option<Url>,
    /// Whether the owner hears about newer servers. Without it nobody asks for them.
    pub news: Option<NewsSettings>,
    /// Opens the keys of other services that people left here. Not part of the database, and so not of its backups.
    pub key_file: PathBuf,
}

#[derive(Clone)]
pub struct MailSettings {
    /// The name of the mail service. Its certificate has to be for this name.
    pub host: String,
    /// Where we connect to, with the port: the same, or something on this machine that passes the encrypted bytes on.
    pub connect: String,
    pub user: String,
    pub password: String,
    /// The address that mails come from.
    pub from: String,
    /// The page that says what these mails are for, on our own address.
    pub about: String,
    /// How many mails with codes may go out in a day.
    pub codes: u32,
    /// Only for tests: a certificate that is believed as well. No setting leads here.
    pub trust: Option<Vec<u8>>,
}
impl MailSettings {
    /// `localhost` is a pretended service on this machine. `from_env` lets it be only where the app itself runs on `localhost`, for tests.
    pub fn plain(&self) -> bool {
        self.host == "localhost"
    }
    fn from_env(get: impl Fn(&str) -> Option<String>, origin: &str) -> Result<Option<Self>, String> {
        let names = ["SVALO_MAIL_HOST", "SVALO_MAIL_USER", "SVALO_MAIL_PASSWORD", "SVALO_MAIL_FROM"];
        let [Some(host), Some(user), Some(password), Some(from)] = names.map(&get) else {
            return if names.iter().any(|n| get(n).is_some()) { Err(format!("{} belong together", names.join(", "))) } else { Ok(None) };
        };
        let test = origin.starts_with("http://localhost");
        let good = |c: u8| c.is_ascii_alphanumeric() || c == b'-' || c == b'.';
        if !host.bytes().all(good) || (host != "localhost" && !host.contains('.')) {
            return Err("SVALO_MAIL_HOST is only a name, like smtp.example.com".into());
        }
        let connect = match get("SVALO_MAIL_CONNECT") {
            Some(c) => c,
            None if host == "localhost" => return Err("SVALO_MAIL_CONNECT is missing, for example 127.0.0.1:25".into()),
            None => format!("{host}:465"),
        };
        let (to, port) = connect.rsplit_once(':').unwrap_or_default();
        if to.is_empty() || port.parse::<u16>().is_err() {
            return Err("SVALO_MAIL_CONNECT must be like 127.0.0.1:8098".into());
        }
        if host == "localhost" && !(test && matches!(to, "127.0.0.1" | "localhost" | "[::1]")) {
            return Err(
                "SVALO_MAIL_HOST=localhost sends without encryption: only for tests, with SVALO_ORIGIN on http://localhost too".into()
            );
        }
        // Neither is said again here: this ends up in the log
        if user.len() > 255 || password.len() > 255 || (user.clone() + &password).contains(|c: char| c.is_control()) {
            return Err("SVALO_MAIL_USER and SVALO_MAIL_PASSWORD: at most 255 bytes each, in one line".into());
        }
        let from = crate::shared::post::address(&from).ok_or("SVALO_MAIL_FROM must be a bare address, like svalo@example.com")?;
        let codes = get("SVALO_CODES_A_DAY").map_or(Ok(200), |n| n.parse()).map_err(|_| "SVALO_CODES_A_DAY must be a number")?;
        Ok(Some(MailSettings { host, connect, user, password, from, about: format!("{origin}/privacy"), codes, trust: None }))
    }
}
#[derive(Clone)]
pub struct NewsSettings {
    /// `owner/name` at GitHub, whose releases count here.
    pub from: String,
    /// The two files between the server and the command that asks, see `news`.
    pub wish: PathBuf,
    pub told: PathBuf,
}
/// Where the command `news` asks. Another address is only for tests, and it has to be on this machine or encrypted.
pub fn github() -> Result<Url, String> {
    outside("SVALO_NEWS_AT", &std::env::var("SVALO_NEWS_AT").unwrap_or_else(|_| "https://api.github.com".into()))
}
#[derive(Clone)]
pub struct GoogleSettings {
    /// Where the person is sent.
    pub page: Url,
    /// Where we ask who it was.
    pub token: Url,
    pub id: String,
    pub secret: String,
}

/// Another server: encrypted, or on this machine for tests. Only the host, the program knows the rest.
pub fn outside(name: &str, text: &str) -> Result<Url, String> {
    let u = Url::parse(text).map_err(|e| format!("{name}: {e}"))?;
    let here = u.scheme() == "http" && matches!(u.host_str(), Some("localhost" | "127.0.0.1"));
    let bare = u.path() == "/" && u.query().is_none() && u.fragment().is_none() && u.username().is_empty() && u.password().is_none();
    if (u.scheme() == "https" || here) && bare { Ok(u) } else { Err(format!("{name} must be like https://api.example.com, or \"off\"")) }
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let get = |name: &str| std::env::var(name).ok().filter(|v| !v.trim().is_empty());
        let on = |name: &str| get(name).is_some_and(|v| v == "on" || v == "1");
        let words = |name: &str, usual: &str| get(name).unwrap_or_else(|| usual.into()).split_whitespace().map(str::to_owned).collect();
        let origin = get("SVALO_ORIGIN").ok_or("SVALO_ORIGIN is missing, for example https://gym.example.com")?;
        let origin = Url::parse(&origin).map_err(|e| format!("SVALO_ORIGIN: {e}"))?;
        let hosted = get("SVALO_HOSTED").is_some_and(|v| v != "0");
        // A trial runs beside the real server, and must not do anything outside
        let trial = get("SVALO_TRIAL").is_some_and(|v| v != "0");
        // Off until someone switches it on: nobody has tried it with a real account yet, and for paid services Hevy's terms want an agreement
        let hevy = match get("SVALO_HEVY").as_deref() {
            None | Some("off" | "0") => None,
            Some("on" | "1") => Some("https://api.hevyapp.com".to_owned()),
            Some(other) => Some(other.to_owned()),
        };
        let database: PathBuf = get("SVALO_DB").unwrap_or_else(|| "svalo.db".into()).into();
        let mail = MailSettings::from_env(get, &origin.origin().ascii_serialization())?.filter(|_| !trial);
        let google = match (get("SVALO_GOOGLE_ID"), get("SVALO_GOOGLE_SECRET")) {
            (Some(id), Some(secret)) if !trial => {
                let at = |usual: &str| outside("SVALO_GOOGLE", &get("SVALO_GOOGLE").unwrap_or_else(|| usual.into()));
                Some(GoogleSettings { page: at("https://accounts.google.com")?, token: at("https://oauth2.googleapis.com")?, id, secret })
            }
            (Some(_), None) | (None, Some(_)) => return Err("SVALO_GOOGLE_ID and SVALO_GOOGLE_SECRET belong together".into()),
            _ => None,
        };
        let app_link = get("SVALO_APP_LINK").map(|l| Url::parse(&l).map_err(|e| format!("SVALO_APP_LINK: {e}"))).transpose()?;
        if app_link.as_ref().is_some_and(|l| l.scheme() != "https" || l.query().is_some() || l.fragment().is_some()) {
            return Err("SVALO_APP_LINK must be like https://example.com/app".into());
        }
        let from = get("SVALO_NEWS_FROM").unwrap_or_else(|| "svalo-app/svalo".into());
        if !crate::news::is_repository(&from) {
            return Err("SVALO_NEWS_FROM must be like svalo-app/svalo".into());
        }
        let news = (on("SVALO_NEWS") && !trial).then(|| NewsSettings {
            from,
            wish: get("SVALO_NEWS_WISH").unwrap_or_else(|| "/run/svalo/news-wanted".into()).into(),
            told: get("SVALO_NEWS_TOLD").unwrap_or_else(|| "/var/lib/svalo-news/news.json".into()).into(),
        });
        let config = Config {
            mail,
            news,
            google,
            app_link,
            origin,
            above: get("SVALO_PASSKEY_DOMAIN"),
            key_file: get("SVALO_KEY_FILE").map_or_else(|| database.with_extension("key"), Into::into),
            database,
            hevy: hevy.filter(|_| !trial).map(|h| outside("SVALO_HEVY", &h)).transpose()?,
            listen: get("SVALO_LISTEN").unwrap_or_else(|| "127.0.0.1:8095".into()),
            catalog: get("SVALO_CATALOG").map(Into::into),
            web: get("SVALO_WEB").map(Into::into),
            ai_hosts: words("SVALO_AI_HOSTS", AI_ADDRESSES),
            shells: words("SVALO_SHELLS", "https://localhost capacitor://localhost"),
            hosted,
            gym_list: on("SVALO_GYM_LIST"),
            rules: get("SVALO_RULES").map(Into::into),
            open_reports: on("SVALO_OPEN_REPORTS") || get("SVALO_OPEN_REPORTS").as_deref() == Some("pictures"),
            open_pictures: get("SVALO_OPEN_REPORTS").as_deref() == Some("pictures"),
            log_refused: on("SVALO_LOG_REFUSED"),
        };
        if !config.secure() && config.origin.host_str() != Some("localhost") {
            return Err("SVALO_ORIGIN must start with https://. Only http://localhost is allowed without it".into());
        }
        config.passkey_domain()?;
        Ok(config)
    }
    /// What passkeys belong to. A whole ending such as "app" belongs to nobody, and browsers refuse it.
    pub fn passkey_domain(&self) -> Result<&str, String> {
        let host = self.origin.host_str().ok_or("SVALO_ORIGIN has no host")?;
        let Some(domain) = self.above.as_deref() else { return Ok(host) };
        let is_name = self.origin.domain().is_some();
        let above = domain.contains('.') && !domain.starts_with('.') && host.ends_with(&format!(".{domain}"));
        if domain == host || (above && is_name) {
            Ok(domain)
        } else {
            Err(format!("SVALO_PASSKEY_DOMAIN must be {host} or a domain above it, like example.com for https://app.example.com"))
        }
    }
    pub fn secure(&self) -> bool {
        self.origin.scheme() == "https"
    }
    /// Without a slash at the end, as browsers send it.
    pub fn origin_text(&self) -> String {
        self.origin.origin().ascii_serialization()
    }
    pub fn mcp_url(&self) -> String {
        format!("{}/mcp", self.origin_text())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn mail(more: &[(&str, &str)]) -> Result<Option<MailSettings>, String> {
        mail_on(more, "http://localhost:8095")
    }
    fn mail_on(more: &[(&str, &str)], origin: &str) -> Result<Option<MailSettings>, String> {
        let mut all = vec![
            ("SVALO_MAIL_HOST", "smtp.example.com"),
            ("SVALO_MAIL_USER", "ocid1.user.oc1..x@ocid1.tenancy.oc1..y.zz.com"),
            ("SVALO_MAIL_PASSWORD", "a$ b;\"{>"),
            ("SVALO_MAIL_FROM", "Svalo@example.com"),
        ];
        all.extend(more);
        MailSettings::from_env(|name| all.iter().rfind(|(n, _)| *n == name).map(|(_, v)| (*v).to_owned()).filter(|v| !v.is_empty()), origin)
    }
    #[test]
    fn a_mail_service_by_settings_alone() {
        let m = mail(&[]).unwrap().unwrap();
        assert_eq!((m.connect.as_str(), m.from.as_str(), m.codes, m.plain()), ("smtp.example.com:465", "svalo@example.com", 200, false));
        let m = mail(&[("SVALO_MAIL_CONNECT", "127.0.0.1:8098"), ("SVALO_CODES_A_DAY", "50")]).unwrap().unwrap();
        assert_eq!((m.host.as_str(), m.connect.as_str(), m.codes), ("smtp.example.com", "127.0.0.1:8098", 50));
        assert!(MailSettings::from_env(|_| None, "https://gym.example.com").unwrap().is_none());
        assert!(mail(&[("SVALO_MAIL_HOST", "localhost"), ("SVALO_MAIL_CONNECT", "127.0.0.1:25")]).unwrap().unwrap().plain());
        let long = "x".repeat(256);
        for bad in [
            ("SVALO_MAIL_PASSWORD", ""),
            ("SVALO_MAIL_HOST", "https://smtp.example.com"),
            ("SVALO_MAIL_HOST", "smtp"),
            ("SVALO_MAIL_HOST", "localhost"),
            ("SVALO_MAIL_CONNECT", "127.0.0.1"),
            ("SVALO_MAIL_CONNECT", ":25"),
            ("SVALO_MAIL_FROM", "Svalo <svalo@example.com>"),
            ("SVALO_MAIL_USER", "eva\r\nRCPT TO:<x@example.com>"),
            ("SVALO_MAIL_PASSWORD", &long),
            ("SVALO_CODES_A_DAY", "many"),
        ] {
            let why = mail(&[bad]).err().unwrap_or_else(|| panic!("{bad:?}"));
            assert!(!why.contains("a$ b") && !why.contains("ocid1"), "{why}");
        }
        // nothing goes over a network in plain text, not even by way of something on this machine that passes it on
        assert!(mail_on(&[("SVALO_MAIL_HOST", "localhost"), ("SVALO_MAIL_CONNECT", "127.0.0.1:8098")], "https://gym.example.com").is_err());
        let m = mail_on(&[("SVALO_MAIL_CONNECT", "127.0.0.1:8098")], "https://gym.example.com").unwrap().unwrap();
        assert!(!m.plain() && m.about == "https://gym.example.com/privacy");
        assert!(mail(&[("SVALO_MAIL_HOST", "localhost"), ("SVALO_MAIL_CONNECT", "10.0.0.1:25")]).is_err());
        assert!(mail(&[("SVALO_MAIL_HOST", "localhost"), ("SVALO_MAIL_CONNECT", "localhost.evil.example:25")]).is_err());
    }
}
