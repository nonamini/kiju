use std::path::Path;

fn main() {
    println!("cargo:rustc-check-cfg=cfg(has_embedded_nnue_v3)");
    println!("cargo:rerun-if-changed=assets/kiju_v3.kiju-nnue");
    println!("cargo:rerun-if-env-changed=KIJU_EMBED_NNUE_PATH");

    if let Ok(custom_path) = std::env::var("KIJU_EMBED_NNUE_PATH") {
        let p = Path::new(&custom_path);
        if p.is_file() {
            println!("cargo:rustc-cfg=has_embedded_nnue_v3");
            println!("cargo:rustc-env=KIJU_RESOLVED_NNUE_PATH={}", p.display());
            return;
        }
    }

    let default_asset = Path::new("assets/kiju_v3.kiju-nnue");
    if default_asset.is_file() {
        let abs = std::fs::canonicalize(default_asset).unwrap_or_else(|_| default_asset.to_path_buf());
        println!("cargo:rustc-cfg=has_embedded_nnue_v3");
        println!("cargo:rustc-env=KIJU_RESOLVED_NNUE_PATH={}", abs.display());
    }
}
