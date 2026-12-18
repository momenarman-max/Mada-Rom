import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import ts from "typescript";

// Isolated browser page. All browser HTTP requests are fulfilled from a fixed
// allowlist. No physical camera, app login, clinic database or server required.
const version = "v9",hand=true,dir=".tools/study10/";
const checksum=buf=>createHash('sha256').update(buf).digest('hex');
const readFile=f=>JSON.parse(readFileSync(f,'utf8'));
const items=[...['audit','development','holdout'].flatMap(t=>readFile('.tools/handdata8/'+t+'.json')),
  ...['development','check','final','extra'].flatMap(t=>readFile('.tools/new9/hand-'+t+'.json'))];
assert.equal(items.length,310);
const sourceLock=Object.fromEntries(['geometry','landmarkers','tracking'].map((key,i)=>[key,readFileSync('.tools/angle9/release.lock','utf8').trim().split(/\r?\n/)[i]]));
const assets = {};
const samples = items.map((r, index) => {
  const name = "sample" + index + ".jpg",
    file = r.file ?? dir + r.name;
  assert.match(
    file,
    /^\.tools\/(handdata8|new9)\/freihand_\d{8}\.jpg$/i,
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
    (["landmarkers", "tracking", "geometry"].includes(name) && version === "v8"
      ? dir + version + "/"
      : "lib/") +
      name +
      ".ts",
    "utf8",
  );
  if(sourceLock[name])assert.equal(checksum(readFileSync('lib/'+name+'.ts')).toUpperCase(),sourceLock[name]);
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
        const out = [], byImage=[];
        // All FreiHAND frames are 224x224. Reuse a single synthetic track.
        // Hand inference is stateless IMAGE mode. V9 equality is checked in prior.py.
        let feed = await fixture(224, 224);
        try {
          for (const sample of samples) {
            const image = new Image();
            image.src = "/" + sample.name;
            await image.decode();
            const w = image.naturalWidth,
              h = image.naturalHeight;
            if (w !== sample.width || h !== sample.height)
              throw Error("Wrong image dimensions");
            if (w!==224 || h!==224) throw Error("Unexpected image size");
            try {
              for (let attempt=0; ;attempt++) {
                try {
                  await feed.frame((ctx) => ctx.drawImage(image, 0, 0));
                  break;
                } catch (e) {
                  if (attempt>=2 || !String(e).includes('Synthetic video frame timed out')) throw e;
                  feed.close();
                  feed=await fixture(w,h);
                }
              }
              // Thumb and non-thumb movements use different refinement passes.
              const detection = detector.detect(
                feed.video,
                sample.side ?? "right",
                hand ? 21 : 9,
              );
              const rotation = hand
                ? detector.detect(feed.video, sample.side, 11)
                : null;
              const thumb = hand
                ? detector.detect(feed.video, sample.side, 19)
                : null;
              const frames={};
              byImage.push({name:sample.name,side:sample.side,w,h,hand:detection.hand??null,rotation:rotation?.hand??null,thumb:thumb?.hand??null,frames});
              for (const side of sample.sides)
                for (const id of ids) {
                  const branch =
                    id === 11
                      ? rotation
                      : hand && (id === 17 || id === 19)
                        ? thumb
                        : detection;
                  const f = patientFrame(
                    id,
                    side,
                    w,
                    h,
                    branch.poses,
                    branch.hand,
                  );
                  frames[id]=f??null;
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
              if (out.length % 150 === 0)
                console.log("Done " + model + " " + out.length);
            }
          }
        } finally {
          feed.close();
          detector.close();
        }
        return JSON.stringify({out,byImage});
      },
      { samples, model },
    );
    const {out,byImage}=JSON.parse(results);
    assert.equal(out.length,4650);
    assert.equal(byImage.length,310);
    for(const row of [...byImage,...out]){
      const id=items[Number(row.name.match(/\d+/)[0])].id;
      row.name=id;
    }
    assert.equal(new Set(out.map(r=>r.name+'/'+r.id)).size,4650);
    for(const [index,image] of byImage.entries()){
      assert.equal(image.name,items[index].id);
      assert.equal(Object.keys(image.frames).length,15);
      for (const kind of ['hand','rotation','thumb']) {
        const branch=image[kind];
        if(branch)for(const landmarks of branch.landmarks){
           assert.equal(landmarks.length,21);
           for(const point of landmarks)assert.ok([point.x,point.y,point.z].every(Number.isFinite));
        }
      }
      for(const row of out.slice(index*15,(index+1)*15)){
         assert.equal(row.name,image.name);
         assert.equal(row.angle,image.frames[row.id]?.angle??null);
      }
    }
    for(const [file,rows] of [['detections.json',byImage],['angles.json',out]]){
      const payload=JSON.stringify(rows);
      writeFileSync(dir+"prior-"+file,payload,{flag:'wx'});
      console.log(file,rows.length,checksum(payload));
    }
  }
} finally {
  await browser.close();
}
