//! Compatibilidad del procesador con el motor local.
//!
//! whisper.cpp se compila con base AVX2/FMA/F16C (`GGML_NATIVE=OFF`) y el compilador puede emitir
//! esas instrucciones en cualquier función de `ggml-cpu` (incluido el registro de backends). En un
//! procesador sin AVX2 eso termina el proceso con 0xc000001d, así que nada de ggml/whisper puede
//! tocarse sin pasar antes por [`cpu_supports_local_engine`]. El modo rápido (nube) no lo necesita.
//!
//! Para probar la interfaz sin hardware antiguo: arranca la app con `ESCRIBA_SIMULATE_NO_AVX2=1`
//! (fuerza "no soportado").

use std::sync::OnceLock;

/// Mensaje que se devuelve al intentar usar el motor local sin soporte.
pub const UNSUPPORTED_MSG: &str =
    "Tu procesador no es compatible con el motor local. Usa el modo rápido (en la nube).";

/// Variable de entorno que fuerza "no soportado" (solo para pruebas).
pub const SIMULATE_ENV: &str = "ESCRIBA_SIMULATE_NO_AVX2";

fn simulated_unsupported() -> bool {
    std::env::var_os(SIMULATE_ENV).is_some_and(|v| v == "1")
}

#[cfg(target_arch = "x86_64")]
fn detect_hardware() -> bool {
    is_x86_feature_detected!("avx")
        && is_x86_feature_detected!("avx2")
        && is_x86_feature_detected!("fma")
        && is_x86_feature_detected!("f16c")
        && is_x86_feature_detected!("bmi2")
}

#[cfg(not(target_arch = "x86_64"))]
fn detect_hardware() -> bool {
    true
}

/// ¿Puede este procesador ejecutar el motor local? Se calcula una sola vez por proceso.
pub fn cpu_supports_local_engine() -> bool {
    static SUPPORTED: OnceLock<bool> = OnceLock::new();
    *SUPPORTED.get_or_init(|| !simulated_unsupported() && detect_hardware())
}

/// Guarda para los comandos que tocan ggml/whisper: error amable si no hay soporte.
pub fn ensure_local_engine() -> Result<(), String> {
    if cpu_supports_local_engine() {
        Ok(())
    } else {
        Err(UNSUPPORTED_MSG.into())
    }
}

// El test de la simulación está en `tests/cpu_unsupported.rs` (necesita su propio proceso).
