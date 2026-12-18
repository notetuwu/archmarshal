// Reading a .vsix (a zip) by its central directory: the list of what's in it, and one entry unpacked.
use super::common::{bad, mb};
use crate::base::*;
use indexmap::IndexMap;
use std::io::Read;

#[derive(Clone, Debug)]
pub struct ZipEntry {
    pub name: String,
    pub method: u16,
    pub size: u64,
    pub packed: usize,
    pub at: usize,
    pub flags: u16,
}
fn u16_at(b: &[u8], i: usize) -> u16 {
    u16::from_le_bytes([b[i], b[i + 1]])
}
fn u32_at(b: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}

pub fn zip_entries(buf: &[u8]) -> Res<IndexMap<String, ZipEntry>> {
    // The end record is in the last 64 KB (after it only a comment).
    let end = if buf.len() < 22 {
        None
    } else {
        let last = buf.len() - 22;
        (last.saturating_sub(0xffff)..=last).rev().find(|&i| u32_at(buf, i) == 0x06054b50)
    };
    let Some(end) = end else {
        return Err(bad(502, "The download from Open VSX isn't a whole extension file (no zip directory in it)."));
    };
    let count = u16_at(buf, end + 10) as usize;
    let size = u32_at(buf, end + 12) as usize;
    let start = u32_at(buf, end + 16);
    if count == 0xffff || start == 0xffffffff {
        return Err(bad(413, "The extension file is too big to read here."));
    }
    let start = start as usize;
    if start + size > buf.len() {
        return Err(bad(502, "The download from Open VSX is cut short."));
    }
    let mut out = IndexMap::new();
    let mut p = start;
    for _ in 0..count.min(50_000) {
        if p + 46 > buf.len() || u32_at(buf, p) != 0x02014b50 {
            return Err(bad(502, "The extension file's directory can't be read."));
        }
        let flags = u16_at(buf, p + 8);
        let method = u16_at(buf, p + 10);
        let packed = u32_at(buf, p + 20) as usize;
        let unpacked = u32_at(buf, p + 24) as u64;
        let name_len = u16_at(buf, p + 28) as usize;
        let extra_len = u16_at(buf, p + 30) as usize;
        let comment_len = u16_at(buf, p + 32) as usize;
        let at = u32_at(buf, p + 42) as usize;
        let raw = &buf[(p + 46).min(buf.len())..(p + 46 + name_len).min(buf.len())];
        let name: String = if flags & 0x800 != 0 {
            String::from_utf8_lossy(raw).into_owned()
        } else {
            raw.iter().map(|&b| b as char).collect()
        };
        out.insert(name.clone(), ZipEntry { name, method, size: unpacked, packed, at, flags });
        p += 46 + name_len + extra_len + comment_len;
    }
    Ok(out)
}

pub fn unzip(buf: &[u8], e: &ZipEntry, max: u64) -> Res<Vec<u8>> {
    if e.flags & 1 != 0 {
        return Err(bad(400, format!("{} is locked with a password.", e.name)));
    }
    if e.size > max {
        return Err(bad(413, format!("{} is {}: too big for a snippet file.", e.name, mb(e.size))));
    }
    if e.at + 30 > buf.len() || u32_at(buf, e.at) != 0x04034b50 {
        return Err(bad(502, format!("{} can't be found in the extension file.", e.name)));
    }
    let from = e.at + 30 + u16_at(buf, e.at + 26) as usize + u16_at(buf, e.at + 28) as usize;
    let data = &buf[from.min(buf.len())..(from + e.packed).min(buf.len())];
    if data.len() < e.packed {
        return Err(bad(502, format!("{} is cut short.", e.name)));
    }
    if e.method == 0 {
        return Ok(data.to_vec());
    }
    if e.method != 8 {
        return Err(bad(400, format!("{} is packed in a way that isn't read here.", e.name)));
    }
    let mut out = Vec::new();
    let read = flate2::read::DeflateDecoder::new(data).take(max + 1).read_to_end(&mut out);
    if read.is_err() || out.len() as u64 > max {
        return Err(bad(400, format!("{} can't be unpacked.", e.name)));
    }
    Ok(out)
}
