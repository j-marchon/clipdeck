# Product

ClipDeck is a clip manager for NVIDIA ShadowPlay on Windows. It does not record.

## Users

People who save a lot of game clips with ShadowPlay and want to find the good ones, tidy them and send them to friends.

## Purpose

See every clip at once, flick through them with the keyboard, cut them down, and paste them into a chat at a size it accepts. Medal's convenience, without the account, the uploads or the weight.

## Principles

1. Fast first: the gallery opens at once and the next clip plays at once.
2. The folder is the library. Games are its subfolders, and ClipDeck keeps no copies or database of clips.
3. Never lose a clip: deleted and replaced files go to the Recycle Bin, and an edit is finished before it takes the original's place.
4. No duplicates by surprise: an edit asks whether to replace or make a new clip, or follows the choice in Settings.
5. Trim and cut only. It is not a video editor.
6. Everything stays on the computer.

## Constraints

- Sharing makes a file that fits the chosen size and puts it on the clipboard. There are no links and no uploads.
- Needs ffmpeg on the PATH.
- Overlays such as RivaTuner can crash WebView2; `survive_crashes` in `src-tauri/src/main.rs` restarts it.
