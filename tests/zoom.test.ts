import assert from "node:assert/strict";
import test from "node:test";
import { type Hands } from "../lib/landmarkers";
import { patientFrame } from "../lib/tracking";

function sample(angle: number) {
  const p = Array.from({ length: 21 }, (_, i) => ({
    x: 0.05 + i * 0.035,
    y: 0.88,
    z: 0,
    visibility: 1,
  }));
  p[0] = { ...p[0], x: 0.15, y: 0.42 };
  p[5] = { ...p[5], x: 0.35, y: 0.42 };
  const turn = (angle * Math.PI) / 180;
  p[6] = {
    ...p[6],
    x: 0.35 + 0.18 * Math.cos(turn),
    y: 0.42 + 0.18 * Math.sin(turn),
  };
  p[7] = { ...p[7], x: 0.63, y: 0.64 };
  p[8] = { ...p[8], x: 0.67, y: 0.74 };
  return p;
}
test("moderate zoom resolves an index movement while a tight crop preserves the reference", () => {
  const h: Hands = {
    landmarks: [sample(24)],
    compactZoom: true,
    scaleReference: sample(20),
    handedness: [
      [{ categoryName: "Right", score: 0.99, displayName: "Right", index: 0 }],
    ],
  };
  for (const mildZoom of [false, true]) {
    h.mildZoom = mildZoom;
    const mcp = patientFrame(21, "right", 600, 600, undefined, h)!;
    const pip = patientFrame(23, "right", 600, 600, undefined, h)!;
    assert.ok(Math.abs(Math.abs(mcp.angle) - (mildZoom ? 24 : 20)) < 1e-6);
    assert.equal(pip.extra?.[21], mcp.angle);
  }
});
