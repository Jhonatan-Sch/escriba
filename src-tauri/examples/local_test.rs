//! Prueba real de la transcripción local (sin interfaz).
//!
//! Uso: `cargo run --release --example local_test -- <audio> <carpeta-modelos> [modelo] [idioma] [cpu|gpu]`
//! (`gpu` por defecto; cae a CPU si no hay GPU). Con `idioma` = `-` se autodetecta.
//! Descarga el modelo si falta (verificando SHA-256), decodifica el audio y lo transcribe.

use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::time::Instant;

use escriba_lib::{audio, models, whisper};

fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    // `--hw`: solo imprime el hardware detectado (JSON).
    if args.first().map(String::as_str) == Some("--hw") {
        let hw = escriba_lib::hardware::detect();
        println!(
            "{}",
            serde_json::to_string_pretty(&hw).map_err(|e| e.to_string())?
        );
        return Ok(());
    }
    let audio_path = args.first().ok_or("falta <audio>")?;
    let dir = std::path::PathBuf::from(args.get(1).ok_or("falta <carpeta-modelos>")?);
    let model_id = args.get(2).map(String::as_str).unwrap_or("tiny");
    let language = args.get(3).map(String::as_str).filter(|l| *l != "-");
    let want_gpu = args.get(4).map(String::as_str) != Some("cpu");

    let spec = models::find_model(model_id)?;
    let model_file = models::model_path(&dir, spec);
    if !model_file.is_file() {
        let t = Instant::now();
        let cancel = AtomicBool::new(false);
        let mut last = -1;
        tauri::async_runtime::block_on(models::download_file(&dir, spec, &cancel, |f| {
            let pct = (f * 100.0) as i32;
            if pct / 10 != last / 10 {
                println!("descarga {pct} %");
            }
            last = pct;
        }))?;
        println!("descarga verificada (SHA-256 ok) en {:.1?}", t.elapsed());
    }

    let pcm = dir.join("prueba.pcm");
    let samples = audio::decode_to_pcm(std::path::Path::new(audio_path), &pcm, |_| {})?;
    let secs = samples as f64 / audio::TARGET_RATE as f64;
    let wav = audio::read_wav_range(&pcm, 0.0, secs)?;
    let _ = std::fs::remove_file(&pcm);
    let pcm_f32 = whisper::parse_wav(&wav)?;
    println!("audio: {secs:.2} s, {} muestras", pcm_f32.len());

    let t = Instant::now();
    let (ctx, engine) = whisper::load_context(&model_file, want_gpu)?;
    println!("motor: {} {:?}", engine.backend, engine.device);
    println!("modelo cargado en {:.2?}", t.elapsed());
    let t = Instant::now();
    let res = whisper::run_transcription(
        &ctx,
        &pcm_f32,
        language,
        Arc::new(AtomicBool::new(false)),
        |_| {},
    )?;
    println!(
        "transcrito en {:.2?} ({:.2} s)",
        t.elapsed(),
        t.elapsed().as_secs_f64()
    );
    println!("idioma: {:?}", res.language);
    for s in &res.segments {
        println!("[{:.2} -> {:.2}] {}", s.start, s.end, s.text);
    }
    Ok(())
}
