//! Game icons this PC already has: Steam's cache first, then the exe of a game Windows remembers. Nothing is looked up online.
use std::{
    collections::{HashMap, HashSet},
    fs,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
};
use winreg::{enums::HKEY_CURRENT_USER, RegKey};

/// "Assassin's Creed  Unity" and "ASSASSIN'S CREED® Unity" are the same game.
fn plain(name: &str) -> String {
    name.chars().filter(char::is_ascii_alphanumeric).collect::<String>().to_ascii_lowercase()
}

/// Reads (app id, name) pairs out of Steam's app info. The file lists its field names once ("appinfo", "appid",
/// "common", ...) and then uses their positions. An app is: 02 <appid> <id> · 00 <common> · then 01 <field> <text> 00, repeated.
fn steam_names(bytes: &[u8]) -> Vec<(u32, String)> {
    const FIELDS: &[u8] = b"appinfo\0appid\0common\0";
    let Some(table) = bytes.windows(FIELDS.len()).position(|w| w == FIELDS) else { return vec![] };
    let Some(name) = bytes[table..].split(|b| *b == 0).position(|f| f == b"name") else { return vec![] };
    let mut out = vec![];
    for (i, w) in bytes.windows(14).enumerate() {
        if w[..5] != [2, 1, 0, 0, 0] || w[9..] != [0, 2, 0, 0, 0] {
            continue;
        }
        let mut rest = &bytes[i + 14..];
        while let [1, a, b, c, d, text @ ..] = rest {
            let Some(end) = text.iter().position(|b| *b == 0) else { break };
            if u32::from_le_bytes([*a, *b, *c, *d]) as usize == name {
                out.push((u32::from_le_bytes([w[5], w[6], w[7], w[8]]), String::from_utf8_lossy(&text[..end]).into_owned()));
                break;
            }
            rest = &text[end + 1..];
        }
    }
    out
}

/// The small square icon is the one picture named after its hash.
fn steam_icon(steam: &Path, id: u32) -> Option<PathBuf> {
    fs::read_dir(steam.join("appcache/librarycache").join(id.to_string())).ok()?.flatten().map(|e| e.path()).find(|p| {
        p.extension().is_some_and(|e| e == "jpg") && p.file_stem().is_some_and(|s| s.len() == 40)
    })
}

fn steam_icons(wanted: &HashSet<String>) -> HashMap<String, PathBuf> {
    let mut icons = HashMap::new();
    let Ok(steam) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(r"Software\Valve\Steam").and_then(|k| k.get_value::<String, _>("SteamPath")) else { return icons };
    let steam = PathBuf::from(steam);
    let cache = steam.join("appcache");
    // one file in older versions of Steam, a folder of them now
    let files = fs::read_dir(cache.join("appinfo")).into_iter().flatten().flatten().map(|e| e.path()).chain([cache.join("appinfo.vdf")]);
    for (id, name) in files.filter_map(|f| fs::read(f).ok()).flat_map(|b| steam_names(&b)) {
        let name = plain(&name);
        if !wanted.contains(&name) || icons.contains_key(&name) {
            continue;
        }
        if let Some(icon) = steam_icon(&steam, id) {
            icons.insert(name, icon);
        }
    }
    icons
}

/// Games Windows has seen running, still installed.
fn played() -> Vec<PathBuf> {
    let Ok(list) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(r"System\GameConfigStore\Children") else { return vec![] };
    list.enum_keys().flatten().filter_map(|k| list.open_subkey(k).ok()?.get_value::<String, _>("MatchedExeFullPath").ok()).map(PathBuf::from).filter(|p| p.is_file()).collect()
}

fn exe_icon(exe: &Path, png: &Path) -> Option<()> {
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    Command::new("powershell")
        .args(["-NoProfile", "-Command", "Add-Type -AssemblyName System.Drawing; [Drawing.Icon]::ExtractAssociatedIcon($env:CLIPDECK_EXE).ToBitmap().Save($env:CLIPDECK_PNG)"])
        .env("CLIPDECK_EXE", exe)
        .env("CLIPDECK_PNG", png)
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .ok()?;
    png.is_file().then_some(())
}

/// What Steam may call the game: ShadowPlay doesn't always use the same name.
fn steam_calls(name: &str) -> [String; 2] {
    let other = match name {
        "overwatch2" => "overwatch".into(),
        "residentevil2biohazard2" => "residentevil2".into(),
        _ => format!("{name}demo"),
    };
    [name.into(), other]
}

pub fn find(games: Vec<String>, dir: &Path) -> HashMap<String, PathBuf> {
    let games: Vec<_> = games.into_iter().map(|g| (plain(&g), g)).filter(|(name, _)| !name.is_empty()).collect();
    let steam = steam_icons(&games.iter().flat_map(|(name, _)| steam_calls(name)).collect());
    let exes = played();
    games.into_iter().filter_map(|(name, game)| {
        let icon = steam_calls(&name).iter().find_map(|n| steam.get(n).cloned()).or_else(|| {
            let png = dir.join(format!("{name}.png"));
            if !png.is_file() {
                let exe = exes.iter().find(|p| p.with_extension("").iter().any(|part| plain(&part.to_string_lossy()) == name))?;
                exe_icon(exe, &png)?;
            }
            Some(png)
        })?;
        Some((game, icon))
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_steam_names() {
        let mut b = b"junk\0appinfo\0appid\0common\0clienticon\0name\0type\0junk\x02\x01\0\0\0".to_vec();
        b.extend(730u32.to_le_bytes());
        b.extend(b"\0\x02\0\0\0\x01\x03\0\0\0c520\0\x01\x04\0\0\0Counter-Strike 2\0\x01\x05\0\0\0game\0");
        assert_eq!(steam_names(&b), [(730, "Counter-Strike 2".to_string())]);
        assert_eq!(plain("Counter-strike 2"), plain("Counter-Strike 2™"));
    }
}
