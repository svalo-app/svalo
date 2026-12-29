//! What the person saw when they reported something: details in words, and a picture of the app. They see all of it before sending.
use crate::shared::{
    fail::Fail,
    text,
    time::{DAY, now},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// 300 KB. All limits are small because every nightly backup carries the pictures along.
pub const LARGEST: usize = 300 << 10;
const ROOM: i64 = 30 << 20;
const ROOM_OF_ONE: i64 = 6 << 20;
/// Of all people without an account here together. Apart from the others, so that a flood takes no room from those.
const ROOM_OUTSIDE: i64 = 10 << 20;
/// Longest side of a picture.
const MOST_PIXELS: u16 = 4096;
const AFTER_DONE: i64 = 30 * DAY;
const AFTER_SENT: i64 = 180 * DAY;

/// Something that happened so many seconds before the report.
type Moment = (f64, String);

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Seen {
    /// The names are not fixed here, so that the app can add one without a new server. The person reads each before sending.
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    facts: Map<String, Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    steps: Vec<Moment>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    errors: Vec<Moment>,
    #[serde(default, skip_serializing)]
    picture: Option<String>,
}
impl Seen {
    pub fn checked(&mut self) -> Result<Option<Vec<u8>>, Fail> {
        let short = |s: &str| {
            let s = text::visible(s).split_whitespace().collect::<Vec<_>>().join(" ");
            if s.chars().count() > 80 { Err(Fail::invalid("seen: a text is longer than 80 characters")) } else { Ok(s) }
        };
        if self.facts.len() > 40 || self.steps.len() > 30 || self.errors.len() > 5 {
            return Err(Fail::invalid("seen: at most 40 facts, 30 steps and 5 errors"));
        }
        for (key, value) in &mut self.facts {
            if !(1..=40).contains(&key.len()) || !key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'.') {
                return Err(Fail::invalid("seen: the name of a fact has 1 to 40 letters, digits, _ or ."));
            }
            match value {
                Value::String(s) => *s = short(s)?,
                Value::Number(_) | Value::Bool(_) => {}
                _ => return Err(Fail::invalid("seen: a fact is a text, a number or true or false")),
            }
        }
        for (_, step) in &mut self.steps {
            *step = short(step)?;
        }
        for (_, error) in &mut self.errors {
            *error = text::block("An error", error, 600)?;
        }
        if self.steps.iter().chain(&self.errors).any(|(ago, _)| !(0.0..=1e9).contains(ago)) {
            return Err(Fail::invalid("seen: the seconds are out of range"));
        }
        self.picture.take().map(|p| jpeg(&p)).transpose()
    }
}

fn jpeg(base64: &str) -> Result<Vec<u8>, Fail> {
    let wrong = || Fail::invalid("The picture: a JPEG as base64, at most 300 KB and 4096 pixels on each side");
    if base64.len() > LARGEST.div_ceil(3) * 4 {
        return Err(wrong());
    }
    let bytes = STANDARD.decode(base64).map_err(|_| wrong())?;
    let (width, height) = size(&bytes).ok_or_else(wrong)?;
    if bytes.len() > LARGEST || !(1..=MOST_PIXELS).contains(&width) || !(1..=MOST_PIXELS).contains(&height) {
        return Err(wrong());
    }
    Ok(bytes)
}
/// Width and height as the file states them. None: it is no JPEG.
pub fn size(file: &[u8]) -> Option<(u16, u16)> {
    let mut rest = file.strip_prefix(&[0xff, 0xd8])?;
    loop {
        let (&[0xff, kind, high, low], _) = rest.split_first_chunk::<4>()? else { return None };
        let part = rest.get(4..2 + usize::from(u16::from_be_bytes([high, low])))?;
        match kind {
            // the frame: precision, height, width
            0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf => {
                let &[_, h1, h2, w1, w2] = part.first_chunk::<5>()?;
                return Some((u16::from_be_bytes([w1, w2]), u16::from_be_bytes([h1, h2])));
            }
            // the picture itself would begin before its size was told
            0xd0..=0xda => return None,
            _ => rest = rest.get(4 + part.len()..)?,
        }
    }
}

/// Keeps the picture if there is room, or if older ones that the owner is done with can go. Otherwise the message stays without it.
/// user: nobody for a report from outside.
pub fn keep(t: &Transaction, n: i64, user: Option<&str>, jpeg: &[u8]) -> Result<(), Fail> {
    let new = i64::try_from(jpeg.len()).unwrap_or(i64::MAX);
    let room = |whose: &str, most: i64| -> Result<bool, Fail> {
        let mut over = new - most
            + t.query_row(
                &format!("SELECT coalesce(sum(octet_length(jpeg)), 0) FROM feedback_pictures JOIN feedback USING (n) WHERE {whose}"),
                [user],
                |r| r.get::<_, i64>(0),
            )?;
        while over > 0 {
            let oldest: Option<(i64, i64)> = t
                .query_row(&format!("SELECT n, octet_length(jpeg) FROM feedback_pictures JOIN feedback USING (n) WHERE done = 1 AND {whose} ORDER BY n LIMIT 1"), [user], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()?;
            let Some((old, size)) = oldest else { return Ok(false) };
            t.execute("DELETE FROM feedback_pictures WHERE n = ?1", [old])?;
            over -= size;
        }
        Ok(true)
    };
    let fits = match user {
        Some(_) => room("user = ?1", ROOM_OF_ONE)? && room("user IS NOT NULL AND ?1 IS NOT NULL", ROOM)?,
        None => room("user IS ?1", ROOM_OUTSIDE)?,
    };
    if fits {
        t.execute("INSERT INTO feedback_pictures VALUES (?1, ?2)", params![n, jpeg])?;
    }
    Ok(())
}
pub fn picture(t: &Transaction, n: i64) -> Result<String, Fail> {
    let jpeg: Vec<u8> =
        t.query_row("SELECT jpeg FROM feedback_pictures WHERE n = ?1", [n], |r| r.get(0)).optional()?.ok_or_else(Fail::not_found)?;
    Ok(STANDARD.encode(jpeg))
}
/// The words of a message stay, what the app added about the moment goes.
pub fn tidy(t: &Transaction) -> Result<(), Fail> {
    let old = "(SELECT n FROM feedback WHERE at < ?1 OR (done = 1 AND done_at < ?2))";
    let times = [now() - AFTER_SENT, now() - AFTER_DONE];
    t.execute(&format!("DELETE FROM feedback_pictures WHERE n IN {old}"), times)?;
    t.execute(&format!("UPDATE feedback SET seen = NULL WHERE seen IS NOT NULL AND n IN {old}"), times)?;
    Ok(())
}
