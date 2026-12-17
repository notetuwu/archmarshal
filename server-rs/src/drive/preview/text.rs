// Plain text and CSV files previewed: how much is read, whether bytes look like text, and a CSV line's cells.
use std::io::Read;

pub const TEXT_BYTES: usize = 16 * 1024;
pub const LINES: usize = 60;
pub const ROWS: usize = 30;
pub const COLS: usize = 12;

/// Bytes that look like text: no NUL, and few control characters besides tabs and line ends.
pub fn looks_text(b: &[u8]) -> bool {
    if b.is_empty() {
        return true;
    }
    let mut odd = 0;
    for &c in b {
        if c == 0 {
            return false;
        }
        if c < 9 || (c > 13 && c < 32) {
            odd += 1;
        }
    }
    (odd as f64) / (b.len() as f64) < 0.02
}

/// The file's first `bytes` bytes, and its size.
pub fn head(file: &str, bytes: usize) -> std::io::Result<(Vec<u8>, u64)> {
    let f = std::fs::File::open(file)?;
    let size = f.metadata()?.len();
    let mut buf = Vec::with_capacity(bytes.min(size as usize));
    f.take(bytes.min(size as usize) as u64).read_to_end(&mut buf)?;
    Ok((buf, size))
}

/// One CSV/TSV line split into its cells, quotes honoured.
pub fn cells(line: &str, sep: char) -> Vec<String> {
    let mut out = vec![];
    let (mut cur, mut quoted) = (String::new(), false);
    let mut it = line.chars().peekable();
    while let Some(ch) = it.next() {
        if quoted {
            if ch == '"' && it.peek() == Some(&'"') {
                cur.push('"');
                it.next();
            } else if ch == '"' {
                quoted = false;
            } else {
                cur.push(ch);
            }
        } else if ch == '"' {
            quoted = true;
        } else if ch == sep {
            out.push(std::mem::take(&mut cur));
        } else {
            cur.push(ch);
        }
    }
    out.push(cur);
    out.truncate(COLS);
    out
}
