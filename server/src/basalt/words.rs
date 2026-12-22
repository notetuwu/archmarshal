// Basalt's errors in words a person can act on: the context full, memory short, not there.
use crate::base::*;

const WHERE: &str = "Settings → Local models → Basalt";

/// An error of a request to Basalt, or what its guard wrote.
pub fn plain_error(msg: &str) -> String {
    let said = js::cut(msg, 300);
    if re!(r"(?i)exceeds the context window|prompt is too long|context limit|context.*no room").is_match(msg) {
        return format!(
            "This conversation doesn't fit Basalt's context. Start a new chat, or raise the context size under {WHERE} and restart it. (Basalt: {said})"
        );
    }
    if re!(r"(?i)RAM critical|RAM low|RAM guard|out of memory|free RAM").is_match(msg) {
        return format!(
            "Basalt stopped because this computer ran short of memory. Close programs that take much of it, or lower Basalt's RAM cap under {WHERE} and restart it. (Basalt: {said})"
        );
    }
    if msg == "fetch failed" {
        return format!("Basalt isn't answering (is it still running?). Look at {WHERE}.");
    }
    msg.to_string()
}
/// Why a start ended before the model was loaded, from what it printed.
pub fn why_stopped(log: &str, code: &str) -> String {
    let lines: Vec<&str> = log.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let telling = re!(r"(?i)error|refus|does not fit|not enough|RAM |VRAM|cannot|failed");
    let mut said: Vec<&str> = lines.iter().rev().filter(|l| telling.is_match(l)).take(2).copied().collect();
    said.reverse();
    if said.is_empty() {
        said = lines.iter().skip(lines.len().saturating_sub(2)).copied().collect();
    }
    if said.is_empty() {
        return format!("Basalt stopped while loading (exit code {code}).");
    }
    js::cut(&said.join(" "), 600).to_string()
}
