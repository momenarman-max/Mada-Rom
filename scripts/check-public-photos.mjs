import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import ts from "typescript";

// Isolated browser page. All browser HTTP requests are fulfilled from a fixed
// allowlist. No physical camera, app login, clinic database or server required.
const [domain, split, version] = process.argv.slice(2);
assert.ok(
  ["body", "hand"].includes(domain) &&
    (domain === "hand"
      ? ["development", "final", "audit"]
      : ["development", "check", "final"]
    ).includes(split) &&
    ["v7", "v8", "current"].includes(version),
);
const dir = ".tools/validation8/";
const hand = domain === "hand";
// Freeze the photo selection and labels before running either release.
const manifestHash = {
  body: "b14863a1f994aa76eca59c98a33b27c36ec3cf3f31664d3f3d5f0f93ccf0f820",
  development:
    "5b2fab7c28f4c703dd1b5eb97b07e71a3be6a97d1f916041ec6048351c8eece8",
  final: "992234c938c9af8cbcd306980c19cc13530599a631f29d0b7f1aadb924092d39",
  audit: "e4fac729e0eade774b0cc7ea6032958c44d8e34afab0a5e56564b7d91493882b",
};
const read = (file) => {
  const data = readFileSync(file, "utf8");
  assert.equal(
    createHash("sha256").update(data).digest("hex"),
    manifestHash[hand ? split : "body"],
  );
  return JSON.parse(data);
};
const items = hand
  ? read(
      ".tools/handdata8/" + (split === "final" ? "holdout" : split) + ".json",
    )
  : read(dir + "plan.json").filter((x) => x.split === split);
const assets = {};
const samples = items.map((r, index) => {
  const name = "sample" + index + ".jpg",
    file = hand ? r.file : dir + r.name;
  assert.match(
    file,
    /^\.tools\/(validation8|handdata8)\/[\w/.-]+\.(?:jpg|png)$/i,
  );
  assert.ok(!file.includes(".."));
  assets[name] = file;
  const digest = createHash("sha256").update(readFileSync(file)).digest("hex");
  if (r.sha256) assert.equal(digest, r.sha256);
  const { width, height } = r;
  return {
    name,
    width,
    height,
    side: hand ? r.side : null,
    sides: hand ? [r.side] : Object.keys(r.arms),
  };
});
assert.equal(
  samples.length,
  hand
    ? split === "audit"
      ? 68
      : 30
    : { development: 24, check: 16, final: 30 }[split],
);
const poses = hand ? ["Hand"] : ["Full", "Heavy"];
const metrics = [];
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
  const source = readFileSync(
    (["landmarkers", "tracking", "geometry"].includes(name) &&
    version !== "current"
      ? dir + version + "/"
      : "lib/") +
      name +
      ".ts",
    "utf8",
  );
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
  args: ["--enable-unsafe-swiftshader", "--use-fake-device-for-media-stream"],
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
      return route.fulfill({
        body:
          readFileSync("tests/camera/lab.mjs", "utf8") + "\nexport {fixture}",
        contentType: js,
      });
    if (
      key === "/marker-colours.bin" ||
      /^\/vision\/[\w.-]+\.(?:js|wasm|task)$/.test(key)
    )
      return route.fulfill({ path: "public" + key });
    if (Object.hasOwn(assets, key.slice(1)))
      return route.fulfill({ path: assets[key.slice(1)] });
    return route.abort();
  });
  await p.goto(base);
  for (const model of poses) {
    const results = await p.evaluate(
      async ({ samples, model }) => {
        const { openLandmarkers } = await import("/landmarkers");
        const { patientFrame } = await import("/tracking");
        const { needsCloserView } = await import("/geometry");
        const { fixture } = await import("/lab.mjs");
        const hand = model === "Hand";
        const detector = await openLandmarkers(
          hand ? undefined : model.toLowerCase(),
          hand,
        );
        const ids = hand
          ? [11, 17, 19, 21, 23, 25, 27, 29, 31, 33, 35, 37, 39, 41, 43]
          : [3, 9, 5];
        const out = [];
        try {
          for (const sample of samples) {
            const image = new Image();
            image.src = "/" + sample.name;
            await image.decode();
            const w = image.naturalWidth,
              h = image.naturalHeight;
            if (w !== sample.width || h !== sample.height)
              throw Error("Wrong image dimensions");
            const feed = await fixture(w, h);
            try {
              for (let j = 0; j < 2; j++) {
                await feed.frame();
                detector.detect(feed.video, sample.side ?? "right");
              }
              await feed.frame((ctx) => ctx.drawImage(image, 0, 0));
              // Thumb and non-thumb movements use different refinement passes.
              const detection = detector.detect(
                feed.video,
                sample.side ?? "right",
                hand ? 21 : 9,
              );
              const thumb = hand
                ? detector.detect(feed.video, sample.side, 19)
                : null;
              for (const side of sample.sides)
                for (const id of ids) {
                  const branch =
                    hand && (id === 17 || id === 19) ? thumb : detection;
                  const f = patientFrame(
                    id,
                    side,
                    w,
                    h,
                    branch.poses,
                    branch.hand,
                  );
                  out.push({
                    name: sample.name,
                    model,
                    side,
                    id,
                    angle: f?.angle ?? null,
                    small: f
                      ? needsCloserView(f, id, side, w, h, "auto")
                      : null,
                    verify: f?.verifyVisibility ?? false,
                  });
                }
            } finally {
              feed.close();
            }
          }
        } finally {
          detector.close();
        }
        return out;
      },
      { samples, model },
    );
    console.log("Done " + model, results.length);
    for (const r of results) {
      const item = items[Number(r.name.match(/\d+/)[0])];
      const side = r.side,
        id = r.id;
      const labels = hand
        ? item.points.map(([x, y]) => [x * item.width, y * item.height])
        : item.arms[side];
      let chain;
      if (!hand) chain = id === 3 ? [1, 0, 2] : id === 9 ? [1, 2, 3] : [2, 3];
      else if (id === 11) chain = [17, 5];
      else if (id <= 19) chain = id === 17 ? [1, 2, 3] : [2, 3, 4];
      else {
        const root = 5 + Math.floor((id - 21) / 6) * 4,
          j = ((id - 21) % 6) / 2;
        chain = [j ? root + j - 1 : 0, root + j, root + j + 1];
      }
      const ref = chain.map((k) => labels[k]);
      const dir = (a, b) =>
        (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
      const turn =
        ref.length === 2
          ? dir(...ref) + 90
          : id === 3
            ? dir(ref[0], ref[2]) - dir(ref[0], ref[1])
            : dir(ref[1], ref[2]) - dir(ref[0], ref[1]);
      const wrap = (x) => ((x + 900) % 360) - 180;
      let expected = wrap(
        turn *
          (side === "right" ? 1 : -1) *
          ([9, 17, 19].includes(id) ? -1 : 1),
      );
      if (id === 3 && expected < -90) expected += 360;
      const angle = r.angle,
        error = angle === null ? null : Math.abs(wrap(angle - expected));
      assert.ok(
        Number.isFinite(expected) && (error === null || Number.isFinite(error)),
      );
      metrics.push({ ...r, name: String(item.id), expected, error });
    }
  }
  writeFileSync(
    dir +
      domain +
      (hand ? "-selected-" : "-") +
      split +
      "-" +
      version +
      ".json",
    JSON.stringify(metrics),
  );
  const vals = metrics
    .filter((x) => x.error !== null)
    .map((x) => x.error)
    .sort((a, b) => a - b);
  console.log(
    "all/valid/mean/median/max/under9",
    metrics.length,
    vals.length,
    vals.reduce((a, b) => a + b, 0) / vals.length,
    (vals[Math.floor(vals.length / 2)] +
      vals[Math.floor((vals.length - 1) / 2)]) /
      2,
    vals.at(-1),
    vals.filter((e) => e < 9).length,
  );
} finally {
  await browser.close();
}
