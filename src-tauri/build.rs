fn main() {
    let target_os = std::env::var("CARGO_CFG_TARGET_OS").expect("Cargo target OS");
    let target_env = std::env::var("CARGO_CFG_TARGET_ENV").expect("Cargo target environment");
    if target_os == "windows" && target_env == "msvc" {
        println!("cargo:rerun-if-changed=icons/icon.ico");
        // Tauri's resource manifest is otherwise only linked into binary targets.
        // The library test runner also imports TaskDialogIndirect from Common Controls v6.
        let attributes = tauri_build::Attributes::new()
            .windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest());
        tauri_build::try_build(attributes).expect("failed to run Tauri build script");
        println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
        println!(
            "cargo:rustc-link-arg=/MANIFESTDEPENDENCY:type='win32' name='Microsoft.Windows.Common-Controls' version='6.0.0.0' processorArchitecture='*' publicKeyToken='6595b64144ccf1df' language='*'"
        );
    } else {
        tauri_build::build();
    }
}
