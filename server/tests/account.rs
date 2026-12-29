//! Joining, signing in, and who may do what with an account.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;

#[tokio::test]
async fn join_with_an_invite_and_sign_in_again() {
    let s = server();
    let mut key = Passkey::new(1);
    let me = key.join(&s, &s.invite("join", None, true), "  Eva   N ").await.ok();
    assert_eq!(me["me"]["name"], "Eva N");
    assert_eq!(me["me"]["owner"], true);
    key.counter = 1;
    let again = key.sign_in(&s, "", &Lies::default()).await.ok();
    assert_ne!(me["token"], again["token"]);
    assert_eq!(again["me"]["devices"].as_array().unwrap().len(), 2);
    assert_eq!(s.send(again["token"].as_str().unwrap(), "GET", "/api/me", Value::Null).await.ok()["name"], "Eva N");
}
#[tokio::test]
async fn the_passkey_must_be_findable_without_a_name() {
    let s = server();
    let o = s.send("", "POST", "/api/join/start", json!({ "invite": s.invite("join", None, false), "name": "Eva" })).await.ok()["options"]
        .clone();
    assert_eq!(o["authenticatorSelection"]["residentKey"], "required");
    assert_eq!(o["authenticatorSelection"]["userVerification"], "required");
}
#[tokio::test]
async fn an_invite_works_once_even_when_two_start_together() {
    let s = server();
    let invite = s.invite("join", None, false);
    let start = async || s.send("", "POST", "/api/join/start", json!({ "invite": invite, "name": "X" })).await.ok();
    let (a, b) = (start().await, start().await);
    let finish = async |v: &Value, seed: u8| {
        let c = Passkey::new(seed).create(&v["options"], &Lies::default());
        s.send("", "POST", "/api/join/finish", json!({ "flow": v["flow"], "credential": c, "device": "P" })).await
    };
    finish(&a, 1).await.ok();
    finish(&b, 2).await.fails("forbidden");
    assert_eq!(s.count("SELECT count(*) FROM users"), 1);
    Passkey::new(3).join(&s, &invite, "Y").await.fails("forbidden");
}
#[tokio::test]
async fn wrong_and_old_invites_are_refused() {
    let s = server();
    Passkey::new(1).join(&s, "guess", "Eva").await.fails("forbidden");
    let invite = s.invite("join", None, false);
    s.sql("UPDATE invites SET expires = 1");
    Passkey::new(1).join(&s, &invite, "Eva").await.fails("forbidden");
    // a coach's code is no way into the server
    let p = s.person("Petr");
    let code = p.post("/api/coach/invites", json!({ "history": true })).await.ok()["code"].as_str().unwrap().to_owned();
    Passkey::new(1).join(&s, &code, "Eva").await.fails("forbidden");
}
#[tokio::test]
async fn forged_sign_ins_are_refused() {
    let s = server();
    let mut key = Passkey::new(1);
    key.join(&s, &s.invite("join", None, false), "Eva").await.ok();
    key.sign_in(&s, "", &Lies { origin: "https://gym.example.com.evil.net", ..Lies::default() }).await.fails("forbidden");
    key.sign_in(&s, "", &Lies { origin: "https://other.example.com", ..Lies::default() }).await.fails("forbidden");
    key.sign_in(&s, "", &Lies { host: "evil.net", ..Lies::default() }).await.fails("forbidden");
    key.sign_in(&s, "", &Lies { flags: 0x01, ..Lies::default() }).await.fails("forbidden"); // held in the hand, but no fingerprint or PIN
    let mut other = Passkey::new(2);
    other.id = key.id.clone();
    other.user = key.user.clone(); // the right names, the wrong key
    other.sign_in(&s, "", &Lies::default()).await.fails("forbidden");
    // one's own valid key with someone else's user id
    let mut mallory = Passkey::new(3);
    mallory.join(&s, &s.invite("join", None, false), "Mallory").await.ok();
    mallory.user = key.user.clone();
    mallory.sign_in(&s, "", &Lies::default()).await.fails("forbidden");
}
#[tokio::test]
async fn an_answer_cannot_be_sent_twice() {
    let s = server();
    let mut key = Passkey::new(1);
    key.join(&s, &s.invite("join", None, false), "Eva").await.ok();
    let start = s.send("", "POST", "/api/signin/start", json!({})).await.ok();
    let body = json!({ "flow": start["flow"], "credential": key.sign(&start["options"], &Lies::default()), "device": "L" });
    s.send("", "POST", "/api/signin/finish", body.clone()).await.ok();
    s.send("", "POST", "/api/signin/finish", body.clone()).await.fails("forbidden");
    let other = s.send("", "POST", "/api/signin/start", json!({})).await.ok();
    s.send("", "POST", "/api/signin/finish", json!({ "flow": other["flow"], "credential": body["credential"], "device": "L" }))
        .await
        .fails("forbidden");
}
#[tokio::test]
async fn a_copied_passkey_is_noticed() {
    let s = server();
    let mut key = Passkey::new(1);
    key.counter = 5;
    key.join(&s, &s.invite("join", None, false), "Eva").await.ok();
    key.counter = 9;
    key.sign_in(&s, "", &Lies::default()).await.ok();
    key.counter = 7;
    key.sign_in(&s, "", &Lies::default()).await.fails("forbidden");
}
#[tokio::test]
async fn confirming_refreshes_the_sign_in_that_is_there() {
    let s = server();
    let mut key = Passkey::new(1);
    let token = key.join(&s, &s.invite("join", None, false), "Eva").await.ok()["token"].as_str().unwrap().to_owned();
    s.sql("UPDATE sessions SET passkey_at = 1");
    s.send(&token, "DELETE", "/api/me", Value::Null).await.fails("confirm");
    s.send(&token, "POST", "/api/passkeys/start", json!({})).await.fails("confirm");
    s.send(&token, "POST", "/api/ai/keys", json!({ "name": "x", "history": true })).await.fails("confirm");
    let r = key.sign_in(&s, &token, &Lies::default()).await.ok();
    assert!(r.get("token").is_none());
    assert_eq!(s.count("SELECT count(*) FROM sessions"), 1);
    s.send(&token, "POST", "/api/ai/keys", json!({ "name": "x", "history": true })).await.ok();
    // someone else's passkey does not confirm for Eva
    s.sql("UPDATE sessions SET passkey_at = 1");
    let mut petr = Passkey::new(2);
    petr.join(&s, &s.invite("join", None, false), "Petr").await.ok();
    assert!(petr.sign_in(&s, &token, &Lies::default()).await.ok()["token"].is_string());
    s.send(&token, "DELETE", "/api/me", Value::Null).await.fails("signed_out"); // it replaced hers in this browser
}
#[tokio::test]
async fn pairing_a_phone() {
    let s = server();
    let eva = s.person("Eva");
    let code = eva.post("/api/pair", json!({})).await.ok()["code"].as_str().unwrap().to_owned();
    let typed = format!("{}-{}", code[..4].to_lowercase(), &code[4..]);
    let finish = async |c: &str| s.send("", "POST", "/api/pair/finish", json!({ "code": c, "device": "Pixel", "token": true })).await;
    let phone = finish(&typed).await.ok()["token"].as_str().unwrap().to_owned();
    finish(&code).await.fails("forbidden"); // once only
    s.send(&phone, "GET", "/api/me", Value::Null).await.ok();
    // no passkey stands behind it, so it cannot open doors for others
    for (m, path, body) in [
        ("POST", "/api/passkeys/start", json!({})),
        ("POST", "/api/ai/keys", json!({ "name": "x", "history": true })),
        ("DELETE", "/api/me", Value::Null),
    ] {
        s.send(&phone, m, path, body).await.fails("confirm");
    }
}
#[tokio::test]
async fn guessing_is_slowed_down() {
    let s = server();
    let mut last = String::new();
    for _ in 0..11 {
        last = s.send("", "POST", "/api/pair/finish", json!({ "code": "AAAAAAAA", "device": "x" })).await.json()["error"]["code"]
            .as_str()
            .unwrap()
            .into();
    }
    assert_eq!(last, "too_many");
}
#[tokio::test]
async fn a_lost_passkey_is_replaced_by_a_recovery_link() {
    let s = server();
    let mut old = Passkey::new(1);
    let me = old.join(&s, &s.invite("join", None, false), "Eva").await.ok()["me"].clone();
    let link = s.invite("recover", me["id"].as_str(), false);
    let again = Passkey::new(2).join(&s, &link, "Someone else").await.ok();
    assert_eq!((again["me"]["id"].clone(), again["me"]["name"].clone()), (me["id"].clone(), json!("Eva")));
    assert_eq!(again["me"]["passkeys"].as_array().unwrap().len(), 2);
}
#[tokio::test]
async fn passkeys_can_be_added_and_removed_but_not_the_last() {
    let s = server();
    let token = Passkey::new(1).join(&s, &s.invite("join", None, false), "Eva").await.ok()["token"].as_str().unwrap().to_owned();
    let start = s.send(&token, "POST", "/api/passkeys/start", json!({})).await.ok();
    assert_eq!(start["options"]["excludeCredentials"].as_array().unwrap().len(), 1);
    let finish = json!({ "flow": start["flow"], "credential": Passkey::new(2).create(&start["options"], &Lies::default()), "name": "Key on the chain" });
    // the flow belongs to Eva
    s.person("Petr").post("/api/passkeys/finish", finish.clone()).await.fails("forbidden");
    let start = s.send(&token, "POST", "/api/passkeys/start", json!({})).await.ok();
    let me = s.send(&token, "POST", "/api/passkeys/finish", json!({ "flow": start["flow"], "credential": Passkey::new(2).create(&start["options"], &Lies::default()), "name": "Key on the chain" })).await.ok();
    let ids: Vec<&str> = me["passkeys"].as_array().unwrap().iter().map(|k| k["id"].as_str().unwrap()).collect();
    s.person("Petr").send("DELETE", &format!("/api/passkeys/{}", ids[0]), Value::Null).await.fails("invalid"); // his own count is zero
    s.send(&token, "DELETE", &format!("/api/passkeys/{}", ids[0]), Value::Null).await.ok();
    s.send(&token, "DELETE", &format!("/api/passkeys/{}", ids[1]), Value::Null).await.fails("invalid");
}
#[tokio::test]
async fn only_the_owner_invites_and_the_invite_names_them() {
    let s = server();
    let eva = s.person("Eva");
    eva.post("/api/invites", json!({})).await.fails("forbidden");
    s.sql("UPDATE users SET owner = 1");
    let link = eva.post("/api/invites", json!({})).await.ok()["link"].as_str().unwrap().to_owned();
    let (page, code) = link.split_once("#join=").unwrap();
    assert_eq!(page, format!("{ORIGIN}/"));
    let look = s.send("", "POST", "/api/invites/look", json!({ "code": code })).await.ok();
    assert_eq!((&look["kind"], &look["from"]), (&json!("join"), &json!("Eva")));
    let me = Passkey::new(1).join(&s, code, "Petr").await.ok();
    assert_eq!(me["me"]["owner"], false);
}
#[tokio::test]
async fn the_owner_decides_who_invites() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    s.sql(&format!("UPDATE users SET owner = 1 WHERE id = '{}'", eva.id));
    assert_eq!(eva.get("/api/server").await.ok(), json!({ "inviting": "owner", "hosted": false }));
    assert_eq!((&eva.get("/api/me").await.ok()["mayInvite"], &petr.get("/api/me").await.ok()["mayInvite"]), (&json!(true), &json!(false)));
    petr.get("/api/server").await.fails("forbidden");
    petr.send("PATCH", "/api/server", json!({ "inviting": "everyone" })).await.fails("forbidden");
    eva.send("PATCH", "/api/server", json!({ "inviting": "anyone" })).await.fails("invalid");
    // opening the door needs a passkey, closing it does not
    s.sql("UPDATE sessions SET passkey_at = NULL");
    eva.send("PATCH", "/api/server", json!({ "inviting": "everyone" })).await.fails("confirm");
    s.sql("UPDATE sessions SET passkey_at = used");
    eva.send("PATCH", "/api/server", json!({ "inviting": "everyone" })).await.ok();
    assert_eq!(petr.get("/api/me").await.ok()["mayInvite"], true);
    let link =
        async |p: &Person<'_>| p.post("/api/invites", json!({})).await.ok()["link"].as_str().unwrap().split_once('=').unwrap().1.to_owned();
    // whoever comes that way is an ordinary person, and Eva hears of them
    let new = Passkey::new(1).join(&s, &link(&petr).await, "Olga").await.ok();
    assert_eq!(new["me"]["owner"], false);
    let n = eva.get("/api/notices").await.ok()["notices"][0].clone();
    assert_eq!((&n["kind"], &n["who"]), (&json!("person_joined"), &json!("Olga")));
    // closing it again also ends the links of others, not her own
    let (his, hers) = (link(&petr).await, link(&eva).await);
    s.sql("UPDATE sessions SET passkey_at = NULL");
    eva.send("PATCH", "/api/server", json!({ "inviting": "owner" })).await.ok();
    petr.post("/api/invites", json!({})).await.fails("forbidden");
    s.send("", "POST", "/api/join/start", json!({ "invite": his, "name": "X" })).await.fails("forbidden");
    Passkey::new(2).join(&s, &hers, "Iva").await.ok();
    assert_eq!(eva.get("/api/notices").await.ok()["notices"].as_array().unwrap().len(), 1);
}
#[tokio::test]
async fn a_member_has_few_open_invites_and_takes_them_along() {
    let s = server();
    let petr = s.person("Petr");
    s.sql("INSERT INTO meta VALUES ('inviting', 'everyone')");
    for _ in 0..5 {
        petr.post("/api/invites", json!({})).await.ok();
    }
    petr.post("/api/invites", json!({})).await.fails("invalid");
    petr.send("DELETE", "/api/me", Value::Null).await.ok();
    assert_eq!(s.count("SELECT count(*) FROM invites"), 0);
}
#[tokio::test]
async fn on_a_hosted_server_only_its_owner_invites() {
    let mut c = config();
    c.hosted = true;
    let db = Db::in_memory().unwrap();
    db.now(|t| Ok(svalo_server::shared::db::set_meta(t, "inviting", "everyone")?)).unwrap();
    let s = server_with(c, db);
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    s.sql(&format!("UPDATE users SET owner = 1 WHERE id = '{}'", eva.id));
    petr.post("/api/invites", json!({})).await.fails("forbidden");
    eva.send("PATCH", "/api/server", json!({ "inviting": "everyone" })).await.fails("forbidden");
    assert_eq!(eva.get("/api/server").await.ok(), json!({ "inviting": "owner", "hosted": true }));
    eva.post("/api/invites", json!({})).await.ok();
}
#[tokio::test]
async fn signing_out_ends_the_device_and_nobody_elses() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let device = eva.get("/api/me").await.ok()["devices"][0]["id"].as_str().unwrap().to_owned();
    petr.send("DELETE", &format!("/api/devices/{device}"), Value::Null).await.fails("not_found");
    let out = eva.post("/api/signout", json!({})).await;
    assert!(out.headers["set-cookie"].to_str().unwrap().contains("Max-Age=0"));
    eva.get("/api/me").await.fails("signed_out");
    petr.get("/api/me").await.ok();
    s.sql("UPDATE sessions SET used = 1");
    petr.get("/api/me").await.fails("signed_out"); // 180 days without use
}
#[tokio::test]
async fn deleting_the_account_leaves_nothing_behind() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    eva.save("workout", "w1", 0, workout("w1", 1, "pull-up")).await;
    eva.save("note", "pull-up", 0, json!({ "text": "a" })).await;
    eva.save("note", "pull-up", 2, json!({ "text": "b" })).await;
    eva.key(true).await;
    eva.coached_by(&petr, true).await;
    petr.coached_by(&eva, true).await;
    eva.post("/api/gyms/hall/edits", json!({ "edits": [{ "id": "e1", "field": "part", "key": "rope", "from": null, "to": "gone" }] }))
        .await
        .ok();
    eva.send("DELETE", "/api/me", Value::Null).await.ok();
    eva.get("/api/me").await.fails("signed_out");
    for table in ["records", "versions", "ai_connections", "ai_tokens", "coaches"] {
        assert_eq!(s.count(&format!("SELECT count(*) FROM {table}")), 0, "{table}");
    }
    assert_eq!(petr.get("/api/gyms/hall/edits").await.ok()["edits"][0]["by"], "");
    assert_eq!(petr.get("/api/notices").await.ok()["notices"][0]["kind"], "coach_left");
}
#[tokio::test]
async fn the_export_holds_everything_of_mine_and_no_secrets() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    eva.save("workout", "w1", 0, workout("w1", 1, "pull-up")).await;
    petr.save("note", "dip", 0, json!({ "text": "petrs note" })).await;
    let key = eva.key(true).await;
    let r = eva.get("/api/export").await;
    assert_eq!(r.ok()["records"][0]["body"]["bodyKg"], 81.5);
    assert!(!r.text.contains("petrs note") && !r.text.contains(&key) && !r.text.contains(&eva.token) && !r.text.contains("hash"));
}
#[tokio::test]
async fn other_websites_cannot_use_a_sign_in() {
    let s = server();
    let token = s.person("Eva").token;
    let cookie = format!("a=b; __Host-svalo={token}");
    let (json, body) = (("content-type", "application/json"), json!({ "name": "Changed" }).to_string());
    let send = async |headers: &[(&str, &str)]| {
        let mut h = vec![json, ("cookie", cookie.as_str())];
        h.extend(headers);
        s.raw("PATCH", "/api/me", &h, body.clone()).await
    };
    send(&[]).await.fails("forbidden"); // our header is missing
    send(&[("x-svalo", "1"), ("origin", "https://evil.net")]).await.fails("forbidden");
    send(&[("x-svalo", "1"), ("origin", "https://files.example.com")]).await.fails("forbidden"); // a neighbour on the same domain
    send(&[("x-svalo", "1"), ("origin", "null")]).await.fails("forbidden");
    send(&[("x-svalo", "1"), ("origin", ORIGIN)]).await.ok();
    // a cookie under the unprotected name does not count
    let fake = format!("svalo={token}");
    s.raw("GET", "/api/me", &[("cookie", &fake)], String::new()).await.fails("signed_out");
}
#[tokio::test]
async fn the_phone_shell_may_call_but_without_cookies() {
    let s = server();
    let r =
        s.raw("OPTIONS", "/api/sync", &[("origin", "https://localhost"), ("access-control-request-method", "POST")], String::new()).await;
    assert_eq!(r.status, 204);
    assert_eq!(r.headers["access-control-allow-origin"], "https://localhost");
    assert_eq!(r.headers["access-control-allow-headers"], "authorization, content-type, x-svalo, idempotency-key");
    assert!(!r.headers.contains_key("access-control-allow-credentials"));
    let evil = s.raw("OPTIONS", "/api/sync", &[("origin", "https://evil.net")], String::new()).await;
    assert!(!evil.headers.contains_key("access-control-allow-origin"));
}
#[tokio::test]
async fn the_cookie_is_locked_down() {
    let s = server();
    let start = s.send("", "POST", "/api/join/start", json!({ "invite": s.invite("join", None, false), "name": "Eva" })).await.ok();
    let r = s
        .send(
            "",
            "POST",
            "/api/join/finish",
            json!({ "flow": start["flow"], "credential": Passkey::new(1).create(&start["options"], &Lies::default()), "device": "Web" }),
        )
        .await;
    assert!(r.ok().get("token").is_none());
    let c = r.headers["set-cookie"].to_str().unwrap();
    for part in ["__Host-svalo=svalo_s_", "HttpOnly", "Secure", "SameSite=Strict", "Path=/", "Max-Age=15552000;"] {
        assert!(c.contains(part), "{c}");
    }
    assert_eq!(r.headers["cache-control"], "no-store");
}
/// On one's own computer there is no encryption, and a browser would throw away a cookie that asks for it.
#[tokio::test]
async fn a_try_on_ones_own_computer_can_sign_in() {
    let mut c = config();
    c.origin = "http://localhost:8095".parse().unwrap();
    let s = server_with(c, Db::in_memory().unwrap());
    let eva = s.person("Eva");
    s.sql("UPDATE sessions SET used = used - 2 * 3600000");
    let r = s.raw("GET", "/api/me", &[("cookie", &format!("svalo={}", eva.token))], String::new()).await;
    r.ok();
    let set = r.headers["set-cookie"].to_str().unwrap();
    assert!(set.starts_with("svalo=") && !set.contains("Secure") && set.contains("HttpOnly"), "{set}");
}
#[tokio::test]
async fn nothing_private_answers_without_a_sign_in() {
    let s = server();
    for (m, path) in [
        ("GET", "/api/me"),
        ("PATCH", "/api/me"),
        ("DELETE", "/api/me"),
        ("GET", "/api/export"),
        ("POST", "/api/pair"),
        ("POST", "/api/signout"),
        ("DELETE", "/api/devices/x"),
        ("POST", "/api/passkeys/start"),
        ("POST", "/api/passkeys/finish"),
        ("DELETE", "/api/passkeys/x"),
        ("POST", "/api/invites"),
        ("GET", "/api/server"),
        ("PATCH", "/api/server"),
        ("GET", "/api/records/deleted"),
        ("POST", "/api/records/restore"),
        ("POST", "/api/sync"),
        ("GET", "/api/records/note/x/versions"),
        ("POST", "/api/records/note/x/restore"),
        ("POST", "/api/gyms"),
        ("GET", "/api/gyms/hall/edits"),
        ("POST", "/api/gyms/hall/edits"),
        ("POST", "/api/gyms/hall/edits/x/undo"),
        ("GET", "/api/ai"),
        ("POST", "/api/ai/keys"),
        ("PATCH", "/api/ai/x"),
        ("DELETE", "/api/ai/x"),
        ("GET", "/api/proposals"),
        ("POST", "/api/proposals/x/accept"),
        ("POST", "/api/proposals/x/dismiss"),
        ("POST", "/api/oauth/decide"),
        ("GET", "/api/coach"),
        ("POST", "/api/coach/invites"),
        ("POST", "/api/coach/accept"),
        ("PATCH", "/api/coach/coaches/x"),
        ("DELETE", "/api/coach/coaches/x"),
        ("DELETE", "/api/coach/clients/x"),
        ("GET", "/api/coach/clients/x/templates"),
        ("PUT", "/api/coach/clients/x/templates/y"),
        ("GET", "/api/coach/clients/x/workouts"),
        ("GET", "/api/notices"),
        ("POST", "/api/notices/read"),
        ("POST", "/api/notices/1/undo"),
        ("POST", "/mcp"),
    ] {
        s.send("", m, path, json!({})).await.fails("signed_out");
        s.send("svalo_s_wrong", m, path, json!({})).await.fails("signed_out");
    }
}
#[tokio::test]
async fn health_and_unknown_addresses() {
    let s = server();
    assert_eq!(s.send("", "GET", "/api/health", Value::Null).await.ok()["ok"], true);
    s.send("", "GET", "/api/nothing", Value::Null).await.fails("not_found");
    s.sql("DROP TABLE meta");
    assert_eq!(s.send("", "GET", "/api/health", Value::Null).await.status, 500);
}
#[tokio::test]
async fn names_cannot_play_tricks() {
    let s = server();
    let eva = s.person("Eva");
    for bad in ["", "   ", "a\u{202e}b", "\u{200b}", &"x".repeat(41)] {
        eva.send("PATCH", "/api/me", json!({ "name": bad })).await.fails("invalid");
    }
    eva.send("PATCH", "/api/me", json!({ "name": "Žofie Čech 💪" })).await.ok();
}
/// One person with a hundred requests at once must not make everybody else wait, or use up the memory.
#[tokio::test]
async fn requests_of_one_person_take_turns() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    let held = [s.app.turns.wait(&eva.id).await.unwrap(), s.app.turns.wait(&eva.id).await.unwrap()];
    let short = std::time::Duration::from_millis(100);
    assert!(tokio::time::timeout(short, eva.get("/api/me")).await.is_err(), "the third has to wait");
    petr.get("/api/me").await.ok();
    drop(held);
    eva.get("/api/me").await.ok();
}
/// Never while the device is in use.
#[tokio::test]
async fn a_sign_in_lasts_as_long_as_it_is_used() {
    let s = server();
    let eva = s.person("Eva");
    let cookie = format!("__Host-svalo={}", eva.token);
    let web = [("cookie", cookie.as_str())];
    for _ in 0..5 {
        s.sql("UPDATE sessions SET created = created - 179 * 86400000, used = used - 179 * 86400000");
        s.app.tidy().await;
        let r = s.raw("GET", "/api/notices", &web, String::new()).await;
        r.ok();
        // the browser keeps its cookie as long, and it is the same one
        let set = r.headers["set-cookie"].to_str().unwrap();
        assert!(set.starts_with(&format!("{cookie};")) && set.contains("Max-Age=15552000") && set.contains("HttpOnly"), "{set}");
        assert!(!s.raw("GET", "/api/notices", &web, String::new()).await.headers.contains_key("set-cookie")); // not every time
    }
    // a phone with a token gets no cookie, and signing out is not undone by it
    s.sql("UPDATE sessions SET used = used - 86400000");
    assert!(!eva.get("/api/notices").await.headers.contains_key("set-cookie"));
    s.sql("UPDATE sessions SET used = used - 86400000");
    let out = s.raw("POST", "/api/signout", &[("cookie", cookie.as_str()), ("x-svalo", "1")], String::new()).await;
    assert!(out.headers["set-cookie"].to_str().unwrap().contains("Max-Age=0"));
    // a removed device is out at once, a forgotten one after 180 days
    let petr = s.person("Petr");
    s.sql("UPDATE sessions SET used = used - 181 * 86400000");
    petr.get("/api/me").await.fails("signed_out");
}
#[tokio::test]
async fn every_new_device_is_announced() {
    let s = server();
    let mut key = Passkey::new(7);
    let first = key.join(&s, &s.invite("join", None, false), "Eva").await.ok()["token"].as_str().unwrap().to_owned();
    let seen = || s.count("SELECT count(*) FROM notices WHERE kind = 'device_joined'");
    assert_eq!(seen(), 0);
    key.sign_in(&s, &first, &Lies::default()).await.ok(); // only confirms
    assert_eq!(seen(), 0);
    let second = key.sign_in(&s, "", &Lies::default()).await.ok();
    assert_eq!((seen(), s.send(&first, "GET", "/api/notices", Value::Null).await.ok()["notices"][0]["who"].clone()), (1, json!("Laptop")));
    // and can be sent away from the first one at once
    let id = second["me"]["devices"].as_array().unwrap().iter().find(|d| d["current"] == true).unwrap()["id"].as_str().unwrap().to_owned();
    s.send(&first, "DELETE", &format!("/api/devices/{id}"), Value::Null).await.ok();
    s.send(second["token"].as_str().unwrap(), "GET", "/api/me", Value::Null).await.fails("signed_out");
}
/// A late answer to the first person must not turn the browser back into them.
#[tokio::test]
async fn a_new_sign_in_ends_the_one_it_replaces() {
    let s = server();
    let mut key = Passkey::new(7);
    key.join(&s, &s.invite("join", None, false), "Eva").await.ok();
    let gone = |p: Person<'_>| s.count(&format!("SELECT count(*) = 0 FROM sessions WHERE user = '{}'", p.id));
    let petr = s.person("Petr");
    let other = account::plain_person(&s.app.db, "Olga").unwrap();
    key.sign_in(&s, &petr.token, &Lies::default()).await.ok();
    petr.get("/api/me").await.fails("signed_out");
    assert_eq!(gone(petr), 1);
    // by pairing code as well, and only the device that asked
    let eva = s.person("Eva");
    let code = eva.post("/api/pair", json!({})).await.ok()["code"].clone();
    s.send(&other.1, "POST", "/api/pair/finish", json!({ "code": "WRONG123", "device": "Phone", "token": true })).await.fails("forbidden");
    s.send(&other.1, "GET", "/api/me", Value::Null).await.ok(); // nothing ends when it did not work
    s.send(&other.1, "POST", "/api/pair/finish", json!({ "code": code, "device": "Phone", "token": true })).await.ok();
    s.send(&other.1, "GET", "/api/me", Value::Null).await.fails("signed_out");
    assert_eq!(eva.get("/api/me").await.ok()["devices"].as_array().unwrap().len(), 2);
    // and by an invite
    let jana = s.person("Jana");
    let mut fresh = Passkey::new(8);
    let start = s.send("", "POST", "/api/join/start", json!({ "invite": s.invite("join", None, false), "name": "Ivan" })).await.ok();
    let credential = fresh.create(&start["options"], &Lies::default());
    s.send(
        &jana.token,
        "POST",
        "/api/join/finish",
        json!({ "flow": start["flow"], "credential": credential, "device": "L", "token": true }),
    )
    .await
    .ok();
    jana.get("/api/me").await.fails("signed_out");
}

#[tokio::test]
async fn deleting_the_account_leaves_no_row_of_the_person() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    eva.save("run", "run-secretrun", 0, json!({ "at": 1, "kind": "long" })).await;
    eva.save("own", "own-abcdef", 0, json!({ "id": "own-abcdef", "name": "Sled", "load": "plates", "needs": [], "muscles": {} })).await;
    let id = eva.coached_by(&petr, true).await;
    for p in [&eva, &petr] {
        p.send("PATCH", "/api/friends", json!({ "sharing": true, "offset": 0 })).await.ok();
    }
    eva.post("/api/coach/invites", json!({ "history": true })).await.ok();
    eva.send("DELETE", "/api/me", Value::Null).await.ok();
    petr.get(&format!("/api/coach/clients/{id}/workouts")).await.fails("not_found");
    for t in ["records", "versions", "invites", "coaches", "sessions", "passkeys", "notices", "proposals"] {
        let col = if t == "coaches" { "person" } else { "user" };
        assert_eq!(s.count(&format!("SELECT count(*) FROM {t} WHERE {col} = '{}'", eva.id)), 0, "{t}");
    }
    assert_eq!(petr.get("/api/friends").await.ok()["friends"], json!([]));
}

#[tokio::test]
async fn passkeys_can_belong_to_the_domain_above_but_work_only_at_this_address() {
    let config = svalo_server::config::Config { above: Some("example.com".into()), ..config() };
    let s = server_with(config, svalo_server::shared::db::Db::in_memory().unwrap());
    let join = async |key: &mut Passkey, lies: &Lies<'_>| {
        let start = s.send("", "POST", "/api/join/start", json!({ "invite": s.invite("join", None, false), "name": "Eva" })).await.ok();
        assert_eq!(start["options"]["rp"]["id"], "example.com");
        let credential = key.create(&start["options"], lies);
        s.send("", "POST", "/api/join/finish", json!({ "flow": start["flow"], "credential": credential, "device": "Phone", "token": true }))
            .await
    };
    let above = |origin: &'static str| Lies { origin, host: "example.com", ..Lies::default() };
    let mut key = Passkey::new(1);
    for origin in [
        "https://example.com",
        "https://eu.example.com",
        "https://my.gym.example.com",
        "https://gym.example.com:444",
        "http://gym.example.com",
    ] {
        join(&mut key, &above(origin)).await.fails("forbidden");
    }
    join(&mut key, &Lies::default()).await.fails("forbidden"); // made for the address and not for the domain
    join(&mut key, &above(ORIGIN)).await.ok();
    key.sign_in(&s, "", &above("https://example.com")).await.fails("forbidden");
    key.sign_in(&s, "", &above("https://eu.example.com")).await.fails("forbidden");
    key.sign_in(&s, "", &above(ORIGIN)).await.ok();
    // a page of the same domain is still another website, also when the browser sends the strict cookie along
    let eva = s.person("Eva");
    let cookie = format!("__Host-svalo={}", eva.token);
    let from = [("origin", "https://example.com"), ("x-svalo", "1"), ("content-type", "application/json"), ("cookie", &cookie)];
    assert_eq!(s.raw("POST", "/api/signin/start", &from, "{}".into()).await.status, 403);
    assert_eq!(s.raw("POST", "/api/notices/read", &from, json!({ "upTo": 1 }).to_string()).await.status, 403);
    let bearer = format!("Bearer {}", eva.key(true).await);
    let from = [("origin", "https://example.com"), ("content-type", "application/json"), ("authorization", bearer.as_str())];
    assert_eq!(s.raw("POST", "/mcp", &from, "{}".into()).await.status, 403);
}
/// A database left behind by one start is opened by the next with other settings.
#[tokio::test]
async fn the_server_does_not_start_when_its_passkeys_would_be_useless() {
    use svalo_server::{App, account::passkeys::moved, config::Config, shared::db::Db};
    let folder = std::env::temp_dir().join(format!("svalo-domain-{}", svalo_server::shared::secret::id().unwrap()));
    std::fs::create_dir(&folder).unwrap();
    let file = folder.join("svalo.db");
    let with = |above: Option<&str>| Config { above: above.map(str::to_owned), ..config() };
    let start = |above: Option<&str>| App::new(with(above), Db::open(&file).unwrap()).map(|_| ());
    // free to change while there is no passkey
    for above in [None, Some("example.com"), None] {
        start(above).unwrap();
    }
    let s = server_with(config(), Db::open(&file).unwrap());
    Passkey::new(1).join(&s, &s.invite("join", None, false), "Eva").await.ok();
    // as left by 1.1.21, which wrote no domain down
    s.sql("DELETE FROM meta WHERE key = 'passkey_domain'");
    drop(s);
    let why = start(Some("example.com")).unwrap_err();
    assert!(why.contains("made for gym.example.com and are useless for example.com"), "{why}");
    start(None).unwrap();
    start(Some("example.com")).unwrap_err();
    // on purpose
    Db::open(&file).unwrap().now(|t| moved(t, &with(Some("example.com")))).unwrap();
    start(Some("example.com")).unwrap();
    start(None).unwrap_err();
    remove(&folder);
}
#[test]
fn passkeys_belong_to_the_host_or_a_domain_above_it() {
    use svalo_server::config::Config;
    let of = |origin: &str, above: Option<&str>| {
        let c = Config { origin: origin.parse().unwrap(), above: above.map(str::to_owned), ..config() };
        c.passkey_domain().map(str::to_owned)
    };
    assert_eq!(of("https://gym.example.com", None).unwrap(), "gym.example.com");
    assert_eq!(of("http://localhost:8095", None).unwrap(), "localhost");
    for domain in ["app.example.com", "example.com"] {
        assert_eq!(of("https://app.example.com", Some(domain)).unwrap(), domain);
    }
    let wrong = [
        "com",
        ".com",
        ".example.com",
        "ample.com",
        "other.com",
        "eu.example.com",
        "my.app.example.com",
        "https://example.com",
        "Example.com",
    ];
    for wrong in wrong {
        assert!(of("https://app.example.com", Some(wrong)).is_err(), "{wrong}");
    }
    assert!(of("https://10.0.0.1", Some("0.0.1")).is_err());
}

/// Finds the tables by itself, so that a new one cannot be forgotten: nothing of a person may stay behind.
#[test]
fn every_table_with_a_person_goes_with_the_person() {
    let s = server();
    let forgotten = s.app.db.now(|t| {
        let mut q = t.prepare("SELECT m.name || '.' || c.name FROM sqlite_schema m, pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name IN ('user', 'person', 'maker', 'against')
             AND NOT EXISTS (SELECT 1 FROM pragma_foreign_key_list(m.name) f WHERE f.\"from\" = c.name AND f.\"table\" = 'users' AND f.on_delete IN ('CASCADE', 'SET NULL'))")?;
        Ok(q.query_map([], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?)
    }).map_err(|e| e.message).unwrap();
    assert_eq!(forgotten, Vec::<String>::new());
}
