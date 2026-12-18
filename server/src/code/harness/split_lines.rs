// The harness's output cut into lines as it comes (turn/pipes.rs, processes.rs's side). Each chunk is scanned once,
// from where the last line ended; a long line coming in many chunks is only joined, not searched again each time.

/// Hands each whole line of `rest` + `chunk` to `each` (without its "\n"); keeps in `rest` what's left of an
/// unfinished one.
pub fn split_lines(rest: &mut Vec<u8>, chunk: &[u8], mut each: impl FnMut(&[u8])) {
    let Some(i) = chunk.iter().position(|&b| b == b'\n') else {
        rest.extend_from_slice(chunk);
        return;
    };
    rest.extend_from_slice(&chunk[..i]);
    each(rest);
    rest.clear();
    let mut from = i + 1;
    while let Some(j) = chunk[from..].iter().position(|&b| b == b'\n') {
        each(&chunk[from..from + j]);
        from += j + 1;
    }
    rest.extend_from_slice(&chunk[from..]);
}

#[cfg(test)]
mod tests {
    use super::split_lines;
    fn all(chunks: &[&str]) -> (Vec<String>, String) {
        let (mut rest, mut out) = (vec![], vec![]);
        for c in chunks {
            split_lines(&mut rest, c.as_bytes(), |l| out.push(String::from_utf8_lossy(l).into_owned()));
        }
        (out, String::from_utf8_lossy(&rest).into_owned())
    }
    #[test]
    fn lines_as_they_come() {
        assert_eq!(all(&["a\nb\n"]), (vec!["a".into(), "b".into()], "".into()));
        assert_eq!(all(&["ab", "c\nd", "e"]), (vec!["abc".into()], "de".into()));
        assert_eq!(all(&["\n\n", "x"]), (vec!["".into(), "".into()], "x".into()));
        let big = "x".repeat(100_000);
        let (lines, rest) = all(&[&big, &big, "\n", "tail"]);
        assert_eq!((lines[0].len(), rest.as_str()), (200_000, "tail"));
    }
    #[test]
    fn the_same_lines_however_cut() {
        let text: String = (0..200).map(|i| format!("line {i} {}\n", "é".repeat(i % 7))).collect::<String>() + "tail";
        for size in [1, 3, 17, 4096] {
            let (mut rest, mut lines) = (vec![], vec![]);
            for c in text.as_bytes().chunks(size) {
                split_lines(&mut rest, c, |l| lines.push(String::from_utf8(l.to_vec()).unwrap()));
            }
            let want: Vec<&str> = text.split('\n').collect();
            assert_eq!(lines, want[..want.len() - 1]);
            assert_eq!(rest, b"tail");
        }
    }
}
