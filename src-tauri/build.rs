fn main() {
    println!("cargo:rerun-if-changed=icons"); // or a new icon never reaches the exe
    tauri_build::build()
}
