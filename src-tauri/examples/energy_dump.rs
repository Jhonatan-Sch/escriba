//! Decodifica un audio y deja el PCM y su perfil de energía (`.rms`, f32 LE) en una carpeta.
//!
//! Uso: `cargo run --example energy_dump -- <audio> <carpeta-salida>`

use escriba_lib::audio;

fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [audio_path, out_dir] = args.as_slice() else {
        return Err("uso: energy_dump <audio> <carpeta-salida>".into());
    };
    std::fs::create_dir_all(out_dir).map_err(|e| e.to_string())?;
    let pcm = std::path::Path::new(out_dir).join("audio.pcm");
    let n = audio::decode_to_pcm(std::path::Path::new(audio_path), &pcm, |_| {})?;
    println!(
        "muestras: {n} ({:.2} s)",
        n as f64 / audio::TARGET_RATE as f64
    );
    println!("perfil: {}", pcm.with_extension("rms").display());
    Ok(())
}
