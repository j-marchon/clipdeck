import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronDown, Film, Gamepad2, Heart, ListChecks, ListFilter, PanelLeftClose, PanelLeftOpen, Play, Scissors, Search, Settings as Cog, Share2, Trash2, X } from "lucide-react";
import { call, details, fileUrl, setThumbsDir, videoUrl } from "./api.js";
import { DEFAULTS, filterClips, groupByDate } from "./lib.js";
import { Card, moveFocus } from "./Gallery.jsx";
import { Player } from "./Player.jsx";
import { FolderRow, Preferences } from "./Preferences.jsx";
import { Share } from "./Share.jsx";
import { Button, GameIcon, IconButton, Logo, Modal, Progress, WindowControls } from "./ui.jsx";

const KEYS = [
  ["Previous, next clip", "← →"], ["Play, pause", "Space"], ["Volume", "↑ ↓"], ["Mute", "M"], ["Fullscreen", "F"],
  ["Leave fullscreen, go back", "Esc"], ["Back, forward 5 seconds", "Shift ← →"], ["One frame", ", ."], ["Favorite", "L"], ["Share", "C"], ["Delete", "Del"],
  ["Trim", "E"], ["Start here, end here", "I O"], ["Split", "S"], ["Cut out, put back", "X"], ["Save edit", "Ctrl S"],
  ["Select in the gallery", "Ctrl click"], ["Select a range", "Shift click"], ["Select all", "Ctrl A"],
  ["Search", "Ctrl F"], ["Filters", "/"], ["Show game names", "G"],
];
const RANGES = [["all", "Any time"], ["latest", "Latest"], ["recent", "Recent"], ["today", "Today"], ["week", "Last 7 days"], ["weeks", "Last 2 weeks"], ["month", "Last 30 days"], ["quarter", "Last 3 months"], ["custom", "Pick dates"]];

export default function App() {
  const [boot, setBoot] = useState(null);
  const [folder, setFolder] = useState("");
  const [ready, setReady] = useState(false); // setup is done
  const [settings, setSettings] = useState(DEFAULTS);
  const [favorites, setFavorites] = useState(() => new Set());
  const [clips, setClips] = useState(null);
  const [error, setError] = useState("");
  const [games, setGames] = useState(() => new Set());
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [dates, setDates] = useState({ range: "all", from: "", to: "" });
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [playing, setPlaying] = useState(null); // { paths, at, trim }
  const [popup, setPopup] = useState(null); // settings | { share: clips } | { remove: clips }
  const [note, setNote] = useState("");
  const [icons, setIcons] = useState({}); // game: picture address
  const warm = useRef(false);
  const set = useCallback((change) => setSettings((s) => ({ ...s, ...change })), []);

  useEffect(() => {
    call("boot").then((b) => {
      setThumbsDir(b.thumbs);
      const s = b.state;
      if (s) { setSettings({ ...DEFAULTS, ...s.settings }); setFavorites(new Set(s.favorites)); }
      else if (matchMedia("(prefers-reduced-motion: reduce)").matches) set({ animations: false });
      setFolder(s?.folder || b.defaultFolder || "");
      setReady(!!s?.folder);
      setBoot(b);
    });
  }, []);
  useEffect(() => { document.documentElement.dataset.motion = settings.animations ? "on" : "off"; }, [settings.animations]);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => call("save_state", { state: { folder, settings, favorites: [...favorites] } }).catch((e) => setNote(`Could not save: ${e}`)), 150);
    return () => clearTimeout(t);
  }, [ready, folder, settings, favorites]);
  useEffect(() => { if (note) { const t = setTimeout(() => setNote(""), 5000); return () => clearTimeout(t); } }, [note]);

  /* new clips show up when you come back to the window */
  const scan = useCallback(async () => {
    if (!folder) return;
    let found = [], problem = "";
    try { found = await call("scan", { folder }); } catch (e) { problem = String(e); }
    if (now.current.folder !== folder) return; // another folder was chosen meanwhile
    setError(problem);
    setClips((old) => {
      if (old?.length === found.length && old.every((c, i) => c.key === found[i].key)) return old;
      const known = new Map(old?.map((c) => [c.key, c])); // the same objects, so only new cards render
      return found.map((c) => known.get(c.key) ?? c);
    });
  }, [folder]);
  useEffect(() => {
    if (!boot) return;
    scan();
    window.addEventListener("focus", scan);
    return () => window.removeEventListener("focus", scan);
  }, [boot, scan]);
  /* loads the video decoders now: the first clip opens faster, and an overlay that crashes them does it here (see survive_crashes) */
  const first = clips?.[0];
  useEffect(() => {
    if (!first || warm.current) return;
    warm.current = true;
    const v = Object.assign(document.createElement("video"), { muted: true, src: videoUrl(first) });
    v.onplaying = v.onerror = () => { v.onplaying = v.onerror = null; v.removeAttribute("src"); v.load(); };
    v.play().catch(() => {});
  }, [first]);
  /* the first pictures during setup, the rest quietly once the gallery is up */
  useEffect(() => {
    if (!clips) return;
    const t = setTimeout(() => (ready ? clips : clips.slice(0, 24)).forEach((c) => { if (!c.meta) details(c, false).catch(() => {}); }), ready ? 1500 : 0);
    return () => clearTimeout(t);
  }, [ready, clips]);

  const byGame = useMemo(() => {
    const n = new Map();
    clips?.forEach((c) => n.set(c.game, (n.get(c.game) || 0) + 1));
    return [...n].sort((a, b) => a[0].localeCompare(b[0]));
  }, [clips]);
  const gameNames = byGame.map(([g]) => g).join("|"); // "|" can't be in a folder name
  useEffect(() => {
    if (!gameNames) return;
    let live = true;
    call("icons", { games: gameNames.split("|") }).then((found) => live && setIcons(Object.fromEntries(Object.entries(found).map(([g, path]) => [g, fileUrl(path)]))), () => {});
    return () => { live = false; };
  }, [gameNames]);
  const found = useMemo(() => filterClips(clips || [], { games, query, ...dates }), [clips, games, query, dates]);
  const liked = useMemo(() => filterClips(clips || [], { games, query, favorites, onlyFavorites: true, ...dates }), [clips, games, query, favorites, dates]);
  const shown = onlyFavorites ? liked : found;
  const groups = useMemo(() => groupByDate(shown), [shown]);
  const picked = useMemo(() => (clips || []).filter((c) => selected.has(c.path)), [clips, selected]);

  const favorite = useCallback((clip) => setFavorites((f) => { const n = new Set(f); if (!n.delete(clip.path)) n.add(clip.path); return n; }), []);
  const now = useRef({});
  now.current = { folder, shown, picked, settings, playing, popup };
  const last = useRef(null);
  const pick = useCallback((clip, range) => {
    const { shown } = now.current;
    const a = shown.findIndex((c) => c.path === last.current), b = shown.indexOf(clip);
    setSelected((s) => {
      const n = new Set(s);
      if (range && a >= 0) shown.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((c) => n.add(c.path));
      else if (!n.delete(clip.path)) n.add(clip.path);
      return n;
    });
    last.current = clip.path;
  }, []);
  const open = useCallback((clip) => setPlaying({ paths: now.current.shown.map((c) => c.path), at: clip.path }), []);
  const play = (list) => setPlaying({ paths: list.map((c) => c.path), at: list[0].path });
  const trim = (clip) => setPlaying({ paths: [clip.path], at: clip.path, trim: true });
  const close = () => {
    setPlaying(null);
    requestAnimationFrame(() => document.querySelector(`[data-card="${CSS.escape(playing.at)}"]`)?.focus());
  };

  const remove = async (list) => {
    setPopup(null);
    const [gone, problem] = await call("delete", { paths: list.map((c) => c.path) });
    const lost = new Set(gone);
    if (playing) {
      const left = playing.paths.filter((p) => !lost.has(p));
      const i = playing.paths.indexOf(playing.at);
      const next = playing.paths.slice(i).find((p) => !lost.has(p)) || left.at(-1);
      setPlaying(next ? { paths: left, at: next } : null);
    }
    const without = (s) => new Set([...s].filter((p) => !lost.has(p)));
    setClips((all) => all.filter((c) => !lost.has(c.path)));
    setSelected(without); setFavorites(without);
    setNote(problem || (gone.length === 1 ? "Moved to the Recycle Bin" : `${gone.length} clips moved to the Recycle Bin`));
  };
  const askRemove = (list) => { if (!list.length) return; if (settings.confirmDelete) setPopup({ remove: list }); else remove(list); };

  now.current.askRemove = askRemove;
  const removeOne = useCallback((clip) => now.current.askRemove([clip]), []); // stable, so cards stay memoized

  const saved = async (clip, path, replace) => {
    await scan();
    if (replace && path !== clip.path) setFavorites((f) => (f.has(clip.path) ? new Set([...f].map((p) => (p === clip.path ? path : p))) : f));
    setPlaying((p) => p && { paths: p.paths.flatMap((x) => (x !== clip.path ? [x] : replace ? [path] : [x, path])), at: path });
    setNote(replace ? "Replaced" : "Saved as a new clip");
  };

  /* gallery keys; the player has its own */
  useEffect(() => {
    const h = (e) => {
      const { shown, picked, playing } = now.current;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key; // Caps Lock
      if (!playing && e.ctrlKey && key === "f") { e.preventDefault(); return document.getElementById("search")?.focus(); }
      if (playing || document.querySelector("dialog[open], :popover-open") || e.target.matches("input")) return;
      const on = shown.find((c) => c.path === document.activeElement?.dataset.card);
      const target = picked.length ? picked : on ? [on] : [];
      if (e.key.startsWith("Arrow") && !document.activeElement?.closest("[role=radiogroup]")) { e.preventDefault(); moveFocus(e.key); }
      else if (e.key === "Escape") setSelected(new Set());
      else if (e.ctrlKey && key === "a") { e.preventDefault(); setSelected(new Set(shown.map((c) => c.path))); }
      else if (e.ctrlKey || e.altKey) return;
      else if (e.key === "/") { e.preventDefault(); document.getElementById("filters").showPopover(); }
      else if (key === "g") set({ gamesOpen: !now.current.settings.gamesOpen });
      else if (e.key === "Delete") askRemove(target);
      else if (key === "e" && target.length === 1) trim(target[0]);
      else if (key === "c" && target.length) setPopup({ share: target });
      else if (key === "l" && on) favorite(on);
      else if (e.key === " " && on) { e.preventDefault(); pick(on, false); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  if (!boot) return null;
  const changeFolder = (f) => { setFolder(f); setClips(null); setGames(new Set()); setSelected(new Set()); };
  const count = error || (clips ? `${clips.length} clips, ${byGame.length} games` : "Looking for clips");

  if (!ready) return (
    <main className="setup">
      <header className="titlebar" data-tauri-drag-region><WindowControls /></header>
      <div className="setup-in">
        <Logo size={96} />
        <h1 className="nv-title">ClipDeck</h1>
        <div className="nv-block"><FolderRow folder={folder} note={count} onChange={changeFolder} /></div>
        <Preferences settings={settings} set={set} />
        {!boot.ffmpeg && <Missing onFound={() => setBoot({ ...boot, ffmpeg: true })} />}
        <Button variant="primary" size="lg" disabled={!folder || !!error} onClick={() => setReady(true)}>Open my clips</Button>
      </div>
    </main>
  );

  const list = playing?.paths.map((p) => clips.find((c) => c.path === p)).filter(Boolean);
  const current = list?.find((c) => c.path === playing.at);
  const toggleGame = (g) => setGames((s) => { const n = new Set(s); if (!n.delete(g)) n.add(g); return n; });

  const filtering = (onlyFavorites ? 1 : 0) + (dates.range !== "all" ? 1 : 0) + (games.size ? 1 : 0);
  const clearFilters = () => { setQuery(""); setOnlyFavorites(false); setDates({ range: "all", from: "", to: "" }); setGames(new Set()); };
  const allLiked = picked.length > 0 && picked.every((c) => favorites.has(c.path));
  const open_ = settings.gamesOpen;

  return (
    <div className="app">
      <header className="bar" data-tauri-drag-region data-selecting={selected.size > 0 || undefined}>
        <h1 className="brand" data-tauri-drag-region>ClipDeck</h1>
        <div className="tools" data-tauri-drag-region inert={!!current}>
          <Button icon={ListFilter} className="filter" popoverTarget="filters" aria-pressed={filtering > 0} title="Filters (/)">{filtering ? `Filter · ${filtering}` : "Filter"}</Button>
          <div id="filters" popover="auto" className="filters">
            <button type="button" className="nav" aria-pressed={onlyFavorites} onClick={() => setOnlyFavorites(!onlyFavorites)}><Heart size={18} /><span>Favorites</span><small>{liked.length}</small></button>
            <details>
              <summary className="nav"><CalendarDays size={18} /><span>Time</span><small>{RANGES.find(([id]) => id === dates.range)[1]}</small><ChevronDown size={16} className="chevron" /></summary>
              <div className="sub" role="radiogroup" aria-label="Time">
                {RANGES.map(([id, text]) => <button key={id} type="button" role="radio" className="nav" aria-checked={dates.range === id} onClick={() => setDates({ ...dates, range: id })}><span>{text}</span></button>)}
                {dates.range === "custom" && <div className="dates">
                  <label>From <input type="date" value={dates.from} max={dates.to} onChange={(e) => setDates({ ...dates, from: e.target.value })} /></label>
                  <label>To <input type="date" value={dates.to} min={dates.from} onChange={(e) => setDates({ ...dates, to: e.target.value })} /></label>
                </div>}
              </div>
            </details>
            <button type="button" className="nav" aria-expanded={open_} popoverTarget="filters" popoverTargetAction="hide" onClick={() => set({ gamesOpen: !open_ })}><Gamepad2 size={18} /><span>Games</span><small>{games.size || ""}</small>{open_ ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}</button>
            <button type="button" className="nav clear" disabled={!filtering && !query} onClick={clearFilters}><X size={18} /><span>Clear filters</span></button>
          </div>
          {selected.size
            ? <Button icon={X} className="pick" title="Clear selection (Esc)" onClick={() => setSelected(new Set())}>{selected.size} selected</Button>
            : <Button icon={ListChecks} className="pick" title="Select all (Ctrl A)" disabled={!shown.length} onClick={() => setSelected(new Set(shown.map((c) => c.path)))}>Select all</Button>}
          <label className="search"><Search size={16} aria-hidden="true" /><input id="search" type="search" placeholder="Search clips" aria-label="Search clips" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          <span className="grow" data-tauri-drag-region />
          <Button icon={Heart} title="Favorite (L)" aria-pressed={allLiked} disabled={!picked.length} onClick={() => setFavorites((f) => (allLiked ? new Set([...f].filter((p) => !selected.has(p))) : new Set([...f, ...selected])))}>Favorite</Button>
          <Button icon={Trash2} title="Delete (Del)" disabled={!picked.length} onClick={() => askRemove(picked)}>Delete</Button>
          <Button icon={Scissors} title={picked.length === 1 ? "Trim (E)" : "Select one clip to trim it"} disabled={picked.length !== 1} onClick={() => trim(picked[0])}>Trim</Button>
          <Button icon={Share2} title="Share (C)" disabled={!picked.length} onClick={() => setPopup({ share: picked })}>Share</Button>
          <Button variant="primary" icon={Play} title="Play" disabled={!picked.length && !shown.length} onClick={() => play(picked.length ? picked : shown)}>Play</Button>
        </div>
        <WindowControls />
      </header>
      <div className="behind" data-games={open_ ? "open" : undefined} inert={!!current} data-selecting={selected.size > 0 || undefined}>
        <nav className="rail" aria-label="Games">
          <button type="button" className="nav rail-toggle" aria-expanded={open_} title={`${open_ ? "Hide" : "Show"} game names (G)`} onClick={() => set({ gamesOpen: !open_ })}>{open_ ? <PanelLeftClose size={20} strokeWidth={1.5} /> : <PanelLeftOpen size={20} strokeWidth={1.5} />}<span>Games</span></button>
          <div className="games">
            <button type="button" className="nav" aria-pressed={!games.size} title="All games" onClick={() => setGames(new Set())}><Film size={20} strokeWidth={1.5} /><span>All games</span><small>{clips?.length ?? ""}</small></button>
            {byGame.map(([g, n]) => <button key={g} type="button" className="nav" aria-pressed={games.has(g)} title={g} onClick={() => toggleGame(g)}>{icons[g] ? <GameIcon src={icons[g]} /> : <i className="initials" aria-hidden="true">{g.split(/\s+/).slice(0, 2).map((w) => w[0]).join("")}</i>}<span>{g}</span><small>{n}</small></button>)}
          </div>
          <button type="button" className="nav" title="Settings" onClick={() => setPopup("settings")}><Cog size={20} strokeWidth={1.5} /><span>Settings</span></button>
        </nav>
        <main className="gallery">
          <div className="scroll">
            {!boot.ffmpeg && <Missing onFound={() => location.reload()} />}
            {error ? <div className="empty"><p>{error}</p><Button onClick={() => setPopup("settings")}>Choose a folder</Button></div>
              : !clips ? <div className="empty"><Progress label="Looking for clips" /></div>
              : !shown.length && <p className="empty">{clips.length ? "No clips match" : "No clips in this folder yet"}</p>}
            {groups.map((d) => (
              <section key={d.label} className="group">
                <h2>{d.label}</h2>
                <div className="grid">
                  {d.clips.map((c) => <Card key={c.key} clip={c} icon={icons[c.game]} favorite={favorites.has(c.path)} selected={selected.has(c.path)} selecting={selected.size > 0}
                    hoverPreview={settings.hoverPreview} onOpen={open} onPick={pick} onFavorite={favorite} onDelete={removeOne} />)}
                </div>
              </section>
            ))}
          </div>
        </main>
      </div>

      {current && <Player list={list} clip={current} trim={playing.trim} icon={icons[current.game]} settings={settings} set={set} favorite={favorites.has(current.path)} onFavorite={favorite}
        onGo={(c) => setPlaying({ paths: playing.paths, at: c.path })} onClose={close} onDelete={askRemove} onSaved={saved} toast={setNote} />}
      {popup?.share && <Share clips={popup.share} limit={settings.shareMB} onClose={() => setPopup(null)} />}
      {popup?.remove && <Modal title={popup.remove.length === 1 ? "Delete this clip?" : `Delete ${popup.remove.length} clips?`} onClose={() => setPopup(null)}
        footer={<><Button onClick={() => setPopup(null)}>Keep</Button><Button variant="danger" onClick={() => remove(popup.remove)}>Delete</Button></>}>
        <p className="hint">{popup.remove.length === 1 ? `${popup.remove[0].name} goes` : "They go"} to the Recycle Bin.</p>
      </Modal>}
      {popup === "settings" && <Modal wide title="Settings" onClose={() => setPopup(null)}>
        <div className="settings">
          <div>
            <div className="nv-block"><FolderRow folder={folder} note={count} onChange={changeFolder} /></div>
            <Preferences settings={settings} set={set} />
          </div>
          <dl className="nv-block keys">{KEYS.map(([what, key]) => <div key={what}><dt>{what}</dt><dd>{key.split(" ").map((k) => <kbd key={k}>{k}</kbd>)}</dd></div>)}</dl>
        </div>
      </Modal>}
      {note && <div className="toast" role="status">{note}</div>}
    </div>
  );
}

function Missing({ onFound }) {
  return (
    <div className="nv-block missing">
      <p>ffmpeg is missing. Pictures, trimming and sharing need it. Run this in a terminal, then restart ClipDeck:</p>
      <code>winget install Gyan.FFmpeg</code>
      <Button size="sm" onClick={async () => { if (await call("has_ffmpeg")) onFound(); }}>Check again</Button>
    </div>
  );
}
