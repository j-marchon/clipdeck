//! Everything that talks to ffmpeg. Knows nothing about Tauri, so it can be tested alone.
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{BufRead, BufReader, Read},
    os::windows::{fs::FileTimesExt, process::CommandExt},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering::SeqCst},
        Mutex,
    },
    time::Duration,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
pub const TEMP_MARK: &str = ".clipdeck-tmp";

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Meta {
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub codec: String,
    pub audio: usize,
}

/// A kept part of a clip, in seconds.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Segment {
    pub start: f64,
    pub end: f64,
}

/// The one ffmpeg job that may run at a time, so it can be cancelled.
#[derive(Default)]
pub struct Job {
    child: Mutex<Option<Child>>,
    cancelled: AtomicBool,
}

impl Job {
    pub fn reset(&self) {
        self.cancelled.store(false, SeqCst);
    }
    pub fn cancel(&self) {
        self.cancelled.store(true, SeqCst);
        if let Some(c) = self.child.lock().unwrap().as_mut() {
            let _ = c.kill();
        }
    }
}

/// The one beside the exe, which the installer puts there; else the one on the PATH.
fn ffmpeg() -> Command {
    let mut c = Command::new("ffmpeg");
    c.creation_flags(CREATE_NO_WINDOW).stdin(Stdio::null());
    c
}

pub fn available() -> bool {
    ffmpeg().arg("-version").output().is_ok_and(|o| o.status.success())
}

/// Reads what `ffmpeg -i` prints about its input.
pub fn parse_info(log: &str) -> Option<Meta> {
    let input = log.split("Output #0").next()?;
    let mut m = Meta::default();
    let hms = input.split("Duration: ").nth(1)?.split(',').next()?;
    for part in hms.split(':') {
        m.duration = m.duration * 60.0 + part.trim().parse::<f64>().ok()?;
    }
    m.audio = input.lines().filter(|l| l.contains("Stream #") && l.contains("Audio:")).count();
    let video = input.lines().find(|l| l.contains("Stream #") && l.contains("Video:"))?.split("Video: ").nth(1)?;
    m.codec = video.split([' ', ',']).next()?.to_string();
    for field in video.split(", ") {
        if let Some(fps) = field.strip_suffix(" fps") {
            m.fps = fps.parse().unwrap_or(0.0);
        }
        let mut size = field.split(' ').next()?.split('x').map(str::parse::<u32>);
        if let (Some(Ok(w)), Some(Ok(h)), None) = (size.next(), size.next(), size.next()) {
            if m.width == 0 {
                (m.width, m.height) = (w, h);
            }
        }
    }
    (m.width > 0).then_some(m)
}

/// Writes a picture from near the end (where the moment that got clipped is) and returns the clip's details.
pub fn thumbnail(clip: &Path, out: &Path) -> Result<Meta, String> {
    let mut log = String::new();
    for seek in [&["-sseof", "-6"][..], &[]] {
        let run = ffmpeg()
            .args(["-hide_banner", "-y"])
            .args(seek)
            .arg("-i")
            .arg(clip)
            .args(["-an", "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4"])
            .arg(out)
            .output()
            .map_err(|e| format!("Could not run ffmpeg: {e}"))?;
        log = String::from_utf8_lossy(&run.stderr).into_owned();
        if run.status.success() && fs::metadata(out).is_ok_and(|m| m.len() > 0) {
            return parse_info(&log).ok_or_else(|| "Could not read this clip".into());
        }
    }
    Err(log.lines().last().unwrap_or("Could not read this clip").to_string())
}

/// Joins the kept segments (one ffmpeg input each) into [v] and, with sound, [a0], [a1]…
/// `mix` folds every audio track into [a0]: chat apps only play the first one.
fn filter(segments: usize, audio: usize, video: Option<&str>, mix: bool) -> (String, Vec<String>) {
    let mut f = String::new();
    for s in 0..segments {
        f += &format!("[{s}:v:0]");
        (0..audio).for_each(|a| f += &format!("[{s}:a:{a}]"));
    }
    f += &format!("concat=n={segments}:v=1:a={audio}[vc]");
    let mix = mix && audio > 1;
    (0..audio).for_each(|a| f += &format!("[{}{a}]", if mix { "m" } else { "a" }));
    f += &format!(";[vc]{}[v]", video.unwrap_or("null"));
    if mix {
        f += ";";
        (0..audio).for_each(|a| f += &format!("[m{a}]"));
        f += &format!("amix=inputs={audio}:normalize=0[a0]");
    }
    let outs = if mix { 1 } else { audio };
    let maps = std::iter::once("[v]".into()).chain((0..outs).map(|a| format!("[a{a}]"))).collect();
    (f, maps)
}

enum Rate {
    /// As good as the original, but never above this many bits per second.
    Quality(u64),
    Bits(u64),
}

struct Encode<'a> {
    clip: &'a Path,
    meta: &'a Meta,
    segments: &'a [Segment],
    out: &'a Path,
    rate: Rate,
    video_filter: Option<String>,
    audio_kbps: u64,
}

fn encode(job: &Job, e: &Encode, progress: &dyn Fn(f64)) -> Result<(), String> {
    let mut last = Err(String::new());
    // The graphics card first; the processor when there is no NVENC or it refuses.
    for nvenc in [true, false] {
        last = encode_with(job, e, nvenc, progress);
        if last.is_ok() || job.cancelled.load(SeqCst) {
            break;
        }
    }
    if last.is_err() {
        let _ = fs::remove_file(e.out);
    }
    last
}

fn encode_with(job: &Job, e: &Encode, nvenc: bool, progress: &dyn Fn(f64)) -> Result<(), String> {
    let total = length(e.segments);
    let mut c = ffmpeg();
    c.args(["-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1", "-y"]);
    for s in e.segments {
        c.args(["-ss", &format!("{:.4}", s.start), "-t", &format!("{:.4}", s.end - s.start), "-i"]).arg(e.clip);
    }
    let (graph, maps) = filter(e.segments.len(), e.meta.audio, e.video_filter.as_deref(), matches!(e.rate, Rate::Bits(_)));
    c.args(["-filter_complex", &graph]);
    maps.iter().for_each(|m| {
        c.args(["-map", m]);
    });
    c.args(if nvenc { ["-c:v", "h264_nvenc", "-preset", "p5"] } else { ["-c:v", "libx264", "-preset", "veryfast"] });
    match e.rate {
        Rate::Quality(most) => {
            c.args(if nvenc { &["-rc", "vbr", "-cq", "19", "-b:v", "0"][..] } else { &["-crf", "18"] });
            c.args(["-maxrate", &most.to_string(), "-bufsize", &most.to_string()])
        }
        Rate::Bits(b) => {
            if nvenc {
                c.args(["-rc", "vbr", "-multipass", "fullres"]);
            }
            c.args(["-b:v", &b.to_string(), "-maxrate", &(b * 3 / 2).to_string(), "-bufsize", &(b * 2).to_string()])
        }
    };
    c.args(["-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", &format!("{}k", e.audio_kbps)]);
    c.args(["-map_metadata", "0", "-movflags", "+faststart", "-f", "mp4"]).arg(e.out);
    let mut child = c.stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| format!("Could not run ffmpeg: {e}"))?;
    let stdout = child.stdout.take().unwrap();
    let mut stderr = child.stderr.take().unwrap();
    *job.child.lock().unwrap() = Some(child);
    if job.cancelled.load(SeqCst) {
        job.cancel(); // cancelled while it was starting
    }
    let errors = std::thread::spawn(move || {
        let mut s = Vec::new();
        let _ = stderr.read_to_end(&mut s);
        String::from_utf8_lossy(&s).into_owned()
    });
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        if let Some(us) = line.strip_prefix("out_time_us=").and_then(|v| v.parse::<f64>().ok()) {
            progress((us / 1e6 / total).clamp(0.0, 1.0));
        }
    }
    let log = errors.join().unwrap_or_default();
    let status = job.child.lock().unwrap().take().unwrap().wait().map_err(|e| e.to_string())?;
    if job.cancelled.load(SeqCst) {
        return Err("Cancelled".into());
    }
    if status.success() {
        Ok(())
    } else {
        Err(format!("ffmpeg: {}", log.lines().last().unwrap_or("failed")))
    }
}

fn length(segments: &[Segment]) -> f64 {
    segments.iter().map(|s| s.end - s.start).sum()
}

fn check(segments: &[Segment]) -> Result<(), String> {
    let ok = !segments.is_empty() && segments.iter().all(|s| s.start >= 0.0 && s.end - s.start >= 0.05);
    ok.then_some(()).ok_or_else(|| "Nothing left to keep".into())
}

fn unique(dir: &Path, stem: &str) -> PathBuf {
    (1..)
        .map(|n| dir.join(if n == 1 { format!("{stem}.mp4") } else { format!("{stem} {n}.mp4") }))
        .find(|p| !p.exists())
        .unwrap()
}

/// Saves the kept segments beside the original, or in its place (the original goes to the Recycle Bin).
/// The result keeps the original's date, so it stays where it was in the gallery.
pub fn export(job: &Job, clip: &Path, meta: &Meta, segments: &[Segment], replace: bool, progress: &dyn Fn(f64)) -> Result<PathBuf, String> {
    check(segments)?;
    let dir = clip.parent().ok_or("No folder")?;
    let stem = clip.file_stem().ok_or("No name")?.to_string_lossy().into_owned();
    let times = fs::metadata(clip).map_err(|e| e.to_string())?;
    let tmp = dir.join(format!("{stem}{TEMP_MARK}.mp4"));
    let most = (times.len() as f64 * 8.0 / meta.duration.max(0.1) * 1.25) as u64;
    encode(job, &Encode { clip, meta, segments, out: &tmp, rate: Rate::Quality(most), video_filter: None, audio_kbps: 192 }, progress)?;
    if let (Ok(f), Ok(m)) = (fs::File::options().write(true).open(&tmp), times.modified()) {
        let _ = f.set_times(fs::FileTimes::new().set_modified(m).set_created(times.created().unwrap_or(m)));
    }
    if replace {
        if let Err(e) = recycle(clip) {
            let _ = fs::remove_file(&tmp);
            return Err(e);
        }
    }
    let out = unique(dir, &if replace { stem } else { format!("{stem} (edit)") });
    fs::rename(&tmp, &out).map_err(|e| format!("The edit is saved as {}, but could not be renamed: {e}", tmp.display()))?;
    Ok(out)
}

pub fn recycle(path: &Path) -> Result<(), String> {
    let mut last = String::new();
    // The player may still be reading it for a moment.
    for _ in 0..8 {
        match trash::delete(path) {
            Ok(()) => return Ok(()),
            Err(e) => last = e.to_string(),
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    Err(format!("Could not move {} to the Recycle Bin: {last}", path.display()))
}

/// Picks bitrate, height and frame rate for `seconds` of video in `bytes`: fewer pixels rather than mush.
pub fn plan(bytes: u64, seconds: f64) -> Option<(u64, u64, u32, u32)> {
    let total = bytes as f64 * 8.0 * 0.96 / seconds;
    let audio = if total > 900_000.0 { 128 } else { 64 };
    let video = (total - audio as f64 * 1000.0).min(25_000_000.0);
    let (height, fps) = match video as i64 {
        12_000_000.. => (1440, 60),
        4_500_000.. => (1080, 60),
        2_200_000.. => (720, 60),
        1_000_000.. => (720, 30),
        450_000.. => (480, 30),
        120_000.. => (360, 30),
        _ => return None,
    };
    Some((video as u64, audio, height, fps))
}

/// A version of the clip no bigger than `bytes` that plays anywhere. An uncut clip that already fits is used as it is.
pub fn shrink(job: &Job, clip: &Path, meta: &Meta, segments: Option<&[Segment]>, bytes: u64, dir: &Path, progress: &dyn Fn(f64)) -> Result<PathBuf, String> {
    let size = fs::metadata(clip).map_err(|e| e.to_string())?.len();
    let mp4 = clip.extension().is_some_and(|e| e.eq_ignore_ascii_case("mp4")); // chats don't play the others
    if segments.is_none() && size <= bytes && mp4 && meta.codec == "h264" && meta.audio < 2 {
        return Ok(clip.to_path_buf());
    }
    let whole = [Segment { start: 0.0, end: meta.duration }];
    let segments = segments.unwrap_or(&whole);
    check(segments)?;
    let (mut bits, audio_kbps, height, fps) = plan(bytes, length(segments)).ok_or("Too long for this size. Pick a bigger one or trim it.")?;
    // no point in spending more than the original did
    bits = bits.min((size as f64 * 8.0 / meta.duration * 1.2) as u64);
    let mut vf = vec![];
    if meta.height > height {
        vf.push(format!("scale=-2:{height}"));
    }
    if meta.fps > fps as f64 + 1.0 {
        vf.push(format!("fps={fps}"));
    }
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let out = dir.join(format!("{}.mp4", clip.file_stem().ok_or("No name")?.to_string_lossy()));
    for _ in 0..4 {
        let video_filter = (!vf.is_empty()).then(|| vf.join(","));
        encode(job, &Encode { clip, meta, segments, out: &out, rate: Rate::Bits(bits), video_filter, audio_kbps }, progress)?;
        let got = fs::metadata(&out).map_err(|e| e.to_string())?.len();
        if got <= bytes {
            return Ok(out);
        }
        bits = (bits as f64 * bytes as f64 / got as f64 * 0.95) as u64;
    }
    let _ = fs::remove_file(&out);
    Err("Could not get it under this size. Pick a bigger one or trim it.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_ffmpeg_info() {
        let log = "  Duration: 00:01:30.15, start: 0.0, bitrate: 30159 kb/s\n  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 2560x1440 [SAR 1:1 DAR 16:9], 29957 kb/s, 59.94 fps, 60 tbr\n  Stream #0:1: Audio: aac (LC)\nOutput #0\n  Stream #0:0: Video: mjpeg, 640x360, 60 fps";
        let want = Meta { duration: 90.15, width: 2560, height: 1440, fps: 59.94, codec: "h264".into(), audio: 1 };
        assert_eq!(parse_info(log), Some(want));
        assert_eq!(parse_info("moov atom not found"), None);
    }

    #[test]
    fn plans_for_size() {
        assert_eq!(plan(20_000_000, 30.0).map(|p| (p.2, p.3)), Some((1080, 60)));
        assert_eq!(plan(20_000_000, 60.0).map(|p| (p.2, p.3)), Some((720, 60)));
        assert_eq!(plan(1_000_000, 3600.0), None);
    }

    /// Real ffmpeg on a made-up clip with two audio tracks: cut, replace, shrink, cancel.
    #[test]
    fn edits_and_shrinks() {
        let dir = std::env::temp_dir().join(format!("clipdeck-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let clip = dir.join("a [share] é #1.mp4");
        let made = ffmpeg()
            .args(["-y", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=60:d=8", "-f", "lavfi", "-i", "sine=d=8", "-f", "lavfi", "-i", "sine=f=900:d=8"])
            .args(["-map", "0", "-map", "1", "-map", "2", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "10"])
            .arg(&clip)
            .output()
            .unwrap();
        assert!(made.status.success());
        let jpg = dir.join("t.jpg");
        let meta = thumbnail(&clip, &jpg).unwrap();
        assert_eq!((meta.audio, meta.height), (2, 720));

        let job = Job::default();
        let cuts = [Segment { start: 1.0, end: 2.5 }, Segment { start: 5.0, end: 6.0 }];
        let out = export(&job, &clip, &meta, &cuts, false, &|_| {}).unwrap();
        assert!(out.ends_with("a [share] é #1 (edit).mp4") && clip.exists());
        let m = thumbnail(&out, &jpg).unwrap(); // also: a clip shorter than the 6s seek
        assert!((m.duration - 2.5).abs() < 0.1, "{}", m.duration);
        assert_eq!(m.audio, 2);
        assert_eq!(fs::metadata(&out).unwrap().modified().unwrap(), fs::metadata(&clip).unwrap().modified().unwrap());

        let small = shrink(&job, &clip, &meta, None, 1_000_000, &dir.join("s"), &|_| {}).unwrap();
        assert!(fs::metadata(&small).unwrap().len() <= 1_000_000);
        assert_eq!(thumbnail(&small, &jpg).unwrap().audio, 1);
        let mkv = dir.join("b.mkv");
        assert!(ffmpeg().arg("-i").arg(&small).args(["-c", "copy"]).arg(&mkv).output().unwrap().status.success());
        let shared = shrink(&job, &mkv, &thumbnail(&mkv, &jpg).unwrap(), None, 5_000_000, &dir.join("k"), &|_| {}).unwrap();
        assert!(shared.ends_with("b.mp4"), "a file that fits is still converted when chats can't play it");

        job.cancel();
        assert_eq!(export(&job, &clip, &meta, &cuts, true, &|_| {}).unwrap_err(), "Cancelled");
        assert!(clip.exists());
        job.reset();
        assert_eq!(export(&job, &clip, &meta, &cuts, true, &|_| {}).unwrap(), clip);
        assert!((thumbnail(&clip, &jpg).unwrap().duration - 2.5).abs() < 0.1);
        assert!(!fs::read_dir(&dir).unwrap().flatten().any(|f| f.file_name().to_string_lossy().contains(TEMP_MARK)));
        fs::remove_dir_all(&dir).unwrap();
    }
}
