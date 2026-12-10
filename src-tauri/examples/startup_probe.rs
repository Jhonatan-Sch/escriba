//! Ruta real del arranque (`hardware_info` + `local_engine_info`) con la guarda de CPU activa.
//!
//! Sirve para comprobar, bajo un emulador de CPU sin AVX2, que la app no ejecuta instrucciones
//! de ggml/whisper al arrancar. Con Intel SDE (descargado por ti; no se incluye):
//!
//! ```text
//! cargo build --example startup_probe
//! sde -wsm -- C:\eb\debug\examples\startup_probe.exe --expect-unsupported
//! ```
//!
//! (`-wsm` emula un Westmere: SSE4.2 sin AVX). Sin SDE también sirve para probar la simulación:
//! `$env:ESCRIBA_SIMULATE_NO_AVX2='1'; cargo run --example startup_probe -- --expect-unsupported`.
//! En un equipo real con AVX2 y sin la variable, ejecútalo sin argumentos: imprime el hardware y
//! el motor detectados (enumera la GPU, así que sí toca ggml). Con `--expect-unsupported` sale con
//! código 1 si la guarda no detecta falta de soporte; si el proceso muriera con 0xc000001d, la
//! guarda habría fallado.

fn main() {
    let expect_unsupported = std::env::args().any(|a| a == "--expect-unsupported");
    let hw = escriba_lib::hardware::detect();
    let engine = escriba_lib::whisper::engine_info_now();
    println!(
        "{}",
        serde_json::to_string_pretty(&hw).unwrap_or_else(|e| e.to_string())
    );
    println!("motor: {} ({:?})", engine.backend, engine.device);
    if expect_unsupported
        && (hw.local_engine_supported || hw.gpu.is_some() || engine.backend != "unsupported")
    {
        eprintln!("La guarda NO detectó la falta de soporte.");
        std::process::exit(1);
    }
}
