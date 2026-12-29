//! What this server's owner asks of people before they share a gym. The words are the owner's, from a folder in the settings.
//! Without it nobody is asked anything. Nothing here refuses a change: apps that do not know the rules would lose it.
use super::S;
use crate::{
    Body, done,
    shared::{
        auth::{Person, Visitor},
        db,
        fail::{Answer, Fail},
        text,
        time::{DAY, now},
    },
};
use axum::{Json, extract::State, response::Response};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::BTreeMap, fs, path::Path};

const LONGEST: usize = 8000;
const MOST_LANGUAGES: usize = 50;
/// Where the database keeps the version that counts now, so that every answer about an account can say if it was accepted.
const NOW: &str = "gym_rules";

#[derive(Clone, Debug)]
pub struct Rules {
    version: String,
    texts: BTreeMap<String, String>,
}
impl Rules {
    /// Read once at the start. What is wrong with it stops the start, or people would agree to half a text.
    pub fn read(folder: &Path) -> Result<Self, String> {
        let wrong = |what: &str, why: String| format!("SVALO_RULES, {what}: {why}");
        let file = |name: &str| -> Result<String, String> {
            let text = fs::read_to_string(folder.join(name)).map_err(|e| wrong(name, e.to_string()))?;
            Ok(text.trim_start_matches('\u{feff}').replace("\r\n", "\n"))
        };
        let version = text::line("The version", &file("version")?, 40).map_err(|e| wrong("version", e.message))?;
        let mut texts = BTreeMap::new();
        for entry in fs::read_dir(folder).map_err(|e| wrong("the folder", e.to_string()))? {
            let name = entry.map_err(|e| wrong("the folder", e.to_string()))?.file_name().to_string_lossy().into_owned();
            let Some(language) = name.strip_suffix(".txt").filter(|l| l.len() == 2 && l.bytes().all(|b| b.is_ascii_lowercase())) else {
                continue;
            };
            let words = text::block("The text", &file(&name)?, LONGEST).map_err(|e| wrong(&name, e.message))?;
            if words.is_empty() {
                return Err(wrong(&name, "it is empty".into()));
            }
            texts.insert(language.to_owned(), words);
        }
        if texts.is_empty() || texts.len() > MOST_LANGUAGES {
            return Err(wrong("the folder", format!("1 to {MOST_LANGUAGES} texts are needed, like en.txt")));
        }
        Ok(Rules { version, texts })
    }
}

/// At the start: what counts from now on.
pub fn set(t: &Transaction, rules: Option<&Rules>) -> Result<(), Fail> {
    match rules {
        Some(r) => db::set_meta(t, NOW, &r.version)?,
        None => {
            t.execute("DELETE FROM meta WHERE key = ?1", [NOW])?;
        }
    }
    Ok(())
}
/// For the account: that this server knows rules, reports and hiding, and whether the person is still to be asked.
pub fn about(t: &Transaction, user: &str) -> Result<Value, Fail> {
    let Some(version) = db::meta(t, NOW)? else { return Ok(json!({})) };
    let accepted: Option<String> = t.query_row("SELECT version FROM rules_accepted WHERE user = ?1", [user], |r| r.get(0)).optional()?;
    Ok(json!({ "rules": { "accepted": accepted.as_ref() == Some(&version), "version": version } }))
}

/// All languages at once, so that the question says nothing about who asks.
pub async fn show(State(app): S, visitor: Visitor) -> Answer {
    visitor.limit(&app, "rules", 60)?;
    let r = app.rules.as_ref().ok_or_else(Fail::not_found)?;
    Ok(Json(json!({ "version": r.version, "texts": r.texts })))
}
#[derive(Deserialize)]
pub struct Yes {
    version: String,
}
pub async fn accept(State(app): S, p: Person, Body(b): Body<Yes>) -> Result<Response, Fail> {
    let now_is = app.rules.as_ref().ok_or_else(Fail::not_found)?.version.clone();
    if b.version != now_is {
        return Err(Fail::conflict("The rules have changed. Read them again"));
    }
    app.db
        .run(move |t| {
            let day = now() - now().rem_euclid(DAY);
            // The same yes once more keeps its day
            t.execute(
                "INSERT INTO rules_accepted VALUES (?1, ?2, ?3) ON CONFLICT DO UPDATE SET version = ?2, day = ?3 WHERE version <> ?2",
                params![p.id, now_is, day],
            )?;
            Ok(())
        })
        .await?;
    Ok(done())
}
