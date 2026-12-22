// One answer from Claude Code: the CLI started with no tools of its own and no session, its text streamed as it comes,
// and the tool calls it wrote read out of the text (never shown).
use super::find::{find_claude, with_plan_env};
use super::prompt::{OPEN, tool_guide, transcript};
use crate::ai::{Answer, Ask, ToolCall};
use crate::base::*;
use crate::shared::types::ModelRole;
use std::path::PathBuf;
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};

/// What has come so far, and how much of it was shown.
struct Said {
    all: String,
    shown: usize,
    result: Option<Value>,
}
impl Said {
    /// Shows what may be shown of the text so far: everything before a tool block, and not the start of one still
    /// arriving.
    fn show(&mut self, a: &Ask) {
        let at = self.all.find(OPEN);
        let mut up_to = at.unwrap_or(self.all.len());
        if at.is_none() {
            let b = self.all.as_bytes();
            for n in (1..=(OPEN.len() - 1).min(b.len())).rev() {
                if OPEN.as_bytes().starts_with(&b[b.len() - n..]) {
                    up_to = b.len() - n;
                    break;
                }
            }
        }
        if up_to > self.shown {
            (a.on_text)(&self.all[self.shown..up_to]);
            self.shown = up_to;
        }
    }
    fn line(&mut self, text: &[u8], a: &Ask) {
        let Ok(ev) = serde_json::from_slice::<Value>(text) else { return };
        if ev.get("type").and_then(Value::as_str) == Some("result") {
            self.result = Some(ev);
            return;
        }
        let delta = (ev.get("type").and_then(Value::as_str) == Some("stream_event")
            && ev.pointer("/event/type").and_then(Value::as_str) == Some("content_block_delta"))
        .then(|| ev.pointer("/event/delta"))
        .flatten();
        let Some(d) = delta else { return };
        let kind = d.get("type").and_then(Value::as_str);
        if kind == Some("thinking_delta")
            && let Some(t) = d.get("thinking").filter(|t| js::truthy(t))
        {
            (a.on_thinking)(&js::text(t));
        }
        if kind == Some("text_delta")
            && let Some(t) = d.get("text").filter(|t| js::truthy(t))
        {
            self.all.push_str(&js::text(t));
            self.show(a);
        }
    }
}

/// Removes the system prompt's file, and has the plan's limits asked again, however the answer ends.
struct Done(PathBuf);
impl Drop for Done {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
        super::usage::forget_plan_usage();
    }
}

pub async fn ask_claude(a: Ask) -> Res<Answer> {
    let Some(bin) = find_claude() else {
        bail!(
            "Claude Code wasn't found on this computer. Install it (claude.com/claude-code) and sign in, or set CLAUDE_BIN to its path."
        )
    };
    let system: Vec<&str> =
        a.messages.iter().filter(|m| m.role == ModelRole::System).map(|m| m.content.as_str()).collect();
    let mut system = system.join("\n\n");
    if !a.tools.is_empty() {
        system.push_str(&tool_guide(&a.tools));
    }
    let rest: Vec<_> = a.messages.iter().filter(|m| m.role != ModelRole::System).collect();
    // (The system prompt goes in a file: with the tools in it, it can be longer than a command line may be.)
    let file = std::env::temp_dir().join(format!("portal-claude-{}.txt", js::uuid()));
    std::fs::write(&file, if system.is_empty() { "You are a helpful assistant." } else { &system })?;
    let _done = Done(file.clone());
    drop(system);
    let mut c = proc::cmd(&bin);
    c.args(["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"]);
    c.args(["--include-partial-messages", "--tools", "", "--no-session-persistence", "--strict-mcp-config"]);
    c.arg("--system-prompt-file").arg(&file);
    if !a.model.is_empty() && a.model != "default" {
        c.args(["--model", &a.model]);
    }
    c.current_dir(std::env::temp_dir()).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    c.kill_on_drop(true);
    with_plan_env(&mut c);
    let mut child = c.spawn().map_err(|e| Fail::kind(err::code(&e), format!("spawn {bin} {}", err::code(&e))))?;
    let (stdin, stdout, stderr) = (child.stdin.take(), child.stdout.take(), child.stderr.take());

    let images = match rest.last() {
        Some(m) if m.role == ModelRole::User => m.images.as_deref().unwrap_or_default(),
        _ => &[],
    };
    let mut content: Vec<Value> = images
        .iter()
        .map(|i| json!({ "type": "image", "source": { "type": "base64", "media_type": i.kind, "data": i.data } }))
        .collect();
    content.push(json!({ "type": "text", "text": transcript(&rest) }));
    let mut input = js::json(&json!({ "type": "user", "message": { "role": "user", "content": content } }));
    input.push('\n');

    let mut said = Said { all: String::new(), shown: 0, result: None };
    let mut errors = Vec::new();
    let work = async {
        let write = async {
            if let Some(mut i) = stdin {
                let _ = i.write_all(input.as_bytes()).await;
            }
        };
        let read = async {
            let Some(out) = stdout else { return };
            let mut lines = BufReader::new(out).split(b'\n');
            while let Ok(Some(line)) = lines.next_segment().await {
                said.line(&line, &a);
            }
        };
        let read_errors = async {
            let Some(mut e) = stderr else { return };
            let mut buf = vec![0u8; 4096];
            while let Ok(n) = e.read(&mut buf).await {
                if n == 0 {
                    break;
                }
                errors.extend_from_slice(&buf[..n]);
                // (Only its last words are kept.)
                if errors.len() > 8000 {
                    errors.drain(..errors.len() - 8000);
                }
            }
        };
        tokio::join!(write, read, read_errors);
        child.wait().await
    };
    let status = tokio::select! {
        biased;
        () = a.signal.wait() => bail!("Cancelled"),
        s = work => s?,
    };
    drop(input);
    let Some(result) = said.result.take() else {
        let errors = String::from_utf8_lossy(&errors);
        let errors = js::from(&errors, -2000);
        let last = js::trim(errors).split('\n').next_back().unwrap_or("");
        let why = if last.is_empty() { "is it signed in? Run “claude” in a terminal once." } else { last };
        let code = status.code().map_or_else(|| "null".into(), |c| c.to_string());
        bail!("{}", js::cut(&format!("Claude Code stopped without answering ({code}): {why}"), 600));
    };
    if result.get("is_error").is_some_and(js::truthy) {
        let r = result.get("result").filter(|r| js::truthy(r));
        let text = r.map_or_else(|| "Claude Code returned an error".into(), js::text);
        bail!("{}", js::cut(&text, 600));
    }
    // (Nothing streamed: the answer as the result gives it.)
    if said.all.is_empty()
        && let Some(Value::String(r)) = result.get("result")
    {
        said.all = r.clone();
        said.show(&a);
    }
    let mut tool_calls = vec![];
    for m in re!(r"<tool_call>\s*([\s\S]*?)\s*</tool_call>").captures_iter(&said.all) {
        let Ok(c) = serde_json::from_str::<Value>(&m[1]) else { continue };
        let Some(name) = c.get("name").and_then(Value::as_str) else { continue };
        if a.tools.iter().any(|t| t.name == name) {
            let args = c.get("args").and_then(Value::as_object).cloned().unwrap_or_default();
            tool_calls.push(ToolCall { id: js::uuid()[..8].to_string(), name: name.into(), args, extra: None });
        }
    }
    let text = match said.all.find(OPEN) {
        Some(at) => &said.all[..at],
        None => &said.all,
    };
    Ok(Answer { text: js::trim(text).to_string(), tool_calls })
}
