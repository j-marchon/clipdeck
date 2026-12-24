import { convertFileSrc, invoke } from "@tauri-apps/api/core";

export const call = invoke;
let thumbsDir = "";
export const setThumbsDir = (d) => { thumbsDir = d; };
export const thumbUrl = (clip) => convertFileSrc(`${thumbsDir}\\${clip.key}.jpg`);
export const fileUrl = convertFileSrc;
/* the key changes with the file, so an edited clip is never served from the cache */
export const videoUrl = (clip) => `${convertFileSrc(clip.path)}?${clip.key}`;

/* Pictures are made four at a time: what is on screen first, the rest in the background. */
const waiting = [];
const asked = new Map();
let running = 0;
function pump() {
  while (running < 4 && waiting.length) {
    const job = waiting.shift();
    running++;
    call("thumb", { path: job.clip.path, key: job.clip.key })
      .then((meta) => { job.clip.meta = meta; job.done(meta); }, job.fail)
      .finally(() => { running--; pump(); });
  }
}
export function details(clip, urgent = true) {
  if (clip.meta) return Promise.resolve(clip.meta);
  const known = asked.get(clip.key);
  if (known) {
    const i = urgent ? waiting.indexOf(known.job) : -1;
    if (i > 0) waiting.unshift(...waiting.splice(i, 1));
    /* a rescan makes new objects for the same clip */
    return known.promise.then((meta) => (clip.meta = meta));
  }
  const job = { clip };
  const promise = new Promise((done, fail) => Object.assign(job, { done, fail }));
  asked.set(clip.key, { job, promise });
  promise.catch(() => asked.delete(clip.key)); // it can be asked again, once ffmpeg is there
  waiting[urgent ? "unshift" : "push"](job);
  pump();
  return promise;
}
/* the cached picture is gone: make it again */
export function redo(clip) {
  asked.delete(clip.key);
  clip.meta = null;
  return details(clip);
}
