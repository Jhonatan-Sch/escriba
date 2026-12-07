//! Protección frente a equipos sin Vulkan (solo Windows, build con GPU).
//!
//! ggml-vulkan enlaza `vulkan-1.dll` de forma directa. Si el equipo no tiene el loader de
//! Vulkan (instalado con los drivers de la GPU), un enlace normal haría que Windows se negara
//! a arrancar el exe. Por eso `build.rs` pide `/DELAYLOAD:vulkan-1.dll`: la DLL se carga en la
//! primera llamada a Vulkan, no al iniciar. Y como ggml inicializa su registro de backends
//! (que toca Vulkan) incluso al cargar un modelo solo para CPU, aquí definimos además el
//! gancho de fallo del delay-load: si `vulkan-1.dll` no existe, las funciones de Vulkan pasan
//! a ser stubs que devuelven error y ggml simplemente descarta el backend.
//!
//! `ESCRIBA_FORCE_CPU=1` fuerza ese mismo camino (sin tocar jamás el Vulkan real): sirve para
//! diagnosticar y para probar la mitigación sin desinstalar drivers.

use std::ffi::{CStr, c_char, c_void};

type Hmodule = *mut c_void;
type Farproc = *mut c_void;

unsafe extern "system" {
    fn LoadLibraryW(name: *const u16) -> Hmodule;
    fn GetModuleHandleW(name: *const u16) -> Hmodule;
    fn GetProcAddress(module: Hmodule, name: *const c_char) -> Farproc;
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// ¿Se pidió forzar CPU por entorno?
pub fn force_cpu() -> bool {
    std::env::var_os("ESCRIBA_FORCE_CPU").is_some_and(|v| v != "0" && !v.is_empty())
}

/// ¿Hay un loader de Vulkan utilizable (y no se fuerza CPU)?
pub fn vulkan_available() -> bool {
    if force_cpu() {
        return false;
    }
    // SAFETY: llamadas FFI simples con cadenas terminadas en nulo vivas durante la llamada.
    unsafe {
        let h = LoadLibraryW(wide("vulkan-1.dll").as_ptr());
        !h.is_null() && !GetProcAddress(h, c"vkGetInstanceProcAddr".as_ptr()).is_null()
    }
}

// ---------------------------------------------------------------- delay-load

/// Parte inicial de `DelayLoadInfo` (delayimp.h) que necesitamos leer.
#[repr(C)]
pub struct DelayLoadInfo {
    cb: u32,
    pidd: *const c_void,
    ppfn: *mut Farproc,
    sz_dll: *const c_char,
    // DelayLoadProc: fImportByName (BOOL) + unión (nombre u ordinal).
    f_import_by_name: i32,
    sz_proc_name: *const c_char,
}

const DLI_NOTE_PRE_LOAD_LIBRARY: u32 = 1;
const DLI_FAIL_LOAD_LIB: u32 = 4;
const DLI_FAIL_GET_PROC: u32 = 5;

/// Stub de cualquier función de Vulkan: `VK_ERROR_INITIALIZATION_FAILED`.
unsafe extern "system" fn vk_stub_error() -> i32 {
    -3
}

/// Stub de `vkGetInstanceProcAddr`/`vkGetDeviceProcAddr`: "función inexistente".
unsafe extern "system" fn vk_stub_null() -> *mut c_void {
    std::ptr::null_mut()
}

type DliHook = unsafe extern "system" fn(u32, *const DelayLoadInfo) -> Farproc;

unsafe fn is_vulkan_dll(info: &DelayLoadInfo) -> bool {
    // SAFETY: `sz_dll` apunta a una cadena C válida durante el callback.
    !info.sz_dll.is_null()
        && unsafe { CStr::from_ptr(info.sz_dll) }
            .to_bytes()
            .eq_ignore_ascii_case(b"vulkan-1.dll")
}

unsafe extern "system" fn delay_hook(event: u32, info: *const DelayLoadInfo) -> Farproc {
    // SAFETY: Windows pasa un `DelayLoadInfo` válido durante la llamada.
    let Some(info) = (unsafe { info.as_ref() }) else {
        return std::ptr::null_mut();
    };
    if !unsafe { is_vulkan_dll(info) } {
        return std::ptr::null_mut();
    }
    // Un módulo cualquiera que sí existe: así el siguiente `GetProcAddress` falla limpiamente
    // y entra en `DLI_FAIL_GET_PROC`, donde servimos los stubs.
    let kernel32 = || unsafe { GetModuleHandleW(wide("kernel32.dll").as_ptr()) };
    match event {
        DLI_NOTE_PRE_LOAD_LIBRARY if force_cpu() => kernel32(),
        DLI_FAIL_LOAD_LIB => kernel32(),
        DLI_FAIL_GET_PROC => {
            let name = if info.f_import_by_name != 0 && !info.sz_proc_name.is_null() {
                unsafe { CStr::from_ptr(info.sz_proc_name) }.to_bytes()
            } else {
                b""
            };
            if name == b"vkGetInstanceProcAddr" || name == b"vkGetDeviceProcAddr" {
                vk_stub_null as *const () as Farproc
            } else {
                vk_stub_error as *const () as Farproc
            }
        }
        _ => std::ptr::null_mut(),
    }
}

// Símbolos que consulta `delayimp.lib`. Deben existir con estos nombres exactos.
#[unsafe(no_mangle)]
#[used]
pub static __pfnDliNotifyHook2: Option<DliHook> = Some(delay_hook);
#[unsafe(no_mangle)]
#[used]
pub static __pfnDliFailureHook2: Option<DliHook> = Some(delay_hook);
