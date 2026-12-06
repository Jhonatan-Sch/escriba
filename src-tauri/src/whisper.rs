//! Transcripción local con whisper.cpp (vía `whisper-rs`).
//!
//! Protocolo IPC (Tauri 2 no permite combinar cuerpo binario y `Channel` en una misma llamada):
//! 1. `local_load_chunk`: cuerpo raw = WAV PCM 16-bit mono 16 kHz; cabecera `x-request-id`.
//!    Convierte a f32 y lo deja en memoria asociado al `request_id`.
//! 2. `transcribe_local(request_id, model_id, language, on_progress)`: consume las muestras.
//! 3. `cancel_local(request_id)`: activa el flag que consulta el abort callback de whisper.

use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::ipc::{Channel, InvokeBody, Request};
use tauri::{AppHandle, State};
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

use crate::models;

/// Segmento transcrito (tiempos en segundos).
#[derive(Serialize, Debug, PartialEq)]
pub struct LocalSegment {
    pub start: f64,
    pub end: f64,
    pub text: String,
}

#[derive(Serialize, Debug)]
pub struct LocalResult {
    pub segments: Vec<LocalSegment>,
    pub language: Option<String>,
}

struct Job {
    samples: Option<Vec<f32>>,
    cancel: Arc<AtomicBool>,
}

/// Estado global: contexto cacheado (modelo cargado) y trabajos pendientes.
#[derive(Default)]
pub struct WhisperState {
    ctx: Mutex<Option<(String, Arc<WhisperContext>)>>,
    jobs: Mutex<HashMap<String, Job>>,
}

/// Descarta el contexto cacheado si es del modelo indicado.
pub fn unload_model(app: &AppHandle, id: &str) {
    use tauri::Manager;
    if let Some(state) = app.try_state::<WhisperState>()
        && let Ok(mut ctx) = state.ctx.lock()
        && ctx.as_ref().is_some_and(|(cached, _)| cached == id)
    {
        *ctx = None;
    }
}

// ---------------------------------------------------------------- WAV

/// Convierte un WAV PCM 16-bit mono 16 kHz (como el de `read_chunk`) a muestras f32.
pub fn parse_wav(bytes: &[u8]) -> Result<Vec<f32>, String> {
    let bad = |m: &str| format!("Audio WAV no válido: {m}");
    if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err(bad("falta la cabecera RIFF/WAVE"));
    }
    let mut pos = 12;
    let mut fmt_ok = false;
    while pos + 8 <= bytes.len() {
        let id = &bytes[pos..pos + 4];
        let size = u32::from_le_bytes([
            bytes[pos + 4],
            bytes[pos + 5],
            bytes[pos + 6],
            bytes[pos + 7],
        ]) as usize;
        let body = pos + 8;
        if id == b"fmt " {
            if body + 16 > bytes.len() {
                return Err(bad("bloque fmt truncado"));
            }
            let u16_at = |o: usize| u16::from_le_bytes([bytes[body + o], bytes[body + o + 1]]);
            let rate = u32::from_le_bytes([
                bytes[body + 4],
                bytes[body + 5],
                bytes[body + 6],
                bytes[body + 7],
            ]);
            if u16_at(0) != 1 || u16_at(2) != 1 || rate != 16_000 || u16_at(14) != 16 {
                return Err(bad("se espera PCM de 16 bits, mono, a 16 kHz"));
            }
            fmt_ok = true;
        } else if id == b"data" {
            if !fmt_ok {
                return Err(bad("el bloque data aparece antes que fmt"));
            }
            // Tolera tamaños inconsistentes: recorta a lo disponible.
            let end = body.saturating_add(size).min(bytes.len());
            return Ok(bytes[body..end]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|b| i16::from_le_bytes(*b) as f32 / 32768.0)
                .collect());
        }
        pos = body.saturating_add(size).saturating_add(size & 1);
    }
    Err(bad("no contiene bloque data"))
}

// ---------------------------------------------------------------- Whisper

/// Carga un modelo ggml desde disco.
pub fn load_context(path: &Path) -> Result<WhisperContext, String> {
    WhisperContext::new_with_params(path, WhisperContextParameters::default())
        .map_err(|e| format!("No se pudo cargar el modelo (¿archivo dañado?): {e}"))
}

fn thread_count() -> i32 {
    let physical = num_cpus::get_physical();
    let n = if physical > 0 {
        physical
    } else {
        num_cpus::get().saturating_sub(1).max(1)
    };
    n as i32
}

/// Transcribe `samples` (16 kHz mono f32). `on_progress` recibe fracciones 0..1 cuando cambia
/// el porcentaje. Si `cancel` se activa, devuelve `Err("Transcripción cancelada")`.
pub fn run_transcription(
    ctx: &WhisperContext,
    samples: &[f32],
    language: Option<&str>,
    cancel: Arc<AtomicBool>,
    mut on_progress: impl FnMut(f64) + 'static,
) -> Result<LocalResult, String> {
    let mut state = ctx
        .create_state()
        .map_err(|e| format!("No se pudo preparar whisper: {e}"))?;
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    params.set_n_threads(thread_count());
    params.set_language(Some(language.filter(|l| !l.is_empty()).unwrap_or("auto")));
    params.set_translate(false);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    params.set_suppress_blank(true);
    params.set_suppress_nst(true);
    params.set_no_speech_thold(0.6);
    let mut last = -1;
    params.set_progress_callback_safe(move |p: i32| {
        if p != last {
            last = p;
            on_progress(f64::from(p.clamp(0, 100)) / 100.0);
        }
    });
    // No usamos `set_abort_callback_safe` de whisper-rs 0.16: guarda el cierre como
    // `Box<Box<dyn FnMut>>` pero el trampolín lo lee como `*mut F` (tipo concreto), así que lee
    // memoria equivocada y aborta al azar ("failed to encode", código -6).
    // En su lugar pasamos un puntero al AtomicBool, que sigue vivo (lo sostiene `cancel`)
    // durante toda la llamada a `state.full`.
    unsafe extern "C" fn abort_trampoline(user_data: *mut std::ffi::c_void) -> bool {
        // SAFETY: user_data apunta al AtomicBool de `cancel`, vivo mientras dura `full`.
        unsafe { (*(user_data as *const AtomicBool)).load(Ordering::Relaxed) }
    }
    // SAFETY: el puntero es válido durante `state.full(...)`, porque `cancel` (Arc) vive
    // en este marco hasta después de la llamada.
    unsafe {
        params.set_abort_callback(Some(abort_trampoline));
        params.set_abort_callback_user_data(Arc::as_ptr(&cancel) as *mut std::ffi::c_void);
    }

    let run = state.full(params, samples);
    if cancel.load(Ordering::Relaxed) {
        return Err("Transcripción cancelada".into());
    }
    run.map_err(|e| format!("Falló la transcripción local: {e}"))?;

    let mut segments = Vec::new();
    for seg in state.as_iter() {
        let text = seg
            .to_str_lossy()
            .map_err(|e| format!("Texto de segmento no válido: {e}"))?;
        let text = text.trim();
        if text.is_empty() {
            continue;
        }
        segments.push(LocalSegment {
            // whisper.cpp entrega centésimas de segundo.
            start: seg.start_timestamp() as f64 / 100.0,
            end: seg.end_timestamp() as f64 / 100.0,
            text: text.to_string(),
        });
    }
    let language = whisper_rs::get_lang_str(state.full_lang_id_from_state()).map(str::to_string);
    Ok(LocalResult { segments, language })
}

// ---------------------------------------------------------------- Comandos Tauri

fn header(req: &Request<'_>, name: &str) -> Result<String, String> {
    req.headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string)
        .ok_or_else(|| format!("Falta la cabecera {name}"))
}

#[tauri::command]
pub fn local_load_chunk(state: State<'_, WhisperState>, req: Request<'_>) -> Result<(), String> {
    let request_id = header(&req, "x-request-id")?;
    let InvokeBody::Raw(bytes) = req.body() else {
        return Err("Se esperaba el audio como cuerpo binario.".into());
    };
    let samples = parse_wav(bytes)?;
    state.jobs.lock().map_err(|e| e.to_string())?.insert(
        request_id,
        Job {
            samples: Some(samples),
            cancel: Arc::new(AtomicBool::new(false)),
        },
    );
    Ok(())
}

#[tauri::command]
pub async fn transcribe_local(
    app: AppHandle,
    state: State<'_, WhisperState>,
    request_id: String,
    model_id: String,
    language: Option<String>,
    on_progress: Channel<f64>,
) -> Result<LocalResult, String> {
    let spec = models::find_model(&model_id)?;
    let path = models::model_path(&models::models_dir(&app)?, spec);
    if !path.is_file() {
        return Err("El modelo no está descargado.".into());
    }
    let (samples, cancel) = {
        let mut jobs = state.jobs.lock().map_err(|e| e.to_string())?;
        let job = jobs.get_mut(&request_id).ok_or("Transcripción cancelada")?;
        let samples = job
            .samples
            .take()
            .ok_or("Audio ya consumido o inexistente.")?;
        (samples, job.cancel.clone())
    };
    let inner = app.clone();
    let id = model_id.clone();
    let cancel2 = cancel.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        use tauri::Manager;
        let st = inner.state::<WhisperState>();
        let ctx = {
            let mut cached = st.ctx.lock().map_err(|e| e.to_string())?;
            match cached.as_ref() {
                Some((cid, ctx)) if *cid == id => ctx.clone(),
                _ => {
                    *cached = None; // libera el modelo anterior antes de cargar el nuevo
                    let ctx = Arc::new(load_context(&path)?);
                    *cached = Some((id.clone(), ctx.clone()));
                    ctx
                }
            }
        };
        if cancel2.load(Ordering::Relaxed) {
            return Err("Transcripción cancelada".to_string());
        }
        run_transcription(&ctx, &samples, language.as_deref(), cancel2, move |f| {
            let _ = on_progress.send(f);
        })
    })
    .await
    .map_err(|e| format!("La tarea de transcripción falló: {e}"))?;
    if let Ok(mut jobs) = state.jobs.lock() {
        jobs.remove(&request_id);
    }
    result
}

#[tauri::command]
pub fn cancel_local(state: State<'_, WhisperState>, request_id: String) -> Result<(), String> {
    let mut jobs = state.jobs.lock().map_err(|e| e.to_string())?;
    match jobs.get(&request_id) {
        // Aún no empezó (o falló antes de empezar): se descarta el trabajo.
        Some(job) if job.samples.is_some() => {
            jobs.remove(&request_id);
        }
        // En curso: lo detecta el abort callback de whisper.
        Some(job) => job.cancel.store(true, Ordering::Relaxed),
        None => {}
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audio::wav_header;

    fn wav(samples: &[i16]) -> Vec<u8> {
        let mut v = wav_header((samples.len() * 2) as u32, 16_000).to_vec();
        for s in samples {
            v.extend_from_slice(&s.to_le_bytes());
        }
        v
    }

    #[test]
    fn parsea_wav_valido() {
        let out = parse_wav(&wav(&[0, 16384, -32768, 32767])).unwrap();
        assert_eq!(out.len(), 4);
        assert_eq!(out[0], 0.0);
        assert_eq!(out[1], 0.5);
        assert_eq!(out[2], -1.0);
    }

    #[test]
    fn wav_vacio_da_cero_muestras() {
        assert!(parse_wav(&wav(&[])).unwrap().is_empty());
    }

    #[test]
    fn rechaza_wav_invalido() {
        assert!(parse_wav(b"nope").is_err());
        let mut v = wav(&[1, 2]);
        v[24..28].copy_from_slice(&44_100u32.to_le_bytes());
        assert!(parse_wav(&v).is_err());
    }

    #[test]
    fn recorta_data_truncado() {
        let mut v = wav(&[1, 2, 3, 4]);
        v.truncate(v.len() - 3);
        // 5 bytes de datos: el byte suelto se descarta.
        assert_eq!(parse_wav(&v).unwrap().len(), 2);
    }
}
