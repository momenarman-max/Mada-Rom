import test from "node:test";
import assert from "node:assert/strict";
import { elbowNeedsCloserView, elbowOverlap } from "../lib/elbow-view";
import { measure, needsCloserView, type Frame, type Point } from "../lib/geometry";

function elbowAt(upper: number, lower: number): Frame {
  return measure(
    9,
    "right",
    [
      [0.5 - upper / 640, 0.5],
      [0.5, 0.5],
      [0.5, 0.5 + lower / 480],
    ],
    640,
    480,
  )!;
}

test("combined displacement can matter even when single-point sensitivity is low", () => {
  const f = elbowAt(45, 45);
  const copy = structuredClone(f);
  assert.equal(needsCloserView(f, 9, "right", 640, 480, "auto"), false);
  assert.equal(elbowOverlap(9, f, 640 / 480), false);
  for (const id of [9, 10])
    assert.ok(elbowNeedsCloserView(id, f, 640, 480, "auto"));
  assert.deepEqual(f, copy);
});

test("closer cue uses both lengths and detector resolution, including portrait", () => {
  // Equal segments cross the nine-degree bound between 50 and 51 pixels.
  assert.ok(elbowNeedsCloserView(9, elbowAt(50, 50), 640, 480, "auto"));
  assert.equal(elbowNeedsCloserView(9, elbowAt(51, 51), 640, 480, "auto"), false);
  assert.equal(elbowNeedsCloserView(9, elbowAt(45, 150), 640, 480, "auto"), false);
  const f = elbowAt(30, 100);
  assert.ok(elbowNeedsCloserView(9, f, 640, 480, "auto"));
  assert.equal(elbowNeedsCloserView(9, f, 1280, 960, "auto"), false);
  assert.ok(elbowNeedsCloserView(9, f, 1280, 960, "markers"));
  const points = f.points.map(([x, y]): Point => [1 - y, x]);
  assert.ok(elbowNeedsCloserView(10, { ...f, points }, 960, 1280, "markers"));
});

test("closer cue skips other movements, missing points and invalid dimensions", () => {
  const f = elbowAt(45, 45);
  for (let id = 1; id <= 44; id++)
    if (id !== 9 && id !== 10)
      assert.equal(elbowNeedsCloserView(id, f, 640, 480, "auto"), false);
  assert.equal(elbowNeedsCloserView(9, null, 640, 480, "auto"), false);
  assert.equal(elbowNeedsCloserView(9, f, 640, 480, "pencil"), false);
  for (const dimension of [0, -1, NaN, Infinity]) {
    assert.equal(elbowNeedsCloserView(9, f, dimension, 480, "auto"), false);
    assert.equal(elbowNeedsCloserView(9, f, 640, dimension, "auto"), false);
  }
  for (const invalid of [
    { ...f, points: f.points.slice(1) },
    example([0.6, 0.5]),
    example([NaN, 0.5]),
  ])
    assert.equal(elbowNeedsCloserView(9, invalid, 640, 480, "auto"), false);
});

function example(wrist: Point): Frame {
  return { angle: 161, points: [[0.1, 0.5], [0.6, 0.5], wrist] };
}

test("folded elbow flags both movements and leaves the original reading intact", () => {
  const f = example([0.22, 0.53]);
  const copy = structuredClone(f);
  for (const id of [9, 10]) {
    assert.ok(elbowOverlap(id, f, 4 / 3));
    const mirrored = f.points.map(([x, y]): Point => [1 - x, y]);
    assert.ok(elbowOverlap(id, { ...f, points: mirrored }, 4 / 3));
  }
  assert.deepEqual(f, copy);
});

test("straight and right-angle elbows do not trigger overlap", () => {
  assert.equal(elbowOverlap(9, example([0.94, 0.51]), 0.75), false);
  assert.equal(elbowOverlap(10, example([0.6, 0.2]), 1.7), false);
});

test("use pixel aspect ratio and preserve a quarter turn", () => {
  const f = example([0.3, 0.61]);
  const rotated = f.points.map(([x, y]): Point => [1 - y, x]);
  assert.ok(elbowOverlap(9, f, 16 / 9));
  assert.ok(elbowOverlap(9, { ...f, points: rotated }, 9 / 16));
  assert.equal(elbowOverlap(9, f, 9 / 16), false);
});

test("no elbow warning without a valid elbow chain", () => {
  const f = example([0.4, 0.5]);
  for (let id = 1; id <= 44; id++)
    if (id !== 9 && id !== 10) assert.equal(elbowOverlap(id, f, 1), false);
  assert.equal(elbowOverlap(9, null, 1), false);
  assert.equal(elbowOverlap(10, { ...f, points: f.points.slice(1) }, 1), false);
  assert.equal(elbowOverlap(9, example([0.6, 0.5]), 1), false);
  for (const aspect of [0, -1, Infinity, NaN])
    assert.equal(elbowOverlap(9, f, aspect), false);
});
