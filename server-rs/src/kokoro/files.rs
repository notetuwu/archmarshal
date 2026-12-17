// Kokoro's files: where each comes from (a fixed revision), the voices offered, whether all are here, and the download.
use crate::base::*;
use crate::voice::Download;
use std::cell::RefCell;
use std::path::PathBuf;

const MODEL: &str =
    "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/";
const MISAKI: &str =
    "https://raw.githubusercontent.com/hexgrad/misaki/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data/";
const NET_GB: &str =
    "https://huggingface.co/PeterReid/graphemes_to_phonemes_en_gb/resolve/d8357d5067fa26a5c34134d6bbcf4bbf000c0ac8/";
const NET_US: &str =
    "https://huggingface.co/PeterReid/graphemes_to_phonemes_en_us/resolve/a5631b285d18d59483c32c0c3379cb9fac924f4b/";
pub fn kokoro_dir() -> PathBuf {
    crate::store::data().join("voice").join("kokoro")
}

pub const KOKORO_DEFAULT: &str = "bm_george";
#[derive(Clone, Debug, Serialize)]
pub struct KokoroVoice {
    pub id: &'static str,
    pub name: &'static str,
    pub accent: &'static str,
    pub gender: &'static str,
}
use serde::Serialize;
macro_rules! voices {
    ($($id:literal $name:literal),*) => {
        &[$(KokoroVoice {
            id: $id,
            name: $name,
            accent: if $id.as_bytes()[0] == b'b' { "British" } else { "American" },
            gender: if $id.as_bytes()[1] == b'm' { "male" } else { "female" },
        }),*]
    };
}
/// The voices offered: Kokoro's British ones, and its American ones its makers grade C+ or better (the others were
/// trained on minutes of speech and sound it). Named as Kokoro names them.
pub const KOKORO_VOICES: &[KokoroVoice] = voices!(
    "bm_george" "George", "bm_fable" "Fable", "bm_lewis" "Lewis", "bm_daniel" "Daniel",
    "bf_emma" "Emma", "bf_isabella" "Isabella", "bf_alice" "Alice", "bf_lily" "Lily",
    "af_heart" "Heart", "af_bella" "Bella", "af_nicole" "Nicole", "af_aoede" "Aoede", "af_kore" "Kore", "af_sarah" "Sarah",
    "am_michael" "Michael", "am_fenrir" "Fenrir", "am_puck" "Puck"
);
pub fn kokoro_voices() -> &'static [KokoroVoice] {
    KOKORO_VOICES
}
pub fn is_kokoro_voice(v: &str) -> bool {
    KOKORO_VOICES.iter().any(|x| x.id == v)
}

/// [where from, where to in the folder, its size]
fn files() -> Vec<(String, String, i64)> {
    let mut f = vec![
        (format!("{MODEL}onnx/model.onnx"), "model.onnx".to_string(), 325532232),
        (format!("{MODEL}tokenizer.json"), "tokenizer.json".into(), 3497),
    ];
    for v in KOKORO_VOICES {
        f.push((format!("{MODEL}voices/{}.bin", v.id), format!("voices/{}.bin", v.id), 522240));
    }
    for (from, to, n) in [
        (format!("{MISAKI}gb_gold.json"), "misaki/gb_gold.json", 2838552),
        (format!("{MISAKI}gb_silver.json"), "misaki/gb_silver.json", 3663898),
        (format!("{MISAKI}us_gold.json"), "misaki/us_gold.json", 3000469),
        (format!("{MISAKI}us_silver.json"), "misaki/us_silver.json", 3099517),
        (format!("{NET_GB}model.safetensors"), "guess/gb.safetensors", 3011692),
        (format!("{NET_GB}config.json"), "guess/gb.json", 1246),
        (format!("{NET_US}model.safetensors"), "guess/us.safetensors", 3011692),
        (format!("{NET_US}config.json"), "guess/us.json", 1257),
    ] {
        f.push((from, to.to_string(), n));
    }
    f
}
pub fn kokoro_size() -> i64 {
    files().iter().map(|f| f.2).sum()
}
pub fn kokoro_here() -> bool {
    let dir = kokoro_dir();
    files().iter().all(|(_, f, n)| std::fs::metadata(dir.join(f)).is_ok_and(|s| s.len() as i64 == *n))
}

/// Its files, one after the other (those already whole are kept).
pub async fn fetch_kokoro(d: Rc<RefCell<Download>>, signal: &Signal) -> Res {
    *d.borrow_mut() = Download { stage: "model".into(), received: 0, total: kokoro_size() };
    let dir = kokoro_dir();
    for (url, f, size) in files() {
        let file = dir.join(&f);
        std::fs::create_dir_all(file.parent().unwrap_or(&dir))?;
        if std::fs::metadata(&file).is_ok_and(|s| s.len() as i64 == size) {
            d.borrow_mut().received += size;
            continue;
        }
        let base = f.rsplit('/').next().unwrap_or(&f).to_string();
        let res = crate::voice::get(&url, signal).await?;
        if !res.status().is_success() {
            let host = url::Url::parse(&url).ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_default();
            bail!("{host} answered HTTP {} for {base}.", res.status().as_u16());
        }
        let part = dir.join(format!("{f}.part"));
        let dd = d.clone();
        signal.race(crate::voice::save(res, &part, &move |n| dd.borrow_mut().received += n)).await??;
        if std::fs::metadata(&part)?.len() as i64 != size {
            bail!("{base} came incomplete. Try again.");
        }
        std::fs::rename(&part, &file)?;
    }
    Ok(())
}
