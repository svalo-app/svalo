//! The database as a file: backup, putting it back, and what must be refused.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
use std::{fs, path::PathBuf};
use svalo_server::shared::db::{Db, backup, meta, restore};

fn folder(name: &str) -> PathBuf {
    let f = std::env::temp_dir().join(format!("svalo-test-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&f);
    fs::create_dir_all(&f).unwrap();
    f
}
fn epoch(db: &Db) -> String {
    db.now(|t| Ok(meta(t, "epoch")?.unwrap())).unwrap()
}
fn write(db: &Db, value: &str) {
    let v = value.to_owned();
    db.now(move |t| Ok(svalo_server::shared::db::set_meta(t, "test", &v)?)).unwrap();
}
fn read(db: &Db) -> Option<String> {
    db.now(|t| Ok(meta(t, "test")?)).unwrap()
}

#[test]
fn a_backup_made_while_running_comes_back() {
    let f = folder("round");
    let (live, copy, back) = (f.join("svalo.db"), f.join("copy.db"), f.join("back.db"));
    let db = Db::open(&live).unwrap();
    write(&db, "first");
    backup(&live, &copy).unwrap();
    write(&db, "later");
    backup(&live, &f.join("second.db")).unwrap();
    restore(&copy, &back).unwrap();
    let restored = Db::open(&back).unwrap();
    assert_eq!(read(&restored).as_deref(), Some("first"));
    assert_ne!(epoch(&restored), epoch(&db), "phones have to notice, and send everything again");
    // a second backup takes the place of the first
    backup(&live, &copy).unwrap();
    restore(&copy, &f.join("again.db")).unwrap();
    assert_eq!(read(&Db::open(&f.join("again.db")).unwrap()).as_deref(), Some("later"));
}
#[test]
fn nothing_is_overwritten_and_damaged_copies_are_refused() {
    let f = folder("refuse");
    let (live, copy) = (f.join("svalo.db"), f.join("copy.db"));
    write(&Db::open(&live).unwrap(), "x");
    backup(&live, &copy).unwrap();
    assert!(restore(&copy, &live).unwrap_err().contains("exists"));
    // what a crash left of the database before would be played into the copy
    for rest in ["-wal", "-shm", "-journal"] {
        let (gone, left) = (f.join("gone.db"), f.join(format!("gone.db{rest}")));
        std::fs::write(&left, "x").unwrap();
        assert!(restore(&copy, &gone).unwrap_err().contains("belongs to the old database"), "{rest}");
        assert!(!gone.exists() && left.exists());
        std::fs::remove_file(left).unwrap();
    }
    let mut bytes = fs::read(&copy).unwrap();
    let middle = bytes.len() / 2;
    bytes[middle..].fill(7);
    fs::write(&copy, bytes).unwrap();
    assert!(restore(&copy, &f.join("new.db")).is_err());
    assert!(!f.join("new.db").exists());
    assert!(backup(&f.join("missing.db"), &f.join("b.db")).is_err());
}
/// Damage in the middle of the workouts, where nothing looks while the program starts.
#[test]
fn damage_inside_the_records_is_noticed_before_a_copy_counts() {
    let f = folder("inside");
    let (live, copy) = (f.join("svalo.db"), f.join("copy.db"));
    let db = Db::open(&live).unwrap();
    let (person, _) = svalo_server::account::plain_person(&db, "Eva").unwrap();
    let fill = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
        INSERT INTO records (user, kind, id, rev, base, body, by, at) SELECT ?1, 'note', 'n' || i, i, 0, '{\"text\":\"MARKER\"}', 'me', i FROM n";
    db.now(move |t| Ok(t.execute(fill, [&person])?)).unwrap();
    backup(&live, &copy).unwrap();
    let mut bytes = fs::read(&copy).unwrap();
    let marks: Vec<usize> = bytes.windows(6).enumerate().filter(|(_, w)| *w == b"MARKER").map(|(n, _)| n).collect();
    let page = marks[marks.len() / 2] / 4096 * 4096;
    bytes[page..page + 4096].fill(7);
    fs::write(&copy, bytes).unwrap();
    assert!(restore(&copy, &f.join("new.db")).unwrap_err().contains("damaged"));
    assert!(!f.join("new.db").exists());
}
#[test]
fn a_database_from_a_newer_program_is_left_alone() {
    let f = folder("newer").join("svalo.db");
    drop(Db::open(&f).unwrap());
    rusqlite::Connection::open(&f).unwrap().pragma_update(None, "user_version", 99).unwrap();
    assert!(Db::open(&f).err().unwrap().contains("newer version"));
}
#[cfg(unix)]
#[test]
fn only_the_servers_own_user_can_read_the_files() {
    use std::os::unix::fs::PermissionsExt;
    let f = folder("mode");
    let db = Db::open(&f.join("svalo.db")).unwrap();
    write(&db, "x");
    backup(&f.join("svalo.db"), &f.join("copy.db")).unwrap();
    for file in fs::read_dir(&f).unwrap() {
        let file = file.unwrap();
        assert_eq!(file.metadata().unwrap().permissions().mode() & 0o777, 0o600, "{:?}", file.file_name());
    }
}
/// The program itself, without any setting that this machine may have.
fn program() -> std::process::Command {
    let mut c = std::process::Command::new(env!("CARGO_BIN_EXE_svalo-server"));
    for (name, _) in std::env::vars().filter(|(name, _)| name.starts_with("SVALO_")) {
        c.env_remove(name);
    }
    c
}
/// Passkeys and cookies are only safe over an encrypted connection. The one exception is a try on one's own computer.
#[test]
fn an_address_without_encryption_is_refused() {
    let f = folder("address");
    let starts = |origin: &str| {
        let run = program().arg("people").env("SVALO_ORIGIN", origin).env("SVALO_DB", f.join("svalo.db")).output().unwrap();
        (run.status.success(), String::from_utf8(run.stderr).unwrap())
    };
    let (ok, why) = starts("http://gym.example.com");
    assert!(!ok && why.contains("https://"), "{why}");
    for origin in ["https://gym.example.com", "https://localhost", "http://localhost:8095"] {
        assert_eq!(starts(origin), (true, String::new()), "{origin}");
    }
    assert!(!starts("").0 && !starts("gym.example.com").0);
}
/// `people` and `recover` are the way back for somebody who lost their passkey.
#[test]
fn the_owner_finds_a_person_and_makes_them_a_link() {
    let f = folder("people").join("svalo.db");
    let (id, _) = svalo_server::account::plain_person(&Db::open(&f).unwrap(), "Eva").unwrap();
    let says = |words: &[&str]| {
        let run = program().args(words).env("SVALO_ORIGIN", "https://gym.example.com").env("SVALO_DB", &f).output().unwrap();
        (run.status.success(), String::from_utf8(run.stdout).unwrap() + &String::from_utf8(run.stderr).unwrap())
    };
    assert_eq!(says(&["people"]), (true, format!("{id}  Eva\n")));
    for words in [&["recover", &id][..], &["invite"], &["invite", "--owner"]] {
        let (ok, link) = says(words);
        assert!(ok && link.contains("https://gym.example.com/#join="), "{words:?} {link}");
    }
    let (ok, why) = says(&["recover", "00000000-0000-4000-8000-000000000000"]);
    assert!(!ok && why.contains("Nobody has this id"), "{why}");
    let (ok, help) = says(&["restart"]);
    assert!(!ok && help.contains("recover <id>"), "{help}");
}
/// Keys of other people go there.
#[test]
fn hevy_is_only_reached_over_an_encrypted_connection() {
    let f = folder("outside");
    let starts = |hevy: &str| {
        let run = program()
            .arg("people")
            .env("SVALO_ORIGIN", "http://localhost")
            .env("SVALO_DB", f.join("svalo.db"))
            .env("SVALO_HEVY", hevy)
            .output()
            .unwrap();
        run.status.success()
    };
    for good in ["on", "off", "https://api.example.com", "http://127.0.0.1:8099", "http://localhost:8099"] {
        assert!(starts(good), "{good}");
    }
    for bad in
        ["http://api.example.com", "ftp://localhost", "https://a:b@example.com", "https://example.com/v1", "https://example.com/?a", "yes"]
    {
        assert!(!starts(bad), "{bad}");
    }
}
/// The program itself, started with these settings. Answers what the owner sees at an address, then stops it.
fn started(db: &std::path::Path, token: &str, path: &str, settings: &[(&str, &str)]) -> String {
    use std::io::{BufRead, BufReader, Read, Write};
    let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    let mut run = program()
        .env("SVALO_ORIGIN", "http://localhost")
        .env("SVALO_DB", db)
        .env("SVALO_LISTEN", format!("127.0.0.1:{port}"))
        .envs(settings.iter().copied())
        .stdout(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    let mut line = String::new();
    BufReader::new(run.stdout.take().unwrap()).read_line(&mut line).unwrap();
    let mut text = String::new();
    if line.starts_with("listening") {
        let mut c = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(c, "GET {path} HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer {token}\r\nConnection: close\r\n\r\n").unwrap();
        c.read_to_string(&mut text).unwrap();
    }
    run.kill().unwrap();
    run.wait().unwrap();
    text
}
/// A trial runs beside the real server with a copy of its data. It must not send anything to anybody.
#[test]
fn switches_do_what_their_names_say() {
    let f = folder("switches").join("svalo.db");
    let db = Db::open(&f).unwrap();
    let (id, token) = svalo_server::account::plain_person(&db, "Eva").unwrap();
    db.now(move |t| Ok(t.execute("UPDATE users SET owner = 1 WHERE id = ?1", [id])?)).unwrap();
    drop(db);
    for (settings, on) in [
        (&[][..], false),
        (&[("SVALO_HEVY", "off")], false),
        (&[("SVALO_HEVY", "on")], true),
        (&[("SVALO_HEVY", "on"), ("SVALO_TRIAL", "0")], true),
        (&[("SVALO_HEVY", "on"), ("SVALO_TRIAL", "1")], false),
    ] {
        let r = started(&f, &token, "/api/hevy", settings);
        assert!(r.contains(&format!("\"available\":{on}")), "{settings:?} {r}");
    }
    for (settings, hosted) in [(&[][..], false), (&[("SVALO_HOSTED", "0")], false), (&[("SVALO_HOSTED", "1")], true)] {
        let r = started(&f, &token, "/api/server", settings);
        assert!(r.contains(&format!("\"hosted\":{hosted}")), "{settings:?} {r}");
    }
}
/// A mistake in the rules is said at the start, and never keeps a copy from being made.
#[test]
fn broken_rules_stop_the_start_and_no_backup() {
    let f = folder("rules");
    let db = f.join("svalo.db");
    let (_, token) = svalo_server::account::plain_person(&Db::open(&db).unwrap(), "Eva").unwrap();
    let run = |words: &[&str]| {
        let all =
            program().args(words).env("SVALO_ORIGIN", "http://localhost").env("SVALO_DB", &db).env("SVALO_RULES", f.join("none")).output();
        let out = all.unwrap();
        (out.status.success(), String::from_utf8_lossy(&out.stderr).into_owned())
    };
    let (good, said) = run(&[]);
    assert!(!good && said.contains("SVALO_RULES, version"), "{said}");
    let (good, said) = run(&["backup", f.join("copy.db").to_str().unwrap()]);
    assert!(good && f.join("copy.db").exists(), "{said}");
    fs::write(f.join("version"), "1").unwrap();
    fs::write(f.join("en.txt"), "Be kind.").unwrap();
    let r = started(&db, &token, "/api/rules", &[("SVALO_RULES", f.to_str().unwrap())]);
    assert!(r.contains("\"texts\":{\"en\":\"Be kind.\"}"), "{r}");
}
/// The program itself, as whoever runs the server uses it.
#[cfg(unix)]
fn run(db: &std::path::Path, words: &[&str]) -> (bool, String) {
    let out = std::process::Command::new(env!("CARGO_BIN_EXE_svalo-server"))
        .args(words)
        .env_clear()
        .env("SVALO_ORIGIN", "https://gym.example.com")
        .env("SVALO_DB", db)
        .output()
        .unwrap();
    (out.status.success(), String::from_utf8_lossy(&out.stdout).into_owned() + &String::from_utf8_lossy(&out.stderr))
}
#[cfg(unix)]
#[test]
fn an_older_copy_does_not_bring_deleted_accounts_back() {
    use svalo_server::{
        account::{gone, plain_person},
        shared::time::{DAY, now},
    };
    let f = folder("gone");
    let (live, copy) = (f.join("svalo.db"), f.join("copy.db"));
    let list = gone::file(&live);
    let db = Db::open(&live).unwrap();
    for name in ["Eva", "Petr", "Jana"] {
        plain_person(&db, name).unwrap();
    }
    let id = |name: &str| -> String {
        let name = name.to_owned();
        db.now(move |t| Ok(t.query_row("SELECT id FROM users WHERE name = ?1", [name], |r| r.get(0))?)).unwrap()
    };
    let (eva, petr, jana) = (id("Eva"), id("Petr"), id("Jana"));
    gone::to_disk(&db, &live).unwrap();
    assert!(!list.exists(), "nobody is gone yet");
    // Petr had asked, and nothing is known about whether he changed his mind since the copy
    let (p, due) = (petr.clone(), now() + DAY);
    db.now(move |t| Ok(t.execute("INSERT INTO later VALUES ('x', ?1, 'leave', '', '', 1, ?2)", (p, due))?)).unwrap();
    backup(&live, &copy).unwrap();
    // Eva goes after the copy was made
    let e = eva.clone();
    db.now(move |t| svalo_server::account::erase(t, &e)).unwrap();
    gone::to_disk(&db, &live).unwrap();
    let first = fs::read_to_string(&list).unwrap();
    assert_eq!(first, format!("{} {eva}\n", now() / DAY), "the day and a random id, and nothing else");
    assert_eq!(std::os::unix::fs::PermissionsExt::mode(&fs::metadata(&list).unwrap().permissions()) & 0o777, 0o600);
    // what did not change is not written again, because each change is sent away
    let before = fs::metadata(&list).unwrap().modified().unwrap();
    gone::to_disk(&db, &live).unwrap();
    assert_eq!(fs::metadata(&list).unwrap().modified().unwrap(), before);
    drop(db);
    let names = |db: &std::path::Path| run(db, &["people"]).1;
    for how in [&["restored"][..], &["restored", "--just-now"]] {
        for rest in ["svalo.db", "svalo.db-wal", "svalo.db-shm"] {
            let _ = fs::remove_file(f.join(rest));
        }
        fs::copy(&copy, &live).unwrap();
        // the server ran before anybody said "restored": the list stays
        gone::to_disk(&Db::open(&live).unwrap(), &live).unwrap();
        assert_eq!(fs::read_to_string(&list).unwrap(), first);
        assert!(names(&live).contains("Eva"));
        let (good, said) = run(&live, how);
        assert!(good && said.contains("since this copy was made: 1"), "{said}");
        assert_eq!(said.contains(&petr), how.len() == 1, "{said}");
        assert!(!said.contains(&jana));
        let left = names(&live);
        assert!(!left.contains("Eva") && left.contains("Petr") && left.contains("Jana"), "{left}");
        // she is in the next copy's own list too, on the day she left
        let kept = Db::open(&live).unwrap().now(|t| Ok(meta(t, "gone")?.unwrap())).unwrap();
        assert_eq!(kept, first);
    }
    // the same with the other command, in a new place
    let new = folder("gone-new").join("svalo.db");
    fs::copy(&list, gone::file(&new)).unwrap();
    let (good, said) = run(&new, &["restore", copy.to_str().unwrap()]);
    assert!(good && said.contains("since this copy was made: 1") && !names(&new).contains("Eva"), "{said}");
    // after 35 days it is forgotten, and strange lines spoil nothing
    let old = now() / DAY - 36;
    fs::write(&list, format!("{old} {jana}\nnonsense\n5\n\nx y\n{} ../../etc\n{first}", now() / DAY)).unwrap();
    gone::to_disk(&Db::open(&live).unwrap(), &live).unwrap();
    assert_eq!(fs::read_to_string(&list).unwrap(), first);
    // a list that can't be read is said, and the copy is in its place all the same
    fs::remove_file(&list).unwrap();
    fs::create_dir(&list).unwrap();
    let (good, said) = run(&live, &["restored"]);
    assert!(!good && said.contains("may be back"), "{said}");
}
/// See src/plan.rs: a program that has tables of its own in there leaves a mark.
#[test]
fn a_database_of_a_program_with_more_in_it_stays_shut() {
    let f = folder("whose");
    let file = f.join("svalo.db");
    let db = Db::open(&file).unwrap();
    db.now(|t| {
        assert_eq!(meta(t, "plan")?, None);
        Ok(svalo_server::shared::db::set_meta(t, "plan", "another")?)
    })
    .unwrap();
    drop(db);
    assert!(Db::open(&file).err().unwrap().contains("another program: another"));
    fs::remove_dir_all(&f).unwrap();
}
