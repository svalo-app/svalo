//! The program: its commands, and the server that runs. Another one can be built on it, see `plan`.
use crate::{
    App,
    account::{self, operator},
    config::{self, Config},
    feedback, news,
    plan::plan,
    router,
    shared::{
        db,
        fail::Fail,
        line::{Line, Peer},
        post,
    },
};
use rusqlite::Transaction;
use serde_json::Value;
use std::{path::Path, process::ExitCode, time::Duration};

const HELP: &str = "svalo-server <command>
  serve               run the server, also without any command
  invite [--owner]    print a link for one new person. --owner: may invite others
  people              list names and ids
  report              one line of JSON: people with their devices and storage, and unused invites. Nothing they trained
  uninvite <n>        end an unused invite, by its number in the report
  signout <id>        end all devices, AI connections and open links of a person. --passkeys: and every way in (passkeys, spare key,
                      password, address, Google), so that only a link from recover lets them back in
  pause <id>          sync, coach and AI stop for this person. They can still sign in, take their data along, and leave
  resume <id>         end that
  recover <id>        a link for someone who lost every way in. It works for a day, and only after three days if they were
                      signed in anywhere during the last 30: any of their devices can stop it until then.
                      --now: without waiting, when you have seen or called the person
  delete <id>         delete an account with everything in it, for someone who asked by mail. Always after seven days, and any of
                      their devices can stop it until then. --stop: they changed their mind
  drop-reports <n>    delete all feedback from people without an account here that came in the last n hours, such as after a flood
  backup <file>       write a complete copy, also while the server runs
  restore <file>      put a copy in the place of a missing database
  restored            needed once after a copy was put back in another way: phones then send everything again,
                      and everyone signs in anew. --just-now: the copy is minutes old, sign-ins stay
  moved               needed once after the domain of the passkeys changed on purpose: the old ones are useless then,
                      and everyone needs a link from recover
  news <wish> <told>  what the timer runs that asks GitHub for a newer server, see SVALO_NEWS. It needs no settings and no database
  mail-test <address> send a mail as somebody gets who signs in, with a code that opens nothing, and say how it went";
const SETTINGS: &str = "Settings are read from the environment, see server/README.md.";

const DOUBTFUL: &str = "Spare keys and passwords that were used up, replaced or removed since this copy was made work again. The app offers each person a new spare key.";

/// A plan of its own has to be `plan::set` before.
pub fn main() -> ExitCode {
    let words: Vec<String> = std::env::args().skip(1).collect();
    match run(&words.iter().map(String::as_str).collect::<Vec<_>>()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("{why}");
            ExitCode::FAILURE
        }
    }
}

fn run(words: &[&str]) -> Result<(), String> {
    let open = || -> Result<_, String> {
        let c = Config::from_env()?;
        let d = db::Db::open(&c.database)?;
        Ok((c, d))
    };
    let change = |work: &dyn Fn(&Transaction) -> Result<Value, Fail>| -> Result<(), String> {
        println!("{}", open()?.1.now(work).map_err(|e| e.message)?);
        post::send_waiting();
        Ok(())
    };
    match words {
        [] | ["serve"] => {
            let (config, db) = open()?;
            serve(config, db)
        }
        ["invite", rest @ ..] if matches!(rest, [] | ["--owner"]) => {
            let (config, db) = open()?;
            println!("{}", db.now(|t| account::invite(t, &config, None, !rest.is_empty())).map_err(|e| e.message)?.0);
            Ok(())
        }
        ["people"] => {
            for (id, name) in open()?.1.now(account::people).map_err(|e| e.message)? {
                println!("{id}  {name}");
            }
            Ok(())
        }
        ["report"] => {
            println!("{}", open()?.1.look(operator::report).map_err(|e| e.message)?);
            Ok(())
        }
        ["uninvite", n] => change(&|t| operator::uninvite(t, n)),
        ["signout", id] => change(&|t| operator::sign_out(t, id, false)),
        ["signout", id, "--passkeys"] => change(&|t| operator::sign_out(t, id, true)),
        ["pause", id] => change(&|t| operator::pause(t, id)),
        ["resume", id] => change(&|t| operator::resume(t, id)),
        ["recover", id, rest @ ..] if matches!(rest, [] | ["--now"]) => {
            let config = Config::from_env()?;
            change(&|t| operator::recover(t, &config, id, !rest.is_empty()))
        }
        ["delete", id, "--stop"] => change(&|t| operator::keep(t, id)),
        ["delete", id] => {
            let config = Config::from_env()?;
            change(&|t| operator::delete(t, &config, id))
        }
        ["drop-reports", hours] => change(&|t| feedback::outside::drop_recent(t, hours)),
        ["news", wish, told] => news::ask(Path::new(wish), Path::new(told), &config::github()?),
        ["mail-test", to] => {
            println!("{}", post::try_out(Config::from_env()?.mail.as_ref(), to)?);
            Ok(())
        }
        ["backup", file] => db::backup(&Config::from_env()?.database, Path::new(file)),
        ["restore", file] => {
            db::restore(Path::new(file), &Config::from_env()?.database)?;
            println!("{DOUBTFUL}");
            let (config, db) = open()?;
            without_the_gone(&config, &db)
        }
        ["moved"] => {
            let (config, db) = open()?;
            db.now(|t| account::passkeys::moved(t, &config)).map_err(|e| e.message)
        }
        ["restored"] => {
            let (config, db) = open()?;
            let asked = db.now(|t| account::gone::asked(t).and_then(|a| db::put_back(t).map(|()| a))).map_err(|e| e.message)?;
            println!("{DOUBTFUL}");
            if !asked.is_empty() {
                println!("These had asked to be deleted when this copy was made, and that is forgotten now. Ask them, or: delete <id>");
                println!("{}", asked.join("\n"));
            }
            without_the_gone(&config, &db)
        }
        ["restored", "--just-now"] => {
            let (config, db) = open()?;
            db.now(|t| plan().put_back(t).and_then(|()| db::new_epoch(t))).map_err(|e| e.message)?;
            without_the_gone(&config, &db)
        }
        // Asked without touching anything first: a word that nobody knows must not make a database
        own if plan().help().lines().any(|l| l.split_whitespace().next() == own.first().copied()) => {
            let help = || Fail::invalid(format!("{HELP}\n{}{SETTINGS}", plan().help()));
            change(&|t| plan().command(t, own).unwrap_or_else(|| Err(help())).map(|answer| answer.0))
        }
        _ => Err(format!("{HELP}\n{}{SETTINGS}", plan().help())),
    }
}

fn without_the_gone(config: &Config, db: &db::Db) -> Result<(), String> {
    let n = account::gone::again(db, &config.database)
        .map_err(|e| format!("The copy is in its place, but accounts that were deleted since it was made may be back: {e}"))?;
    if n > 0 {
        println!("Deleted again, because they had been deleted since this copy was made: {n}");
    }
    Ok(())
}

#[tokio::main]
async fn serve(config: Config, db: db::Db) -> Result<(), String> {
    let listen = config.listen.clone();
    let app = App::new(config, db)?;
    let tidy = app.clone();
    tokio::spawn(async move {
        let mut hour = tokio::time::interval(Duration::from_secs(3600));
        loop {
            hour.tick().await;
            tidy.tidy().await;
        }
    });
    let look = app.clone();
    tokio::spawn(async move {
        let mut minute = tokio::time::interval(Duration::from_secs(60));
        loop {
            minute.tick().await;
            look.minute().await;
        }
    });
    let socket = tokio::net::TcpListener::bind(&listen).await.map_err(|e| format!("cannot listen on {listen}: {e}"))?;
    println!("listening on {listen}");
    let end = app.clone();
    let last = app.clone();
    axum::serve(Line::new(socket), router(app).into_make_service_with_connect_info::<Peer>())
        .with_graceful_shutdown(async move {
            stopped().await;
            end.rooms.end();
            end.refused.hour();
        })
        .await
        .map_err(|e| e.to_string())?;
    // Who left in the last minute: the next thing may be that an older copy takes the place of the database
    account::gone::to_disk(&last.db, &last.config.database)
}

async fn stopped() {
    let ctrl_c = tokio::signal::ctrl_c();
    #[cfg(unix)]
    {
        let Ok(mut term) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) else { return };
        tokio::select! { _ = ctrl_c => {}, _ = term.recv() => {} }
    }
    #[cfg(not(unix))]
    let _ = ctrl_c.await;
}
