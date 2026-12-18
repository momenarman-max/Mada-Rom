import test from "node:test";
import assert from "node:assert/strict";
import { palmAxisCheck } from "../lib/landmarkers";
import type { Hands } from "../lib/landmarkers";

function example(): Hands {
  return {
    handedness: [
      [{ categoryName: "Right", displayName: "Right", score: 0.95, index: 1 }],
    ],
    landmarks: [
      Array.from({ length: 21 }, () => ({
        x: 0.5,
        y: 0.5,
        z: 0,
        visibility: 1,
      })),
    ],
  };
}
const point = (x: number, y: number, z = 0) => ({
  x: x / 200,
  y: y / 200,
  z: z / 200,
  visibility: 1,
});
function ambiguous() {
  const p = example();
  p.landmarks[0][0] = point(100, 150);
  p.landmarks[0][5] = point(101, 94);
  p.landmarks[0][17] = point(99, 106);
  const q = example();
  q.landmarks[0][0] = point(100, 150);
  q.landmarks[0][4] = point(151, 90);
  q.landmarks[0][5] = point(100, 114);
  q.landmarks[0][17] = point(100, 86);
  return { p, q };
}
test("a palm-axis reversal requires at least three spatially consistent same-side views", () => {
  const { p, q } = ambiguous();
  const missing = { landmarks: [], handedness: [] };
  let count = 0;
  const weak = palmAxisCheck(p, "right", 200, 200, () =>
    count++ < 2 ? q : missing,
  );
  assert.equal(weak.rotationReview, true);
  assert.equal(weak.rotationVote, undefined);
  const both = { ...q, landmarks: [...q.landmarks, ...p.landmarks] };
  count = 0;
  assert.equal(
    palmAxisCheck(p, "right", 200, 200, () => (count++ < 4 ? q : both))
      .rotationVote,
    undefined,
  );
  const accepted = palmAxisCheck(p, "right", 200, 200, () => q);
  assert.equal(accepted.rotationVote, q.landmarks[0]);
  const alt = structuredClone(q);
  alt.landmarks[0][4] = point(49, 90);
  count = 0;
  assert.equal(
    palmAxisCheck(p, "right", 200, 200, () => (count++ < 5 ? q : alt))
      .rotationVote,
    undefined,
  );
  assert.equal(
    palmAxisCheck(p, "left", 200, 200, () => q).rotationVote,
    undefined,
  );
  q.handedness[0][0].score = 0.65;
  assert.equal(
    palmAxisCheck(p, "right", 200, 200, () => q).rotationVote,
    undefined,
  );
});
test("agreement across a foreshortened hand moves endpoints by at most a pixel and keeps the axis length", () => {
  const p = example(),
    x = p.landmarks[0];
  x[0] = point(100, 150);
  x[4] = point(143, 110);
  x[5] = point(108, 100, 36);
  x[17] = point(92, 100, -12);
  x[9] = point(101, 104);
  x[13] = point(97, 102);
  x[6] = point(107, 88);
  x[18] = point(92, 80);
  x[7] = point(107, 68);
  x[19] = point(92, 60);
  const q = palmAxisCheck(p, "right", 200, 200, () =>
    assert.fail("unexpected inference"),
  ).rotationVote;
  assert.ok(q);
  for (const i of [5, 17]) {
    const shift = Math.hypot(q[i].x - x[i].x, q[i].y - x[i].y) * 200;
    assert.ok(shift > 0 && shift <= 1);
  }
  assert.ok(
    Math.abs(Math.hypot(q[5].x - q[17].x, q[5].y - q[17].y) * 200 - 16) < 1e-8,
  );
  x[7] = point(107, 55);
  assert.equal(
    palmAxisCheck(p, "right", 200, 200, () => assert.fail()).rotationVote,
    undefined,
  );
});
