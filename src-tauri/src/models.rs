//! Catálogo de modelos Whisper (ggml) y su descarga verificada desde Hugging Face.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

/// Un modelo del catálogo fijo.
pub struct ModelSpec {
    pub id: &'static str,
    pub label: &'static str,
    pub file: &'static str,
    pub size_bytes: u64,
    /// SHA-256 en hexadecimal minúsculas (oid LFS de Hugging Face).
    pub sha256: &'static str,
}

const BASE_URL: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main";

/// Catálogo fijo. Tamaños y hashes tomados de la API de Hugging Face (`lfs.size` / `lfs.oid`).
pub const CATALOG: &[ModelSpec] = &[
    ModelSpec {
        id: "tiny",
        label: "Tiny · muy rápido, calidad baja",
        file: "ggml-tiny.bin",
        size_bytes: 77_691_713,
        sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
    },
    ModelSpec {
        id: "base",
        label: "Base · rápido, calidad básica",
        file: "ggml-base.bin",
        size_bytes: 147_951_465,
        sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
    },
    ModelSpec {
        id: "small",
        label: "Small · equilibrado, buena calidad",
        file: "ggml-small.bin",
        size_bytes: 487_601_967,
        sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
    },
    ModelSpec {
        id: "large-v3-turbo-q5_0",
        label: "Large v3 Turbo (q5) · mejor calidad, más pesado",
        file: "ggml-large-v3-turbo-q5_0.bin",
        size_bytes: 574_041_195,
        sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
    },
];

pub fn find_model(id: &str) -> Result<&'static ModelSpec, String> {
    CATALOG
        .iter()
        .find(|m| m.id == id)
        .ok_or_else(|| format!("Modelo desconocido: {id}"))
}

/// Ruta final del modelo dentro de `dir`.
pub fn model_path(dir: &Path, spec: &ModelSpec) -> PathBuf {
    dir.join(spec.file)
}

/// Información de un modelo para la UI (coincide con `LocalModelInfo` de TS).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub label: String,
    pub size_bytes: u64,
    pub downloaded: bool,
}

/// Descargas en curso: id de modelo -> flag de cancelación.
#[derive(Default)]
pub struct DownloadState {
    active: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

/// Carpeta de modelos (`<app_data_dir>/models`).
pub fn models_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo obtener la carpeta de datos: {e}"))?
        .join("models");
    fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear la carpeta de modelos: {e}"))?;
    Ok(dir)
}

/// Descarga `spec` a `<dir>/<archivo>.part`, verifica tamaño y SHA-256 y lo renombra al final.
/// `on_progress` recibe fracciones 0..1 (máx. ~10 por segundo). Si `cancel` se activa, borra el
/// `.part` y devuelve error.
pub async fn download_file(
    dir: &Path,
    spec: &ModelSpec,
    cancel: &AtomicBool,
    mut on_progress: impl FnMut(f64),
) -> Result<PathBuf, String> {
    fs::create_dir_all(dir).map_err(|e| format!("No se pudo crear la carpeta de modelos: {e}"))?;
    let final_path = model_path(dir, spec);
    let part_path = dir.join(format!("{}.part", spec.file));
    let result = download_inner(&part_path, spec, cancel, &mut on_progress).await;
    match result {
        Ok(()) => {
            fs::rename(&part_path, &final_path)
                .map_err(|e| format!("No se pudo guardar el modelo: {e}"))?;
            on_progress(1.0);
            Ok(final_path)
        }
        Err(e) => {
            let _ = fs::remove_file(&part_path);
            Err(e)
        }
    }
}

async fn download_inner(
    part_path: &Path,
    spec: &ModelSpec,
    cancel: &AtomicBool,
    on_progress: &mut impl FnMut(f64),
) -> Result<(), String> {
    use std::io::Write;
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| format!("No se pudo crear el cliente HTTP: {e}"))?;
    let url = format!("{BASE_URL}/{}", spec.file);
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar para descargar el modelo: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "La descarga del modelo falló (HTTP {})",
            resp.status().as_u16()
        ));
    }
    let mut file = fs::File::create(part_path)
        .map_err(|e| format!("No se pudo crear el archivo del modelo: {e}"))?;
    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            return Err("Descarga cancelada".into());
        }
        let chunk = chunk.map_err(|e| format!("Error de red durante la descarga: {e}"))?;
        hasher.update(&chunk);
        file.write_all(&chunk)
            .map_err(|e| format!("No se pudo escribir el modelo en disco: {e}"))?;
        received += chunk.len() as u64;
        if last_emit.elapsed() >= Duration::from_millis(100) {
            last_emit = Instant::now();
            on_progress((received as f64 / spec.size_bytes as f64).min(0.99));
        }
    }
    if cancel.load(Ordering::Relaxed) {
        return Err("Descarga cancelada".into());
    }
    file.flush()
        .map_err(|e| format!("No se pudo escribir el modelo en disco: {e}"))?;
    drop(file);
    if received != spec.size_bytes {
        return Err(format!(
            "Descarga incompleta o corrupta: se esperaban {} bytes y llegaron {received}",
            spec.size_bytes
        ));
    }
    let digest = hex(&hasher.finalize());
    if digest != spec.sha256 {
        return Err("La verificación SHA-256 del modelo falló; se descartó el archivo".into());
    }
    Ok(())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[tauri::command]
pub fn list_models(app: AppHandle) -> Result<Vec<ModelInfo>, String> {
    let dir = models_dir(&app)?;
    Ok(CATALOG
        .iter()
        .map(|m| ModelInfo {
            id: m.id.into(),
            label: m.label.into(),
            size_bytes: m.size_bytes,
            downloaded: model_path(&dir, m).is_file(),
        })
        .collect())
}

#[tauri::command]
pub async fn download_model(
    app: AppHandle,
    state: State<'_, DownloadState>,
    id: String,
    on_progress: Channel<f64>,
) -> Result<(), String> {
    crate::cpu::ensure_local_engine()?;
    let spec = find_model(&id)?;
    let dir = models_dir(&app)?;
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut active = state.active.lock().map_err(|e| e.to_string())?;
        if active.contains_key(&id) {
            return Err("Este modelo ya se está descargando.".into());
        }
        active.insert(id.clone(), cancel.clone());
    }
    let result = download_file(&dir, spec, &cancel, |f| {
        let _ = on_progress.send(f);
    })
    .await;
    if let Ok(mut active) = state.active.lock() {
        active.remove(&id);
    }
    result.map(|_| ())
}

#[tauri::command]
pub fn cancel_download(state: State<'_, DownloadState>, id: String) -> Result<(), String> {
    let active = state.active.lock().map_err(|e| e.to_string())?;
    if let Some(flag) = active.get(&id) {
        flag.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
pub fn delete_model(app: AppHandle, id: String) -> Result<(), String> {
    let spec = find_model(&id)?;
    // Libera el contexto cargado: en Windows no se puede borrar un archivo en uso.
    crate::whisper::unload_model(&app, &id);
    let path = model_path(&models_dir(&app)?, spec);
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("No se pudo borrar el modelo: {e}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_unicos_y_hashes_validos() {
        let mut ids: Vec<_> = CATALOG.iter().map(|m| m.id).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), CATALOG.len());
        for m in CATALOG {
            assert_eq!(m.sha256.len(), 64, "{}", m.id);
            assert!(m.sha256.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f')));
            assert!(m.file.ends_with(".bin"));
            assert!(m.size_bytes > 1_000_000);
        }
    }

    #[test]
    fn busca_modelos() {
        assert!(find_model("tiny").is_ok());
        assert!(find_model("../x").is_err());
    }

    #[test]
    fn hex_correcto() {
        assert_eq!(hex(&[0x00, 0xab, 0xff]), "00abff");
    }
}
