import test from "node:test";
import assert from "node:assert/strict";
import { filterClips, groupByDate, isCut, kept, moveMark, newCut, split, time, toggle, trimEnd, trimStart } from "./lib.js";

test("cutting", () => {
  let c = split(split(newCut(30), 10), 12);
  assert.deepEqual(c.marks, [0, 10, 12, 30]);
  assert.equal(isCut(c, 30), false, "splitting alone removes nothing");
  c = toggle(c, 1);
  assert.deepEqual(kept(c), [{ start: 0, end: 10 }, { start: 12, end: 30 }]);
  assert.equal(split(c, 10.05), c, "too close to an edge");
  assert.equal(moveMark(c, 1, 50, 30).marks[1], 11.9);
  assert.equal(moveMark(c, 3, 50, 30).marks[3], 30);
  assert.deepEqual(trimStart(c, 11), { marks: [11, 12, 30], off: [true, false] });
  assert.deepEqual(trimStart(c, 20), { marks: [20, 30], off: [false] });
  assert.deepEqual(trimEnd(c, 5), { marks: [0, 5], off: [false] });
  assert.deepEqual(trimEnd(trimEnd(c, 20), 25).marks, [0, 10, 12, 25], "can be widened again");
  assert.deepEqual(trimStart(trimStart(c, 5), 2).marks, [2, 10, 12, 30]);
  assert.deepEqual(trimStart(c, 30), c, "never trims everything");
  assert.deepEqual(kept({ marks: [9.98, 10, 12, 30], off: [false, true, false] }), [{ start: 12, end: 30 }], "a sliver is not kept");
});

test("filters by game, favourite and date", () => {
  const now = new Date(2026, 11, 21, 15).getTime();
  const at = (d, h = 12) => new Date(2026, 11, d, h).getTime();
  const clips = [{ path: "a", game: "CS", modified: at(21) }, { path: "b", game: "RL", modified: at(20, 23) }, { path: "c", game: "CS", modified: at(1) }, { path: "d", game: "DBD", modified: 0 }];
  const f = (o) => filterClips(clips, { games: new Set(), favorites: new Set(["b"]), range: "all", ...o }, now).map((c) => c.path).join("");
  assert.equal(f({}), "abcd");
  assert.equal(f({ games: new Set(["CS", "RL"]) }), "abc");
  assert.equal(f({ onlyFavorites: true }), "b");
  assert.equal(f({ range: "today" }), "a");
  assert.equal(f({ range: "week" }), "ab");
  assert.equal(f({ range: "custom", from: "2026-12-01", to: "2026-12-20" }), "bc");
  assert.equal(f({ range: "custom", to: "2026-12-20" }), "bcd");
  const groups = groupByDate([...clips.slice(0, 2), { modified: at(16) }, { modified: at(14) }, { modified: at(1) }, { modified: new Date(2025, 11, 30).getTime() }], now);
  assert.deepEqual(groups.map((g) => `${g.label} ${g.clips.length}`), ["Today 1", "Yesterday 1", "This week 1", "December 2", "December 2025 1"]);
});

test("time", () => {
  assert.equal(time(65.4), "1:05");
  assert.equal(time(65.46, true), "1:05.4");
  assert.equal(time(3661), "1:01:01");
});

test("latest, recent and search", () => {
  const now = new Date("2026-12-22T12:00").getTime();
  const at = (day, name) => ({ name, game: "G", path: name, modified: new Date(`2026-12-${day}T10:00`).getTime() });
  const clips = [at("18", "ace"), at("20", "Clutch"), at("10", "old")];
  const names = (f) => filterClips(clips, { games: new Set(), ...f }, now).map((c) => c.name);
  assert.deepEqual(names({ range: "latest" }), ["Clutch"]);
  assert.deepEqual(names({ range: "recent" }), ["Clutch"]);
  assert.deepEqual(names({ range: "weeks" }), ["ace", "Clutch", "old"]);
  assert.deepEqual(names({ range: "all", query: "clu" }), ["Clutch"]);
});
