// Requests counted here, for limits no service tells the use of: a Gemini key's requests a day per model. Google
// says how many a model may have (limits/ reads that) but not how many were made, so each request the portal sends
// is counted, per model and per quota day (Gemini's day starts afresh at midnight Pacific time). Only what the portal
// itself sent is known: requests made with the same key elsewhere aren't in it.
use crate::base::*;
use chrono::{TimeZone, Timelike};
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::path::PathBuf;

fn file() -> PathBuf {
    crate::store::data().join("cache").join("gemini-usage.json")
}

#[derive(Clone, Debug, Default)]
pub struct QuotaDay {
    /// "2026-12-01"
    pub day: String,
    /// When the next one starts.
    pub reset_at: i64,
}
/// Gemini's quota day, and when the next one starts.
pub fn quota_day(now: Option<i64>) -> QuotaDay {
    let now = now.unwrap_or_else(js::now);
    let Some(t) = chrono_tz::America::Los_Angeles.timestamp_millis_opt(now).single() else {
        return QuotaDay::default();
    };
    let into = (t.hour() * 3600 + t.minute() * 60 + t.second()) as i64;
    let next = (now + (86_400 - into) * 1000) as f64;
    QuotaDay { day: t.format("%Y-%m-%d").to_string(), reset_at: ((next / 60_000.0 + 0.5).floor() as i64) * 60_000 }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct Kept {
    day: String,
    models: IndexMap<String, Value>,
}
thread_local! {
    static KEPT: RefCell<Option<Kept>> = const { RefCell::new(None) };
}
/// Today's counts (read from the file the first time).
fn today<T>(f: impl FnOnce(&mut Kept) -> T) -> T {
    let day = quota_day(None).day;
    KEPT.with_borrow_mut(|kept| {
        if kept.is_none() {
            *kept = std::fs::read(file()).ok().and_then(|b| serde_json::from_slice(&b).ok());
        }
        if kept.as_ref().is_none_or(|k| k.day != day) {
            *kept = Some(Kept { day, models: IndexMap::new() });
        }
        f(kept.as_mut().expect("set above"))
    })
}
fn count(v: Option<&Value>) -> i64 {
    v.map_or(0.0, js::number).max(0.0) as i64
}

/// One request was sent to Gemini with this model.
pub fn count_gemini(model: &str) {
    let text = today(|t| {
        let n = count(t.models.get(model)) + 1;
        t.models.insert(model.to_string(), json!(n));
        js::json(&*t)
    });
    // (Counted in memory when it can't be written.)
    let f = file();
    if let Some(dir) = f.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let _ = std::fs::write(&f, text);
}
/// How many requests the portal sent with this model in today's quota day.
pub fn gemini_used(model: &str) -> i64 {
    today(|t| count(t.models.get(model)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quota_day_is_pacific() {
        // 2026-12-01T07:30:00Z is 23:30 on Nov 30 in Los Angeles; the day starts afresh half an hour later.
        let now = chrono::DateTime::parse_from_rfc3339("2026-12-01T07:30:00Z").unwrap().timestamp_millis();
        let q = quota_day(Some(now));
        assert_eq!(q.day, "2026-11-30");
        assert_eq!(q.reset_at, now + 30 * 60_000);
    }
    #[test]
    fn counts_per_model() {
        let _data = crate::store::testing::folder();
        KEPT.set(None);
        assert_eq!(gemini_used("gemini-2.5-flash"), 0);
        count_gemini("gemini-2.5-flash");
        count_gemini("gemini-2.5-flash");
        assert_eq!(gemini_used("gemini-2.5-flash"), 2);
        KEPT.set(None);
        assert_eq!(gemini_used("gemini-2.5-flash"), 2, "read again from its file");
    }
}
