#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod icons;
mod media;

use media::{Job, Meta, Segment};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    hash::{DefaultHasher, Hash, Hasher},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};
use tauri_plugin_dialog::DialogExt;

const VIDEO: [&str; 4] = ["mp4", "mkv", "mov", "webm"];

struct Deck {
    state_file: PathBuf,
    cache: PathBuf,
    meta: Mutex<HashMap<String, Meta>>,
    job: Job,
    busy: Mutex<()>,
}

#[derive(Serialize)]
struct Clip {
    path: String,
    name: String,
    game: String,
    size: u64,
    modified: u64,
    key: String,
    meta: Option<Meta>,
}

/// ShadowPlay sorts clips into one folder per game. Medal, when its folder is inside, uses Medal\Clips\<game>.
fn game_of(relative: &Path) -> String {
    let parts: Vec<_> = relative.parent().into_iter().flatten().map(|p| p.to_string_lossy()).collect();
    match parts.as_slice() {
        [_, clips, game, ..] if clips == "Clips" => game.to_string(),
        [game, ..] => game.to_string(),
        [] => "Other".into(),
    }
}

fn walk(root: &Path, dir: &Path, out: &mut Vec<Clip>) {
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        let (path, Ok(info)) = (entry.path(), entry.metadata()) else { continue };
        if info.is_dir() {
            walk(root, &path, out);
            continue;
        }
        let name = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
        let video = path.extension().is_some_and(|e| VIDEO.iter().any(|v| e.eq_ignore_ascii_case(v)));
        if !video || info.len() == 0 || name.ends_with(media::TEMP_MARK) {
            continue;
        }
        let modified = info.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).unwrap_or_default().as_millis() as u64;
        let mut h = DefaultHasher::new();
        (&path, info.len(), modified).hash(&mut h);
        out.push(Clip {
            game: game_of(path.strip_prefix(root).unwrap_or(&path)),
            path: path.to_string_lossy().into_owned(),
            name,
            size: info.len(),
            modified,
            key: format!("{:016x}", h.finish()),
            meta: None,
        });
    }
}

/// Where ShadowPlay saves, from its own settings; the Videos folder otherwise.
fn default_folder(app: &AppHandle) -> Option<PathBuf> {
    let shadowplay = || {
        let key = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
            .open_subkey(r"Software\NVIDIA Corporation\Global\ShadowPlay\NVSPCAPS")
            .ok()?;
        let raw = key.get_raw_value("DefaultPathW").ok()?.bytes;
        let wide: Vec<u16> = raw.chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]])).take_while(|c| *c != 0).collect();
        Some(PathBuf::from(String::from_utf16(&wide).ok()?)).filter(|p| p.is_dir())
    };
    shadowplay().or_else(|| app.path().video_dir().ok())
}

/// Writes beside the file first, so a crash never leaves half of it.
fn write_whole(file: &Path, bytes: &[u8]) -> Result<(), String> {
    let tmp = file.with_extension("tmp");
    fs::write(&tmp, bytes).and_then(|_| fs::rename(&tmp, file)).map_err(|e| e.to_string())
}

impl Deck {
    fn save_meta(&self) {
        let _ = write_whole(&self.cache.join("meta.json"), &serde_json::to_vec(&*self.meta.lock().unwrap()).unwrap());
    }
    fn info(&self, path: &Path, key: &str) -> Result<Meta, String> {
        let jpg = self.cache.join("thumbs").join(format!("{key}.jpg"));
        if let Some(m) = self.meta.lock().unwrap().get(key).filter(|_| jpg.exists()) {
            return Ok(m.clone());
        }
        let m = media::thumbnail(path, &jpg)?;
        let mut all = self.meta.lock().unwrap();
        all.insert(key.into(), m.clone());
        let save = all.len() % 50 == 0;
        drop(all);
        if save {
            self.save_meta();
        }
        Ok(m)
    }
}

#[tauri::command(async)]
fn boot(app: AppHandle, deck: State<Deck>) -> Value {
    let state = fs::read(&deck.state_file).ok().and_then(|b| {
        serde_json::from_slice::<Value>(&b).map_err(|_| fs::rename(&deck.state_file, deck.state_file.with_extension("broken.json"))).ok()
    });
    json!({
        "state": state,
        "defaultFolder": default_folder(&app),
        "thumbs": deck.cache.join("thumbs"),
        "ffmpeg": media::available(),
    })
}

#[tauri::command(async)]
fn save_state(deck: State<Deck>, state: Value) -> Result<(), String> {
    write_whole(&deck.state_file, &serde_json::to_vec_pretty(&state).unwrap())
}

#[tauri::command(async)]
fn has_ffmpeg() -> bool {
    media::available()
}

#[tauri::command(async)]
fn scan(app: AppHandle, deck: State<Deck>, folder: PathBuf) -> Result<Vec<Clip>, String> {
    if !folder.is_dir() {
        return Err(format!("Can't open {}", folder.display()));
    }
    app.asset_protocol_scope().allow_directory(&folder, true).map_err(|e| e.to_string())?;
    let mut clips = vec![];
    walk(&folder, &folder, &mut clips);
    let meta = deck.meta.lock().unwrap();
    clips.iter_mut().for_each(|c| c.meta = meta.get(&c.key).cloned());
    clips.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| a.path.cmp(&b.path)));
    Ok(clips)
}

/// Game name to its icon, for the games that have one on this PC.
#[tauri::command(async)]
fn icons(app: AppHandle, deck: State<Deck>, games: Vec<String>) -> HashMap<String, PathBuf> {
    let mut found = icons::find(games, &deck.cache.join("icons"));
    found.retain(|_, icon| app.asset_protocol_scope().allow_file(icon).is_ok());
    found
}

#[tauri::command(async)]
fn thumb(deck: State<Deck>, path: PathBuf, key: String) -> Result<Meta, String> {
    deck.info(&path, &key)
}

#[tauri::command(async)]
fn export(app: AppHandle, deck: State<Deck>, path: PathBuf, key: String, segments: Vec<Segment>, replace: bool) -> Result<PathBuf, String> {
    let _one = deck.busy.try_lock().map_err(|_| "Still working on the last one")?;
    deck.job.reset();
    let meta = deck.info(&path, &key)?;
    media::export(&deck.job, &path, &meta, &segments, replace, &|p| {
        let _ = app.emit("progress", p);
    })
}

#[derive(serde::Deserialize)]
struct ShareItem {
    path: PathBuf,
    key: String,
    segments: Option<Vec<Segment>>,
}

/// Makes every clip fit in `megabytes`, then puts the files on the clipboard, ready to paste into a chat.
#[tauri::command(async)]
fn share(app: AppHandle, deck: State<Deck>, items: Vec<ShareItem>, megabytes: f64) -> Result<Vec<String>, String> {
    let _one = deck.busy.try_lock().map_err(|_| "Still working on the last one")?;
    deck.job.reset();
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis();
    let count = items.len() as f64;
    let mut files = vec![];
    for (i, item) in items.iter().enumerate() {
        let meta = deck.info(&item.path, &item.key)?;
        let dir = deck.cache.join("share").join(format!("{stamp}-{i}"));
        let file = media::shrink(&deck.job, &item.path, &meta, item.segments.as_deref(), (megabytes * 1e6) as u64, &dir, &|p| {
            let _ = app.emit("progress", (i as f64 + p) / count);
        })?;
        files.push(file.to_string_lossy().into_owned());
    }
    copy_files(files.clone())?;
    Ok(files)
}

#[tauri::command(async)]
fn copy_files(files: Vec<String>) -> Result<(), String> {
    let _open = clipboard_win::Clipboard::new_attempts(10).map_err(|e| e.to_string())?;
    clipboard_win::raw::set_file_list_with(&files, clipboard_win::options::DoClear).map_err(|e| e.to_string())
}

#[tauri::command]
fn cancel(deck: State<Deck>) {
    deck.job.cancel();
}

/// Moves clips to the Recycle Bin. Returns the ones that are gone, so a failure halfway is shown truthfully.
#[tauri::command(async)]
fn delete(paths: Vec<PathBuf>) -> (Vec<PathBuf>, Option<String>) {
    let mut gone = vec![];
    for p in paths {
        match media::recycle(&p) {
            Ok(()) => gone.push(p),
            Err(e) => return (gone, Some(e)),
        }
    }
    (gone, None)
}

#[tauri::command(async)]
fn reveal(path: String) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("explorer").raw_arg(format!("/select,\"{path}\"")).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Shared copies only need to live until they are pasted.
fn clean_shares(dir: &Path) {
    for d in fs::read_dir(dir).into_iter().flatten().flatten() {
        let old = d.metadata().and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().unwrap_or_default() > Duration::from_secs(86_400));
        if old {
            let _ = fs::remove_dir_all(d.path());
        }
    }
}

/// Overlays that hook into every program (RivaTuner) can crash WebView2 when it loads its video decoders, which leaves an empty window.
fn survive_crashes(app: AppHandle, view: tauri::webview::PlatformWebview) -> windows_core::Result<()> {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, ProcessFailedEventHandler};
    const TRIES: &str = "CLIPDECK_RESTARTS";
    let started = Instant::now();
    let handler = ProcessFailedEventHandler::create(Box::new(move |page, args| {
        let (Some(page), Some(args)) = (page, args) else { return Ok(()) };
        let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
        unsafe { args.ProcessFailedKind(&mut kind)? };
        match kind {
            COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => unsafe { page.Reload()? },
            COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => {
                // only crashes in a row count; the new process inherits the number
                let tries = if started.elapsed() > Duration::from_secs(60) { 0 } else { std::env::var(TRIES).ok().and_then(|n| n.parse().ok()).unwrap_or(0) };
                if tries < 3 {
                    std::env::set_var(TRIES, (tries + 1).to_string());
                    app.request_restart();
                } else {
                    let quit = app.clone();
                    app.dialog().message("WebView2 keeps crashing. An overlay such as RivaTuner can cause this.").title("ClipDeck").show(move |_| quit.exit(1));
                }
            }
            _ => {}
        }
        Ok(())
    }));
    unsafe { view.controller().CoreWebView2()?.add_ProcessFailed(&handler, &mut 0) }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let config = app.path().app_config_dir()?;
            // shortcut: pictures of deleted clips stay in the cache (~40 KB each), prune if it ever gets big
            let cache = app.path().app_local_data_dir()?.join("cache");
            fs::create_dir_all(&config)?;
            fs::create_dir_all(cache.join("thumbs"))?;
            fs::create_dir_all(cache.join("icons"))?;
            app.asset_protocol_scope().allow_directory(cache.join("thumbs"), false)?;
            clean_shares(&cache.join("share"));
            let meta = fs::read(cache.join("meta.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
            app.manage(Deck { state_file: config.join("state.json"), cache, meta: Mutex::new(meta), job: Job::default(), busy: Mutex::new(()) });
            // only now: the page calls `boot` as soon as it loads, and that needs the state above
            let window = tauri::WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?.build()?;
            let handle = app.handle().clone();
            window.with_webview(move |view| {
                let _ = survive_crashes(handle, view);
            })?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![boot, save_state, has_ffmpeg, scan, icons, thumb, export, share, copy_files, cancel, delete, reveal])
        .build(tauri::generate_context!())
        .expect("ClipDeck could not start")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                let deck = app.state::<Deck>();
                deck.job.cancel();
                let _done = deck.busy.lock(); // a replaced clip may be between the Recycle Bin and its new name
                deck.save_meta();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_games() {
        for (path, game) in [
            (r"Rocket League\a.mp4", "Rocket League"),
            (r"Medal\Clips\Dead by Daylight\a.mp4", "Dead by Daylight"),
            (r"Medal\Edits\a.mp4", "Medal"),
            ("a.mp4", "Other"),
        ] {
            assert_eq!(game_of(Path::new(path)), game);
        }
    }
}
