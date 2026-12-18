import { chromium } from "@playwright/test";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import ts from "typescript";

// Isolated browser page. All browser HTTP requests are fulfilled from a fixed
// allowlist. No physical camera, app login, clinic database or server required.
const assets = {
  "fist.jpg":
    "43fa1cabf3f90d574accc9a56986e2ee48638ce59fc65af1846487f73bb2ef24",
  "fist_landmarks.pbtxt":
    "4b0ad2b00d5f2d140450f9f168af0f7422ecf6b630b7d64a213bcf6f04fb078b",
  "victory.jpg":
    "84cb8853e3df614e0cb5c93a25e3e2f38ea5e4f92fd428ee7d867ed3479d5764",
  "victory_landmarks.pbtxt":
    "73fb59741872bc66b79982d4c9765a4128d6308cc5d919100615080c0f4c0c55",
  "pose.jpg":
    "c8a830ed683c0276d713dd5aeda28f415f10cd6291972084a40d0d8b934ed62b",
  "pose_landmarks.pbtxt":
    "69c79cdf3964d7819776eab1172e47e70684139d72a6d7edcbdd62dbb2ca5527",
  "thumb_up.jpg":
    "5d673c081ab13b8a1812269ff57047066f9c33c07db5f4178089e8cb3fdc0291",
  "thumb_up_landmarks.pbtxt":
    "feddaa81e188b9bceae12a96766f71e8ff3b2b316b4a31d64054d8a329e6015e",
  "pointing_up.jpg":
    "ecf8ca2611d08fa25948a4fc10710af9120e88243a54da6356bacea17ff3e36e",
  "pointing_up_landmarks.pbtxt":
    "6bfcd360c0caa82559396d387ac30e1d59efab3b3d96b5512f4f018d0abae7c4",
};
const out = ".tools/optics";
mkdirSync(out, { recursive: true });
for (const [file, hash] of Object.entries(assets)) {
  const path = ".tools/" + file;
  const b = existsSync(path)
    ? readFileSync(path)
    : Buffer.from(
        await (
          await fetch("https://storage.googleapis.com/mediapipe-assets/" + file)
        ).arrayBuffer(),
      );
  assert.equal(createHash("sha256").update(b).digest("hex"), hash, file);
  if (!existsSync(path)) writeFileSync(path, b);
}
const base = "http://127.0.0.1:3499";
const modules = new Map();
for (const name of [
  "geometry",
  "vision-markers",
  "tracking",
  "trial",
  "calibration",
  "landmarkers",
]) {
  const source = readFileSync("lib/" + name + ".ts", "utf8");
  modules.set(
    "/" + name,
    ts
      .transpileModule(source, {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
        },
      })
      .outputText.replaceAll('"@mediapipe/tasks-vision"', '"/tasks.mjs"'),
  );
}
const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ permissions: [], serviceWorkers: "block" });
  p.on("pageerror", (e) => console.error(e.message));
  p.on("console", (e) => {
    if (e.text().startsWith("Done ")) console.log(e.text());
  });
  await p.route("**/*", (route) => {
    const { origin, pathname: key } = new URL(route.request().url());
    if (origin !== base) return route.abort();
    const js = "text/javascript";
    if (key === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Camera QA</title>",
        headers: {
          "Content-Security-Policy":
            "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:",
          "Permissions-Policy": "camera=(), microphone=()",
        },
      });
    if (modules.has(key))
      return route.fulfill({ body: modules.get(key), contentType: js });
    if (key === "/tasks.mjs")
      return route.fulfill({
        path: "node_modules/@mediapipe/tasks-vision/vision_bundle.mjs",
        contentType: js,
      });
    if (key === "/lab.mjs")
      return route.fulfill({ path: "tests/camera/lab.mjs", contentType: js });
    if (
      key === "/marker-colours.bin" ||
      /^\/vision\/[\w.-]+\.(?:js|wasm|task)$/.test(key)
    )
      return route.fulfill({ path: "public" + key });
    if (Object.hasOwn(assets, key.slice(1)))
      return route.fulfill({ path: ".tools" + key });
    return route.abort();
  });
  await p.goto(base);
  const expectedRows = {
    markers: 792,
    anatomy: 324,
    movement: 488,
    motion: 8,
    extraHands: 234,
    calibrated: 1208,
    rotation: 288,
    stress: 344,
    framing: 94,
  };
  if (process.argv[2])
    assert.ok(
      Object.hasOwn(expectedRows, process.argv[2]),
      "Unknown camera test group",
    );
  const failures = [];
  for (const group of Object.keys(expectedRows)) {
    if (process.argv[2] && group !== process.argv[2]) continue;
    const rows = await p.evaluate(
      async (name) => (await import("/lab.mjs"))[name](),
      group,
    );
    const keys = Object.keys(rows[0]);
    writeFileSync(
      out + "/" + group + ".csv",
      [
        keys.join(","),
        ...rows.map((r) =>
          keys
            .map((k) =>
              typeof r[k] === "number" ? +r[k].toFixed(4) : (r[k] ?? ""),
            )
            .join(","),
        ),
      ].join("\n") + "\n",
    );
    const summary = {};
    for (const condition of new Set(rows.map((r) => r.condition))) {
      const all = rows.filter((r) => r.condition === condition);
      const valid = all.filter(
        (r) => Number.isFinite(r.angle) && Number.isFinite(r.expected),
      );
      const errors = valid
        .map((r) => Math.abs(r.angle - r.expected))
        .sort((a, b) => a - b);
      const mean = (l) =>
        l.length ? +(l.reduce((a, b) => a + b, 0) / l.length).toFixed(3) : null;
      summary[condition] = {
        attempts: all.length,
        detected: all.filter((r) => Number.isFinite(r.angle)).length,
        mae: mean(errors),
        bias: mean(valid.map((r) => r.angle - r.expected)),
        p95: mean(
          errors.slice(
            Math.ceil(errors.length * 0.95) - 1,
            Math.ceil(errors.length * 0.95),
          ),
        ),
        max: mean(errors.slice(-1)),
        atLeast9: errors.filter((e) => e >= 9).length,
      };
    }
    console.table(summary);
    writeFileSync(
      out + "/" + group + ".json",
      JSON.stringify(summary, null, 2) + "\n",
    );
    assert.equal(rows.length, expectedRows[group], group);
    if (group === "stress") {
      const missing = rows.filter((r) => r.angle === null);
      // Two unobservable knuckles were already absent from the v5 run.
      // Report every abstention and fail on any additional missing joint.
      if (missing.length) console.table(missing);
      assert.ok(
        missing.length <= 2 &&
          missing.every(
            (r) =>
              r.condition === "Hand-compact" &&
              r.name === "fist" &&
              r.side === "left" &&
              [21, 23].includes(r.movement),
          ),
      );
    }
    // Do not improve accuracy by dropping measurements. The negative controls
    // (overlap, absent/duplicate or sub-resolution targets) must abstain.
    for (const row of rows) {
      if (group === "stress" && row.angle === null) continue;
      const reject = row.expected === null || row.condition === "distant";
      if (
        reject
          ? row.angle !== null
          : !Number.isFinite(row.angle) ||
            !Number.isFinite(row.expected) ||
            Math.abs(row.angle - row.expected) >= 9
      ) {
        failures.push({ group, ...row });
      }
    }
    if (group === "markers") {
      const standard = summary.landscape;
      assert.ok(standard.detected === standard.attempts && standard.max < 2);
      assert.equal(summary.occluded.detected, 0);
      assert.equal(summary.ambiguous.detected, 0);
    } else if (group === "anatomy")
      assert.ok(
        summary["Full-natural"].detected &&
          summary["Heavy-natural"].detected &&
          summary["Hand-natural"].detected,
      );
    else if (group === "movement") {
      const good = rows.filter((r) => r.condition === "aligned");
      assert.equal(good.length, 44 * 2 * 5);
      assert.ok(good.every((r) => r.angle !== null && Math.abs(r.error) < 1));
      assert.equal(summary.coincident.attempts, 8);
      assert.equal(summary.coincident.detected, 0);
    } else if (group === "motion") {
      assert.ok(
        rows.every(
          (r) =>
            r.complete &&
            r.angle !== null &&
            Math.abs(r.error) < 1 &&
            Math.abs(r.start - 20) < 1 &&
            !r.early,
        ),
      );
    } else if (group === "calibrated") {
      for (const side of ["left", "right"])
        for (let movement = 1; movement <= 44; movement++) {
          const subset = rows.filter(
            (r) => r.movement === movement && r.side === side,
          );
          for (const degree of [-10, 0, 20, 40, 60, 80])
            assert.equal(subset.filter((r) => r.expected === degree).length, 2);
          assert.ok(subset.every((r) => Number.isFinite(r.rawAngle)));
        }
      assert.ok(
        rows.some((r) => Math.abs(r.rawError) >= 9),
        "Perspective challenge did not stress the estimator",
      );
    }
  }
  if (failures.length) console.table(failures.slice(0, 20));
  assert.equal(
    failures.length,
    0,
    "Camera regression. Check all missing readings, false detections and absolute errors >= 9 degrees.",
  );
} finally {
  await browser.close();
}
