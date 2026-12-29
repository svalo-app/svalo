//! Checks for text that other people will see.
use super::fail::Fail;

/// Invisible characters and those that turn the writing direction around could make a name look like another one,
/// or carry words that only an AI reads. U+FE0E and U+FE0F stay: ordinary emoji have them.
fn odd(c: char) -> bool {
    c.is_control()
        || matches!(c, '\u{ad}' | '\u{34f}' | '\u{61c}' | '\u{115f}' | '\u{1160}' | '\u{17b4}' | '\u{17b5}' | '\u{180b}'..='\u{180f}')
        || matches!(c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{3164}' | '\u{fe00}'..='\u{fe0d}')
        || matches!(c, '\u{feff}' | '\u{ffa0}' | '\u{fff9}'..='\u{fffb}' | '\u{1d173}'..='\u{1d17a}' | '\u{e0000}'..='\u{e0fff}')
}

/// One line, spaces tidied, 1 to `most` characters.
pub fn line(what: &str, text: &str, most: usize) -> Result<String, Fail> {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.is_empty() {
        return Err(Fail::invalid(format!("{what} is empty")));
    }
    if text.chars().count() > most {
        return Err(Fail::invalid(format!("{what} is longer than {most} characters")));
    }
    if text.chars().any(odd) {
        return Err(Fail::invalid(format!("{what} has invisible characters")));
    }
    Ok(text)
}
/// Longer text that may have several lines or be empty.
pub fn block(what: &str, text: &str, most: usize) -> Result<String, Fail> {
    if text.chars().count() > most {
        return Err(Fail::invalid(format!("{what} is longer than {most} characters")));
    }
    Ok(visible(text).trim().to_owned())
}
/// Without anything a person could not see.
pub fn visible(text: &str) -> String {
    text.chars().filter(|c| *c == '\n' || !odd(*c)).collect()
}
/// An id made by the app or taken from the catalog.
pub fn id(what: &str, id: &str) -> Result<(), Fail> {
    if id.is_empty() || id.len() > 200 || id.chars().any(odd) {
        return Err(Fail::invalid(format!("{what}: not a usable id")));
    }
    Ok(())
}
/// For comparing what people typed: small letters without accents, and one space for everything else.
pub fn plain(text: &str) -> String {
    let mut out = String::new();
    for c in text.chars().flat_map(char::to_lowercase) {
        let like = match c {
            'à'..='å' | 'ā' | 'ă' | 'ą' => "a",
            'æ' => "ae",
            'ç' | 'ć' | 'ĉ' | 'ċ' | 'č' => "c",
            'ð' | 'ď' | 'đ' => "d",
            'è'..='ë' | 'ē' | 'ĕ' | 'ė' | 'ę' | 'ě' => "e",
            'ĝ' | 'ğ' | 'ġ' | 'ģ' => "g",
            'ì'..='ï' | 'ĩ' | 'ī' | 'ĭ' | 'į' | 'ı' => "i",
            'ķ' => "k",
            'ĺ' | 'ļ' | 'ľ' | 'ŀ' | 'ł' => "l",
            'ñ' | 'ń' | 'ņ' | 'ň' => "n",
            'ò'..='ö' | 'ø' | 'ō' | 'ŏ' | 'ő' => "o",
            'œ' => "oe",
            'ŕ' | 'ŗ' | 'ř' => "r",
            'ś' | 'ŝ' | 'ş' | 'š' | 'ș' => "s",
            'ß' => "ss",
            'ţ' | 'ť' | 'ț' => "t",
            'ù'..='ü' | 'ũ' | 'ū' | 'ŭ' | 'ů' | 'ű' | 'ų' => "u",
            'ý' | 'ÿ' => "y",
            'ź' | 'ż' | 'ž' => "z",
            // an accent that stands by itself, after the letter it belongs to
            '\u{300}'..='\u{36f}' => continue,
            _ if c.is_alphanumeric() => {
                out.push(c);
                continue;
            }
            _ => {
                if !out.is_empty() && !out.ends_with(' ') {
                    out.push(' ');
                }
                continue;
            }
        };
        out.push_str(like);
    }
    out.trim_end().to_owned()
}
