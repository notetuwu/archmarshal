// An answer's Markdown as plain words for the bubble, which draws text only: no stars, hashes, backticks or addresses.
pub fn plain(md: &str) -> String {
    let mut out: Vec<String> = vec![];
    for line in md.trim().lines() {
        let t = line.trim_start();
        if t.starts_with("```") {
            continue;
        }
        let pad = &line[..line.len() - t.len()];
        let t = match t.trim_start_matches('#') {
            rest if rest.len() < t.len() && rest.starts_with(' ') => rest.trim_start(),
            _ => t,
        };
        let t = match t.strip_prefix("- ").or_else(|| t.strip_prefix("* ")) {
            Some(item) => format!("• {item}"),
            None => t.to_string(),
        };
        out.push(format!("{pad}{}", links(&t.replace("**", "").replace('`', ""))));
    }
    out.join("\n")
}

/// "[words](address)" as its words.
fn links(s: &str) -> String {
    let (mut out, mut rest) = (String::new(), s);
    while let Some(mid) = rest.find("](") {
        let (Some(open), Some(end)) = (rest[..mid].rfind('['), rest[mid..].find(')')) else { break };
        out.push_str(&rest[..open]);
        out.push_str(&rest[open + 1..mid]);
        rest = &rest[mid + end + 1..];
    }
    out + rest
}

#[test]
fn markdown_reads_as_words() {
    assert_eq!(plain("## Done\n- **Night light** is `on`\n"), "Done\n• Night light is on");
    assert_eq!(plain("See [1] [the page](https://a.b/c) #tag"), "See [1] the page #tag");
    assert_eq!(plain("half a [link](http"), "half a [link](http");
}
