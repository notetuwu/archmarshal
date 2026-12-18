// An email made ready to hand to Gmail: its text, quoted original, pictures and files, and the conversation it joins.
use super::messages::{mail_attachment, read_mail};
use super::mime::{
    addresses, escaped, inner, named, one_line, piece, quoted, random_hex, several, tame, words, wrapped,
};
use super::parse::unbase64;
use super::{MailFile, Outgoing};
use crate::base::*;

/// new Date(iso).toUTCString()
pub fn utc_string(iso: &str) -> String {
    match chrono::DateTime::parse_from_rfc3339(iso) {
        Ok(d) => d.with_timezone(&chrono::Utc).format("%a, %d %b %Y %H:%M:%S GMT").to_string(),
        Err(_) => "Invalid Date".into(),
    }
}
fn thread_like(s: &str) -> bool {
    re!(r"^[\w-]{6,40}$").is_match(s)
}

/// The email as it's handed to Gmail (RFC 822), and the conversation it joins. A draft may still lack who it's for.
pub async fn compose(email: &str, o: &Outgoing, draft: bool) -> Res<(String, String)> {
    let to = addresses(&o.to, "To")?;
    let cc = addresses(o.cc.as_deref().unwrap_or(""), "Cc")?;
    let bcc = addresses(o.bcc.as_deref().unwrap_or(""), "Bcc")?;
    if !draft && to.is_empty() && cc.is_empty() && bcc.is_empty() {
        bail!("Who is it for? Add an address.");
    }
    let mut text = js::cut(&o.text.replace("\r\n", "\n"), 500_000).to_string();
    let mut html = match &o.html {
        Some(h) if !js::trim(h).is_empty() => tame(js::cut(h, 12_000_000)),
        _ => String::new(),
    };
    let reply = o.reply.clone().filter(|s| !s.is_empty());
    let forward = o.forward.clone().filter(|s| !s.is_empty());
    let origin = match reply.as_ref().or(forward.as_ref()) {
        Some(id) => Some(read_mail(email, id).await?),
        None => None,
    };
    let mut files: Vec<MailFile> = o
        .files
        .iter()
        .flatten()
        .take(25)
        .map(|f| {
            let kind = f.kind.clone().unwrap_or_default();
            let name = one_line(&f.name, 200);
            MailFile {
                name: if name.is_empty() { "file".into() } else { name },
                kind: if re!(r"^[\w.+-]+/[\w.+-]+$").is_match(&kind) {
                    kind
                } else {
                    "application/octet-stream".into()
                },
                data: unbase64(&f.data),
            }
        })
        .collect();
    if let Some(c) = &o.carry
        && thread_like(&c.id)
    {
        for n in c.files.iter().take(25) {
            files.push(mail_attachment(email, &c.id, *n).await?);
        }
    }
    if let Some(origin) = &origin
        && (forward.is_some() || o.quote == Some(true))
    {
        let when = utc_string(&origin.date);
        let lead = if forward.is_some() {
            format!(
                "---------- Forwarded message ----------\nFrom: {}\nDate: {when}\nSubject: {}\nTo: {}",
                origin.from, origin.subject, origin.to
            )
        } else {
            format!("On {when}, {} wrote:", origin.from)
        };
        if forward.is_some() {
            text += &format!("\n\n{lead}\n\n{}", origin.text);
        } else {
            text += &format!("\n\n{lead}\n{}", quoted(&origin.text));
        }
        if !html.is_empty() {
            let under =
                if origin.html.is_empty() { escaped(&origin.text).replace('\n', "<br>") } else { inner(&origin.html) };
            html += &format!(
                "<br><div>{}</div>{}<blockquote style=\"margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex\">{under}</blockquote>",
                escaped(&lead).replace('\n', "<br>"),
                if forward.is_some() { "<br>" } else { "" }
            );
        }
    }
    // Pictures in the text travel inside the email, and the text points at them by name.
    let (html, inline) = pictures(&html);
    let total: usize = files.iter().chain(inline.iter().map(|(_, f)| f)).map(|f| f.data.len()).sum();
    if total as f64 > 24e6 {
        bail!("The attachments are too large together (Gmail takes about 24 MB).");
    }

    let follows = match (&origin, &reply) {
        (Some(origin), Some(_)) if !origin.message_id.is_empty() => {
            Some((origin.message_id.clone(), format!("{} {}", origin.references, origin.message_id)))
        }
        _ => match o.in_reply_to.clone().filter(|s| !s.is_empty()) {
            Some(r) => Some((r.clone(), o.references.clone().filter(|s| !s.is_empty()).unwrap_or(r))),
            None => None,
        },
    };
    // (No From: Gmail puts the account's own name and address there.)
    let mut head = vec![];
    for (name, v) in [("To", &to), ("Cc", &cc), ("Bcc", &bcc)] {
        if !v.is_empty() {
            head.push(format!("{name}: {v}"));
        }
    }
    head.push(format!("Subject: {}", words(&one_line(&o.subject, 900))));
    head.push("MIME-Version: 1.0".into());
    if let Some((r, refs)) = follows {
        head.push(format!("In-Reply-To: {}", one_line(&r, 2000)));
        head.push(format!("References: {}", one_line(&refs, 2000)));
    }
    let words64 = |kind: &str, s: &str| {
        piece(
            &[format!("Content-Type: {kind}; charset=UTF-8"), "Content-Transfer-Encoding: base64".into()],
            &wrapped(s.as_bytes()),
        )
    };
    let mut body = words64("text/plain", &text);
    if !html.is_empty() {
        body = several("alternative", &[body, words64("text/html", &format!("<div dir=\"auto\">{html}</div>"))]);
        if !inline.is_empty() {
            let mut parts = vec![body];
            for (cid, f) in &inline {
                let mut h = named(f, "inline");
                h.push(format!("Content-ID: <{cid}>"));
                parts.push(piece(&h, &wrapped(&f.data)));
            }
            body = several("related", &parts);
        }
    }
    if !files.is_empty() {
        let mut parts = vec![body];
        parts.extend(files.iter().map(|f| piece(&named(f, "attachment"), &wrapped(&f.data))));
        body = several("mixed", &parts);
    }
    let from_origin = match (&origin, &reply) {
        (Some(origin), Some(_)) => origin.thread_id.clone(),
        _ => String::new(),
    };
    let thread = o.thread.clone().unwrap_or_default();
    let thread_id = if !from_origin.is_empty() {
        from_origin
    } else if thread_like(&thread) {
        thread
    } else {
        String::new()
    };
    Ok((format!("{}\r\n{body}", head.join("\r\n")), thread_id))
}

/// The pictures written into the text as data: addresses, taken out as parts of their own (with the name they're
/// pointed at by).
fn pictures(html: &str) -> (String, Vec<(String, MailFile)>) {
    let re = rx!(
        r#"(<img\b[^>]*?\ssrc\s*=\s*)(["'])data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=\s]+)\2"#,
        "gi"
    );
    let (mut out, mut inline, mut from) = (String::new(), vec![], 0);
    for m in re.find_iter(html) {
        let g = |i: usize| m.group(i).map(|r| &html[r]).unwrap_or("");
        let (lead, q, kind, data) = (g(1), g(2), g(3), g(4));
        let cid = format!("picture{}.{}@mail", inline.len() + 1, random_hex(6));
        let ext = kind.split('/').nth(1).unwrap_or("");
        let f = MailFile {
            name: format!("picture{}.{ext}", inline.len() + 1),
            kind: kind.to_string(),
            data: unbase64(data),
        };
        out.push_str(&html[from..m.start()]);
        out.push_str(&format!("{lead}{q}cid:{cid}{q}"));
        from = m.end();
        inline.push((cid, f));
    }
    out.push_str(&html[from..]);
    (out, inline)
}
