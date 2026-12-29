//! A movement a person made for an exercise: sent with a message, or kept in their own exercise.
//! Only its shape is checked here. The exact ranges are in the app's reader, which runs again wherever a movement is opened,
//! so nobody may take one from here as sound.
use crate::shared::{fail::Fail, text};
use serde_json::Value;

/// Of its JSON text.
pub const LARGEST: usize = 8000;
const DEEPEST: usize = 6;
const LONGEST_LIST: usize = 24;
const FIELDS: &[&str] = &["svalo", "v", "name", "like", "position", "side", "body", "props", "pace", "phases", "note", "by"];

fn wrong<T>(why: &str) -> Result<T, Fail> {
    Err(Fail::invalid(format!("The movement: {why}")))
}
/// The text to store.
pub fn check(movement: &Value) -> Result<String, Fail> {
    let json = movement.to_string();
    if json.len() > LARGEST {
        return wrong("larger than 8,000 bytes");
    }
    let Some(m) = movement.as_object() else { return wrong("not an object") };
    if m.get("svalo").and_then(Value::as_str) != Some("movement") || m.get("v").and_then(Value::as_i64) != Some(1) {
        return wrong("not one that this server knows");
    }
    if let Some(k) = m.keys().find(|k| !FIELDS.contains(&k.as_str())) {
        return wrong(&format!("unknown field {}", k.chars().take(30).filter(char::is_ascii_alphanumeric).collect::<String>()));
    }
    for (field, most, needed) in [("name", 60, true), ("like", 100, true), ("note", 500, false), ("by", 60, false)] {
        match m.get(field) {
            None if !needed => {}
            Some(Value::String(s)) if s.chars().count() <= most && !s.trim().is_empty() => {}
            _ => return wrong(&format!("{field}: a text of up to {most} characters")),
        }
    }
    if !["body", "pace"].iter().all(|f| m.get(*f).is_some_and(Value::is_object))
        || !["props", "phases"].iter().all(|f| m.get(*f).is_some_and(Value::is_array))
    {
        return wrong("body, props, pace or phases is missing");
    }
    m.values().try_for_each(|v| plain(v, 1))?;
    Ok(json)
}
fn plain(v: &Value, depth: usize) -> Result<(), Fail> {
    if depth > DEEPEST {
        return wrong("too many levels");
    }
    match v {
        Value::Null => wrong("an empty value"),
        Value::Bool(_) => Ok(()),
        Value::Number(n) if n.as_f64().is_some_and(|n| n.abs() <= 1000.0) => Ok(()),
        Value::Number(_) => wrong("a number is out of range"),
        Value::String(s) if text::visible(s) == *s && !s.contains('\n') => Ok(()),
        Value::String(_) => wrong("invisible characters"),
        Value::Array(list) if list.len() > LONGEST_LIST => wrong("a list is too long"),
        Value::Array(list) => list.iter().try_for_each(|v| plain(v, depth + 1)),
        Value::Object(o) => o.iter().try_for_each(|(k, v)| {
            if k.is_empty() || k.len() > 20 || !k.bytes().all(|b| b.is_ascii_alphabetic()) {
                return wrong("a field has an unusable name");
            }
            plain(v, depth + 1)
        }),
    }
}
