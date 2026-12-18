// Sign-in codes (tokens.rs): six digits, ten minutes, one use, in memory only.
use super::limits::LIMITS;
use super::tokens::{CODE_MS, hash, same_hash};
use crate::base::*;
use std::cell::RefCell;
use std::collections::HashMap;

thread_local! {
    /// Address → its code, hashed.
    pub(super) static CODES: RefCell<HashMap<String, (String, i64, usize)>> = RefCell::new(HashMap::new());
}
/// A six-digit code for an address, crypto-random (any code it had is replaced).
pub fn issue_code(email: &str) -> String {
    // (Without a lean towards some numbers: drawn again when over the last whole million.)
    let code = loop {
        let r = js::random(4);
        let n = u32::from_le_bytes([r[0], r[1], r[2], r[3]]);
        if n < 4_294_000_000 {
            break n % 1_000_000;
        }
    };
    let code = format!("{code:06}");
    CODES.with_borrow_mut(|c| c.insert(email.to_string(), (hash(&code), js::now() + CODE_MS, 0)));
    code
}
/// Checks a code for an address. One use: spent when it's right — and spent too after five wrong tries, whoever made
/// them, so it can't be ground out however many visitors try (a new one has to be asked for).
pub fn check_code(email: &str, code: &str) -> bool {
    CODES.with_borrow_mut(|c| {
        let Some(hit) = c.get_mut(email) else { return false };
        if hit.1 <= js::now() {
            c.remove(email);
            return false;
        }
        let ok = same_hash(&hit.0, &hash(code));
        if !ok {
            hit.2 += 1;
        }
        if ok || hit.2 >= LIMITS.tries_per_code {
            c.remove(email);
        }
        ok
    })
}
