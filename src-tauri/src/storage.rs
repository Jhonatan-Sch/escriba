//! Almacenamiento de trabajos en curso e historial, como archivos JSON en la carpeta de datos
//! de la app: `jobs/<id>.json` (trabajo a medias) y `history/<id>.json` (transcripciones).
//!
//! Rust no interpreta el JSON: lo guarda y lo devuelve tal cual (la interfaz lo valida). Lo que
//! sí vigila es que el id no pueda salirse de la carpeta (nada de rutas) y que la escritura sea
//! atómica: se escribe un `.tmp` y luego se renombra, así un apagado a mitad no deja un JSON
//! roto en lugar del anterior.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use tauri::{AppHandle, Manager};

/// Id válido: solo letras, números y guiones (uuid). Nunca separadores ni puntos.
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// Nombre de carpeta de cada tipo de dato; cualquier otro tipo se rechaza.
fn kind_dir(kind: &str) -> Result<&'static str, String> {
    match kind {
        "job" => Ok("jobs"),
        "history" => Ok("history"),
        _ => Err("Tipo de almacenamiento no válido.".into()),
    }
}

fn kind_path(app: &AppHandle, kind: &str) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo obtener la carpeta de datos: {e}"))?
        .join(kind_dir(kind)?);
    fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear la carpeta de datos: {e}"))?;
    Ok(dir)
}

fn file_path(dir: &Path, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err("Identificador no válido.".into());
    }
    Ok(dir.join(format!("{id}.json")))
}

/// Escribe de forma atómica: `.tmp` completo y sincronizado, y después renombrado sobre el
/// destino (en Windows y POSIX el renombrado reemplaza el archivo anterior).
fn write_atomic(dir: &Path, id: &str, data: &str) -> Result<(), String> {
    let dst = file_path(dir, id)?;
    let tmp = dir.join(format!("{id}.json.tmp"));
    let result = (|| -> std::io::Result<()> {
        let mut f = File::create(&tmp)?;
        f.write_all(data.as_bytes())?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp, &dst)
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(&tmp);
        return Err(format!("No se pudo guardar: {e}"));
    }
    Ok(())
}

fn read_in(dir: &Path, id: &str) -> Result<Option<String>, String> {
    match fs::read_to_string(file_path(dir, id)?) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("No se pudo leer: {e}")),
    }
}

fn delete_in(dir: &Path, id: &str) -> Result<(), String> {
    match fs::remove_file(file_path(dir, id)?) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("No se pudo borrar: {e}")),
    }
}

/// Ids de los `.json` de la carpeta (ignora los `.tmp` y cualquier nombre no válido).
fn list_in(dir: &Path) -> Result<Vec<String>, String> {
    let mut ids = Vec::new();
    let entries = fs::read_dir(dir).map_err(|e| format!("No se pudo listar: {e}"))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if let Some(stem) = path.file_stem().and_then(|s| s.to_str())
            && valid_id(stem)
        {
            ids.push(stem.to_string());
        }
    }
    ids.sort();
    Ok(ids)
}

#[tauri::command]
pub fn storage_list(app: AppHandle, kind: String) -> Result<Vec<String>, String> {
    list_in(&kind_path(&app, &kind)?)
}

#[tauri::command]
pub fn storage_read(app: AppHandle, kind: String, id: String) -> Result<Option<String>, String> {
    read_in(&kind_path(&app, &kind)?, &id)
}

#[tauri::command]
pub fn storage_write(app: AppHandle, kind: String, id: String, data: String) -> Result<(), String> {
    write_atomic(&kind_path(&app, &kind)?, &id, &data)
}

#[tauri::command]
pub fn storage_delete(app: AppHandle, kind: String, id: String) -> Result<(), String> {
    delete_in(&kind_path(&app, &kind)?, &id)
}

/// Tamaño y fecha de modificación de un archivo (para reconocerlo al reanudar).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileFingerprint {
    pub size: u64,
    /// Milisegundos desde 1970 (igual que `File.lastModified` en el navegador).
    pub last_modified: u64,
}

/// `None` si la ruta no existe o no es un archivo.
#[tauri::command]
pub fn file_fingerprint(path: String) -> Result<Option<FileFingerprint>, String> {
    let meta = match fs::metadata(&path) {
        Ok(m) if m.is_file() => m,
        _ => return Ok(None),
    };
    let last_modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Ok(Some(FileFingerprint {
        size: meta.len(),
        last_modified,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("escriba-storage-{name}-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn ids_validos_e_invalidos() {
        assert!(valid_id("123e4567-e89b-12d3-a456-426614174000"));
        assert!(valid_id("Abc-123"));
        assert!(!valid_id(""));
        assert!(!valid_id("../x"));
        assert!(!valid_id("a/b"));
        assert!(!valid_id("a\\b"));
        assert!(!valid_id("a.json"));
        assert!(!valid_id("C:evil"));
        assert!(!valid_id(&"a".repeat(65)));
    }

    #[test]
    fn tipos_validos() {
        assert_eq!(kind_dir("job").unwrap(), "jobs");
        assert_eq!(kind_dir("history").unwrap(), "history");
        assert!(kind_dir("../etc").is_err());
        assert!(kind_dir("").is_err());
    }

    #[test]
    fn rechaza_ids_peligrosos_en_todas_las_operaciones() {
        let dir = temp_dir("ids");
        assert!(write_atomic(&dir, "../fuera", "x").is_err());
        assert!(read_in(&dir, "a/b").is_err());
        assert!(delete_in(&dir, "..").is_err());
        assert!(!dir.parent().unwrap().join("fuera.json").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn escribe_lee_lista_y_borra() {
        let dir = temp_dir("crud");
        assert_eq!(read_in(&dir, "a1").unwrap(), None);
        write_atomic(&dir, "a1", r#"{"v":1}"#).unwrap();
        write_atomic(&dir, "b2", r#"{"v":2}"#).unwrap();
        assert_eq!(read_in(&dir, "a1").unwrap().as_deref(), Some(r#"{"v":1}"#));
        assert_eq!(list_in(&dir).unwrap(), vec!["a1", "b2"]);
        delete_in(&dir, "a1").unwrap();
        delete_in(&dir, "a1").unwrap(); // borrar lo inexistente no es error
        assert_eq!(list_in(&dir).unwrap(), vec!["b2"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn escritura_atomica_reemplaza_y_no_deja_tmp() {
        let dir = temp_dir("atomica");
        write_atomic(&dir, "x", "viejo").unwrap();
        write_atomic(&dir, "x", "nuevo").unwrap();
        assert_eq!(read_in(&dir, "x").unwrap().as_deref(), Some("nuevo"));
        assert!(!dir.join("x.json.tmp").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn un_tmp_huerfano_no_afecta_al_archivo_ni_al_listado() {
        // Simula un apagado a mitad de escritura: queda un .tmp a medias y el JSON anterior intacto.
        let dir = temp_dir("huerfano");
        write_atomic(&dir, "x", "completo").unwrap();
        fs::write(dir.join("x.json.tmp"), "{ a medias").unwrap();
        assert_eq!(read_in(&dir, "x").unwrap().as_deref(), Some("completo"));
        assert_eq!(list_in(&dir).unwrap(), vec!["x"]);
        // La siguiente escritura sobrescribe el .tmp huérfano y funciona.
        write_atomic(&dir, "x", "nuevo").unwrap();
        assert_eq!(read_in(&dir, "x").unwrap().as_deref(), Some("nuevo"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn huella_de_archivo() {
        let dir = temp_dir("huella");
        let f = dir.join("a.bin");
        fs::write(&f, [0u8; 10]).unwrap();
        let fp = file_fingerprint(f.to_string_lossy().into_owned())
            .unwrap()
            .unwrap();
        assert_eq!(fp.size, 10);
        assert!(fp.last_modified > 0);
        assert!(
            file_fingerprint(dir.to_string_lossy().into_owned())
                .unwrap()
                .is_none()
        );
        assert!(
            file_fingerprint(dir.join("no.bin").to_string_lossy().into_owned())
                .unwrap()
                .is_none()
        );
        fs::remove_dir_all(&dir).unwrap();
    }
}
