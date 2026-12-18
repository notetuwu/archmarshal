// The preview of one file, by its ending: an office file's or a zip's contents, a sound, a text or a table.
use super::text::{LINES, ROWS, TEXT_BYTES, cells, head, looks_text};
use super::xml::{doc_blocks, elems, sheet_rows, text, unxml};
use super::zip::{ZipEntry, zip_entries, zip_read};
use crate::base::*;
use crate::drive::safe::ext_name;
use crate::shared::drive::{ArchiveEntry, DrivePreview};

fn text_type(ext: &str) -> bool {
    re!(r"^(txt|md|markdown|json|jsonc|csv|tsv|log|xml|yaml|yml|toml|ini|cfg|conf|env|html?|css|scss|less|js|mjs|cjs|jsx|ts|tsx|py|rb|go|rs|java|kt|c|h|cpp|hpp|cc|cs|php|sh|bash|zsh|ps1|bat|cmd|sql|lua|r|swift|dart|vue|svelte|tex|srt|vtt|gitignore|dockerfile|makefile|properties|gradle)$")
        .is_match(ext)
}

/// The preview of one file, by its ending and, for an unknown ending, by whether its bytes look like text.
pub fn build(file: &str) -> Res<DrivePreview> {
    let e = ext_name(file);
    let ext = if e.len() > 1 {
        e[1..].to_lowercase()
    } else {
        std::path::Path::new(file).file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default()
    };
    if ["docx", "xlsx", "pptx", "odt", "zip"].contains(&ext.as_str()) {
        return office(file, &ext);
    }
    if ["mp3", "wav", "ogg", "oga", "m4a", "flac", "aac", "opus", "weba"].contains(&ext.as_str()) {
        return Ok(DrivePreview::Audio { title: None, artist: None, album: None, cover: None });
    }
    let (buf, size) = head(file, TEXT_BYTES)?;
    if !text_type(&ext) && !looks_text(&buf[..buf.len().min(4096)]) {
        return Ok(DrivePreview::None);
    }
    if !looks_text(&buf) {
        return Ok(DrivePreview::None);
    }
    // (A cut in the middle of a character at the end: dropped with the partial line.)
    let words = String::from_utf8_lossy(&buf);
    let words = words.strip_prefix('\u{feff}').unwrap_or(&words);
    let mut words = words.replace("\r\n", "\n").replace('\r', "\n");
    let mut more = size > buf.len() as u64;
    if more {
        if let Some(i) = words.rfind('\n') {
            words.truncate(i + 1);
        }
    }
    if ext == "csv" || ext == "tsv" {
        let lines: Vec<&str> = words.split('\n').filter(|l| !js::trim(l).is_empty()).collect();
        let first = lines.first().copied().unwrap_or("");
        let sep = if ext == "tsv" {
            '\t'
        } else if first.split(';').count() > first.split(',').count() {
            ';'
        } else {
            ','
        };
        let rows = lines.iter().take(ROWS).map(|l| cells(l, sep)).collect();
        return Ok(DrivePreview::Table { rows, more: more || lines.len() > ROWS, sheet: None });
    }
    let lines: Vec<&str> = words.split('\n').collect();
    if lines.len() > LINES {
        more = true;
        words = lines[..LINES].join("\n");
    }
    Ok(DrivePreview::Text { text: words, more })
}

fn office(file: &str, ext: &str) -> Res<DrivePreview> {
    let mut f = std::fs::File::open(file)?;
    let size = f.metadata()?.len();
    let Some((entries, total)) = zip_entries(&mut f, size)? else { return Ok(DrivePreview::None) };
    let find = |n: &str| entries.iter().find(|e| e.name == n).cloned();
    let mut read = |e: Option<ZipEntry>| e.and_then(|e| zip_read(&mut f, &e));
    if ext == "zip" {
        let shown = entries
            .iter()
            .take(40)
            .map(|e| ArchiveEntry {
                name: e.name.strip_suffix('/').unwrap_or(&e.name).to_string(),
                dir: e.name.ends_with('/'),
                size: e.usize as i64,
            })
            .collect();
        return Ok(DrivePreview::Archive { entries: shown, total });
    }
    if ext == "docx" || ext == "odt" {
        let Some(xml) = read(find(if ext == "docx" { "word/document.xml" } else { "content.xml" })) else {
            return Ok(DrivePreview::None);
        };
        let blocks = doc_blocks(&xml, ext == "odt");
        let more = blocks.len() >= 40;
        return Ok(DrivePreview::Doc { blocks, more });
    }
    if ext == "xlsx" {
        let shared = read(find("xl/sharedStrings.xml")).unwrap_or_default();
        let strings: Vec<String> = elems(&shared, "si", 20_000).iter().map(|m| unxml(m.inner)).collect();
        let wb = read(find("xl/workbook.xml")).unwrap_or_default();
        let sheet = elems(&wb, "sheet", 1)
            .first()
            .and_then(|e| re!(r#"\bname="([^"]*)""#).captures(e.attrs).map(|c| unxml(&c[1])))
            .filter(|s| !s.is_empty());
        let num = |n: &str| n[19..].trim_end_matches(".xml").parse::<f64>().unwrap_or(f64::NAN);
        let mut sheets: Vec<&str> = entries
            .iter()
            .map(|e| e.name.as_str())
            .filter(|n| re!(r"^xl/worksheets/sheet\d+\.xml$").is_match(n))
            .collect();
        sheets.sort_by(|a, b| num(a).partial_cmp(&num(b)).unwrap_or(std::cmp::Ordering::Equal));
        let first = sheets.first().map(|s| s.to_string());
        let Some(xml) = first.and_then(|n| read(find(&n))) else { return Ok(DrivePreview::None) };
        let (rows, more) = sheet_rows(&xml, &strings);
        return Ok(DrivePreview::Table { rows, more, sheet });
    }
    // pptx: the first slide's paragraphs, the first one its title.
    let slides = entries.iter().filter(|e| re!(r"^ppt/slides/slide\d+\.xml$").is_match(&e.name)).count() as i64;
    let Some(xml) = read(find("ppt/slides/slide1.xml")) else { return Ok(DrivePreview::None) };
    let paras: Vec<String> =
        elems(&xml, "a:p", 200).iter().map(|m| text(m.inner, "a:t", &[])).filter(|s| !js::trim(s).is_empty()).collect();
    Ok(DrivePreview::Slide {
        title: paras.first().cloned().unwrap_or_default(),
        blocks: paras.iter().skip(1).take(11).cloned().collect(),
        slides,
    })
}
