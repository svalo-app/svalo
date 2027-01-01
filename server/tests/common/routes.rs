//! What the server answers to, read from the source, so that no request can be forgotten in a test.
use super::common::*;

/// Every address that changes something says `code`, but for the ones named here and in `also`.
pub async fn nothing_to_change(person: &Person<'_>, code: &str, also: &[&str]) {
    // Their account, and ways in and out. Also what asks for no sign-in
    let open = [
        "POST /me/moved",
        "POST /notices/read",
        "POST /passkeys/start",
        "POST /passkeys/finish",
        "POST /pair",
        "POST /spare-key",
        "POST /returns/{id}/refuse",
        "POST /recover/stop",
        "POST /signout",
        "POST /known",
        "POST /later/{id}/stop",
        "POST /password",
        "POST /email",
        "POST /email/finish",
        "POST /email/prove",
        "POST /email/prove/finish",
        "POST /app/let-in",
        // reads, see below
        "POST /sync",
        "POST /signin/key",
        "POST /join/key",
        "POST /join/start",
        "POST /join/finish",
        "POST /signin/start",
        "POST /signin/finish",
        "POST /pair/finish",
        "POST /join/mail",
        "POST /join/mail/finish",
        "POST /signin/mail",
        "POST /signin/mail/finish",
        "POST /signin/password",
        "POST /password/forgot",
        "POST /password/forgot/finish",
        "POST /email/undo",
        "POST /google/start",
        "POST /google/finish",
        "POST /app/start",
        "POST /app/finish",
        "POST /invites/look",
        "PUT /rooms/{room}/phones/{phone}",
        "PUT /api/reports/{id}",
    ];
    // Each of these only takes something back or away. A new one has to be put here on purpose
    let takes_back = [
        "DELETE /me",
        "DELETE /ai/{id}",
        "DELETE /api/reports/{id}",
        "DELETE /coach/clients/{id}",
        "DELETE /coach/coaches/{id}",
        "DELETE /devices/{id}",
        "DELETE /email",
        "DELETE /feedback/all/{n}",
        "DELETE /feedback/{id}",
        "DELETE /google",
        "DELETE /gym-hidden/{id}",
        "DELETE /hevy",
        "DELETE /passkeys/{id}",
        "DELETE /rooms/{room}",
        "DELETE /spare-key",
    ];
    let all = routes();
    let open: Vec<&str> = open.iter().chain(also).copied().collect();
    for route in open.iter().chain(&takes_back) {
        assert!(all.iter().any(|r| r == route), "{route} is gone");
    }
    let mut closed = 0;
    for route in &all {
        let (method, path) = route.split_once(' ').unwrap();
        if method == "GET" || open.contains(&route.as_str()) {
            continue;
        }
        if method == "DELETE" {
            assert!(takes_back.contains(&route.as_str()), "{route}");
            continue;
        }
        let path = path.replace("{n}", "1").replace("{id}", "1").replace("{edit}", "1").replace("{kind}", "note");
        let path: String = path.split('/').map(|p| if p.starts_with('{') { "x" } else { p }).collect::<Vec<_>>().join("/");
        let r = person.send(method, &format!("/api{path}"), json!({})).await;
        assert_eq!((r.status.as_u16(), &r.json()["error"]["code"]), (403, &json!(code)), "{route}: {}", r.text);
        closed += 1;
    }
    assert!(closed > 20, "{closed}");
}
/// "GET /me" and so on, as the source declares them.
pub fn routes() -> Vec<String> {
    fn files(folder: &std::path::Path, to: &mut Vec<std::path::PathBuf>) {
        for f in std::fs::read_dir(folder).unwrap() {
            let f = f.unwrap().path();
            if f.is_dir() { files(&f, to) } else { to.push(f) }
        }
    }
    let mut all = vec![];
    files(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/src")), &mut all);
    // A program that has more on top is tested with the same lists
    let below = std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../server/src"));
    if !env!("CARGO_PKG_NAME").ends_with("server") {
        files(below, &mut all);
    }
    let mut out = vec![];
    for f in all {
        let text: String = std::fs::read_to_string(f).unwrap().split_whitespace().collect();
        for part in text.split(".route(\"").skip(1) {
            let (path, rest) = part.split_once("\",").unwrap();
            if path.starts_with("/mcp") || path.starts_with("/oauth/") || path.starts_with("/.well-known") {
                continue;
            }
            let end = rest.find(".route(").or_else(|| rest.find(".layer(")).unwrap_or_else(|| rest.find("))").unwrap() + 1);
            let handlers = &rest[..end];
            for m in ["get", "post", "put", "patch", "delete"] {
                if handlers.contains(&format!("{m}(")) {
                    out.push(format!("{} {path}", m.to_uppercase()));
                }
            }
        }
    }
    out.sort();
    out.dedup();
    out
}
