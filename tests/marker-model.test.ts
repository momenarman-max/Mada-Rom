import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { markerPoints } from "../lib/vision-markers";
import { measure } from "../lib/geometry";
const model = readFileSync("public/marker-colours.bin");
test("shipped marker table is the evaluated classifier", () => {
  assert.equal(model.length, 32768);
  assert.equal(
    createHash("sha256").update(model).digest("hex"),
    JSON.parse(readFileSync("docs/marker-evaluation.json", "utf8")).sha256,
  );
});
function scene(angle: number, brightness: number, hide = false, extra = false) {
  const width = 240,
    height = 200,
    data = new Uint8ClampedArray(width * height * 4);
  const dot = (x: number, y: number, rgb: number[]) => {
    for (let u = -5; u <= 5; u++)
      for (let v = -5; v <= 5; v++)
        if (u * u + v * v <= 25)
          data.set(
            rgb.map((n) => n * brightness),
            ((Math.round(y) + v) * width + Math.round(x) + u) * 4,
          );
  };
  const a = (angle * Math.PI) / 180;
  dot(110, 25, [217, 39, 28]);
  dot(110, 100, [38, 188, 56]);
  if (!hide) dot(110 + 77 * Math.sin(a), 100 + 77 * Math.cos(a), [41, 61, 202]);
  if (extra) dot(20, 100, [41, 61, 202]);
  return { data, width, height } as ImageData;
}
test("marker-mode angle survives dimmed synthetic scenes and rejects missing or duplicate patches", () => {
  let captured = 0,
    baseline = 0,
    delta = 0;
  for (const side of ["left", "right"] as const)
    for (const brightness of [0.36, 0.48, 0.7, 0.85, 1])
      for (let a = 0; a <= 155; a += 5) {
        const image = scene(a * (side === "right" ? 1 : -1), brightness);
        if (markerPoints(image, false)) baseline++;
        const pts = markerPoints(image, false, model);
        assert.ok(pts);
        captured++;
        const m = measure(9, side, pts, image.width, image.height)!;
        delta = Math.max(delta, Math.abs(m.angle - a));
        assert.equal(
          markerPoints(scene(a, brightness, true), false, model),
          null,
        );
        assert.equal(
          markerPoints(scene(a, brightness, false, true), false, model),
          null,
        );
      }
  assert.ok(captured > baseline);
  assert.ok(delta < 1);
  console.log({ captured, baseline, maxError: delta });
});
