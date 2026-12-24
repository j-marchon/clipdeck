# ClipDeck

A clip manager for NVIDIA ShadowPlay on Windows. See every clip at once, flick through them with the keyboard, trim them, and paste them into a chat at a size it accepts. No account, no uploads.

- **Gallery** sorted by date, with games, favorites, dates and search as filters
- **Player** that opens the next clip at once, with a key for everything
- **Trim and cut** without leaving the player, as a new clip or in place of the original
- **Share**: fits clips into 10, 20, 50 or 100 MB, or your own limit, and copies the files to the clipboard
- **The folder is the library**: games are its subfolders, and deleted or replaced clips go to the Recycle Bin

## Install

Download `ClipDeck_x.y.z_x64-setup.exe` from the [latest release](https://github.com/j-marchon/clipdeck/releases/latest) and run it. It needs 64-bit Windows 10 or 11, no administrator rights, and nothing else: ffmpeg is included.

The installer isn't signed, so Windows may say it protected your PC. Choose **More info**, then **Run anyway**.

## Build

With [Node.js](https://nodejs.org) and [Rust](https://rustup.rs) (and the Visual Studio C++ Build Tools it asks for):

```
git clone https://github.com/j-marchon/clipdeck.git
cd clipdeck
npm install
npm run release
```

The installer lands in `src-tauri/target/release/bundle/nsis`. `npm run app` starts a development copy. `npm test` runs the tests, which need [ffmpeg](https://ffmpeg.org) on the PATH.

## Where data lives

| What | Where |
| --- | --- |
| Settings and favorites | `%APPDATA%\app.clipdeck\state.json` |
| Pictures, icons and shared copies | `%LOCALAPPDATA%\app.clipdeck\cache` |

Built with [Tauri](https://tauri.app) and React. The font is [Archivo](https://github.com/Omnibus-Type/Archivo), under the SIL Open Font License.

The installer includes [FFmpeg](https://ffmpeg.org) 7.1.1 (the "essentials" build by [Gyan Doshi](https://www.gyan.dev/ffmpeg/builds/)), a separate program under the GPLv3. Its source is at [FFmpeg/FFmpeg](https://github.com/FFmpeg/FFmpeg/tree/n7.1.1).
