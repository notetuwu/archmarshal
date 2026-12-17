// Failed tries at an invite link, a code or a link for apps (limits.rs): how many a visitor may make, and noting one.
use super::limits::{LIMITS, count, note, reset_limits};

/// True while this visitor may try again: eight failed invite/code attempts a minute each, and a limit overall.
pub fn may_try(client: &str) -> bool {
    count(&format!("fail:{client}"), LIMITS.fails_per_client.ms) < LIMITS.fails_per_client.max
        && count("fail:*", LIMITS.fails_overall.ms) < LIMITS.fails_overall.max
}
pub fn fail_try(client: &str) {
    note(&format!("fail:{client}"));
    note("fail:*");
}
/// For tests: forgets every count.
pub fn reset_tries() {
    reset_limits();
}
