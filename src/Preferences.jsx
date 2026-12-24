import { FolderOpen } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { Button, Segmented, ToggleRow } from "./ui.jsx";

export function FolderRow({ folder, note, onChange }) {
  const pick = async () => {
    const dir = await open({ directory: true, defaultPath: folder || undefined, title: "Clip folder" });
    if (dir) onChange(dir);
  };
  return (
    <div className="nv-row nv-row--still">
      <span className="folder"><b>{folder || "No folder yet"}</b>{note && <small>{note}</small>}</span>
      <Button size="sm" icon={FolderOpen} onClick={pick}>Change</Button>
    </div>
  );
}

/* the same preferences in the first-run setup and in Settings */
export function Preferences({ settings: s, set }) {
  return (
    <>
      <div className="nv-block">
        <div className="nv-row nv-row--still nv-row--stack">
          <span>After editing</span>
          <Segmented label="After editing" value={s.saveMode} onChange={(saveMode) => set({ saveMode })}
            options={[["ask", "Ask me"], ["new", "New clip"], ["replace", "Replace"]]} />
        </div>
        <ToggleRow label="Ask before deleting" value={s.confirmDelete} onChange={(confirmDelete) => set({ confirmDelete })} />
        <label className="nv-row nv-row--still">
          <span>Share size limit<small>Discord takes 20 MB, or 50 with Nitro Basic</small></span>
          <span className="number"><input type="number" min="1" max="4000" key={s.shareMB} defaultValue={s.shareMB}
            onBlur={(e) => { const n = Math.min(4000, Math.max(1, Math.round(+e.target.value) || 20)); e.target.value = n; set({ shareMB: n }); }} /> MB</span>
        </label>
      </div>
      <div className="nv-block">
        <ToggleRow label="Animations" value={s.animations} onChange={(animations) => set({ animations })} />
        <ToggleRow label="Play clips on hover" value={s.hoverPreview} onChange={(hoverPreview) => set({ hoverPreview })} />
        <ToggleRow label="Loop clips" value={s.loop} onChange={(loop) => set({ loop })} />
      </div>
    </>
  );
}
