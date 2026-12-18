import assert from "node:assert/strict";
import test from "node:test";
import { fromLandmarks, occluded, type Landmark } from "../lib/geometry";
import {
  combinePoses,
  fuseExposure,
  mergeHands,
  unpadHands,
  type Hands,
} from "../lib/landmarkers";

function single(): Hands {
  const hand = Array.from({ length: 21 }, (_, i) => ({
    x: 0.2 + 0.01 * i,
    y: 0.8 - 0.02 * i,
    z: 0.01,
    visibility: 1,
  }));
  return {
    landmarks: [hand],
    worldLandmarks: [structuredClone(hand)],
    handedness: [
      [{ categoryName: "Right", displayName: "Right", score: 0.95, index: 0 }],
    ],
  };
}
test("dim-light fusion requires a matching hand and does not invent depth or combine two subjects", () => {
  const a = single(),
    b = single();
  b.landmarks[0][6].x += 0.006;
  const fused = fuseExposure(a, b, 640, 480);
  assert.ok(Math.abs(fused.landmarks[0][6].x - 0.263) < 1e-7);
  assert.equal(fused.worldLandmarks, a.worldLandmarks);
  assert.equal((fused.landmarks[0][6] as Landmark).depthPair, undefined);
  b.landmarks[0][6].x += 0.2;
  assert.equal(fuseExposure(a, b, 640, 480), a);
  const c = single();
  c.handedness[0][0].categoryName = "Left";
  assert.equal(fuseExposure(a, c, 640, 480), a);
  c.landmarks.push(single().landmarks[0]);
  assert.equal(fuseExposure(a, c, 640, 480).landmarks.length, 0);
});
test("inverting screen padding and a left-hand flip restores image points and anatomical labels", () => {
  const a = single();
  a.landmarks[0][4] = { x: 0.6875, y: 0.3125, z: 0.075, visibility: 1 };
  const b = unpadHands(a, "left", 0.75);
  const point = b.landmarks[0][4];
  assert.equal(point.x, 0.25);
  assert.equal(point.y, 0.25);
  assert.ok(Math.abs(point.z - 0.1) < 1e-8);
  assert.equal(b.handedness[0][0].categoryName, "Left");
  assert.equal(a.handedness[0][0].categoryName, "Right");
  assert.equal(unpadHands(a, "right", 0.75).landmarks[0][4].x, 0.75);
});
test("two scales only merge the same confident hand and preserve multi-hand ambiguity", () => {
  const a = single(),
    b = single();
  b.landmarks[0][5].x += 0.006;
  const merged = mergeHands(a, b, 640, 480);
  assert.ok(Math.abs(merged.landmarks[0][5].x - 0.253) < 1e-8);
  assert.ok((merged.landmarks[0] as Landmark[])[5].depthPair);
  b.landmarks[0][5].x += 0.2;
  assert.equal(mergeHands(a, b, 640, 480).landmarks.length, 0);
  const c = single();
  c.handedness[0][0].score = 0.6;
  assert.equal(mergeHands(a, c, 640, 480).landmarks.length, 0);
  c.handedness[0][0].score = 0.99;
  c.handedness[0][0].categoryName = "Left";
  assert.equal(mergeHands(a, c, 640, 480).landmarks.length, 0);
  c.landmarks.push(single().landmarks[0]);
  assert.equal(mergeHands(a, c, 640, 480).landmarks.length, 2);
});
test("close thumb points need two consistent depth estimates, and a coincident point is never accepted", () => {
  const hand: Landmark[] = Array.from({ length: 21 }, () => ({
    x: 0.15,
    y: 0.2,
    z: 0,
  }));
  hand[0] = { x: 0.2, y: 0.8 };
  hand[9] = { x: 0.6, y: 0.8 };
  hand[2] = { x: 0.3, y: 0.5 };
  hand[3] = { x: 0.4, y: 0.5 };
  hand[4] = { x: 0.5, y: 0.4, z: 0.05, depthPair: [0.05, 0.04] };
  hand[11] = { x: 0.53, y: 0.4, z: 0, depthPair: [0, 0] };
  assert.ok(occluded(hand, 4, 1, false));
  assert.ok(!occluded(hand, 4, 1));
  const f = fromLandmarks(19, "right", 640, 640, [], hand);
  assert.equal(f?.verifyVisibility, true);
  assert.ok(Math.abs(f!.angle - 45) < 1e-8);
  for (const pair of [[0.1, 0.03], [0.03, 0.1], [NaN, 0.03], undefined]) {
    hand[4].depthPair = pair;
    assert.equal(fromLandmarks(19, "right", 640, 640, [], hand), null);
  }
  hand[4].depthPair = [0, 0];
  hand[11].x = 0.5;
  assert.ok(occluded(hand, 4, 1));
});
test("pose fusion preserves a missed, distant, low-quality or ambiguous subject", () => {
  const left = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    visibility: 1,
  }));
  const right = Array.from({ length: 33 }, () => ({
    x: 0.54,
    y: 0.5,
    visibility: 1,
  }));
  const a = [left],
    b = [right];
  assert.equal(combinePoses(a, b, 640, 480)[0][14].x, 0.52);
  assert.equal(combinePoses(a, [], 640, 480), a);
  assert.equal(combinePoses(a, [right, right], 640, 480), a);
  right[14].visibility = 0.3;
  assert.equal(combinePoses(a, b, 640, 480)[0][14].x, 0.5);
  right[12].x = 0.86;
  assert.equal(combinePoses(a, b, 640, 480), a);
});
