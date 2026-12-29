//! Runs a person notes beside their training. Nobody but the person gets them: no coach, no AI, no friend.
use crate::shared::{fail::Fail, text};
use serde::Deserialize;
use serde_json::Value;

const START: &str = "run-";
const LARGEST: usize = 1 << 10;
/// Of one person. Five a week for nineteen years.
pub const MOST: i64 = 5000;

/// What is checked of it. Anything a newer app adds is kept in the record.
#[derive(Deserialize)]
struct Run {
    at: f64,
    /// Not a fixed list, so that a later app can add one.
    kind: String,
    #[serde(default, rename = "down")]
    _down: bool,
    #[serde(default, rename = "far")]
    _far: bool,
    usual: Option<String>,
}

pub fn check(id: &str, body: &Value) -> Result<(), Fail> {
    let wrong = |why: &str| Err(Fail::invalid(format!("A run: {why}")));
    let rest = id.strip_prefix(START).unwrap_or_default();
    if !(6..=40).contains(&rest.len()) || !rest.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') {
        return wrong("the id is run- with 6 to 40 small letters, digits or -");
    }
    if body.to_string().len() > LARGEST {
        return wrong("larger than 1 KB");
    }
    let run: Run = serde_json::from_value(body.clone()).map_err(|e| Fail::invalid(format!("A run: {e}")))?;
    if !(0.0..1e14).contains(&run.at) {
        return wrong("at is a time in milliseconds");
    }
    if text::line("The kind", &run.kind, 20)? != run.kind {
        return wrong("the kind has spaces that are not needed");
    }
    if run.usual.is_some_and(|d| !is_day(&d)) {
        return wrong("usual is a day such as 2026-12-28");
    }
    Ok(())
}
fn is_day(d: &str) -> bool {
    d.len() == 10 && d.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() })
}
