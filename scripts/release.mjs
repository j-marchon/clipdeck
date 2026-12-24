// `tauri build`, without the builder's user folder (often their name) inside the exe.
// shortcut: Cargo's `trim-paths` profile option replaces this file once it is stable.
import { execSync } from "node:child_process";
import { homedir } from "node:os";

process.env.CARGO_ENCODED_RUSTFLAGS = `--remap-path-prefix=${homedir()}=~`;
execSync("tauri build", { stdio: "inherit" });
