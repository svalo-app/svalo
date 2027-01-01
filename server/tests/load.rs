//! What one request may cost, and what becomes of an answer that nobody reads.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
mod common;
use common::*;
use std::time::{Duration, Instant};
use svalo_server::shared::{
    line::{Line, Peer},
    time::now,
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

async fn raw(p: &Person<'_>, body: String) -> Reply {
    let bearer = format!("Bearer {}", p.token);
    p.server.raw("POST", "/api/sync", &[("content-type", "application/json"), ("x-svalo", "1"), ("authorization", &bearer)], body).await
}
#[tokio::test]
async fn a_change_is_measured_before_it_is_read() {
    let s = server();
    let eva = s.person("Eva");
    // as objects these take a hundred times their size
    for (kind, id) in [("workout", "w"), ("own", "own-aaaaaa")] {
        let many = "{\"\":0},".repeat(80_000);
        let body = format!(
            "{{\"v\":1,\"cursor\":null,\"changes\":[{{\"kind\":\"{kind}\",\"id\":\"{id}\",\"base\":0,\"body\":{{\"a\":[{many}0]}}}},{{\"kind\":\"note\",\"id\":\"dip\",\"base\":0,\"body\":{{}}}}]}}"
        );
        let r = raw(&eva, body).await.ok();
        assert_eq!((&r["results"][0]["code"], &r["results"][1]["ok"]), (&json!("invalid"), &json!(true)), "{kind}");
        assert!(r["results"][0]["message"].as_str().unwrap().contains("256 KB"));
    }
}
/// Whoever wants anything meanwhile waits for the one database.
#[tokio::test(flavor = "multi_thread")]
async fn an_unknown_exercise_in_now_does_not_hold_the_database() {
    let s = server();
    let eva = s.person("Eva");
    let own = json!({ "name": "Mine", "load": "body", "needs": [], "muscles": { "lats": 1 }, "now": "from-a-newer-app" });
    eva.save("own", "own-aaaaaa", 0, own).await;
    let key = eva.key(true).await;
    for (records, items) in [(1, 4000), (4, 8000)] {
        for n in 0..records {
            let i = vec![json!({ "ex": "own-aaaaaa", "sets": [] }); items];
            eva.save("workout", &format!("w{items}-{n}"), 0, json!({ "id": "w", "name": "W", "start": now() - 1000, "items": i })).await;
        }
        let t = Instant::now();
        let _ = s.tool(&key, "get_history", json!({ "exercise": "dip" })).await;
        println!("{records} more records with {items} items: {:?}", t.elapsed());
    }
    let t = Instant::now();
    let _ = s.tool(&key, "get_history", json!({ "exercise": "dip" })).await;
    assert!(t.elapsed() < Duration::from_secs(1), "1 MB of 20 holds the database for {:?}", t.elapsed());
}

/// A full person, and as many notices as a coach and they can make in one or two hours.
#[tokio::test]
async fn making_room_does_not_look_through_every_notice_again_and_again() {
    let s = server();
    let eva = s.person("Eva");
    let u = &eva.id;
    s.sql(&format!(
        "WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM i WHERE n < 180000)
        INSERT INTO versions SELECT '{u}', 'template', 't' || (n % 15000), n, '{{\"a\":\"xxxxxxxxxx\"}}', 'me', 1, 1000000 + n FROM i;
        UPDATE users SET seq = 200000 WHERE id = '{u}';"
    ));
    s.sql(&format!(
        "WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM i WHERE n < 300)
        INSERT INTO notices (user, at, kind, who) SELECT '{u}', {}, 'coach_edit', 'Jana' FROM i;",
        now()
    ));
    let t = Instant::now();
    eva.sync(Value::Null, json!([{ "kind": "note", "id": "n", "base": 0, "body": { "text": "x" } }])).await;
    // 3.3 s before the repair with 300 notices, 1.2 s with 100. It grows with the number of notices
    assert!(t.elapsed() < Duration::from_secs(1), "one small note holds the database for {:?}", t.elapsed());
    println!("versions left {}", s.count("SELECT count(*) FROM versions"));
}

/// The person's two turns and the memory come back when the other side takes nothing for a while.
#[tokio::test(flavor = "multi_thread")]
async fn an_answer_that_nobody_reads_is_given_up() {
    let s = server();
    let eva = s.person("Eva");
    for n in 0..30 {
        eva.save("workout", &format!("w{n}"), 0, json!({ "id": "w", "x": "x".repeat(250_000) })).await;
    }
    let socket = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let at = socket.local_addr().unwrap();
    let app = svalo_server::router(s.app.clone()).into_make_service_with_connect_info::<Peer>();
    tokio::spawn(async move { axum::serve(Line::with(socket, Duration::from_millis(700)), app).await });
    let ask = async |path: &str| {
        let small = tokio::net::TcpSocket::new_v4().unwrap();
        small.set_recv_buffer_size(4096).unwrap();
        let mut c = small.connect(at).await.unwrap();
        let text = format!("GET {path} HTTP/1.1\r\nhost: x\r\nauthorization: Bearer {}\r\nconnection: close\r\n\r\n", eva.token);
        c.write_all(text.as_bytes()).await.unwrap();
        c
    };
    let mut unread = vec![ask("/api/export").await, ask("/api/export").await];
    for c in &mut unread {
        c.read_u8().await.unwrap();
    }
    // both turns are taken now
    let from = Instant::now();
    let mut answer = String::new();
    ask("/api/me").await.read_to_string(&mut answer).await.unwrap();
    assert!(answer.contains("200 OK") && answer.contains("Eva"));
    let waited = from.elapsed();
    assert!((Duration::from_millis(300)..Duration::from_secs(5)).contains(&waited), "{waited:?}");
    // somebody slow, who takes something now and then, gets everything
    let mut slow = ask("/api/export").await;
    let (mut all, mut piece) = (0, vec![0; 1 << 20]);
    loop {
        let n = slow.read(&mut piece).await.unwrap();
        if n == 0 {
            break;
        }
        if all < 3 << 20 && (all >> 20) != ((all + n) >> 20) {
            tokio::time::sleep(Duration::from_millis(400)).await;
        }
        all += n;
    }
    assert!(all > 30 * 250_000, "{all}");
}

/// Phones that wait too long hang up and ask again. What they no longer wait for must not stand in the way of the others.
#[tokio::test(flavor = "multi_thread")]
async fn work_that_nobody_waits_for_any_more_is_not_begun() {
    let s = server();
    let db = s.app.db.clone();
    let (busy, begun) = std::sync::mpsc::channel();
    let (end, ends) = std::sync::mpsc::channel::<()>();
    let long = db.clone();
    let holder = std::thread::spawn(move || {
        long.now(|_| {
            busy.send(()).unwrap();
            ends.recv().unwrap();
            Ok(())
        })
        .unwrap();
    });
    begun.recv().unwrap();
    let write = |key: &'static str| {
        let db = db.clone();
        tokio::spawn(async move { db.run(move |t| Ok(svalo_server::shared::db::set_meta(t, key, "1")?)).await })
    };
    let (gone, stays) = (write("gone"), write("stays"));
    tokio::time::sleep(Duration::from_millis(200)).await;
    gone.abort();
    assert!(gone.await.unwrap_err().is_cancelled());
    end.send(()).unwrap();
    holder.join().unwrap();
    stays.await.unwrap().unwrap();
    // Both had stood in the line before this one
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(s.count("SELECT count(*) FROM meta WHERE key = 'stays'"), 1);
    assert_eq!(s.count("SELECT count(*) FROM meta WHERE key = 'gone'"), 0);
}
/// They are counted once for a whole request, so the limit has to hold in the middle of one too.
#[tokio::test]
async fn the_most_records_of_a_person_hold_within_one_request() {
    let s = server();
    let eva = s.person("Eva");
    let u = &eva.id;
    s.sql(&format!(
        "WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM i WHERE n < 19998)
        INSERT INTO records SELECT '{u}', 'note', 'n' || n, n, 0, '{{}}', 'me', NULL, 1 FROM i;
        UPDATE users SET seq = 19998 WHERE id = '{u}';"
    ));
    let new = |id: &str| json!({ "kind": "note", "id": id, "base": 0, "body": { "text": "x" } });
    let changes = json!([new("a"), { "kind": "note", "id": "n5", "base": 5, "body": { "text": "changed" } }, new("b"), new("c"), new("d")]);
    let r = eva.sync(Value::Null, changes).await;
    let ok: Vec<_> = r["results"].as_array().unwrap().iter().map(|r| r["ok"] == true).collect();
    assert_eq!(ok, [true, true, true, false, false], "{:?}", r["results"]);
    assert_eq!(s.count("SELECT count(*) FROM records"), 20_000);
}
