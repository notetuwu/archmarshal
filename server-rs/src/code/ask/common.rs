// What the quick questions' parts share: the limits. (An error with a status is a Fail with one: fail!(400; …).)

/// How long an answer may take, how long one is kept after it ends, and how long it goes on with nobody asking.
pub const PATIENCE: u64 = 180_000;
pub const KEEP: i64 = 120_000;
pub const UNWATCHED: i64 = 45_000;

/// What's taken of what the page sends, at most (characters).
pub const MAX_CODE: usize = 16_000;
pub const MAX_BEFORE: usize = 6_000;
pub const MAX_AFTER: usize = 3_000;
pub const MAX_Q: usize = 4_000;
pub const MAX_A: usize = 12_000;
pub const MAX_TURNS: usize = 12;
