import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Copy, FolderOpen } from "lucide-react";
import { call } from "./api.js";
import { Button, Modal, Progress, Segmented } from "./ui.jsx";

export function useProgress() {
  const [value, setValue] = useState(0);
  useEffect(() => {
    const off = listen("progress", (e) => setValue(e.payload));
    return () => { off.then((f) => f()); };
  }, []);
  return [value, setValue];
}

/* Squeezes clips under a size and puts the files on the clipboard. */
export function Share({ clips, segments, limit, onClose }) {
  const [mb, setMb] = useState(limit);
  const [step, setStep] = useState("pick");
  const [files, setFiles] = useState([]);
  const [error, setError] = useState("");
  const [progress, setProgress] = useProgress();
  const sizes = [...new Set([10, 20, 50, 100, limit])].sort((a, b) => a - b);

  const start = async () => {
    setError(""); setProgress(0); setStep("work");
    try {
      setFiles(await call("share", { items: clips.map((c) => ({ path: c.path, key: c.key, segments: segments ?? null })), megabytes: mb }));
      setStep("done");
    } catch (e) { setError(e === "Cancelled" ? "" : String(e)); setStep("pick"); }
  };
  const close = () => { if (step === "work") call("cancel"); onClose(); };

  return (
    <Modal title={clips.length > 1 ? `Share ${clips.length} clips` : "Share clip"} onClose={close} footer={
      step === "pick" ? <Button variant="primary" icon={Copy} onClick={start}>Copy to clipboard</Button>
        : step === "work" ? <Button onClick={() => call("cancel")}>Cancel</Button>
          : <><Button icon={FolderOpen} onClick={() => call("reveal", { path: files[0] })}>Show file</Button><Button variant="primary" onClick={onClose} autoFocus>Done</Button></>
    }>
      {step === "pick" && <>
        <Segmented label="Size limit" value={mb} onChange={setMb} options={sizes.map((n) => [n, `${n} MB`])} />
        <p className="hint">{clips.length > 1 ? "Limit for each clip. " : ""}Discord takes 20 MB, or 50 with Nitro Basic.</p>
        {error && <p className="error" role="alert">{error}</p>}
      </>}
      {step === "work" && <><p>Fitting into {mb} MB</p><Progress value={progress} /></>}
      {step === "done" && <p role="status">Copied. Paste it into any chat with <kbd>Ctrl</kbd> <kbd>V</kbd></p>}
    </Modal>
  );
}
