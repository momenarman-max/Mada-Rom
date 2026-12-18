// Run after scripts/check-camera.mjs. This is an offline release check only.
// The detector never reads references or prior recorded angles.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

function rows(path) {
  const [head, ...lines] = readFileSync(path, "utf8")
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/);
  const columns = head.split(",");
  return lines.map((line) => {
    // These two machine-generated schemas contain no quoted text.
    const fields = line.split(",");
    assert.equal(fields.length, columns.length, path);
    return Object.fromEntries(columns.map((k, i) => [k, fields[i]]));
  });
}
const key = (r) =>
  [r.group, r.condition, r.name, r.mirrored, r.side, r.movement, r.repeat].join(
    "/",
  );
const optics = (name) =>
  rows(".tools/optics/" + name + ".csv").map((r) => ({ group: name, ...r }));
const baseline = (suffix) => rows("docs/Live-Angles-v8" + suffix + ".csv");
const current = (suffix) =>
  suffix
    ? optics(suffix.slice(1))
    : ["anatomy", "extraHands", "rotation"].flatMap(optics);
function stats(entries) {
  const valid = entries.filter((r) => r.v9_angle !== "");
  const errors = valid.map((r) => r.v9_abs_error).sort((a, b) => a - b);
  return {
    attempts: entries.length,
    received: valid.length,
    better: valid.filter((r) => r.v9_abs_error < +r.v8_abs_error).length,
    same: valid.filter((r) => r.v9_abs_error === +r.v8_abs_error).length,
    worse: valid.filter((r) => r.v9_abs_error > +r.v8_abs_error).length,
    mean: +(errors.reduce((a, b) => a + b, 0) / valid.length).toFixed(4),
    p95: errors[Math.ceil(errors.length * 0.95) - 1],
    max: errors.at(-1),
  };
}
const outputs = [];
for (const suffix of ["", "-stress", "-framing"]) {
  const prior = baseline(suffix);
  const latest = current(suffix);
  assert.equal(prior.length, suffix === "-framing" ? 94 : suffix ? 344 : 846);
  assert.equal(latest.length, prior.length);
  const index = new Map(latest.map((r) => [key(r), r]));
  assert.equal(index.size, prior.length);
  assert.equal(new Set(prior.map(key)).size, index.size);
  const joined = prior.map((r) => {
    const after = index.get(key(r));
    assert.ok(after, key(r));
    assert.equal(after.expected, r.expected, key(r));
    assert.equal(
      after.angle === "",
      r.v8_angle === "",
      "Changed coverage: " + key(r),
    );
    const direct = after.angle === "" ? "" : Math.abs(Number(after.error));
    const error =
      direct === ""
        ? ""
        : Number(
            Math.abs(((Number(after.error) + 540) % 360) - 180).toFixed(4),
          );
    if (direct !== "") {
      assert.ok(
        Number.isFinite(+after.angle) && Number.isFinite(+after.expected),
      );
      assert.ok(
        Math.abs(Math.abs(+after.angle - +after.expected) - direct) < 0.00011,
        key(r),
      );
    }
    return {
      ...r,
      v9_angle: after.angle,
      v9_direct_abs_error: direct,
      v9_abs_error: error,
    };
  });
  const recovered = joined.filter(
    (r) => r.v5_abs_error !== undefined && +r.v6_abs_error > +r.v5_abs_error,
  );

  const worse = joined.filter((r) => +r.v9_abs_error > +r.v8_abs_error);
  const remaining = recovered.filter((r) => r.v9_abs_error > +r.v5_abs_error);
  console.log(
    suffix || "original",
    stats(joined),
    "recovered",
    recovered.length - remaining.length,
  );
  if (worse.length || remaining.length)
    console.table(
      [...new Set([...worse, ...remaining])].map((r) => ({
        key: key(r),
        v5: r.v5_abs_error,
        v8: r.v8_abs_error,
        current: r.v9_abs_error,
      })),
    );
  assert.equal(worse.length, 0, "One or more v8 readings got worse");
  assert.equal(remaining.length, 0, "Unresolved v5 regressions");
  assert.ok(stats(joined).max <= 4.6299, "The v8 peak must not increase");
  const cols = Object.keys(joined[0]);
  outputs.push([
    "docs/Live-Angles-v9" + suffix + ".csv",
    "\uFEFF" +
      [
        cols.join(","),
        ...joined.map((r) => cols.map((k) => r[k]).join(",")),
      ].join("\r\n") +
      "\r\n",
  ]);
}
if (process.argv.includes("--write"))
  for (const [path, content] of outputs) writeFileSync(path, content);
