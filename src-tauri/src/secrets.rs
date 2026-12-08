//! Secretos (claves de los servicios en la nube) guardados en el llavero del sistema:
//! Administrador de credenciales en Windows, Llavero en macOS, Secret Service en Linux.
//!
//! Solo se aceptan los nombres de una lista blanca: así la interfaz web no puede usar estos
//! comandos para leer o escribir entradas arbitrarias del llavero.

use keyring::Entry;

/// Servicio bajo el que se guardan las entradas en el llavero.
const SERVICE: &str = "escriba";

/// Nombres permitidos (los mismos que usa la interfaz).
const ALLOWED: [&str; 3] = ["groqApiKey", "cloudflareToken", "geminiApiKey"];

/// Nombre solo para la prueba real con el llavero (no existe fuera de los tests).
#[cfg(test)]
const TEST_NAME: &str = "__prueba_llavero__";

fn is_allowed(name: &str) -> bool {
    ALLOWED.contains(&name) || {
        #[cfg(test)]
        {
            name == TEST_NAME
        }
        #[cfg(not(test))]
        {
            false
        }
    }
}

fn validate(name: &str) -> Result<(), String> {
    if is_allowed(name) {
        Ok(())
    } else {
        Err(format!("Nombre de secreto no permitido: «{name}»."))
    }
}

fn entry(name: &str) -> Result<Entry, String> {
    validate(name)?;
    Entry::new(SERVICE, name)
        .map_err(|e| format!("No se pudo acceder al almacén seguro del sistema: {e}"))
}

fn get(name: &str) -> Result<Option<String>, String> {
    match entry(name)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!(
            "No se pudo leer del almacén seguro del sistema: {e}"
        )),
    }
}

fn set(name: &str, value: &str) -> Result<(), String> {
    entry(name)?
        .set_password(value)
        .map_err(|e| format!("No se pudo guardar en el almacén seguro del sistema: {e}"))
}

fn delete(name: &str) -> Result<(), String> {
    match entry(name)?.delete_credential() {
        // Borrar algo que no existe no es un error.
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!(
            "No se pudo borrar del almacén seguro del sistema: {e}"
        )),
    }
}

/// Lee un secreto. `None` si no existe.
#[tauri::command]
pub fn secret_get(name: String) -> Result<Option<String>, String> {
    get(&name)
}

/// Guarda (o reemplaza) un secreto.
#[tauri::command]
pub fn secret_set(name: String, value: String) -> Result<(), String> {
    set(&name, &value)
}

/// Borra un secreto. No falla si no existía.
#[tauri::command]
pub fn secret_delete(name: String) -> Result<(), String> {
    delete(&name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acepta_solo_los_nombres_de_la_lista_blanca() {
        for n in ALLOWED {
            assert!(validate(n).is_ok(), "{n} debería estar permitido");
        }
        for n in [
            "",
            "otro",
            "GROQAPIKEY",
            "groqApiKey ",
            "../groqApiKey",
            "cloudflareAccountId",
        ] {
            assert!(validate(n).is_err(), "«{n}» debería rechazarse");
        }
    }

    #[test]
    fn los_comandos_rechazan_nombres_no_permitidos() {
        assert!(secret_get("x".into()).is_err());
        assert!(secret_set("x".into(), "v".into()).is_err());
        assert!(secret_delete("x".into()).is_err());
    }

    /// Prueba real contra el llavero del sistema:
    /// `cargo test llavero_real -- --ignored --nocapture`. No deja entradas al terminar.
    #[test]
    #[ignore = "usa el llavero real del sistema"]
    fn llavero_real_set_get_delete() {
        delete(TEST_NAME).unwrap();
        assert_eq!(get(TEST_NAME).unwrap(), None);
        set(TEST_NAME, "valor-de-prueba-ñ").unwrap();
        assert_eq!(
            get(TEST_NAME).unwrap().as_deref(),
            Some("valor-de-prueba-ñ")
        );
        set(TEST_NAME, "otro").unwrap();
        assert_eq!(get(TEST_NAME).unwrap().as_deref(), Some("otro"));
        delete(TEST_NAME).unwrap();
        assert_eq!(get(TEST_NAME).unwrap(), None);
        // Borrar de nuevo no falla.
        delete(TEST_NAME).unwrap();
    }
}
