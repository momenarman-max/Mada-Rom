import test from "node:test";
import assert from "node:assert/strict";
import { armNeedsReview, fromLandmarks, type Landmark } from "../lib/geometry";
import { patientFrame } from "../lib/tracking";

function pose() {
  const p: Landmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    visibility: 1,
  }));
  p[11] = { x: 0.4, y: 0.3 };
  p[13] = { x: 0.6, y: 0.3 };
  p[15] = { x: 0.6, y: 0.6 };
  p[23] = { x: 0.4, y: 0.7 };
  p[12] = { x: 0.2, y: 0.3 };
  p[14] = { x: 0.2, y: 0.6 };
  p[16] = { x: 0.1, y: 0.7 };
  return p;
}
test("arm perspective cue preserves the raw angle and marks a foreshortened forearm", () => {
  const p = pose();
  assert.equal(armNeedsReview(9, "left", p, 900, 600), false);
  p[15].y = 0.36;
  const f = patientFrame(9, "left", 900, 600, [p])!;
  assert.ok(f.verifyVisibility);
  assert.equal(f.angle, fromLandmarks(9, "left", 900, 600, p)?.angle);
  assert.equal(armNeedsReview(9, "right", p, 900, 600), false);
  assert.equal(armNeedsReview(3, "left", p, 900, 600), false);
});
test("wrist overlap and unavailable far wrist need a side check", () => {
  const p = pose();
  p[16] = { ...p[15] };
  assert.ok(armNeedsReview(5, "left", p, 900, 600));
  p[16].visibility = 0;
  assert.equal(armNeedsReview(5, "left", p, 900, 600), false);
  p[12] = { ...p[11] };
  assert.ok(armNeedsReview(6, "left", p, 900, 600));
  p[15].visibility = 0.4;
  assert.equal(patientFrame(6, "left", 900, 600, [p]), null);
});
test("trunk foreshortening and inconsistent arm rays ask for review without substituting another side", () => {
  const p = pose();
  p[23].y = 0.45;
  assert.ok(armNeedsReview(3, "left", p, 900, 600));
  const right = fromLandmarks(9, "right", 900, 600, p);
  p[13].armRaySpread = 15;
  assert.ok(armNeedsReview(9, "left", p, 900, 600));
  assert.deepEqual(patientFrame(9, "right", 900, 600, [p]), right);
  assert.equal(armNeedsReview(11, "left", p, 900, 600), false);
});
