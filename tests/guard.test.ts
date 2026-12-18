import assert from "node:assert/strict";
import test from "node:test";
import type { Calibration } from "../lib/calibration";
import { fromLandmarks, type Landmark } from "../lib/geometry";
import { reconcileBody } from "../lib/landmarkers";

const radians = Math.PI / 180;
const near = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);
function point(x: number, y: number) {
  return { x, y, z: 0, visibility: 1 };
}
const width = 900,
  height = 600;

function estimate(
  cameraTurn: number,
  worldTurn: number,
  mirrorWorldTurn: number,
  mismatch = false,
) {
  const p = Array.from({ length: 33 }, () => point(0.5, 0.5));
  p[23] = point(0.4, 0.7);
  p[11] = point(0.4, 0.45);
  p[13] = point(0.65, 0.45);
  p[15] = point(0.8, 0.45);
  const q = structuredClone(p),
    m = structuredClone(p),
    w = structuredClone(p);
  const turn = (degrees: number, aspect = 1) =>
    point(
      0.65 + 0.15 * Math.cos(degrees * radians),
      0.45 + 0.15 * aspect * Math.sin(degrees * radians),
    );
  q[15] = turn(worldTurn);
  for (const i of [23, 11, 13, 15]) {
    const image = i === 15 ? turn(cameraTurn, width / height) : p[i];
    const metric = i === 15 ? turn(mirrorWorldTurn) : q[i];
    m[i + 1] = point(1 - image.x, image.y);
    w[i + 1] = point(-metric.x, metric.y);
  }
  if (mismatch) m[14].x += 0.15;
  return reconcileBody(p, q, m, w, width, height, false);
}
function reading(pose: Landmark[], id = 5, calibration?: Calibration) {
  const measured = fromLandmarks(
    id,
    "left",
    width,
    height,
    pose,
    [],
    calibration,
  );
  assert.ok(measured);
  return Math.abs(measured.angle);
}

test("independent reflection agreement preserves a genuine forearm correction in both directions", () => {
  const disputed = estimate(0, 0, 8),
    agreed = estimate(0, 4, 4);
  near(disputed[15].armRaySpread!, 8);
  near(agreed[15].armRaySpread!, 0);
  for (const id of [5, 6]) {
    near(reading(disputed, id), 90);
    near(reading(agreed, id), 90 + 8 / 3);
  }
});

test("camera disagreement uses pixel aspect, matched anatomy and the direction of change", () => {
  const disputed = estimate(8, 4, 4);
  near(disputed[15].armRaySpread!, 8);
  near(reading(disputed), 90);
  const other = estimate(8, 0, 4, true);
  assert.equal(other[15].armRaySpread, undefined);
  near(reading(other), 90);
  const decreasing = estimate(-8, -4, -4);
  near(decreasing[15].armRaySpread!, 8);
  near(reading(decreasing), 86);
});

test("image-plane reflection spread does not override square calibration", () => {
  const disputed = estimate(8, 4, 4);
  const identity: Calibration = {
    width,
    height,
    kind: "square",
    toPlane: ([x, y]) => [x * width, y * height],
    toImage: ([x, y]) => [x / width, y / height],
  };
  near(reading(disputed, 5, identity), 94);
});

test("elbow corrections use both adjacent rays and preserve corrections near neutral", () => {
  const arm = (raw: number, corrected: number, disagreement: number) => {
    const pose: Landmark[] = Array.from({ length: 33 }, () => point(0.5, 0.5));
    pose[11] = point(0.2, 0.4);
    pose[13] = { ...point(0.45, 0.4), armRaySpread: disagreement };
    const wrist = (degrees: number) =>
      point(
        0.45 + 0.2 * Math.cos(degrees * radians),
        0.4 + 0.2 * (width / height) * Math.sin(degrees * radians),
      );
    const original = wrist(raw);
    pose[15] = {
      ...wrist(corrected),
      originalXY: [original.x, original.y],
      armRaySpread: 0,
    };
    return reading(pose, 9);
  };
  near(arm(15, 18, 5), 15);
  near(arm(15, 18, 1), 18);
  near(arm(15, 22, 5), 22);
  near(arm(2, 4, 5), 4);
});

test("near-neutral elbow consensus preserves both signs and aligns the overlay with the decision", () => {
  for (const a of [1.8, -1.8]) {
    const pose = estimate(0, a, a);
    const selected = fromLandmarks(9, "left", width, height, pose)!;
    near(selected.angle, a);
    near(fromLandmarks(10, "left", width, height, pose)!.angle, -a);
    assert.deepEqual(selected.points[1], [pose[13].x, pose[13].y]);
    const distance = (p: number[], q: number[]) =>
      Math.hypot((q[0] - p[0]) * width, (q[1] - p[1]) * height);
    for (const [point, index] of [
      [0, 11],
      [2, 15],
    ] as const) {
      near(
        distance(selected.points[1], selected.points[point]),
        distance(selected.points[1], [pose[index].x, pose[index].y]),
      );
    }
    const fallback = structuredClone(pose);
    delete fallback[13].elbowProjection;
    near(fromLandmarks(9, "left", width, height, fallback)!.angle, (a * 2) / 3);
    const opposite = estimate(0, -a, -a);
    pose[13].elbowProjection = opposite[13].elbowProjection;
    near(fromLandmarks(9, "left", width, height, pose)!.angle, (a * 2) / 3);
  }
});
