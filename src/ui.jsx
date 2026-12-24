import { useEffect, useRef } from "react";
import { Minus, Square, X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import icon from "../src-tauri/icons/icon.svg";
import small from "../src-tauri/icons/small.svg";

export function Button({ variant = "secondary", size = "", icon: Icon, className = "", children, ...props }) {
  return (
    <button type="button" {...props} className={`nv-btn nv-btn--${variant} ${size && `nv-btn--${size}`} ${className}`}>
      {Icon && <Icon aria-hidden="true" className="nv-btn-icon" />}
      {children != null && <span className="nv-btn-label">{children}</span>}
    </button>
  );
}

/* icon only; the label is also the tooltip, with its key */
export const IconButton = ({ label, hint, ...props }) => (
  <Button variant="icon" aria-label={label} title={hint ? `${label} (${hint})` : label} {...props} />
);

export function Segmented({ label, options, value, onChange }) {
  return (
    <div className="nv-segmented" role="radiogroup" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} onClick={() => onChange(id)}>{text}</button>
      ))}
    </div>
  );
}

export function ToggleRow({ label, value, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={value} className="nv-row" onClick={() => onChange(!value)}>
      <span>{label}</span>
      <span className="nv-switch" aria-hidden="true" />
    </button>
  );
}

/* A centred pop-up on the browser's own dialog: focus stays inside, Escape and the scrim close it. */
export function Modal({ title, onClose, footer, wide, children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); ref.current.querySelector("footer button:last-child")?.focus(); }, []); // Enter confirms
  return (
    <dialog
      ref={ref} aria-label={title} className={`nv-popup ${wide ? "nv-popup--wide" : ""}`}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}
    >
      <div className="nv-popup-in">
        <header><h2>{title}</h2><IconButton icon={X} label="Close" onClick={onClose} /></header>
        <div className="nv-popup-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  );
}

/* decoration: the game's name is always beside it */
export const GameIcon = ({ src, size = 20 }) => src && <img className="game-icon" src={src} alt="" width={size} height={size} draggable="false" />;

/* a film leader; without a value it keeps sweeping */
export const Progress = ({ value, label = "Progress" }) => {
  const done = value == null ? undefined : Math.round(value * 100);
  return <div className="leader" role="progressbar" aria-label={label} aria-valuenow={done} aria-valuemin={0} aria-valuemax={100} style={{ "--sweep": value }}><b>{done}</b></div>;
};

/* the app icon itself, so the window and the taskbar always match */
export const Logo = ({ size }) => <img className="logo" src={size > 40 ? icon : small} alt="" width={size} height={size} draggable="false" />;

/* the window has no frame of its own, so these are its buttons */
export const WindowControls = () => (
  <div className="window-controls">
    <button type="button" aria-label="Minimize" onClick={() => getCurrentWindow().minimize()}><Minus size={16} /></button>
    <button type="button" aria-label="Maximize" onClick={() => getCurrentWindow().toggleMaximize()}><Square size={13} /></button>
    <button type="button" aria-label="Close" className="close" onClick={() => getCurrentWindow().close()}><X size={17} /></button>
  </div>
);
