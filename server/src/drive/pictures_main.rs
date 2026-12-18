// The pictures program itself (`archmarshal --locked pictures`, started locked by pictures.rs): it's handed pictures over
// its input and answers each with the small one over its output, in turn; it opens no file of anyone's. Guests may have
// uploaded what it reads, and decoders are large programs in which mistakes are found now and then: that's why it's
// kept apart.
//
// Each message, both ways: a header (JSON) and bytes, each after its length (4 bytes, little-endian). In: a Job and
// the picture. Out: { id } and the small picture, or { id, error } and no bytes.
use super::draw::{Job, draw};
use std::io::{Read, Write};

/// The most a header may be, and a picture (thumb.rs reads none larger than 100 MB).
const HEAD_MAX: usize = 64 << 10;
const BYTES_MAX: usize = 128 << 20;

pub fn read_frame(from: &mut impl Read) -> std::io::Result<Option<(Vec<u8>, Vec<u8>)>> {
    let mut n = [0u8; 4];
    match from.read_exact(&mut n) {
        Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
        r => r?,
    }
    let head = part(from, u32::from_le_bytes(n) as usize, HEAD_MAX)?;
    from.read_exact(&mut n)?;
    let body = part(from, u32::from_le_bytes(n) as usize, BYTES_MAX)?;
    Ok(Some((head, body)))
}
fn part(from: &mut impl Read, n: usize, most: usize) -> std::io::Result<Vec<u8>> {
    if n > most {
        return Err(std::io::Error::other("too large"));
    }
    let mut b = vec![0u8; n];
    from.read_exact(&mut b)?;
    Ok(b)
}
/// A message as it's sent: header and bytes, each after its length.
pub fn frame(head: &[u8], body: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(8 + head.len() + body.len());
    out.extend((head.len() as u32).to_le_bytes());
    out.extend(head);
    out.extend((body.len() as u32).to_le_bytes());
    out.extend(body);
    out
}

/// Answers one message (what the program does for each).
pub fn answer(head: &[u8], bytes: &[u8]) -> Vec<u8> {
    let job: Result<Job, _> = serde_json::from_slice(head);
    let (id, got) = match job {
        Ok(j) => (j.id, draw(&j, bytes)),
        Err(e) => (0, Err(e.to_string())),
    };
    match got {
        Ok(small) => frame(serde_json::json!({ "id": id }).to_string().as_bytes(), &small),
        Err(e) => {
            let e: String = e.chars().take(300).collect();
            frame(serde_json::json!({ "id": id, "error": e }).to_string().as_bytes(), &[])
        }
    }
}

/// Reads pictures until its input closes (Archmarshal ended it, or went).
pub fn pictures_main() {
    let (mut input, mut output) = (std::io::stdin().lock(), std::io::stdout().lock());
    while let Ok(Some((head, bytes))) = read_frame(&mut input) {
        let out = answer(&head, &bytes);
        drop(bytes);
        if output.write_all(&out).and_then(|_| output.flush()).is_err() {
            break;
        }
    }
    std::process::exit(0);
}
