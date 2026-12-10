//! Procesador sin AVX2 (simulado): la app no debe tocar ggml/whisper y el motor local queda
//! desactivado con un mensaje amable.
//!
//! Va en `tests/` y no junto al código porque cada archivo de esta carpeta es un proceso aparte:
//! la simulación (variable de entorno) y la caché de `cpu_supports_local_engine` (un `OnceLock`)
//! son globales al proceso, y con los tests unitarios en paralelo el resultado dependería del
//! orden. Aquí nadie consulta el procesador antes que este test.

use escriba_lib::{cpu, hardware, whisper};

#[test]
fn sin_avx2_el_motor_local_queda_desactivado_sin_tocar_ggml() {
    // SAFETY: único test de este binario; se fija antes de cualquier consulta al procesador.
    unsafe { std::env::set_var(cpu::SIMULATE_ENV, "1") };

    assert!(!cpu::cpu_supports_local_engine());
    assert_eq!(
        cpu::ensure_local_engine().unwrap_err(),
        cpu::UNSUPPORTED_MSG
    );

    // `hardware_info`: sin GPU (no se enumera con ggml) y con el motor marcado como no soportado.
    let hw = hardware::detect();
    assert!(!hw.local_engine_supported);
    assert!(hw.gpu.is_none());
    assert!(hw.cpu_cores >= 1);

    // `local_engine_info`: "unsupported" sin sondear el motor.
    assert_eq!(whisper::engine_info_now().backend, "unsupported");

    // Cargar un modelo devuelve el mensaje antes de mirar siquiera el archivo.
    // `match` y no `expect_err`: el contexto de whisper no implementa `Debug`.
    match whisper::load_context(std::path::Path::new("no-existe.bin"), true) {
        Ok(_) => panic!("debe fallar sin soporte de CPU"),
        Err(err) => assert_eq!(err, cpu::UNSUPPORTED_MSG),
    }
}
