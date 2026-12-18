// Run before next dev/build. In the clinic, the browser uses same-origin assets only.
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const out = new URL("../public/vision/", import.meta.url);
const pkg = new URL(".", import.meta.resolve("@mediapipe/tasks-vision"));
await mkdir(out, { recursive: true });
for (const file of [
  "LICENSE",
  "NOTICE",
  "wasm/vision_wasm_internal.js",
  "wasm/vision_wasm_internal.wasm",
]) {
  await copyFile(new URL(file, pkg), new URL(file.split("/").at(-1), out));
}

const models = {
  hand_landmarker:
    "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1",
  pose_landmarker_full:
    "5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1",
  pose_landmarker_heavy:
    "64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b",
};
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
for (const [name, checksum] of Object.entries(models)) {
  const file = new URL(name + ".task", out);
  const local = await readFile(file).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (local && sha256(local) === checksum) continue;

  const family = name.startsWith("pose")
    ? "pose_landmarker"
    : "hand_landmarker";
  const url = `https://storage.googleapis.com/mediapipe-models/${family}/${name}/float16/1/${name}.task`;
  const response = await fetch(url);
  if (!response.ok)
    throw new Error(`${name} download failed (${response.status})`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== checksum)
    throw new Error(`${name} failed SHA-256 verification`);
  await writeFile(file, bytes);
}
