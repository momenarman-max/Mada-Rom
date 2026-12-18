import test from "node:test";
import assert from "node:assert/strict";
import { refineThumbOverlap, type Hands } from "../lib/landmarkers";
import { occluded, type Landmark } from "../lib/geometry";

const pt = (x: number, y: number, z = 0) => ({ x, y, z, visibility: 1 });
function thumb(turn = 0, mirrored = false): Hands {
  const p = Array.from({ length: 21 }, (_, i) => pt(0.05 + i * 0.032, 0.72));
  p[0] = pt(0.35, 0.85);
  p[9] = pt(0.35, 0.55);
  p[2] = pt(0.25, 0.5);
  p[3] = pt(0.35, 0.5);
  p[4] = pt(0.45, 0.5);
  p[8] = pt(0.47, 0.5, -0.05);
  for (const i of [4, 8]) (p[i] as Landmark).depthPair = [0, 0];
  const world = structuredClone(p);
  world[4] = pt(0.45, 0.5 + 0.1 * Math.tan((turn * Math.PI) / 180));
  if (mirrored) for (const q of p) q.x = 1 - q.x;
  return {
    landmarks: [p],
    worldLandmarks: [world],
    handedness: [
      [
        {
          score: 0.99,
          categoryName: mirrored ? "Left" : "Right",
          displayName: mirrored ? "Left" : "Right",
          index: 0,
        },
      ],
    ],
  };
}

test("near-overlap correction stays subpixel, preserves other joints and mirrors symmetrically", () => {
  for (const flip of [false, true]) {
    const a = thumb(0, flip),
      b = thumb(8, flip),
      c = thumb(9, flip),
      p = a.landmarks[0];
    assert.equal(occluded(p, 4, 1), false);
    assert.equal(occluded(p, 4, 1, false), true);
    const result = refineThumbOverlap(
      a,
      b,
      c,
      flip ? "left" : "right",
      640,
      640,
    );
    const q = result.landmarks[0];
    assert.ok(q[4].y > p[4].y);
    assert.ok(Math.hypot(p[4].y - q[4].y, p[4].x - q[4].x) * 640 <= 0.5);
    for (let i = 0; i < p.length; i++) {
      if (i !== 4) assert.equal(q[i], p[i]);
      for (const depth of [false, true])
        assert.equal(occluded(p, i, 1, depth), occluded(q, i, 1, depth));
    }
  }
});
test("absent, opposing or out-of-plane world estimates and ambiguous occlusion keep raw thumb unchanged", () => {
  const a = thumb(),
    b = thumb(8),
    c = thumb(9);
  for (const other of [
    thumb(1),
    thumb(-9),
    thumb(20),
    { ...c, worldLandmarks: undefined },
  ])
    assert.equal(refineThumbOverlap(a, b, other, "right", 640, 640), a);
  const tilted = thumb(8);
  tilted.worldLandmarks![0][4].z = 0.2;
  assert.equal(refineThumbOverlap(a, b, tilted, "right", 640, 640), a);
  const p = a.landmarks[0];
  p[8].x = 0.45;
  assert.equal(refineThumbOverlap(a, b, c, "right", 640, 640), a);
  p[8].x = 0.47;
  delete (p[4] as Landmark).depthPair;
  assert.equal(refineThumbOverlap(a, b, c, "right", 640, 640), a);
});
