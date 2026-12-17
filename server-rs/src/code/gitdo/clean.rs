// What a model's answer leaves of a commit message.
use crate::base::*;

/// Without a code fence or quotes around it and without the label it sometimes adds ("Message:"), without a leading
/// line of preamble ("Here is the commit message:") and without chatter after the message ("Let me know if you want
/// it shorter"). Defensive, but it never eats a subject with its body: only whole lines that can't be part of a
/// message are dropped.
pub fn clean_message(raw: &str) -> String {
    let text = js::trim(raw);
    // (Words after the message — the answer's tail, not part of it. Only lines that are plainly chatter go, from the
    //  end until the last line of the message; a body line, however it starts, is left alone. It goes before the
    //  preamble is stripped, so "Sure! …\n<message>\nLet me know …" still shows its first line is the preamble.)
    let mut lines: Vec<&str> = text.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect();
    while lines.len() > 1 {
        let last = lines[lines.len() - 1];
        if re!(r"^\s*$").is_match(last)
            || re!(r"(?i)^(let me know|i hope\b|hope this\b|hope you\b|hope it\b|feel free\b|explanation:|that'?s the commit|that is the commit|the message above|should you want)").is_match(last)
        {
            lines.pop();
        } else {
            break;
        }
    }
    let mut text = js::trim(&lines.join("\n")).to_string();
    // (A code fence around it, closed or not: the first fence line and the last one go, what's between stays.)
    if text.starts_with("```") {
        let t = re!(r"^```[^\n]*\r?\n?").replace(&text, "");
        let t = re!(r"\r?\n?```\s*$").replace(&t, "");
        text = js::trim(&t).to_string();
    }
    // (A line before the message: "Here is the commit message:", "Sure, here you go:", "Below is the message".)
    let pre = re!(
        r"(?i)^(here'?s\b|here is\b|sure[!.,]?\b|certainly[!.,]?\b|of course[!.,]?\b|below is\b|the commit message is\b|the following is\b|the message is\b)[^\n]*\r?\n+"
    );
    text = js::trim(&pre.replace(&text, "")).to_string();
    // (The label the model puts in front: "Commit message:", "message:", "Subject:".)
    text = js::trim(&re!(r"(?i)^(commit message|message|subject)\s*:\s*").replace(&text, "")).to_string();
    // (The whole message in quotes.)
    text = js::trim(&re!(r#"(?s)^"(.*)"$"#).replace(&text, "$1")).to_string();
    text
}
