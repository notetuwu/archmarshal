// A small zip reader for office files and zips: the central directory, then one entry at a time.
use flate2::read::DeflateDecoder;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};

pub const PART_MAX: u64 = 8 * 1024 * 1024;
/// How much of an unpacked part is looked at: a preview needs the beginning, and a crafted file must never be large
/// enough to keep the server busy (a guest may upload one, then preview it).
pub const XML_MAX: usize = 512 * 1024;
/// Entries of a zip's directory read at most.
pub const ENTRIES_MAX: usize = 5000;

#[derive(Clone, Debug)]
pub struct ZipEntry {
    pub name: String,
    pub method: u16,
    pub csize: u64,
    pub usize: u64,
    pub offset: u64,
}

fn read_at(f: &mut File, at: u64, n: usize) -> std::io::Result<Vec<u8>> {
    f.seek(SeekFrom::Start(at))?;
    let mut b = Vec::with_capacity(n);
    f.take(n as u64).read_to_end(&mut b)?;
    b.resize(n, 0);
    Ok(b)
}
fn u16_at(b: &[u8], i: usize) -> u16 {
    u16::from_le_bytes([b[i], b[i + 1]])
}
fn u32_at(b: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}

/// The entries of the zip's directory (at most ENTRIES_MAX), and how many it says it has; None when it isn't a zip.
pub fn zip_entries(f: &mut File, size: u64) -> std::io::Result<Option<(Vec<ZipEntry>, i64)>> {
    let tail = size.min(65_557) as usize;
    let buf = read_at(f, size - tail as u64, tail)?;
    let Some(eocd) = (0..=tail.saturating_sub(22)).rev().find(|i| tail >= 22 && u32_at(&buf, *i) == 0x0605_4b50) else {
        return Ok(None);
    };
    let total = u16_at(&buf, eocd + 10) as i64;
    let (cd_size, cd_off) = (u32_at(&buf, eocd + 12) as u64, u32_at(&buf, eocd + 16) as u64);
    if cd_off + cd_size > size {
        return Ok(None);
    }
    let cd = read_at(f, cd_off, cd_size.min(4 * 1024 * 1024) as usize)?;
    let mut entries = vec![];
    let mut p = 0;
    while p + 46 <= cd.len() && entries.len() < ENTRIES_MAX && u32_at(&cd, p) == 0x0201_4b50 {
        let (n, x, c) = (u16_at(&cd, p + 28) as usize, u16_at(&cd, p + 30) as usize, u16_at(&cd, p + 32) as usize);
        if p + 46 + n > cd.len() {
            break;
        }
        entries.push(ZipEntry {
            method: u16_at(&cd, p + 10),
            csize: u32_at(&cd, p + 20) as u64,
            usize: u32_at(&cd, p + 24) as u64,
            offset: u32_at(&cd, p + 42) as u64,
            name: String::from_utf8_lossy(&cd[p + 46..p + 46 + n]).into_owned(),
        });
        p += 46 + n + x + c;
    }
    Ok(Some((entries, total)))
}

/// One entry's text (its first XML_MAX characters), or None when it's too big or can't be read.
pub fn zip_read(f: &mut File, e: &ZipEntry) -> Option<String> {
    if e.usize > PART_MAX || e.csize > PART_MAX || (e.method != 0 && e.method != 8) {
        return None;
    }
    let lh = read_at(f, e.offset, 30).ok()?;
    if u32_at(&lh, 0) != 0x0403_4b50 {
        return None;
    }
    let data = read_at(f, e.offset + 30 + u16_at(&lh, 26) as u64 + u16_at(&lh, 28) as u64, e.csize as usize).ok()?;
    let raw = if e.method == 8 {
        let mut out = vec![];
        DeflateDecoder::new(&data[..]).take(PART_MAX + 1).read_to_end(&mut out).ok()?;
        if out.len() as u64 > PART_MAX {
            return None;
        }
        out
    } else {
        data
    };
    let text = String::from_utf8_lossy(&raw);
    Some(crate::base::js::cut(&text, XML_MAX).to_string())
}
