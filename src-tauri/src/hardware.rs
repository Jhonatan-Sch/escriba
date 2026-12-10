//! Detección de hardware para recomendar el modelo local.
//!
//! RAM: en Windows se usa `GlobalMemoryStatusEx` por FFI directa (una struct y una función):
//! evita añadir `sysinfo`, que arrastra bastante código para lo único que necesitamos.
//! GPU: se reutiliza la enumeración de ggml de `whisper::pick_gpu_full` (la misma que decide
//! dónde corre el modelo), protegida por `vulkan_guard` (sin driver Vulkan o con
//! `ESCRIBA_FORCE_CPU` ni se toca Vulkan y devuelve `None`).

use serde::Serialize;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub name: String,
    #[serde(rename = "vramMB")]
    pub vram_mb: u64,
    pub dedicated: bool,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HardwareInfo {
    pub cpu_cores: usize,
    #[serde(rename = "ramMB")]
    pub ram_mb: u64,
    pub gpu: Option<GpuInfo>,
    /// `false` si el procesador no tiene AVX2 y compañía: el motor local no se puede usar.
    pub local_engine_supported: bool,
}

#[cfg(windows)]
fn total_ram_mb() -> u64 {
    #[repr(C)]
    struct MemoryStatusEx {
        length: u32,
        memory_load: u32,
        total_phys: u64,
        avail_phys: u64,
        total_page_file: u64,
        avail_page_file: u64,
        total_virtual: u64,
        avail_virtual: u64,
        avail_extended_virtual: u64,
    }
    unsafe extern "system" {
        fn GlobalMemoryStatusEx(buffer: *mut MemoryStatusEx) -> i32;
    }
    let mut st = MemoryStatusEx {
        length: std::mem::size_of::<MemoryStatusEx>() as u32,
        memory_load: 0,
        total_phys: 0,
        avail_phys: 0,
        total_page_file: 0,
        avail_page_file: 0,
        total_virtual: 0,
        avail_virtual: 0,
        avail_extended_virtual: 0,
    };
    // SAFETY: `st` es una MEMORYSTATUSEX válida con `length` rellenado.
    if unsafe { GlobalMemoryStatusEx(&mut st) } != 0 {
        st.total_phys / (1024 * 1024)
    } else {
        0
    }
}

#[cfg(not(windows))]
fn total_ram_mb() -> u64 {
    std::fs::read_to_string("/proc/meminfo")
        .ok()
        .and_then(|s| parse_meminfo_kb(&s))
        .map_or(0, |kb| kb / 1024)
}

/// Lee `MemTotal` (en kB) del contenido de `/proc/meminfo`.
#[cfg_attr(windows, allow(dead_code))]
fn parse_meminfo_kb(s: &str) -> Option<u64> {
    s.lines()
        .find_map(|l| l.strip_prefix("MemTotal:"))?
        .split_whitespace()
        .next()?
        .parse()
        .ok()
}

fn cpu_cores() -> usize {
    match num_cpus::get_physical() {
        0 => num_cpus::get().max(1),
        n => n,
    }
}

fn detect_gpu() -> Option<GpuInfo> {
    // Sin soporte de CPU no se toca ggml (ni siquiera para enumerar GPU).
    if !crate::cpu::cpu_supports_local_engine() || !crate::whisper::gpu_usable() {
        return None;
    }
    crate::whisper::pick_gpu_full().map(|(_, g)| GpuInfo {
        name: g.name,
        vram_mb: g.vram_mb,
        dedicated: g.dedicated,
    })
}

/// Hardware detectado (bloqueante: enumerar GPU inicializa Vulkan).
pub fn detect() -> HardwareInfo {
    HardwareInfo {
        cpu_cores: cpu_cores(),
        ram_mb: total_ram_mb(),
        gpu: detect_gpu(),
        local_engine_supported: crate::cpu::cpu_supports_local_engine(),
    }
}

#[tauri::command]
pub async fn hardware_info() -> Result<HardwareInfo, String> {
    tauri::async_runtime::spawn_blocking(detect)
        .await
        .map_err(|e| format!("No se pudo detectar el hardware: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializa_en_camel_case() {
        let hw = HardwareInfo {
            cpu_cores: 4,
            ram_mb: 8000,
            gpu: Some(GpuInfo {
                name: "X".into(),
                vram_mb: 4096,
                dedicated: true,
            }),
            local_engine_supported: true,
        };
        let v = serde_json::to_value(&hw).unwrap();
        assert_eq!(v["cpuCores"], 4);
        assert_eq!(v["ramMB"], 8000);
        assert_eq!(v["localEngineSupported"], true);
        assert_eq!(v["gpu"]["vramMB"], 4096);
        assert_eq!(v["gpu"]["dedicated"], true);
        let none = serde_json::to_value(HardwareInfo { gpu: None, ..hw }).unwrap();
        assert!(none["gpu"].is_null());
    }

    #[test]
    fn parsea_meminfo() {
        assert_eq!(
            parse_meminfo_kb("MemFree: 1 kB\nMemTotal:       8000000 kB\n"),
            Some(8_000_000)
        );
        assert_eq!(parse_meminfo_kb("nada"), None);
    }

    #[test]
    fn detecta_ram_y_nucleos() {
        assert!(cpu_cores() >= 1);
        assert!(total_ram_mb() > 0);
    }
}
