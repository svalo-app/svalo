//! What a mail says, and how it looks. The plain text and the picture that mail programs show are made from the same parts, so they
//! can't say different things. No links and nothing to load: a picture from outside would tell when a mail is read.
use std::fmt::Write;

const FRAME: &str = include_str!("letter.html");

pub enum Part {
    Words(String),
    /// Smaller: what matters only if something is wrong.
    Soft(String),
    /// In one piece, so that a tap copies it clean. Whoever types it may put a dash or a space in.
    Code(String),
}
impl Part {
    pub fn words(words: impl Into<String>) -> Self {
        Part::Words(words.into())
    }
    pub fn soft(words: impl Into<String>) -> Self {
        Part::Soft(words.into())
    }
}
pub struct Letter {
    pub to: String,
    /// Plain letters only, and never anything that somebody typed.
    pub subject: &'static str,
    pub parts: Vec<Part>,
}
/// The last line of each mail. `domain`: of the address that our mails come from, so it is right on everybody's server.
fn sender(domain: &str) -> String {
    format!("Svalo writes only from addresses ending in @{domain}.")
}
impl Letter {
    pub fn text(&self, domain: &str) -> String {
        let mut all = String::new();
        for part in &self.parts {
            match part {
                Part::Words(w) | Part::Soft(w) => all.push_str(w),
                Part::Code(c) => {
                    all.push_str("    ");
                    all.push_str(c);
                }
            }
            all.push_str("\n\n");
        }
        all + &sender(domain) + "\n"
    }
    pub fn html(&self, domain: &str) -> String {
        let mut all = String::new();
        for part in self.parts.iter().chain([&Part::Soft(sender(domain))]) {
            // Writing into a text can't fail
            let _ = match part {
                Part::Words(w) => writeln!(all, r#"<p class="word" style="margin:0 0 16px;color:#17191d">{}</p>"#, safe(w)),
                Part::Soft(w) => writeln!(all, r#"<p class="soft" style="margin:0 0 8px;font-size:14px;color:#565b64">{}</p>"#, safe(w)),
                Part::Code(c) => writeln!(
                    all,
                    "<div class=\"code\" style=\"margin:0 0 20px;padding:16px 8px;text-align:center;background:#f3f1ea;border-radius:8px;\
                     font-family:Consolas,Menlo,'Courier New',monospace;font-size:30px;font-weight:700;letter-spacing:4px;color:#17191d\">{}</div>",
                    safe(c)
                ),
            };
        }
        FRAME.replacen("<!--words-->\n", &all, 1)
    }
}
/// Whatever stands in a mail stays words.
fn safe(words: &str) -> String {
    let mut all = String::with_capacity(words.len());
    for c in words.chars() {
        match c {
            '&' => all.push_str("&amp;"),
            '<' => all.push_str("&lt;"),
            '>' => all.push_str("&gt;"),
            '"' => all.push_str("&quot;"),
            '\'' => all.push_str("&#39;"),
            '\n' => all.push_str("<br>\n"),
            c => all.push(c),
        }
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn words_stay_words_and_nothing_is_loaded() {
        let bad = "<img src=x onerror=\"a\"> & 'b' </p><!--words-->\n<a href=//evil.example>";
        let l = Letter { to: String::new(), subject: "x", parts: vec![Part::words(bad), Part::soft(bad), Part::Code(bad.into())] };
        let html = l.html("example.com");
        let own = Letter { to: String::new(), subject: "x", parts: vec![] }.html("example.com");
        for tag in ["<img", "<a", "<!--", "</p><"] {
            assert_eq!(html.matches(tag).count(), own.matches(tag).count(), "{tag}");
        }
        for loads in ["src=", "href", "url(", "http", "//", "@import", "<script", "<link", "<form"] {
            assert!(!own.to_lowercase().contains(loads), "{loads}");
        }
        assert!(own.contains("addresses ending in @example.com.</p>"));
        assert!(html.contains("&lt;img src=x onerror=&quot;a&quot;&gt; &amp; &#39;b&#39; &lt;/p&gt;"));
    }
    #[test]
    fn the_code_is_in_one_piece() {
        let l =
            Letter { to: String::new(), subject: "x", parts: vec![Part::words("Your sign-in code is:"), Part::Code("7K3P0119".into())] };
        assert_eq!(
            l.text("example.com"),
            "Your sign-in code is:\n\n    7K3P0119\n\nSvalo writes only from addresses ending in @example.com.\n"
        );
        assert!(l.html("example.com").contains(">7K3P0119</div>"));
    }
}
