/* Pure logic: filters, dates and the cut list. Tested in lib.test.js. */

export const DEFAULTS = {
  animations: true, hoverPreview: true, loop: true, confirmDelete: true, gamesOpen: false,
  saveMode: "ask", shareMB: 20, volume: 1, muted: false,
};

const DAY = 86400000;
const startOfDay = (t) => new Date(t).setHours(0, 0, 0, 0);
/* "2026-12-21" from a date input, as local midnight */
const localDay = (s) => new Date(`${s}T00:00`).getTime();

/* range: all | latest (the newest day with clips) | recent (3 days) | today | week | weeks | month | quarter | custom (from/to are date input values, both optional) */
export function filterClips(clips, { games, favorites, onlyFavorites, query = "", range, from, to }, now = Date.now()) {
  const today = startOfDay(now);
  const back = (days) => startOfDay(today - (days - 1) * DAY);
  const latest = () => startOfDay(clips.reduce((n, c) => Math.max(n, c.modified), 0));
  const min = range === "latest" ? latest() : ({ today, recent: back(3), week: back(7), weeks: back(14), month: back(30), quarter: back(91), custom: from ? localDay(from) : 0 }[range] ?? 0);
  const words = query.trim().toLowerCase();
  const max = range === "custom" && to ? startOfDay(localDay(to) + 1.5 * DAY) : Infinity;
  return clips.filter((c) =>
    (!games.size || games.has(c.game)) && (!words || `${c.name} ${c.game}`.toLowerCase().includes(words)) && (!onlyFavorites || favorites.has(c.path)) && c.modified >= min && c.modified < max);
}

/* Today, Yesterday, This week, then months: a row per day would leave most of the window empty. */
export function groupByDate(clips, now = Date.now()) {
  const groups = [];
  const today = startOfDay(now), yesterday = startOfDay(today - DAY / 2), week = startOfDay(today - 6 * DAY);
  const thisYear = new Date(now).getFullYear();
  for (const c of clips) {
    const d = new Date(c.modified);
    const label = c.modified >= today ? "Today" : c.modified >= yesterday ? "Yesterday" : c.modified >= week ? "This week"
      : d.toLocaleDateString("en-GB", { month: "long", year: d.getFullYear() === thisYear ? undefined : "numeric" });
    if (groups.at(-1)?.label !== label) groups.push({ label, clips: [] });
    groups.at(-1).clips.push(c);
  }
  return groups;
}
export const shortDate = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function time(s, tenths = false) {
  s = Math.max(0, tenths ? Math.floor(s * 10 + 1e-6) / 10 : Math.floor(s + 1e-6));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  const sec = (s % 60).toFixed(tenths ? 1 : 0).padStart(tenths ? 4 : 2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
export const size = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

/* ---------- the cut list ----------
   marks: the edges of the pieces, in seconds, in order. off[i] says the piece
   between marks[i] and marks[i + 1] is cut out. What is outside the first and
   last mark is trimmed away. */
export const MIN_PIECE = 0.1;
export const newCut = (duration) => ({ marks: [0, duration], off: [false] });
export const pieceAt = ({ marks, off }, t) => off.findIndex((_, i) => t >= marks[i] && t < marks[i + 1]);

export function split(cut, t) {
  const i = pieceAt(cut, t);
  if (i < 0 || t - cut.marks[i] < MIN_PIECE || cut.marks[i + 1] - t < MIN_PIECE) return cut;
  return { marks: cut.marks.toSpliced(i + 1, 0, t), off: cut.off.toSpliced(i, 0, cut.off[i]) };
}
export const toggle = (cut, i) => (i < 0 ? cut : { ...cut, off: cut.off.with(i, !cut.off[i]) });
/* drags one edge, stopping at its neighbours (or the ends of the clip) */
export function moveMark({ marks, off }, i, t, duration) {
  const min = i ? marks[i - 1] + MIN_PIECE : 0;
  const max = i < marks.length - 1 ? marks[i + 1] - MIN_PIECE : duration;
  return { off, marks: marks.with(i, Math.min(max, Math.max(min, t))) };
}
/* start or end here, dropping the pieces that end up outside */
export function trimStart({ marks, off }, t) {
  const drop = marks.findLastIndex((m, i) => i < off.length && m <= t);
  if (t > marks.at(-1) - MIN_PIECE) return { marks, off };
  return drop < 0 ? { off, marks: marks.with(0, t) } : { marks: [t, ...marks.slice(drop + 1)], off: off.slice(drop) };
}
export function trimEnd({ marks, off }, t) {
  const drop = marks.findIndex((m, i) => i > 0 && m >= t);
  if (t < marks[0] + MIN_PIECE) return { marks, off };
  return drop < 0 ? { off, marks: marks.with(-1, t) } : { marks: [...marks.slice(0, drop), t], off: off.slice(0, drop) };
}
/* what is left, neighbours joined; a sliver too short to export is dropped (`check` in media.rs) */
export function kept({ marks, off }) {
  const out = [];
  off.forEach((gone, i) => {
    if (gone) return;
    if (out.at(-1)?.end === marks[i]) out.at(-1).end = marks[i + 1];
    else out.push({ start: marks[i], end: marks[i + 1] });
  });
  return out.filter((p) => p.end - p.start >= MIN_PIECE / 2);
}
export const isCut = (cut, duration) => {
  const k = kept(cut);
  return !(k.length === 1 && k[0].start < 0.01 && k[0].end > duration - 0.01);
};
