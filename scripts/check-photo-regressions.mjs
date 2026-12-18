// Local, nonclinical fixture audit. Only publish aggregate results.
// Compare before rounding, keep all misses, and never tune on final or audit.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const dir = ".tools/validation8/";
const handDir = ".tools/handdata8/";
const load = (file) => JSON.parse(readFileSync(file, "utf8"));
const hashes = new Set();
function register(file) {
  const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
  assert.ok(!hashes.has(hash), "Reused photo: " + file);
  hashes.add(hash);
}
for (const old of ["fist", "pose", "thumb_up", "victory", "pointing_up"])
  register(".tools/" + old + ".jpg");
const runs = [
  ["COCO", "development", 24, 216],
  ["FreiHAND", "development", 30, 450],
  ["COCO", "check", 16, 132],
  ["COCO", "final", 30, 246],
  ["FreiHAND", "final", 30, 450],
  ["FreiHAND", "audit", 68, 1020],
];
const rows = [];
const key = (r) => [r.name, r.model, r.side, r.id].join("/");
function validatedError(r) {
  if (r.angle === null) {
    assert.equal(r.error, null);
    return null;
  }
  assert.ok(
    Number.isFinite(r.angle) &&
      Number.isFinite(r.error) &&
      Number.isFinite(r.expected),
  );
  const gap = ((r.angle - r.expected) * Math.PI) / 180;
  const diff =
    (Math.abs(Math.atan2(Math.sin(gap), Math.cos(gap))) * 180) / Math.PI;
  assert.ok(Math.abs(diff - r.error) < 1e-8, key(r));
  return r.error;
}
for (const [dataset, split, count, attempts] of runs) {
  const hand = dataset === "FreiHAND";
  const items = hand
    ? load(handDir + (split === "final" ? "holdout" : split) + ".json")
    : load(dir + "plan.json").filter((x) => x.split === split);
  assert.equal(items.length, count);
  const wanted = new Set();
  for (const item of items) {
    register(hand ? item.file : dir + item.name);
    for (const model of hand ? ["Hand"] : ["Full", "Heavy"])
      for (const side of hand ? [item.side] : Object.keys(item.arms))
        for (const id of hand
          ? [11, 17, 19, 21, 23, 25, 27, 29, 31, 33, 35, 37, 39, 41, 43]
          : [3, 5, 9])
          wanted.add(key({ name: item.id, model, side, id }));
  }
  const prefix = dir + (hand ? "hand-selected-" : "body-") + split + "-";
  const [previous, current] = ["v7", "v8"].map((v) =>
    load(prefix + v + ".json"),
  );
  assert.equal(wanted.size, attempts);
  assert.equal(previous.length, attempts);
  assert.equal(current.length, attempts);
  const lookup = new Map(current.map((x) => [key(x), x]));
  assert.equal(lookup.size, attempts);
  for (const before of previous) {
    const name = key(before);
    assert.ok(wanted.delete(name), name);
    const after = lookup.get(name);
    assert.ok(after, name);
    assert.equal(before.expected, after.expected, name);
    const prev = validatedError(before),
      next = validatedError(after);
    const change =
      prev === null
        ? next === null
          ? "missing_both"
          : "added"
        : next === null
          ? "lost"
          : next === prev
            ? "unchanged"
            : next < prev
              ? "better"
              : "worse";
    rows.push({
      dataset,
      split,
      photo: before.name,
      mode: before.model,
      side: before.side,
      movement: before.id,
      v7_angle: before.angle,
      v7_error: prev,
      v7_review: !!(before.small || before.verify),
      v8_angle: after.angle,
      v8_error: next,
      v8_review: !!(after.small || after.verify),
      change,
    });
  }
}
assert.equal(hashes.size, 203);
function report(set) {
  const valid = set.filter((x) => x.v8_error !== null);
  const errors = valid.map((r) => r.v8_error).sort((a, b) => a - b);
  const count = (change) => set.filter((x) => x.change === change).length;
  return {
    attempts: set.length,
    readings: errors.length,
    below9: errors.filter((e) => e < 9).length,
    mean: +(errors.reduce((a, b) => a + b, 0) / errors.length).toFixed(4),
    max: +errors.at(-1).toFixed(4),
    flagged: valid.filter((x) => x.v8_review).length,
    unflagged9plus: valid.filter((x) => !x.v8_review && x.v8_error >= 9).length,
    improved: count("better"),
    worse: count("worse"),
    lost: count("lost"),
    added: count("added"),
  };
}
const withheld = rows.filter((x) => x.split === "final" || x.split === "audit");
console.table(
  Object.fromEntries([
    ...runs.map(([domain, split]) => [
      domain + " " + split,
      report(rows.filter((x) => x.dataset === domain && x.split === split)),
    ]),
    ["unseen", report(withheld)],
    ["all", report(rows)],
  ]),
);
const regressions = rows.filter(
  (x) => x.change === "lost" || x.change === "worse",
);
if (regressions.length) console.table(regressions.slice(0, 10));
assert.equal(regressions.length, 0, "A reading got worse or disappeared");
if (process.argv.includes("--write")) {
  const fmt = (n) => (n === null ? "" : n.toFixed(4));
  const lines = rows.map((row) =>
    Object.entries(row)
      .map(([k, v]) => (/_angle$|_error$/.test(k) ? fmt(v) : v))
      .join(","),
  );
  writeFileSync(
    "docs/Unseen-Photos-v8.csv",
    "\uFEFF" + [Object.keys(rows[0]).join(","), ...lines, ""].join("\r\n"),
  );
}
