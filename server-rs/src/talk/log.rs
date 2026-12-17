// The page's log of conversation mode (data/logs/talk.log), for finding a fault afterwards.
use crate::base::*;
use crate::store::data;
use std::io::Write;

/// What the page's conversation mode did (voice/listen.ts talkLog): added to data/logs/talk.log, which is kept under
/// about 2 MB. For finding a fault afterwards; it never leaves this computer.
pub fn talk_logged(b: &Value) {
    let rows = b.get("rows").and_then(Value::as_array).map(|r| &r[..r.len().min(200)]).unwrap_or_default();
    if rows.is_empty() {
        return;
    }
    let lines: Vec<String> = rows
        .iter()
        .map(|r| {
            let t = js::number(r.get("t").unwrap_or(&Value::Null));
            let t = if t.is_finite() && t != 0.0 { t as i64 } else { js::now() };
            let ev = js::text(r.get("ev").filter(|v| js::truthy(v)).unwrap_or(&Value::Null));
            let x = js::text(r.get("x").filter(|v| js::truthy(v)).unwrap_or(&Value::Null));
            let x = re!(r"\s+").replace_all(js::cut(&x, 600), " ").into_owned();
            format!("{} {} {x}", js::iso(t), js::cut(&ev, 40))
        })
        .collect();
    // (A log that can't be written is no reason to fail.)
    let _ = (|| -> Res {
        let file = data().join("logs").join("talk.log");
        std::fs::create_dir_all(data().join("logs"))?;
        if std::fs::metadata(&file).is_ok_and(|m| m.len() > 2_000_000) {
            std::fs::rename(&file, data().join("logs").join("talk.log.old"))?;
        }
        let mut f = std::fs::OpenOptions::new().create(true).append(true).open(&file)?;
        f.write_all(format!("{}\n", lines.join("\n")).as_bytes())?;
        Ok(())
    })();
}
