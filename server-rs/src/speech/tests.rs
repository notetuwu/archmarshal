// Reading aloud's tests: with the real models, the sound made for a few sentences against the TypeScript's.

/// Kokoro and Supertonic say a few sentences in the real voice worker; each sound is held against the WAV Node's
/// server answered for the same text, voice and speed (POST /api/voice/speak {text, voice, rate}), saved as
/// `node/<voice>-<rate>-<n>.wav` in SPEECH_TEST, beside `voice/` (kokoro/, supertonic-3/ and the engine, as in a data
/// folder; hard-linked here). The same length; Kokoro's samples nearly the same (Supertonic starts each sound from
/// random noise, there and here, so only its length can be held against Node's).
#[test]
#[ignore = "needs Kokoro and Supertonic (downloads) and the worker program: cargo build --release, then \
            SPEECH_TEST=<folder> cargo test --release speaks_as_the_typescript -- --ignored --nocapture"]
fn speaks_as_the_typescript() {
    use crate::base::*;
    use crate::voice::tests::{link, wav};
    const SAID: [&str; 3] = [
        "Hello, this is Archmarshal reading an answer aloud.",
        "At five p.m. the build finished: 3 tests failed, 212 passed.",
        "Quartermaster's list has twenty-one items; the first is a lamp.",
    ];
    let dir = std::path::PathBuf::from(std::env::var("SPEECH_TEST").expect("SPEECH_TEST"));
    task::run(async {
        let data = crate::store::testing::folder();
        link(&dir.join("voice"), &data.path().join("voice"));
        let mut wrong = Vec::new();
        for (voice, rate) in [("bm_george", 1.0), ("af_heart", 1.25), ("F1", 1.0), ("M2", 0.8)] {
            for (n, text) in SAID.iter().enumerate() {
                let at = std::time::Instant::now();
                let said = super::synthesize::synthesize(text, Some(voice), rate, &|| false, None).await.unwrap();
                let ms = at.elapsed().as_millis();
                // (As the route sends it: 16-bit samples.)
                let file = std::env::temp_dir().join(format!("speech-test-{voice}-{n}.wav"));
                std::fs::write(&file, super::sound::wav(&said.sound.pcm, said.sound.rate)).unwrap();
                let (ours, node) = (wav(&file), wav(&dir.join(format!("node/{voice}-{rate}-{n}.wav"))));
                let _ = std::fs::remove_file(&file);
                let most = ours.iter().zip(&node).map(|(a, b)| (a - b).abs()).fold(0f32, f32::max);
                println!(
                    "{voice} {rate} #{n}: {ms} ms, {} samples (Node {}), largest difference {most}",
                    ours.len(),
                    node.len()
                );
                if ours.len() != node.len() || (voice.contains('_') && most > 0.02) {
                    wrong.push(format!("{voice} {rate} #{n}: {} ≠ {} samples, {most} apart", ours.len(), node.len()));
                }
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    });
}
