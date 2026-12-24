import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ChevronLeft, ChevronRight, FolderOpen, Heart, Maximize, Minimize, Pause, Play,
  Save, Scissors, Share2, SplitSquareHorizontal, Trash2, Undo2, Volume2, VolumeX, X,
} from "lucide-react";
import { call, details, thumbUrl, videoUrl } from "./api.js";
import { isCut, kept, moveMark, newCut, pieceAt, size, split, time, toggle, trimEnd, trimStart } from "./lib.js";
import { Share, useProgress } from "./Share.jsx";
import { Button, GameIcon, IconButton, Modal, Progress } from "./ui.jsx";

export function Player({ list, clip, trim, icon, settings, set, favorite, onFavorite, onGo, onClose, onDelete, onSaved, toast }) {
  const at = list.indexOf(clip);
  const videos = useRef(new Map());
  const bar = useRef(null), clock = useRef(null);
  const [paused, setPaused] = useState(false);
  const [full, setFull] = useState(false);
  const [idle, setIdle] = useState(false);
  const [duration, setDuration] = useState(clip.meta?.duration || 0);
  const [cut, setCut] = useState(null); // null: not editing
  const [popup, setPopup] = useState(null); // share | save | saving
  const [progress, setProgress] = useProgress();
  const [failed, setFailed] = useState(false);
  const [ratio, setRatio] = useState(16 / 9); // the island takes the shape of the clip
  const video = () => videos.current.get(clip.key);
  const measure = () => { const v = video(); if (v?.videoWidth) setRatio(v.videoWidth / v.videoHeight); };
  const { volume, muted } = settings;

  /* the clip on screen plays from its start, its neighbours wait, already loaded */
  useEffect(() => {
    setCut(null); setFailed(false); measure();
    setDuration(clip.meta?.duration || 0);
    let live = true;
    details(clip).then((m) => { if (!live) return; setDuration(m.duration); if (trim) setCut(newCut(m.duration)); }, () => {});
    for (const [key, v] of videos.current) {
      if (key === clip.key) { v.currentTime = 0; v.play().catch(() => {}); if (v.error) setFailed(true); }
      else v.pause();
    }
    return () => { live = false; };
  }, [clip.key]);
  useEffect(() => { for (const v of videos.current.values()) { v.volume = volume; v.muted = muted; } }, [volume, muted, clip.key]);

  /* the playhead moves straight in the DOM; while editing, playback jumps over what is cut out */
  useEffect(() => {
    let id, drawn;
    const tick = () => {
      id = requestAnimationFrame(tick);
      const v = video();
      if (!v || !duration) return;
      if (cut && !v.paused && !v.seeking) {
        const parts = kept(cut);
        const t = v.currentTime;
        if (parts.length && !parts.some((p) => t >= p.start - 0.02 && t < p.end)) {
          const next = parts.find((p) => p.start > t);
          if (next || settings.loop) v.currentTime = (next || parts[0]).start;
          else v.pause();
        }
      }
      if (v.currentTime === drawn) return; // paused: nothing to redraw
      drawn = v.currentTime;
      bar.current.style.setProperty("--p", v.currentTime / duration);
      const text = `${time(v.currentTime, !!cut)} / ${time(duration, !!cut)}`;
      if (clock.current.textContent !== text) clock.current.textContent = text;
      bar.current.setAttribute("aria-valuenow", v.currentTime.toFixed(1));
    };
    tick();
    return () => cancelAnimationFrame(id);
  });

  /* controls step aside while watching in fullscreen */
  useEffect(() => {
    if (!full) return setIdle(false);
    let t;
    const wake = () => { setIdle(false); clearTimeout(t); t = setTimeout(() => setIdle(true), 1800); };
    wake();
    window.addEventListener("mousemove", wake);
    return () => { clearTimeout(t); window.removeEventListener("mousemove", wake); };
  }, [full]);
  useEffect(() => () => { getCurrentWindow().setFullscreen(false); }, []);

  const fullscreen = (on) => { getCurrentWindow().setFullscreen(on); setFull(on); };
  const play = () => { const v = video(); if (v?.paused) v.play().catch(() => {}); else v?.pause(); };
  const seek = (t) => { const v = video(); if (v) v.currentTime = Math.min(duration - 0.01, Math.max(0, t)); };
  const nudge = (d) => { video()?.pause(); seek(video().currentTime + d); };
  const go = (d) => { const next = list[at + d]; if (next) onGo(next); };
  const louder = (d) => set({ volume: Math.min(1, Math.max(0, Math.round((volume + d) * 20) / 20)), muted: false });
  const now = () => video()?.currentTime ?? 0;
  const frame = 1 / (clip.meta?.fps || 60);
  const edit = () => duration && setCut(cut ? null : newCut(duration));
  const changed = cut && isCut(cut, duration);
  const parts = cut ? kept(cut) : [];

  const save = async (replace) => {
    setProgress(0); setPopup("saving");
    try {
      const path = await call("export", { path: clip.path, key: clip.key, segments: parts, replace });
      setPopup(null); setCut(null);
      await onSaved(clip, path, replace);
    } catch (e) {
      setPopup(null);
      if (e !== "Cancelled") toast(String(e));
    }
  };
  const askSave = () => {
    if (!changed || !parts.length) return;
    video()?.pause();
    if (settings.saveMode === "ask") setPopup("save"); else save(settings.saveMode === "replace");
  };
  const share = () => { if (cut && !parts.length) return; video()?.pause(); setPopup("share"); };

  const keys = (e) => {
    if (document.querySelector("dialog[open]")) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey && k === "s") { e.preventDefault(); if (cut) askSave(); return; }
    if (e.ctrlKey && k !== "c" || e.altKey || e.metaKey) return;
    const editing = cut && {
      s: () => setCut(split(cut, now())), i: () => setCut(trimStart(cut, now())), o: () => setCut(trimEnd(cut, now())),
      x: () => setCut(toggle(cut, pieceAt(cut, now()))), arrowleft: () => nudge(e.shiftKey ? -5 : -1), arrowright: () => nudge(e.shiftKey ? 5 : 1),
    }[k];
    const action = editing || {
      " ": play, k: play, m: () => set({ muted: !muted }), f: () => fullscreen(!full), l: () => onFavorite(clip), e: edit, c: share,
      arrowup: () => louder(0.05), arrowdown: () => louder(-0.05), ",": () => nudge(-frame), ".": () => nudge(frame),
      arrowleft: () => (e.shiftKey ? seek(now() - 5) : go(-1)), arrowright: () => (e.shiftKey ? seek(now() + 5) : go(1)),
      home: () => seek(0), end: () => seek(duration), delete: () => onDelete([clip]),
      escape: () => (full ? fullscreen(false) : cut ? setCut(null) : onClose()),
    }[k];
    if (!action || (e.repeat && [" ", "m", "f", "l", "e", "c", "delete", "escape"].includes(k))) return;
    e.preventDefault();
    action();
  };
  const latest = useRef(keys);
  useEffect(() => { latest.current = keys; });
  useEffect(() => {
    const h = (e) => latest.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const timeAt = (e) => { const r = bar.current.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * duration; };
  const drag = (e, move) => {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = move;
    el.onpointerup = el.onpointercancel = () => { el.onpointermove = null; };
  };
  const scrub = (e) => { const go = (ev) => seek(timeAt(ev)); drag(e, go); go(e); };
  const dragMark = (e, i) => { video()?.pause(); drag(e, (ev) => { const t = timeAt(ev); setCut((c) => { const n = moveMark(c, i, t, duration); seek(n.marks[i]); return n; }); }); };
  const pct = (t) => `${(t / duration) * 100}%`;

  /* a press on the blurred gallery closes; an unsaved cut is not thrown away by a stray click */
  const away = (e) => {
    if (e.button || full || e.target !== e.currentTarget) return;
    if (changed) toast("Save the edit, or press Esc to drop it"); else onClose();
  };

  return (
    <div className="player" data-idle={idle || undefined} data-full={full || undefined} data-edit={cut ? "" : undefined} style={{ "--ratio": ratio }} onMouseDown={away}>
      {clip.meta && <img key={clip.key} className="halo" src={thumbUrl(clip)} alt="" />}
      <header className="player-top">
        <div className="island player-name"><GameIcon src={icon} size={32} /><div><h1>{clip.name}</h1><p>{clip.game} · {new Date(clip.modified).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })} · {size(clip.size)}</p></div></div>
        <span className="grow" />
        <div className="island">
          <IconButton icon={Heart} label={favorite ? "Remove from favorites" : "Add to favorites"} hint="L" aria-pressed={favorite} onClick={() => onFavorite(clip)} />
          <IconButton icon={FolderOpen} label="Show in folder" onClick={() => call("reveal", { path: clip.path })} />
          <IconButton icon={Trash2} label="Delete" hint="Del" onClick={() => onDelete([clip])} />
        </div>
        <div className="island"><IconButton icon={X} label="Close" hint="Esc" onClick={onClose} /></div>
      </header>

      <div className="stage" onClick={play} onDoubleClick={() => fullscreen(!full)}>
        {list.slice(Math.max(0, at - 1), at + 2).map((c) => (
          <video
            key={c.key} src={videoUrl(c)} preload="auto" loop={settings.loop && !cut} hidden={c !== clip}
            ref={(el) => { if (el) videos.current.set(c.key, el); return () => videos.current.delete(c.key); }}
            onLoadedMetadata={() => c === clip && measure()}
            onPlay={() => c === clip && setPaused(false)} onPause={() => c === clip && setPaused(true)}
            onError={() => c === clip && setFailed(true)}
          />
        ))}
        {failed && <p className="empty">This clip can't be played here</p>}
      </div>
      {!cut && at > 0 && <div className="island side side--prev"><IconButton icon={ChevronLeft} label="Previous clip" hint="←" onClick={() => go(-1)} /></div>}
      {!cut && at < list.length - 1 && <div className="island side side--next"><IconButton icon={ChevronRight} label="Next clip" hint="→" onClick={() => go(1)} /></div>}

      <div className="controls">
        <div className="island seek">
          <div ref={bar} className={cut ? "timeline timeline--edit" : "timeline"} onPointerDown={scrub} role="slider" aria-label="Position" aria-valuemin={0} aria-valuemax={duration}>
            <div className="track" />
            {cut?.off.map((gone, i) => (
              <div key={i} className="piece" data-off={gone || undefined} style={{ left: pct(cut.marks[i]), width: pct(cut.marks[i + 1] - cut.marks[i]) }}>
                {cut.off.length > 1 && <button type="button" aria-label={gone ? "Put this piece back" : "Cut this piece out"} title={gone ? "Put back" : "Cut out"}
                  onPointerDown={(e) => e.stopPropagation()} onClick={() => setCut(toggle(cut, i))}>{gone ? <Undo2 size={14} /> : <X size={14} />}</button>}
              </div>
            ))}
            {cut?.marks.map((t, i) => <div key={i} className={`mark ${i === 0 ? "mark--start" : i === cut.marks.length - 1 ? "mark--end" : ""}`} style={{ left: pct(t) }} onPointerDown={(e) => dragMark(e, i)} />)}
            <div className="playhead" />
          </div>
        </div>
        <div className="buttons">
          <div className="island">
            <IconButton icon={paused ? Play : Pause} label={paused ? "Play" : "Pause"} hint="Space" onClick={play} />
            <span ref={clock} className="clock" />
          </div>
          <div className="island">
            <IconButton icon={muted || !volume ? VolumeX : Volume2} label={muted ? "Unmute" : "Mute"} hint="M" onClick={() => set({ muted: !muted })} />
            {!cut && <input className="nv-range" type="range" min="0" max="1" step="0.05" value={muted ? 0 : volume} aria-label="Volume" tabIndex={-1}
              style={{ "--at": `${(muted ? 0 : volume) * 100}%` }} onChange={(e) => set({ volume: +e.target.value, muted: false })} />}
          </div>
          {!cut && list.length > 1 && <div className="island"><span className="clock">{at + 1} / {list.length}</span></div>}
          <span className="grow" />
          {cut && <div className="island">
            <Button variant="icon" className="tool" onClick={() => setCut(trimStart(cut, now()))} title="Start here (I)">Start here</Button>
            <Button variant="icon" className="tool" icon={SplitSquareHorizontal} onClick={() => setCut(split(cut, now()))} title="Split (S)">Split</Button>
            <Button variant="icon" className="tool" onClick={() => setCut(trimEnd(cut, now()))} title="End here (O)">End here</Button>
          </div>}
          <div className="island"><Button variant="icon" className="tool" icon={Scissors} aria-pressed={!!cut} disabled={!duration} onClick={edit} title="Trim (E)">Trim</Button></div>
          {!cut && <div className="island"><IconButton icon={full ? Minimize : Maximize} label={full ? "Leave fullscreen" : "Fullscreen"} hint="F" onClick={() => fullscreen(!full)} /></div>}
          <Button className="float" variant={cut ? "secondary" : "primary"} icon={Share2} onClick={share} title="Share (C)">Share</Button>
          {cut && <Button className="float" variant="primary" icon={Save} disabled={!changed || !parts.length} onClick={askSave} title="Save (Ctrl S)">{changed ? `Save ${time(parts.reduce((n, p) => n + p.end - p.start, 0), true)}` : "Save"}</Button>}
        </div>
      </div>

      {popup === "share" && <Share clips={[clip]} segments={changed ? parts : null} limit={settings.shareMB} onClose={() => setPopup(null)} />}
      {popup === "save" && <Modal title="Save edit" onClose={() => setPopup(null)} footer={<>
        <Button onClick={() => save(true)}>Replace original</Button><Button variant="primary" onClick={() => save(false)}>New clip</Button></>}>
        <p className="hint">A replaced original goes to the Recycle Bin. Settings can remember your choice.</p>
      </Modal>}
      {popup === "saving" && <Modal title="Saving" onClose={() => call("cancel")} footer={<Button onClick={() => call("cancel")}>Cancel</Button>}><Progress value={progress} /></Modal>}
    </div>
  );
}
