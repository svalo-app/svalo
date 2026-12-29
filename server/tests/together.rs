//! Rooms for training together: what a phone with the code can do, and that it can do nothing else.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use std::time::{Duration, Instant};

const ROOM: &str = "Room-1_aaaaaaaaa";
fn pass(n: u8) -> String {
    char::from(b'a' + n).to_string().repeat(43)
}
fn phone(n: u8) -> String {
    char::from(b'A' + n).to_string().repeat(16)
}
async fn open(p: &Person<'_>, room: &str, n: u8) -> Reply {
    p.send("PUT", &format!("/api/rooms/{room}"), json!({ "pass": pass(n) })).await
}
async fn tell(s: &Server, pass: &str, n: u8, data: &str) -> Reply {
    s.send(pass, "PUT", &format!("/api/rooms/{ROOM}/phones/{}", phone(n)), json!({ "data": data })).await
}
async fn ask(s: &Server, pass: &str, more: &str) -> Reply {
    s.send(pass, "GET", &format!("/api/rooms/{ROOM}/phones?{more}"), Value::Null).await
}

#[tokio::test]
async fn phones_leave_their_newest_message() {
    let s = server();
    let eva = s.person("Eva");
    let room = open(&eva, ROOM, 0).await.ok();
    let born = room["born"].as_str().unwrap();
    let left = room["until"].as_i64().unwrap() - svalo_server::shared::time::now();
    assert!((11 * 3_600_000..=12 * 3_600_000).contains(&left), "a room is there for 12 hours: {left}");
    assert_eq!(ask(&s, &pass(0), "").await.ok(), json!({ "born": born, "v": 0, "phones": [] }));
    assert_eq!(tell(&s, &pass(0), 0, "one").await.ok(), json!({ "born": born, "v": 1 }));
    tell(&s, &pass(0), 1, "two").await.ok();
    tell(&s, &pass(0), 0, "one-newer").await.ok();
    let all = json!([{ "id": phone(0), "v": 3, "data": "one-newer" }, { "id": phone(1), "v": 2, "data": "two" }]);
    assert_eq!(ask(&s, &pass(0), "").await.ok(), json!({ "born": born, "v": 3, "phones": all }));
    // only what is new, but every phone is named
    let new = ask(&s, &pass(0), &format!("born={born}&seen=2")).await.ok();
    assert_eq!(new["phones"], json!([{ "id": phone(0), "v": 3, "data": "one-newer" }, { "id": phone(1), "v": 2 }]));
    // counted from another life of the room, or from nowhere: everything
    for from in ["seen=3".to_owned(), "seen=3&born=other".to_owned(), format!("seen=99&born={born}")] {
        assert_eq!(ask(&s, &pass(0), &from).await.ok()["phones"], all, "{from}");
    }
    // opened again by the starter: nothing changes
    assert_eq!(open(&eva, ROOM, 0).await.ok(), room);
    assert_eq!(ask(&s, &pass(0), "").await.ok()["phones"], all);
}
#[tokio::test]
async fn the_pass_opens_this_room_and_nothing_else() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    open(&eva, ROOM, 0).await.ok();
    tell(&s, &pass(0), 0, "secret").await.ok();
    // a wrong pass and an unknown room look the same, also for somebody who is signed in, even the starter
    let unknown = s.send(&pass(0), "GET", "/api/rooms/Room-2_aaaaaaaaa/phones", Value::Null).await;
    unknown.fails("not_found");
    for token in [pass(1).as_str(), "", &eva.token, &petr.token] {
        let r = ask(&s, token, "wait=25").await;
        assert_eq!((r.status, &r.text), (unknown.status, &unknown.text), "{token}");
        tell(&s, token, 0, "changed").await.fails("not_found");
    }
    s.raw("GET", &format!("/api/rooms/{ROOM}/phones"), &[("cookie", &format!("svalo={}", eva.token))], String::new())
        .await
        .fails("not_found");
    // the pass is no sign-in and no AI's key
    for (method, path) in [("GET", "/api/me"), ("GET", "/api/export"), ("GET", "/api/friends"), ("DELETE", &*format!("/api/rooms/{ROOM}"))]
    {
        let r = s.send(&pass(0), method, path, Value::Null).await;
        assert!(r.status == 401 || r.status == 404, "{path} {}", r.status);
    }
    assert_eq!(s.mcp(&pass(0), "tools/list", json!({})).await.status, 401);
    s.send(&pass(0), "PUT", "/api/rooms/Room-3_aaaaaaaaa", json!({ "pass": pass(0) })).await.fails("signed_out");
    // only the starter opens it again or ends it
    open(&petr, ROOM, 0).await.fails("conflict");
    open(&eva, ROOM, 1).await.fails("conflict");
    petr.send("DELETE", &format!("/api/rooms/{ROOM}"), Value::Null).await.fails("not_found");
    assert_eq!(ask(&s, &pass(0), "").await.ok()["phones"][0]["data"], "secret");
    eva.send("DELETE", &format!("/api/rooms/{ROOM}"), Value::Null).await.ok();
    ask(&s, &pass(0), "").await.fails("not_found");
}
#[tokio::test]
async fn nothing_of_it_reaches_the_database() {
    let s = server();
    let eva = s.person("Eva");
    open(&eva, ROOM, 0).await.ok();
    tell(&s, &pass(0), 0, "secretmessage").await.ok();
    let export = eva.get("/api/export").await.text;
    assert!(!export.contains("secretmessage") && !export.contains(ROOM));
    let tables = s.count("SELECT count(*) FROM sqlite_master WHERE name LIKE '%room%'");
    assert_eq!(tables, 0);
}
#[tokio::test]
async fn a_phone_waits_until_there_is_something() {
    let s = server();
    let (eva, key) = (s.person("Eva"), pass(0));
    let born = open(&eva, ROOM, 0).await.ok()["born"].as_str().unwrap().to_owned();
    let later = async |ms: u64| tokio::time::sleep(Duration::from_millis(ms)).await;
    let from = Instant::now();
    let wait = format!("born={born}&seen=0&wait=25");
    let (r, _) = tokio::join!(ask(&s, &key, &wait), async {
        later(150).await;
        tell(&s, &pass(0), 1, "done").await.ok();
    });
    assert_eq!(r.ok()["phones"][0]["data"], "done");
    assert!((150..2000).contains(&from.elapsed().as_millis()));
    // nothing comes: an answer all the same, after the time that was asked for
    let from = Instant::now();
    let r = ask(&s, &pass(0), &format!("born={born}&seen=1&wait=1")).await.ok();
    assert_eq!(r, json!({ "born": born, "v": 1, "phones": [{ "id": phone(1), "v": 1 }] }));
    assert!((950..2500).contains(&from.elapsed().as_millis()));
    // the room ends, or the account of the starter
    let wait = format!("born={born}&seen=1&wait=25");
    let (r, _) = tokio::join!(ask(&s, &key, &wait), async {
        later(50).await;
        eva.send("DELETE", &format!("/api/rooms/{ROOM}"), Value::Null).await.ok();
    });
    r.fails("not_found");
    let born = open(&eva, ROOM, 0).await.ok()["born"].as_str().unwrap().to_owned();
    let wait = format!("born={born}&wait=25");
    let (r, _) = tokio::join!(ask(&s, &key, &wait), async {
        later(50).await;
        eva.send("DELETE", "/api/me", Value::Null).await.ok();
    });
    r.fails("not_found");
}
#[tokio::test]
async fn waiting_ones_cannot_pile_up() {
    let s = server();
    let eva = s.person("Eva");
    let born = open(&eva, ROOM, 0).await.ok()["born"].as_str().unwrap().to_owned();
    let from = Instant::now();
    let (pass, wait) = (pass(0), format!("born={born}&wait=2"));
    let one = async || {
        ask(&s, &pass, &wait).await.ok();
        from.elapsed().as_millis()
    };
    let t = tokio::join!(one(), one(), one(), one(), one(), one(), one(), one(), one(), one());
    assert!(t.0 < 1000 && t.1 < 1000, "the two first make room: {t:?}");
    assert!(t.2 > 1900 && t.9 > 1900, "eight wait: {t:?}");
}
/// 30 rooms with 8 waiting would be 240 open connections.
#[tokio::test]
async fn waiting_ones_do_not_use_up_the_server() {
    let s = server();
    let people: Vec<_> = (0..10).map(|n| s.person(&format!("P{n}"))).collect();
    let room = |n: usize| format!("Room-{n:03}_aaaaaaa");
    for n in 0..30 {
        open(&people[n / 3], &room(n), 0).await.ok();
    }
    let bearer = format!("Bearer {}", pass(0));
    let ask = async |n: usize, from: String| {
        let path = format!("/api/rooms/{}/phones?wait=1", room(n % 30));
        s.raw("GET", &path, &[("authorization", &bearer), ("x-forwarded-for", &from)], String::new()).await.status.as_u16()
    };
    let count = |all: Vec<u16>| (all.iter().filter(|s| **s == 200).count(), all.iter().filter(|s| **s == 429).count());
    let one_address = at_once((0..30).map(|n| ask(n, "10.0.0.1".into())).collect()).await;
    assert_eq!(count(one_address), (24, 6));
    let many = at_once((0..240).map(|n| ask(n, format!("10.0.{}.1", n / 20))).collect()).await;
    assert_eq!(count(many), (200, 40));
    // all places are free again
    assert_eq!(ask(0, "10.0.0.1".into()).await, 200);
}
/// One that has its answer gives back its own place, and only that.
#[tokio::test]
async fn an_answer_frees_one_place() {
    let s = server();
    let people: Vec<_> = (0..2).map(|n| s.person(&format!("P{n}"))).collect();
    let room = |n: usize| format!("Room-{n:03}_aaaaaaa");
    let mut born = vec![];
    for n in 0..5 {
        born.push(open(&people[n / 3], &room(n), 0).await.ok()["born"].as_str().unwrap().to_owned());
    }
    let bearer = format!("Bearer {}", pass(0));
    let wait = async |n: usize, seconds: u32| {
        let path = format!("/api/rooms/{}/phones?wait={seconds}&born={}", room(n), born[n]);
        s.raw("GET", &path, &[("authorization", &bearer)], String::new()).await.status.as_u16()
    };
    // 24 places: six wait in each of the rooms 0 to 3. A message to room 0 answers six of them
    let waiting = at_once((0..24).map(|n| wait(n % 4, 2)).collect());
    let others = async {
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert_eq!(wait(4, 1).await, 429, "all places are taken");
        let path = format!("/api/rooms/{}/phones/{}", room(0), phone(0));
        s.send(&pass(0), "PUT", &path, json!({ "data": "done" })).await.ok();
        tokio::time::sleep(Duration::from_millis(100)).await;
        at_once((0..7).map(|_| wait(4, 1)).collect()).await
    };
    let (first, then) = tokio::join!(waiting, others);
    assert_eq!(first, [200; 24]);
    assert_eq!(then, [200, 200, 200, 200, 200, 200, 429]);
}
/// All at the same time, as `join!` does for a fixed number.
async fn at_once<F: Future<Output = u16>>(list: Vec<F>) -> Vec<u16> {
    let mut list: Vec<_> = list.into_iter().map(|f| (Box::pin(f), None)).collect();
    std::future::poll_fn(|c| {
        for (f, done) in list.iter_mut().filter(|(_, done)| done.is_none()) {
            if let std::task::Poll::Ready(r) = f.as_mut().poll(c) {
                *done = Some(r);
            }
        }
        if list.iter().all(|(_, done)| done.is_some()) { std::task::Poll::Ready(()) } else { std::task::Poll::Pending }
    })
    .await;
    list.into_iter().map(|(_, done)| done.unwrap()).collect()
}
#[tokio::test]
async fn after_a_restart_the_same_code_works_again() {
    let (s, new) = (server(), server());
    let born = open(&s.person("Eva"), ROOM, 0).await.ok()["born"].as_str().unwrap().to_owned();
    tell(&s, &pass(0), 0, "one").await.ok();
    let old = format!("born={born}&seen=1&wait=25");
    ask(&new, &pass(0), &old).await.fails("not_found");
    let eva = new.person("Eva");
    let again = open(&eva, ROOM, 0).await.ok();
    assert_ne!(again["born"], json!(born));
    // the other phone hears at once that its message is gone, although nobody has sent anything yet
    let from = Instant::now();
    let r = ask(&new, &pass(0), &old).await.ok();
    assert_eq!((&r["born"], &r["phones"]), (&again["born"], &json!([])));
    assert!(from.elapsed().as_millis() < 1000);
}
#[tokio::test]
async fn sizes_and_numbers_are_limited() {
    let s = server();
    let (eva, petr) = (s.person("Eva"), s.person("Petr"));
    for (room, key) in [("short", pass(0)), ("Room-1_aaaaaaaa.", pass(0)), (ROOM, "short".into()), (ROOM, "ž".repeat(43))] {
        eva.send("PUT", &format!("/api/rooms/{room}"), json!({ "pass": key })).await.fails("invalid");
    }
    open(&eva, ROOM, 0).await.ok();
    for data in ["", "has space", "<script>", &"a".repeat(64_001), &"a".repeat(90_000)] {
        tell(&s, &pass(0), 0, data).await.fails("invalid");
    }
    s.send(&pass(0), "PUT", &format!("/api/rooms/{ROOM}/phones/short"), json!({ "data": "a" })).await.fails("invalid");
    for n in 0..8 {
        tell(&s, &pass(0), n, &"a".repeat(64_000)).await.ok();
    }
    assert_eq!(tell(&s, &pass(0), 8, "a").await.fails("invalid")["error"]["full"], true);
    tell(&s, &pass(0), 7, "those-that-are-in-can-go-on").await.ok();
    // three rooms of one person, then the oldest goes. Nobody can push out the room of somebody else
    open(&petr, "Petrs_room_aaaaa", 0).await.ok();
    for n in 2..5 {
        open(&eva, &format!("Room-{n}_aaaaaaaaa"), 0).await.ok();
        tokio::time::sleep(Duration::from_millis(2)).await;
    }
    ask(&s, &pass(0), "").await.fails("not_found");
    s.send(&pass(0), "GET", "/api/rooms/Petrs_room_aaaaa/phones", Value::Null).await.ok();
    s.send(&pass(0), "GET", "/api/rooms/Room-2_aaaaaaaaa/phones", Value::Null).await.ok();
}
#[tokio::test]
async fn all_rooms_together_are_limited() {
    let s = server();
    let mut people = vec![];
    for n in 0..34 {
        people.push(s.person(&format!("P{n}")));
    }
    let room = |n: usize| format!("Room-{n:03}_aaaaaaa");
    let mut last = Value::Null;
    for n in 0..101 {
        last = open(&people[n / 3], &room(n), 0).await.json();
    }
    assert_eq!(last["error"]["code"], "too_many");
    // 32 MB / 64,000 = 524 full messages, 8 in a room. The count of requests of one address is not what is tested here
    let (mut kept, mut full) = (0, 0);
    for n in 0..528usize {
        let path = format!("/api/rooms/{}/phones/{}", room(n / 8), phone((n % 8) as u8));
        let from = format!("10.0.{}.1", n / 200);
        let h = [
            ("content-type", "application/json"),
            ("x-svalo", "1"),
            ("authorization", &*format!("Bearer {}", pass(0))),
            ("x-forwarded-for", &from),
        ];
        let r = s.raw("PUT", &path, &h, json!({ "data": "a".repeat(64_000) }).to_string()).await;
        if r.status == 200 { kept += 1 } else { full += 1 }
    }
    assert_eq!((kept, full), (524, 4));
    // whoever is in goes on: a new message takes the place of the old one
    let more = async |n: usize| {
        let path = format!("/api/rooms/{}/phones/{}", room(n / 8), phone((n % 8) as u8));
        let bearer = format!("Bearer {}", pass(0));
        let h = [("content-type", "application/json"), ("x-svalo", "1"), ("authorization", &*bearer), ("x-forwarded-for", "10.9.9.9")];
        s.raw("PUT", &path, &h, json!({ "data": "b".repeat(64_000) }).to_string()).await.status.as_u16()
    };
    assert_eq!((more(0).await, more(527).await), (200, 422));
}
#[tokio::test]
async fn guessing_is_slowed_down_without_locking_out_the_gym() {
    let s = server();
    let eva = s.person("Eva");
    open(&eva, ROOM, 0).await.ok();
    let mut last = 0;
    for _ in 0..102 {
        last = ask(&s, &pass(1), "").await.status.as_u16();
    }
    assert_eq!(last, 429);
    ask(&s, &pass(0), "").await.fails("too_many");
    eva.get("/api/me").await.ok();
}
/// The app of somebody whose account is on another server.
#[tokio::test]
async fn the_app_of_another_server_may_come_in() {
    let s = server();
    open(&s.person("Eva"), ROOM, 0).await.ok();
    let (path, bearer) = (format!("/api/rooms/{ROOM}/phones"), format!("Bearer {}", pass(0)));
    let shell = ("origin", "https://localhost");
    let before = s.raw("OPTIONS", &path, &[shell, ("access-control-request-method", "GET")], String::new()).await;
    assert_eq!(before.headers["access-control-allow-origin"], "https://localhost");
    assert!(before.headers["access-control-allow-headers"].to_str().unwrap().contains("authorization"));
    let r = s.raw("GET", &path, &[shell, ("authorization", &bearer)], String::new()).await;
    assert_eq!((r.status.as_u16(), r.headers["access-control-allow-origin"].to_str().unwrap()), (200, "https://localhost"));
    assert!(!r.headers.contains_key("access-control-allow-credentials"));
    s.raw("GET", &path, &[("origin", "https://gym.example.org"), ("authorization", &bearer)], String::new()).await.fails("forbidden");
}
#[tokio::test]
async fn a_room_ends_with_the_sign_in_that_opened_it() {
    let s = server();
    let eva = s.person("Eva");
    open(&eva, ROOM, 0).await.ok();
    s.person("Petr").post("/api/signout", json!({})).await.ok();
    ask(&s, &pass(0), "").await.ok();
    eva.post("/api/signout", json!({})).await.ok();
    ask(&s, &pass(0), "").await.fails("not_found");
}

#[tokio::test]
async fn a_room_opened_anew_sends_away_who_waited_in_the_old_one() {
    let s = server();
    let (eva, key) = (s.person("Eva"), pass(0));
    open(&eva, ROOM, 0).await.ok();
    let mut waiting = std::pin::pin!(ask(&s, &key, "wait=3"));
    assert!(tokio::time::timeout(Duration::from_millis(100), &mut waiting).await.is_err());
    // nobody looks after the waiting phone until the new room is there, whose bell it does not hear
    eva.send("DELETE", &format!("/api/rooms/{ROOM}"), Value::Null).await.ok();
    open(&eva, ROOM, 0).await.ok();
    let from = Instant::now();
    waiting.await.fails("not_found");
    assert!(from.elapsed() < Duration::from_secs(1), "it would ask again and again without a pause");
}
