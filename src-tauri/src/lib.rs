/// The game lives entirely in the web view. Native extras (share sheet, back button, immersive
/// mode) are Android-only and sit in `gen/android/app/src/main/java/com/neversawit/game`.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Never Saw It");
}
