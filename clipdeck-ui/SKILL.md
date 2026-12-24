---
name: clipdeck-ui
description: ClipDeck's own look, the projection booth (black dark mode, film, sparing NVIDIA green highlights), and its rules for motion, layout, keyboard and copy. Use before changing any ClipDeck screen, component, stylesheet, icon or animation.
---

# ClipDeck UI: the projection booth

ClipDeck is one desktop window (Tauri, 1360×820, down to 820×560). You are in a black room, and **the gallery is the film** running through it. Read `PRODUCT.md` beside this file for who it is for.

1. **Find the existing pattern** before writing markup. `src/ui.jsx` has Button, IconButton, Segmented, ToggleRow, Modal, Progress and Logo; every style and token is in `src/index.css`.
2. **Apply the rules below** to every element you touch.
3. **Look at it** at 1360×820 and 900×600: `npm run app`. Hover it, reach it by keyboard, and check it with animations off.
4. **Test**: `npm test`, and `cargo test` in `src-tauri`.

## The film motifs
Each one means something. Reuse them for that meaning; do not add them as decoration.
- **Background**: one solid `--nv-bg`. No gradient, grain or pictures.
- **Sprocket holes**: the edges of something that runs, the gallery and the trim strip. They scroll with it.
- **In and out marks `[ ]`**: this clip. They close on the card you point at, focus or select, sit at both ends of a trim, and stand empty when there are no clips.
- **Film leader** (`Progress`): work in progress. The hand sweeps to the value, or keeps turning without one.
- **Film pieces**: a trim. A piece that is cut out drops off the strip.
- **Lights down**: the player dims the room, and the clip's own colours glow around it (`.halo`).

## Green is a highlight
- **Surfaces are neutral**: glass, lines, text and film are greys with no tint. Green is a spare highlight: it only marks what is lit.
- `--nv-accent` `#76b900` fills. `--nv-lit` `#b4f03a` is the same light on text, icons and lines. Text on a green fill is `--nv-on-accent`, never white.
- **Lit** means on, chosen, pointed at, in progress or the main action. Only lit things are green or glow, and the glow is small. At rest, only the logo and Play are lit: All clips, Any date and All games are chosen in grey, because nothing is filtered.
- One filled green button per view. Chosen things use `--nv-accent-soft` with `--nv-lit` text. Large areas are never green: a trim piece is grey film with a green edge.
- Delete is `--nv-danger` text on a grey button. The clips bring the other colours.

## Glass
- `--nv-bg` is pure black (the window uses it too: `tauri.conf.json`). Things that float are glass: `--nv-glass`, or `--nv-pane` where text must stay readable over anything, always with a blur and `--nv-edge`, the light along the top.
- Glass that clips scroll under is at least 75% solid.
- A group sits on exactly one frame (`nv-block`); rows inside it are split by hairlines.
- Text: `--nv-ink` for content, `--nv-muted` for secondary, `--nv-faint` for hints and counts.

## Type, gaps and corners
- Archivo. Headings are wide (`font-stretch` 112 to 125%), everything else is normal width. Numbers that change are `tabular-nums`.
- **Gaps are 4, 8 or 12**: 4 inside a group, 8 between controls, 12 between panels. Buttons are 32, 40 or 52 high.
- **An icon sits as far from the side of its button as from the top**: `.nv-btn` works it out from `--h` (button height) and `--i` (icon size). Set those, not a padding.
- **A scrollbar sits in the padding of its panel** (`.games`, `.nv-popup-body`), so rows keep the same gap on both sides. Check it with a long list: people have 30 games and hundreds of clips.
- **Corners share a centre**: a radius is the radius inside it plus the padding between them. `--nv-r-inner` 8, `--nv-r-control` 12 (8 + 4), `--nv-r-card` 16 (12 + 4), `--nv-r-panel` 24 (12 + 12), a pop-up 28 (12 + 16). A border counts as padding, so panels use 11 + 1.
- A grid column that holds a path or a clip name is `minmax(0, 1fr)`, or long text pushes its neighbours over each other.

## Motion
- All of it sits in the `[data-motion="on"]` block at the end of `index.css`. Settings → Animations off means still, and everything must read the same without it.
- Transforms and opacity. The exceptions are small: the chosen pill of a Segmented and the leader's hand.
- Controls press to **.97**, cards to **.985**. A card keeps its frame and text still while its picture zooms inside the frame.
- The background never moves. Motion there redraws all the glass on every screen refresh, and people have games running.
- Nothing may delay a clip: opening, next and previous show the video at once.

## Pop-ups
- Every overlay that is not the player is a centred `Modal`. Escape, the scrim and the ✕ close it.
- The body is the only scroller. The actions sit in `footer`, main one last: `Modal` focuses it, so Enter confirms.
- A pop-up has one job.

## Layout and speed
- **The top bar is the window title bar** (no native frame), 64 high, no logo: the name, Filter (a vertical menu: Favorites, Time which expands, Games which opens the rail, Clear), Select all, search, then Favorite, Delete, Trim, Share, Play with words (icons only below 1280) and the window buttons. It stays usable for moving the window while a clip plays.
- Every card shows Favorite and Delete on hover.
- Under the bar: a floating rail on the left (games, Settings at the bottom) and the film on the right. The rail starts collapsed to pictures (initials without one); G or its top button shows the names. The player floats over both, made of separate islands with a gap between them, never one joined panel; its buttons are 48 high in 56 high islands. Pressing the background closes it, unless an edit is unsaved. Only fullscreen fills the window.
- A game with an icon on this PC shows it beside its name; the others get the gamepad. Never fetch one online.
- The gallery holds hundreds of clips: off-screen cards stay cheap, pictures load as they come near, a video is only created on hover or in the player. No blur on a card at rest beyond its length tag.

## Keyboard
- Every action has a key, shown in the control's tooltip and in Settings (`KEYS`). Add a new one in both places.
- Escape goes back one step at a time: fullscreen, trim, player, selection.

## Copy
- Plain words, sentence case. **No em dashes**: use a colon, a comma, a full stop or a middle dot.
- **No description by default**: the label is the explanation. When one is needed it is one short line.
- Say what happened, nothing else ("Moved to the Recycle Bin").
- Never restate what a control already shows. No intro sentences.

## Icon
Flat black and white with green only on the left half of the play mark, no gradients: the play mark cut in two, a film reel, a strip of film and sparkles on a solid #000 tile. `src-tauri/icons/icon.svg` is the drawing for 48 px and up, `small.svg` (no film, bigger mark) for 40 px and down. `icon.ico` holds both, 32 px first, because Tauri takes the first layer for the window. `Logo` (setup screen) shows these same files.
