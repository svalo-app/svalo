//! The connection to Hevy, against a stand-in for it. Nothing here talks to the real one.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use axum::{
    Router,
    body::{Body, Bytes},
    extract::Request,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use common::*;
use std::sync::{Arc, Mutex};

const KEY: &str = "11111111-2222-3333-4444-555555555555";
/// What the stand-in was asked: method, address, body.
type Log = Arc<Mutex<Vec<(String, String, String)>>>;

/// Answers like Hevy. What `mood` holds comes instead, once.
struct Hevy {
    log: Log,
    mood: Arc<Mutex<Option<(u16, String)>>>,
    url: url::Url,
}
async fn hevy() -> Hevy {
    let (log, mood) = (Log::default(), Arc::new(Mutex::new(None::<(u16, String)>)));
    let (l, m) = (log.clone(), mood.clone());
    let answer = move |r: Request<Body>| {
        let (log, mood) = (l.clone(), m.clone());
        async move {
            let (head, body) = r.into_parts();
            let body: Bytes = http_body_util::BodyExt::collect(body).await.unwrap().to_bytes();
            let key = head.headers.get("api-key").and_then(|k| k.to_str().ok()).unwrap_or_default().to_owned();
            log.lock().unwrap().push((head.method.to_string(), head.uri.to_string(), String::from_utf8(body.to_vec()).unwrap()));
            if key != KEY {
                return (StatusCode::UNAUTHORIZED, "InvalidApiKey").into_response();
            }
            let now = mood.lock().unwrap().take();
            if let Some((status, text)) = now {
                if status == 0 {
                    // done, but the answer never arrives
                    return Response::new(Body::from_stream(futures()));
                }
                let mut r = (StatusCode::from_u16(status).unwrap(), text).into_response();
                r.headers_mut().insert("retry-after", "7".parse().unwrap());
                r.headers_mut().insert("location", "http://127.0.0.1:1/stolen".parse().unwrap());
                return r;
            }
            axum::Json(json!({ "asked": head.uri.to_string(), "id": "made-by-hevy" })).into_response()
        }
    };
    let socket = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", socket.local_addr().unwrap()).parse().unwrap();
    tokio::spawn(async move { axum::serve(socket, Router::new().fallback(answer)).await.unwrap() });
    Hevy { log, mood, url }
}
/// A body that breaks off.
fn futures() -> impl futures_core::Stream<Item = Result<Bytes, std::io::Error>> {
    tokio_stream::iter([Err(std::io::Error::other("cut"))])
}
impl Hevy {
    fn server(&self) -> Server {
        let mut c = config();
        c.hevy = Some(self.url.clone());
        server_with(c, Db::in_memory().unwrap())
    }
    fn next(&self, status: u16, text: &str) {
        *self.mood.lock().unwrap() = Some((status, text.into()));
    }
    fn asked(&self) -> Vec<(String, String, String)> {
        std::mem::take(&mut *self.log.lock().unwrap())
    }
}
async fn connect(p: &Person<'_>) {
    assert_eq!(
        p.send("PUT", "/api/hevy", json!({ "key": format!(" {KEY}\n") })).await.ok(),
        json!({ "available": true, "connected": true })
    );
}
async fn add(p: &Person<'_>, repeat: &str, title: &str) -> Reply {
    let bearer = format!("Bearer {}", p.token);
    let h = [("content-type", "application/json"), ("x-svalo", "1"), ("authorization", bearer.as_str()), ("idempotency-key", repeat)];
    p.server.raw("POST", "/api/hevy/workouts", &h, json!({ "workout": { "title": title } }).to_string()).await
}

#[tokio::test]
async fn the_key_goes_in_and_never_comes_out() {
    let hevy = hevy().await;
    let s = hevy.server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    assert_eq!(eva.get("/api/hevy").await.ok(), json!({ "available": true, "connected": false }));
    // a wrong one is tried and not kept, and one that cannot be a key is not even tried
    eva.send("PUT", "/api/hevy", json!({ "key": KEY.replace('1', "9") })).await.fails("hevy_key");
    assert_eq!(hevy.asked().len(), 1);
    eva.send("PUT", "/api/hevy", json!({ "key": "a key\r\nwith: a header" })).await.fails("hevy_key");
    assert_eq!((hevy.asked().len(), s.count("SELECT count(*) FROM hevy_keys")), (0, 0));
    connect(&eva).await;
    assert_eq!(hevy.asked()[0].1, "/v1/workouts/count");
    let notices = eva.get("/api/notices").await.ok()["notices"].clone(); // only for the key that was kept
    assert_eq!((notices.as_array().unwrap().len(), &notices[0]["kind"], &notices[0]["who"]), (1, &json!("hevy_connected"), &json!("test")));
    // not in any answer, not in the export, not readable in the database, and only Eva's
    let export = eva.get("/api/export").await;
    assert!(export.ok()["hevy"][0]["since"].is_i64());
    for r in [export, eva.get("/api/hevy").await, eva.get("/api/me").await, eva.get("/api/hevy/workouts").await] {
        assert!(!r.text.contains(KEY) && !r.text.contains("sealed"));
    }
    assert_eq!(s.count(&format!("SELECT count(*) FROM hevy_keys WHERE instr(sealed, '{KEY}') > 0")), 0);
    assert_eq!(petr.get("/api/hevy").await.ok()["connected"], false);
    petr.get("/api/hevy/workouts").await.fails("hevy_key");
    // moved into Petr's row it opens nothing
    s.sql(&format!("INSERT INTO hevy_keys SELECT '{}', sealed, since FROM hevy_keys", petr.id));
    petr.get("/api/hevy/workouts").await.fails("hevy_key");
    // neither an AI nor a coach has a way to it
    let ai = eva.key(true).await;
    s.send(&ai, "GET", "/api/hevy", Value::Null).await.fails("signed_out");
    let id = eva.coached_by(&petr, true).await;
    assert_eq!(petr.get(&format!("/api/coach/clients/{id}/hevy")).await.status, 404);
    // without the file beside the database it is as if it were not there
    let kept = std::fs::read(&s.app.config.key_file).unwrap();
    std::fs::remove_file(&s.app.config.key_file).unwrap();
    assert_eq!(eva.get("/api/hevy").await.ok()["connected"], false);
    std::fs::write(&s.app.config.key_file, kept).unwrap();
    assert_eq!(eva.get("/api/hevy").await.ok()["connected"], true);
    assert_eq!(eva.send("DELETE", "/api/hevy", Value::Null).await.ok()["connected"], false);
    eva.get("/api/hevy/workouts").await.fails("hevy_key");
    assert_eq!(s.count(&format!("SELECT count(*) FROM hevy_keys WHERE user = '{}'", eva.id)), 0);
    std::fs::remove_file(&s.app.config.key_file).unwrap();
}
#[tokio::test]
async fn only_the_listed_calls_go_out_in_their_exact_form() {
    let hevy = hevy().await;
    let s = hevy.server();
    let eva = s.person("Eva");
    connect(&eva).await;
    hevy.asked();
    let r = eva.get("/api/hevy/workouts?page=3").await;
    assert_eq!(r.ok()["asked"], "/v1/workouts?page=3&pageSize=10");
    assert_eq!(r.headers["content-type"], "application/json");
    eva.get("/api/hevy/workouts?pageSize=999&other=x").await.ok();
    eva.get("/api/hevy/events?since=2026-12-24T09:00:00%2B01:00&page=2").await.ok();
    eva.get("/api/hevy/exercises").await.ok();
    eva.send("PUT", "/api/hevy/workouts/b459cba5-cd6d-463c-abd6-54f8eafcadcb", json!({ "workout": { "title": "A" } })).await.ok();
    let asked: Vec<String> = hevy.asked().into_iter().map(|(m, u, b)| format!("{m} {u} {b}")).collect();
    assert_eq!(
        asked,
        [
            "GET /v1/workouts?page=3&pageSize=10 ",
            "GET /v1/workouts?page=1&pageSize=10 ",
            "GET /v1/workouts/events?page=2&pageSize=10&since=2026-12-24T09%3A00%3A00%2B01%3A00 ",
            "GET /v1/exercise_templates?page=1&pageSize=100 ",
            "PUT /v1/workouts/b459cba5-cd6d-463c-abd6-54f8eafcadcb {\"workout\":{\"title\":\"A\"}}",
        ]
    );
    for bad in [
        "workouts?page=0",
        "workouts?page=-1",
        "workouts?page=x",
        "events?since=1%26page%3D9",
        "events?since=%0d%0aapi-key:x",
        &format!("events?since={}", "1".repeat(41)),
    ] {
        eva.get(&format!("/api/hevy/{bad}")).await.fails("invalid");
    }
    for bad in ["..%2froutines", "a%2fb", "x%3fy", "%2e%2e", &"a".repeat(65)] {
        assert_eq!(eva.send("PUT", &format!("/api/hevy/workouts/{bad}"), json!({ "workout": {} })).await.status, 404, "{bad}");
    }
    for bad in [json!({}), json!({ "workout": [] }), json!({ "workout": {}, "other": 1 })] {
        eva.send("PUT", "/api/hevy/workouts/a", bad).await.fails("invalid");
    }
    assert_eq!(eva.send("DELETE", "/api/hevy/workouts/a", Value::Null).await.status, 405);
    assert!(hevy.asked().is_empty());
}
#[tokio::test]
async fn what_hevy_answers_becomes_one_of_our_codes() {
    let hevy = hevy().await;
    let s = hevy.server();
    let eva = s.person("Eva");
    connect(&eva).await;
    for (status, text, code) in [
        (401, "InvalidApiKey", "hevy_key"),
        (403, "", "hevy_key"),
        (404, "", "not_found"),
        (400, "{}", "hevy_refused"),
        (500, "", "hevy_down"),
        (302, "", "hevy_down"), // never followed, the key would go along
        (200, "<html>", "hevy_down"),
        (0, "", "hevy_down"),
    ] {
        hevy.next(status, text);
        eva.get("/api/hevy/workouts").await.fails(code);
    }
    hevy.next(429, "");
    assert_eq!(eva.get("/api/hevy/workouts").await.fails("hevy_busy")["error"]["seconds"], 7);
    eva.get("/api/hevy/workouts").await.ok();
}
#[tokio::test]
async fn a_workout_is_never_sent_twice() {
    let hevy = hevy().await;
    let s = hevy.server();
    let eva = s.person("Eva");
    connect(&eva).await;
    hevy.asked();
    for bad in ["", "seven-7", &"x".repeat(101), "work out 1", "workout.1"] {
        add(&eva, bad, "A").await.fails("invalid");
    }
    for good in ["Eight_-8", &"x".repeat(100)] {
        add(&eva, good, "A").await.ok();
    }
    assert_eq!(hevy.asked().len(), 2);
    let first = add(&eva, "workout-1", "A").await.ok();
    s.app.tidy().await; // the hourly clean-up must not forget it on the same day
    assert_eq!(add(&eva, "workout-1", "A").await.ok(), first);
    assert_eq!(hevy.asked().len(), 1);
    add(&eva, "workout-1", "B").await.fails("invalid"); // another one under the same name
    // nobody else's names count
    let petr = s.person("Petr");
    connect(&petr).await;
    add(&petr, "workout-1", "P").await.ok();
    hevy.asked();
    // certainly not there: may go again under the same name
    for status in [400, 401, 429] {
        hevy.next(status, "");
        assert!(!add(&eva, "workout-2", "A").await.status.is_success());
    }
    add(&eva, "workout-2", "A").await.ok();
    assert_eq!(hevy.asked().len(), 4);
    // perhaps there: does not go again
    for (n, (status, text)) in [(500, ""), (200, "<html>"), (0, "")].into_iter().enumerate() {
        let name = format!("unsure-{n}");
        hevy.next(status, text);
        add(&eva, &name, "A").await.fails("hevy_unsure");
        add(&eva, &name, "A").await.fails("hevy_busy"); // could still be on its way
        s.sql("UPDATE hevy_sent SET at = at - 60000");
        add(&eva, &name, "A").await.fails("hevy_unsure");
        assert_eq!(hevy.asked().len(), 1);
    }
    // disconnecting forgets what was sent, but not that it was
    eva.send("DELETE", "/api/hevy", Value::Null).await.ok();
    assert_eq!(s.count(&format!("SELECT count(*) FROM hevy_sent WHERE user = '{}' AND answer IS NOT NULL", eva.id)), 0);
    connect(&eva).await;
    add(&eva, "workout-1", "A").await.fails("hevy_unsure");
    s.sql("UPDATE hevy_sent SET at = at - 86400000");
    s.app.tidy().await;
    assert_eq!(s.count("SELECT count(*) FROM hevy_sent"), 0);
}
#[tokio::test]
async fn without_a_connection_nothing_is_marked_as_sent() {
    let hevy = hevy().await;
    let s = hevy.server();
    let eva = s.person("Eva");
    connect(&eva).await;
    // the same database, but nobody listens at the address any more
    let mut c = config();
    let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
    c.hevy = Some(format!("http://{closed}").parse().unwrap());
    c.key_file = s.app.config.key_file.clone();
    let s = server_with(c, s.app.db.clone());
    let eva = Person { server: &s, id: eva.id, token: eva.token };
    add(&eva, "workout-1", "A").await.fails("hevy_down");
    assert_eq!(s.count("SELECT count(*) FROM hevy_sent"), 0);
}
#[tokio::test]
async fn switched_off_it_does_not_exist() {
    let s = server();
    let eva = s.person("Eva");
    assert_eq!(eva.get("/api/hevy").await.ok(), json!({ "available": false, "connected": false }));
    eva.send("PUT", "/api/hevy", json!({ "key": KEY })).await.fails("not_found");
    eva.get("/api/hevy/workouts").await.fails("not_found");
    add(&eva, "workout-1", "A").await.fails("not_found");
    eva.send("DELETE", "/api/hevy", Value::Null).await.ok(); // a key from before can still go
}
#[tokio::test]
async fn one_day_has_an_end() {
    let hevy = hevy().await;
    let s = hevy.server();
    let eva = s.person("Eva");
    connect(&eva).await;
    s.sql(&format!("INSERT INTO hevy_sent VALUES ('{}', 'earlier-1', x'00', unixepoch() * 1000, printf('%.*c', 5000000, 'x'))", eva.id));
    assert_eq!(add(&eva, "workout-1", "A").await.fails("hevy_busy")["error"]["seconds"], 3600);
    eva.save("note", "n", 0, json!({ "text": "still has room" })).await;
}
