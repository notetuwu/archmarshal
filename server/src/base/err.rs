// The server's one error: what a JavaScript `Error` carried. `message` is shown to the person, `status` is the HTTP
// status to answer with when it isn't the usual one, `kind` tells errors apart (a class's name in the TypeScript:
// "PathError"; or the system's code: "ENOENT").
use serde_json::Value;
use std::any::Any;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Fail {
    pub message: String,
    pub status: Option<u16>,
    pub kind: &'static str,
    /// Whatever else it was given to carry.
    pub data: Value,
}
pub type Res<T = ()> = Result<T, Fail>;

impl Fail {
    pub fn new(message: impl Into<String>) -> Fail {
        Fail { message: message.into(), ..Fail::default() }
    }
    pub fn kind(kind: &'static str, message: impl Into<String>) -> Fail {
        Fail { kind, ..Fail::new(message) }
    }
    pub fn status(mut self, status: u16) -> Fail {
        self.status = Some(status);
        self
    }
    pub fn with(mut self, data: Value) -> Fail {
        self.data = data;
        self
    }
    pub fn is(&self, kind: &str) -> bool {
        self.kind == kind
    }
    /// Stopped by a Signal, rather than gone wrong.
    pub fn aborted(&self) -> bool {
        self.kind == "AbortError"
    }
}
impl std::fmt::Display for Fail {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}
// (Fail isn't a std Error itself, so that any std Error turns into one with `?`.)
impl<E: std::error::Error + 'static> From<E> for Fail {
    fn from(e: E) -> Fail {
        let any: &dyn Any = &e;
        let kind = any.downcast_ref::<std::io::Error>().map_or("", code);
        let mut message = e.to_string();
        // (What lies under it says why: "error sending request" alone doesn't.)
        let mut under = e.source();
        while let Some(s) = under {
            let more = s.to_string();
            if !message.contains(&more) {
                message = format!("{message}: {more}");
            }
            under = s.source();
        }
        Fail::kind(kind, message)
    }
}
/// The system's code, as Node names it.
pub fn code(e: &std::io::Error) -> &'static str {
    use std::io::ErrorKind::*;
    match e.kind() {
        NotFound => "ENOENT",
        PermissionDenied => "EACCES",
        AlreadyExists => "EEXIST",
        AddrInUse => "EADDRINUSE",
        ConnectionRefused => "ECONNREFUSED",
        ConnectionReset => "ECONNRESET",
        TimedOut => "ETIMEDOUT",
        NotADirectory => "ENOTDIR",
        IsADirectory => "EISDIR",
        DirectoryNotEmpty => "ENOTEMPTY",
        ResourceBusy => "EBUSY",
        StorageFull => "ENOSPC",
        CrossesDevices => "EXDEV",
        _ if cfg!(windows) && matches!(e.raw_os_error(), Some(32 | 33)) => "EBUSY",
        _ => "EIO",
    }
}

/// A Fail with a formatted message: `fail!("No {what}")`, `fail!(404; "No {what}")`.
#[macro_export]
macro_rules! fail {
    ($status:literal; $($t:tt)*) => { $crate::base::Fail::new(format!($($t)*)).status($status) };
    ($($t:tt)*) => { $crate::base::Fail::new(format!($($t)*)) };
}
/// `throw new Error(…)`.
#[macro_export]
macro_rules! bail {
    ($($t:tt)*) => { return Err($crate::fail!($($t)*)) };
}
