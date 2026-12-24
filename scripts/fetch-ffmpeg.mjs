// Puts the ffmpeg that ships in the installer into src-tauri/binaries, pinned by hash. Does nothing when it is there.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const NAME = "ffmpeg-7.1.1-essentials_build";
const URL = `https://github.com/GyanD/codexffmpeg/releases/download/7.1.1/${NAME}.zip`;
const SHA256 = "04861d3339c5ebe38b56c19a15cf2c0cc97f5de4fa8910e4d47e5e6404e4a2d4";

const out = join(import.meta.dirname, "../src-tauri/binaries");
const exe = join(out, "ffmpeg.exe");
if (existsSync(exe)) process.exit(0);

const work = mkdtempSync(join(tmpdir(), "clipdeck-ffmpeg-"));
try {
  console.log("Downloading ffmpeg...");
  execFileSync("curl.exe", ["-fsSL", "--retry", "3", "-o", "ffmpeg.zip", URL], { cwd: work, stdio: "inherit" });
  const hash = createHash("sha256").update(readFileSync(join(work, "ffmpeg.zip"))).digest("hex");
  if (hash !== SHA256) throw new Error(`The ffmpeg download has the wrong hash: ${hash}`);
  // Windows' own tar reads zip files; Git's, which may come first on the PATH, doesn't
  execFileSync(join(process.env.SystemRoot, "System32/tar.exe"), ["-xf", "ffmpeg.zip"], { cwd: work });
  mkdirSync(out, { recursive: true });
  copyFileSync(join(work, NAME, "LICENSE"), join(out, "ffmpeg-LICENSE.txt"));
  copyFileSync(join(work, NAME, "bin/ffmpeg.exe"), exe); // last: it marks the job as done
} finally {
  rmSync(work, { recursive: true, force: true });
}
