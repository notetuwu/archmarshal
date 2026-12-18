// Voice input's tests: how much of the room the last pass keeps around what was said (tests/voice-hearing.test.ts),
// and, with the real models, what Whisper and Parakeet hear in the voice worker.
use super::levels::speech_frames;

fn frames(parts: &[(usize, f64)]) -> Vec<f64> {
    parts.iter().flat_map(|&(n, v)| std::iter::repeat_n(v, n)).collect()
}

#[test]
fn keeps_what_was_said() {
    // 20 frames of room, a soft "yo" (6 frames), 8 frames of pause, the rest loud (30 frames), the room again.
    let loud = frames(&[(20, 0.0003), (6, 0.004), (8, 0.0003), (30, 0.05), (40, 0.0003)]);
    let n = loud.len();
    assert_eq!(speech_frames(&loud, 0, n, 0.0125, None), Some((34, 63)), "speech by its level");
    assert_eq!(speech_frames(&loud, 0, n, 0.0125, Some(0.003)), Some((20, 63)), "a soft first word next to it is kept");
    assert_eq!(speech_frames(&loud, 0, n, 0.0125, Some(0.0001 * 9.0)), Some((20, 63)), "the room is not");
    assert_eq!(speech_frames(&loud, 0, 20, 0.0125, Some(0.003)), None, "the room is not");
    let far = frames(&[(6, 0.004), (20, 0.0003), (30, 0.05)]);
    assert_eq!(speech_frames(&far, 0, far.len(), 0.0125, Some(0.003)), Some((26, 55)), "a sound far before isn't");
}

/// Hard links of a folder's files (the models stay where they are; small .json files are copied, as they're written).
pub fn link(from: &std::path::Path, to: &std::path::Path) {
    std::fs::create_dir_all(to).unwrap();
    for e in std::fs::read_dir(from).unwrap().flatten() {
        let (f, t) = (e.path(), to.join(e.file_name()));
        if e.file_type().unwrap().is_dir() {
            link(&f, &t);
        } else if f.extension().is_some_and(|x| x == "json") {
            std::fs::copy(&f, &t).unwrap();
        } else {
            std::fs::hard_link(&f, &t).unwrap();
        }
    }
}
pub fn wav(f: &std::path::Path) -> Vec<f32> {
    let b = std::fs::read(f).unwrap();
    let mut o = 12;
    while &b[o..o + 4] != b"data" {
        o += 8 + u32::from_le_bytes(b[o + 4..o + 8].try_into().unwrap()) as usize;
    }
    let n = u32::from_le_bytes(b[o + 4..o + 8].try_into().unwrap()) as usize;
    b[o + 8..o + 8 + n].chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]]) as f32 / 32768.0).collect()
}
/// The worker's memory now and at most, in MB (Windows only; 0 elsewhere).
pub fn memory(pid: u32) -> (u64, u64) {
    if !cfg!(windows) {
        return (0, 0);
    }
    let ps = format!("$p = Get-Process -Id {pid}; \"$($p.WorkingSet64) $($p.PeakWorkingSet64)\"");
    let out = std::process::Command::new("powershell").args(["-NoProfile", "-Command", &ps]).output().unwrap();
    let s = String::from_utf8_lossy(&out.stdout);
    let v: Vec<u64> = s.split_whitespace().filter_map(|x| x.parse().ok()).collect();
    (v.first().copied().unwrap_or(0) >> 20, v.get(1).copied().unwrap_or(0) >> 20)
}
pub fn running(pid: u32) -> bool {
    let out = std::process::Command::new("tasklist").args(["/FI", &format!("PID eq {pid}"), "/NH"]).output();
    out.is_ok_and(|o| String::from_utf8_lossy(&o.stdout).contains(&format!(" {pid} ")))
}

/// What Whisper, Parakeet and Parakeet Ultra hear in the real voice worker, against the TypeScript's transcripts.
/// VOICE_TEST names a folder with `voice/` (the models and the engine, as in a data folder; hard-linked here) and
/// `wav/` (16 kHz WAVs, and `<engine>.json` from the TypeScript: { startMs, out: [{ file, text, ms }] }).
#[test]
#[ignore = "needs the voice models and the worker program: cargo build --release, then \
            VOICE_TEST=<folder> cargo test --release hears_as_the_typescript -- --ignored --nocapture"]
fn hears_as_the_typescript() {
    use super::files::{VoiceEngine, choose};
    use crate::base::*;
    let dir = std::path::PathBuf::from(std::env::var("VOICE_TEST").expect("VOICE_TEST"));
    task::run(async {
        let data = crate::store::testing::folder();
        link(&dir.join("voice"), &data.path().join("voice"));
        let mut wrong = Vec::new();
        for e in [VoiceEngine::Whisper, VoiceEngine::Parakeet, VoiceEngine::Ultra] {
            let want: Value =
                serde_json::from_slice(&std::fs::read(dir.join(format!("wav/{e}.json"))).unwrap()).unwrap();
            choose(e);
            let at = std::time::Instant::now();
            super::model::start_model().unwrap();
            while !super::model::ready() {
                task::sleep(20).await;
            }
            let start = at.elapsed().as_millis();
            let pid = super::worker::client::pid().unwrap();
            let loaded = memory(pid).0;
            for w in want["out"].as_array().unwrap() {
                let file = w["file"].as_str().unwrap();
                let sound = wav(&dir.join("wav").join(file));
                let at = std::time::Instant::now();
                let heard = super::model::transcribe(sound, None).await.unwrap();
                let ms = at.elapsed().as_millis();
                println!("{e} {file}: {ms} ms (Node {} ms) {:?}", w["ms"], heard.text);
                if heard.text != w["text"].as_str().unwrap() {
                    wrong.push(format!("{e} {file}: {:?} ≠ {}", heard.text, w["text"]));
                }
            }
            let (now, peak) = memory(pid);
            println!(
                "{e}: ready in {start} ms (Node {} ms); worker {loaded} MB loaded, {now} MB after, {peak} MB at most",
                want["startMs"]
            );
            super::model::let_go();
            task::sleep(500).await;
            assert!(!running(pid), "the worker ends once nothing is held");
            assert!(super::worker::client::pid().is_none());
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    });
}
