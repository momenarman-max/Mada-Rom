import test from "node:test";
import assert from "node:assert/strict";
import { fromLandmarks, type Landmark } from "../lib/geometry";
import { reflectedArm } from "../lib/landmarkers";
import { patientFrame } from "../lib/tracking";

const point = (x: number, y: number, visibility = 1): Landmark => ({
  x,
  y,
  visibility,
});

function projected() {
  const p = Array.from({ length: 33 }, () => point(0.5, 0.5));
  p[11] = point(0.35, 0.35);
  p[13] = point(0.55, 0.35);
  p[15] = point(0.57, 0.38);
  p[23] = point(0.35, 0.7);
  p[12] = point(0.75, 0.35);
  const m = Array.from({ length: 33 }, () => point(0.5, 0.5));
  m[12] = point(0.65, 0.35);
  m[14] = point(0.45, 0.35);
  m[16] = point(0.45, 0.4);
  return { p, m };
}

test("a visibly longer same-side reflected forearm can corroborate the elbow without moving the shoulder", () => {
  const { p, m } = projected();
  const shoulder = patientFrame(3, "left", 1000, 1000, [p]);
  p[13].reflectedArm = reflectedArm(p, m, 0, 1000, 1000);
  assert.ok(p[13].reflectedArm);
  for (const id of [9, 10]) {
    const frame = patientFrame(id, "left", 1000, 1000, [p])!;
    assert.ok(frame.verifyVisibility);
    assert.ok(Math.abs(frame.angle - (id === 9 ? 90 : -90)) < 1e-7);
    assert.deepEqual(frame.points.at(-1), [0.55, 0.4]);
  }
  assert.deepEqual(patientFrame(3, "left", 1000, 1000, [p]), shoulder);
});

test("weak, remote, shorter or mismatched chains never replace a visible arm", () => {
  const { p, m } = projected();
  for (const q of [point(0.45, 0.4, 0.5), point(0.8, 0.9), point(0.45, 0.36)]) {
    m[16] = q;
    assert.equal(reflectedArm(p, m, 0, 1000, 1000), undefined);
  }
  m[16] = point(0.45, 0.4);
  p[15].visibility = 0.4;
  assert.equal(reflectedArm(p, m, 0, 1000, 1000), undefined);
  assert.equal(patientFrame(9, "left", 1000, 1000, [p]), null);
});

test("a valid square keeps its existing projection even with a second arm view", () => {
  const { p, m } = projected();
  const square = {
    kind: "square",
    width: 1000,
    height: 1000,
    toPlane: (q) => q,
    toImage: (q) => q,
  } satisfies import("../lib/calibration").Calibration;
  const read = () =>
    patientFrame(9, "left", 1000, 1000, [p], undefined, undefined, square);
  const before = read();
  assert.ok(before);
  p[13].reflectedArm = reflectedArm(p, m, 0, 1000, 1000);
  assert.deepEqual(read(), before);
});

test("a doubled-back torso preserves its shoulder angle and requests review", () => {
  const { p } = projected();
  p[23] = point(0.4, 0.1);
  p[25] = point(0.35, 0.6);
  p[27] = point(0.35, 0.9);
  const f = patientFrame(3, "left", 1000, 1000, [p])!;
  assert.equal(f.angle, fromLandmarks(3, "left", 1000, 1000, p)?.angle);
  assert.ok(f.verifyVisibility);
  p[25].visibility = 0.4;
  assert.equal(
    patientFrame(3, "left", 1000, 1000, [p])!.verifyVisibility,
    undefined,
  );
});
test("profile correction needs matching hip and shoulder anchors with a hidden far arm", () => {
  const { p, m } = projected();
  p[12] = point(0.36, 0.35);
  p[14].visibility = 0.15;
  p[16].visibility = 0.1;
  p[15].visibility = 0.73;
  m[24] = point(0.65, 0.7);
  m[14] = point(0.45, 0.4);
  m[16] = point(0.48, 0.44, 0.9);
  p[13].reflectedArm = reflectedArm(p, m, 0, 1000, 1000);
  const prior = fromLandmarks(3, "left", 1000, 1000, p)!;
  const f = patientFrame(3, "left", 1000, 1000, [p])!;
  assert.ok(f.verifyVisibility);
  assert.ok(Math.abs(f.angle - prior.angle) > 6);
  assert.deepEqual(f.points.at(-1), [0.55, 0.4]);
  m[24].y = 0.9;
  assert.equal(reflectedArm(p, m, 0, 1000, 1000), undefined);
  m[24].y = 0.7;
  p[14].visibility = 0.9;
  assert.equal(reflectedArm(p, m, 0, 1000, 1000), undefined);
});
