// Supertonic's four models run on a piece of text: how long, what it means, the sound's shape out of noise, the sound.
use super::model::{Supertonic, prepare};
use ort::value::Tensor;

impl Supertonic {
    pub fn say(&mut self, text: &str, lang: &str, voice: &str, speed: f64) -> Result<(Vec<f32>, u32), String> {
        let e = |e: ort::Error| e.to_string();
        let mut ids: Vec<i64> = Vec::new();
        for c in prepare(text, lang).chars() {
            let mut b = [0u16; 2];
            let unit = c.encode_utf16(&mut b)[0] as usize;
            if let Some(i) = self.indexer.get(unit).filter(|i| **i >= 0) {
                ids.push(*i);
            }
        }
        let l = ids.len();
        self.style(voice)?;
        let ids_t = Tensor::from_array(([1usize, l], ids)).map_err(e)?;
        let mask = Tensor::from_array(([1usize, 1, l], vec![1f32; l])).map_err(e)?;
        let (ttl, dp_style) = &self.styles[voice];
        let d =
            self.dp.run(ort::inputs!["text_ids" => &ids_t, "style_dp" => dp_style, "text_mask" => &mask]).map_err(e)?;
        let dur = d["duration"].try_extract_tensor::<f32>().map_err(e)?.1[0] as f64 / speed;
        drop(d);
        let mut te =
            self.te.run(ort::inputs!["text_ids" => &ids_t, "style_ttl" => ttl, "text_mask" => &mask]).map_err(e)?;
        let text_emb = te.remove("text_emb").ok_or("No text_emb.")?;
        drop(te);
        let num = |v: &serde_json::Value| v.as_f64().unwrap_or(0.0);
        let cfg = &self.cfg;
        let sr = num(&cfg["ae"]["sample_rate"]);
        let chunk = num(&cfg["ae"]["base_chunk_size"]) * num(&cfg["ttl"]["chunk_compress_factor"]);
        let dd = (num(&cfg["ttl"]["latent_dim"]) * num(&cfg["ttl"]["chunk_compress_factor"])) as usize;
        let t = ((dur * sr / chunk).ceil() as usize).max(1);
        let mut x: Vec<f32> = Vec::with_capacity(dd * t);
        for _ in 0..dd * t {
            let r = self.randn() as f32;
            x.push(r);
        }
        let lmask = Tensor::from_array(([1usize, 1, t], vec![1f32; t])).map_err(e)?;
        let total = Tensor::from_array(([1usize], vec![self.steps as f32])).map_err(e)?;
        let (ttl, _) = &self.styles[voice];
        for k in 0..self.steps {
            let r = self
                .ve
                .run(ort::inputs![
                    "noisy_latent" => Tensor::from_array(([1usize, dd, t], x)).map_err(e)?,
                    "text_emb" => &text_emb,
                    "style_ttl" => ttl,
                    "text_mask" => &mask,
                    "latent_mask" => &lmask,
                    "total_step" => &total,
                    "current_step" => Tensor::from_array(([1usize], vec![k as f32])).map_err(e)?,
                ])
                .map_err(e)?;
            x = r["denoised_latent"].try_extract_tensor::<f32>().map_err(e)?.1.to_vec();
        }
        let w =
            self.vo.run(ort::inputs!["latent" => Tensor::from_array(([1usize, dd, t], x)).map_err(e)?]).map_err(e)?;
        let wav = w["wav_tts"].try_extract_tensor::<f32>().map_err(e)?.1;
        let n = ((dur * sr).floor().max(0.0) as usize).min(wav.len());
        Ok((wav[..n].to_vec(), sr as u32))
    }
}
