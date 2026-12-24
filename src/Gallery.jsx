import { memo, useEffect, useRef, useState } from "react";
import { Check, Heart, Trash2 } from "lucide-react";
import { details, redo, thumbUrl, videoUrl } from "./api.js";
import { shortDate, size, time } from "./lib.js";
import { GameIcon } from "./ui.jsx";

export const Card = memo(function Card({ clip, icon, favorite, selected, selecting, hoverPreview, onOpen, onPick, onFavorite, onDelete }) {
  const ref = useRef(null);
  const [meta, setMeta] = useState(clip.meta);
  const [broken, setBroken] = useState(false);
  const [hover, setHover] = useState(false);
  const retried = useRef(false);

  useEffect(() => {
    if (clip.meta) return setMeta(clip.meta);
    let live = true;
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      seen.disconnect();
      details(clip).then((m) => live && setMeta(m), () => live && setBroken(true));
    }, { root: ref.current.closest(".scroll"), rootMargin: "300px" });
    seen.observe(ref.current);
    return () => { live = false; seen.disconnect(); };
  }, [clip]);

  const timer = useRef(0);
  const enter = () => { if (hoverPreview && !broken) timer.current = setTimeout(() => setHover(true), 350); };
  const leave = () => { clearTimeout(timer.current); setHover(false); };
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <article ref={ref} className="card" data-selected={selected || undefined} onMouseEnter={enter} onMouseLeave={leave}>
      <button type="button" className="card-main" data-card={clip.path} aria-label={`${clip.name}, ${clip.game}`}
        onClick={(e) => (e.ctrlKey || e.shiftKey || selecting ? onPick(clip, e.shiftKey) : onOpen(clip))}>
        <span className="picture"><span className="frame">
          {meta && <img src={thumbUrl(clip)} alt="" loading="lazy" decoding="async" draggable="false"
            onError={() => { if (retried.current) return setBroken(true); retried.current = true; setMeta(null); redo(clip).then(setMeta, () => setBroken(true)); }} />}
          {hover && <video src={videoUrl(clip)} muted autoPlay loop onPlaying={(e) => { e.target.dataset.on = "1"; }} />}
          {broken && <span className="broken">Can't read this clip</span>}
          {meta && <span className="length">{time(meta.duration)}</span>}
        </span></span>
        <span className="caption"><GameIcon src={icon} size={28} /><span><b>{clip.name}</b><small>{clip.game} · {shortDate(clip.modified)} · {size(clip.size)}</small></span></span>
      </button>
      <button type="button" className="tick" role="checkbox" aria-checked={selected} aria-label={`Select ${clip.name}`} tabIndex={-1} onClick={(e) => onPick(clip, e.shiftKey)}><Check size={14} strokeWidth={3} /></button>
      <button type="button" className="heart" aria-pressed={favorite} aria-label={`Favorite ${clip.name}`} tabIndex={-1} onClick={() => onFavorite(clip)}><Heart size={16} /></button>
      <button type="button" className="trash" aria-label={`Delete ${clip.name}`} title="Delete (Del)" tabIndex={-1} onClick={() => onDelete(clip)}><Trash2 size={16} /></button>
    </article>
  );
});

/* arrow keys walk the grid by what is where on screen, across the date groups */
export function moveFocus(key) {
  const cards = [...document.querySelectorAll("[data-card]")];
  if (!cards.length) return;
  const i = cards.indexOf(document.activeElement);
  let to = i < 0 ? 0 : key === "ArrowLeft" ? i - 1 : key === "ArrowRight" ? i + 1 : -1;
  if (i >= 0 && (key === "ArrowUp" || key === "ArrowDown")) {
    const step = key === "ArrowDown" ? 1 : -1;
    const from = cards[i].getBoundingClientRect();
    let row = null, best = Infinity;
    for (let n = i + step; cards[n]; n += step) {
      const r = cards[n].getBoundingClientRect();
      if (Math.abs(r.top - from.top) < 4) continue;
      row ??= r.top;
      if (Math.abs(r.top - row) > 4) break;
      const d = Math.abs(r.left - from.left);
      if (d < best) { best = d; to = n; }
    }
  }
  cards[to]?.focus({ preventScroll: true });
  cards[to]?.scrollIntoView({ block: "nearest" });
}
