fn main() {
    // En Windows con Vulkan, `vulkan-1.dll` se carga al primer uso y no al arrancar: así la app
    // inicia aunque el equipo no tenga driver Vulkan (ver `src/vulkan_guard.rs`).
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
        && std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc")
    {
        println!("cargo:rustc-link-arg=/DELAYLOAD:vulkan-1.dll");
        println!("cargo:rustc-link-arg=delayimp.lib");
    }
    tauri_build::build()
}
