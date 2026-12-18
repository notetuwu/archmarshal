// Gmail's search, as far as the portal uses it: words (all must be there), "phrases", field:value, -not, (groups),
// a OR b, {any of}.
use super::data::M;
use chrono::{Datelike, Local, TimeZone};

pub type Pred = Box<dyn Fn(&M) -> bool>;
const LABELS: [(&str, &str); 2] = [("Label_1", "Receipts"), ("Label_2", "Travel")];
pub fn labels() -> [(&'static str, &'static str); 2] {
    LABELS
}

fn date_of(v: &str) -> Option<i64> {
    let c = re!(r"^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$").captures(v)?;
    let n = |i: usize| c[i].parse::<i64>().ok();
    // (new Date(y, m - 1, d): a month or day past the end runs on into the next.)
    let first = chrono::NaiveDate::from_ymd_opt(n(1)? as i32, 1, 1)?;
    let d = first.checked_add_months(chrono::Months::new((n(2)? - 1).max(0) as u32))?;
    let d = d.checked_add_signed(chrono::Duration::days(n(3)? - 1))?;
    Local.from_local_datetime(&d.and_hms_opt(0, 0, 0)?).earliest().map(|t| t.timestamp_millis())
}
fn ago(v: &str) -> Option<i64> {
    let c = re!(r"(?i)^(\d+)([dmy])$").captures(v)?;
    let k: i64 = c[1].parse().ok()?;
    let now = Local::now();
    let d = match &c[2] {
        "d" => now.checked_sub_signed(chrono::Duration::days(k))?,
        "m" => now.checked_sub_months(chrono::Months::new(k as u32))?,
        _ => now.with_year(now.year() - k as i32)?,
    };
    Some(d.timestamp_millis())
}
fn place(labels: &[String], p: &str) -> bool {
    let has = |l: &str| labels.iter().any(|x| x == l);
    match p {
        "inbox" => has("INBOX"),
        "sent" => has("SENT"),
        "spam" => has("SPAM"),
        "trash" => has("TRASH"),
        "drafts" | "draft" => has("DRAFT"),
        "starred" => has("STARRED"),
        "anywhere" => true,
        _ => false,
    }
}
fn has(m: &M, l: &str) -> bool {
    m.labels.iter().any(|x| x == l)
}

fn pred(field: &str, value: &str) -> Pred {
    let v = re!(r#"^"|"$"#).replace_all(value, "").to_lowercase();
    match field {
        "from" => {
            Box::new(
                move |m| if v == "me" { has(m, "SENT") || has(m, "DRAFT") } else { m.from.to_lowercase().contains(&v) },
            )
        }
        "to" => Box::new(move |m| format!("{} {}", m.to, m.cc).to_lowercase().contains(&v)),
        "cc" => Box::new(move |m| m.cc.to_lowercase().contains(&v)),
        "subject" => Box::new(move |m| m.subject.to_lowercase().contains(&v)),
        "has" => Box::new(move |m| match v.as_str() {
            "attachment" => !m.files.is_empty(),
            "userlabels" => m.labels.iter().any(|l| l.starts_with("Label_")),
            _ => false,
        }),
        "filename" => Box::new(move |m| m.files.iter().any(|f| f.name.to_lowercase().contains(&v))),
        "is" => Box::new(move |m| match v.as_str() {
            "unread" => has(m, "UNREAD"),
            "read" => !has(m, "UNREAD"),
            "starred" => has(m, "STARRED"),
            _ => false,
        }),
        "in" => Box::new(move |m| place(&m.labels, &v)),
        "label" => Box::new(move |m| {
            let l = LABELS.iter().find(|(_, name)| re!(r"[\s/&]+").replace_all(&name.to_lowercase(), "-") == v);
            l.is_some_and(|(id, _)| has(m, id))
        }),
        "category" => {
            Box::new(
                move |m| if v == "primary" { m.category.is_none() } else { m.category.as_deref() == Some(v.as_str()) },
            )
        }
        "after" => Box::new(move |m| date_of(&v).is_some_and(|d| m.date >= d)),
        "before" => Box::new(move |m| date_of(&v).is_some_and(|d| m.date < d)),
        "newer_than" => Box::new(move |m| ago(&v).is_some_and(|d| m.date >= d)),
        "older_than" => Box::new(move |m| ago(&v).is_some_and(|d| m.date < d)),
        "larger" | "smaller" | "list" | "deliveredto" => Box::new(|_| true),
        _ => Box::new(move |m| {
            let names: Vec<&str> = m.files.iter().map(|f| f.name.as_str()).collect();
            format!("{} {} {} {} {}", m.from, m.to, m.subject, m.text, names.join(" ")).to_lowercase().contains(&v)
        }),
    }
}

struct Parser {
    tokens: Vec<String>,
    i: usize,
    places: bool,
}
impl Parser {
    fn peek(&self) -> Option<&str> {
        self.tokens.get(self.i).map(String::as_str)
    }
    fn next(&mut self) -> Option<String> {
        self.i += 1;
        self.tokens.get(self.i - 1).cloned()
    }
    fn unary(&mut self, field: &str) -> Pred {
        let Some(t) = self.next() else { return Box::new(|_| true) };
        match t.as_str() {
            "-" => {
                let p = self.unary(field);
                return Box::new(move |m| !p(m));
            }
            "(" => {
                let p = self.and(field, Some(")"));
                self.i += 1;
                return p;
            }
            "{" => {
                let mut list = vec![];
                while self.i < self.tokens.len() && self.peek() != Some("}") {
                    list.push(self.or_term(field));
                }
                self.i += 1;
                return Box::new(move |m| list.iter().any(|p| p(m)));
            }
            _ => {}
        }
        if let Some(op) = re!(r"(?i)^([a-z_]+):(.*)$").captures(&t)
            && re!(r"(?i)^(from|to|cc|bcc|subject|has|is|in|label|category|filename|after|before|newer_than|older_than|larger|smaller|list|deliveredto)$").is_match(&op[1])
        {
            let f = op[1].to_lowercase();
            if f == "in" {
                self.places = true;
            }
            if op[2].is_empty() && self.peek() == Some("(") {
                self.i += 1;
                let p = self.and(&f, Some(")"));
                self.i += 1;
                return p;
            }
            return pred(&f, &op[2]);
        }
        pred(field, &t)
    }
    fn or_term(&mut self, field: &str) -> Pred {
        let mut p = self.unary(field);
        while self.peek() == Some("OR") {
            self.i += 1;
            let (left, right) = (p, self.unary(field));
            p = Box::new(move |m| left(m) || right(m));
        }
        p
    }
    fn and(&mut self, field: &str, end: Option<&str>) -> Pred {
        let mut list = vec![];
        while self.i < self.tokens.len() && self.peek() != end {
            list.push(self.or_term(field));
        }
        Box::new(move |m| list.iter().all(|p| p(m)))
    }
}

/// A Gmail search as a test of one email, and whether it names a place (in:…) itself.
pub fn parse_query(q: &str) -> (Pred, bool) {
    let re = rx!(r#""[^"]*"|[(){}]|-(?=\S)|[^\s(){}"]+:(?=\()|[^\s(){}"]+:"[^"]*"|[^\s(){}]+"#, "g");
    let tokens = re.find_iter(q).map(|m| q[m.range()].to_string()).collect();
    let mut p = Parser { tokens, i: 0, places: false };
    let test = p.and("any", None);
    (test, p.places)
}
