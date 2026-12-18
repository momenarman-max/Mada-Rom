import { test } from "node:test";
import assert from "node:assert/strict";
import { calibrate } from "../lib/calibration";
import { fromLandmarks, measure, type Point } from "../lib/geometry";

const corners: Point[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];
const rad = (a: number) => (a * Math.PI) / 180;

test("all 28 finger movements with calibrated and independently perturbed joint coordinates", (t) => {
  // The input here is synthetic keypoints. This exercises the selection of
  // neighboring finger bones separately from the image detector.
  const chains = [
    [1, 2, 3],
    [2, 3, 4],
    [0, 5, 6],
    [5, 6, 7],
    [6, 7, 8],
    [0, 9, 10],
    [9, 10, 11],
    [10, 11, 12],
    [0, 13, 14],
    [13, 14, 15],
    [14, 15, 16],
    [0, 17, 18],
    [17, 18, 19],
    [18, 19, 20],
  ];
  let seed = 20261217,
    count = 0,
    worst = 0,
    total = 0;
  const noise = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return (2 * seed) / 4294967296 - 1;
  };
  for (const [width, height] of [
    [1280, 720],
    [720, 1280],
  ]) {
    for (const [roll, tilt] of [
      [-14, 38],
      [19, -29],
    ]) {
      const project = camera(roll, tilt, width, height);
      const sample = (point: Point, px: number): Point => {
        const [x, y] = project(point);
        return [x + (px * noise()) / width, y + (px * noise()) / height];
      };
      const ref = calibrate(
        corners.map((p) => sample(p, 2)),
        width,
        height,
      );
      assert.ok(ref);
      for (const side of ["left", "right"] as const)
        for (const [j, [a, b, c]] of chains.entries())
          for (const extension of [false, true])
            for (const deg of [0, 9, 22, 37, 54, 76]) {
              const id = 17 + j * 2 + Number(extension);
              const hand = Array.from({ length: 21 }, (_, i) => ({
                x: 0.12 + 0.04 * (i % 5),
                y: 0.13 + 0.045 * Math.floor(i / 5),
              }));
              const mirror = side === "right" ? 1 : -1;
              const turn = (extension ? -1 : 1) * (j < 2 ? -1 : 1);
              const put = (i: number, p: Point) => {
                const [x, y] = sample(p, 1);
                hand[i] = { x, y };
              };
              put(a, [-mirror * 0.42, 0]);
              put(b, [0, 0]);
              put(c, [
                mirror * 0.29 * Math.cos(rad(deg)),
                turn * 0.29 * Math.sin(rad(deg)),
              ]);
              const f = fromLandmarks(id, side, width, height, [], hand, ref);
              assert.ok(f, "Missing movement " + id + " on " + side);
              const error = Math.abs(f.angle - deg);
              assert.ok(
                error < 9,
                "Movement " + id + " had " + error + " degrees of error",
              );
              worst = Math.max(worst, error);
              total += error;
              count++;
            }
    }
  }
  assert.equal(count, 1344);
  t.diagnostic(
    "1344 synthetic finger projections. MAE " +
      (total / count).toFixed(3) +
      " max " +
      worst.toFixed(3),
  );
});
function camera(roll: number, tilt: number, w: number, h: number) {
  return ([x, y]: Point): Point => {
    const X = x * Math.cos(rad(tilt));
    const k = (0.24 * Math.min(w, h)) / (1 - 0.12 * x * Math.sin(rad(tilt)));
    return [
      0.5 + (k * (X * Math.cos(rad(roll)) - y * Math.sin(rad(roll)))) / w,
      0.5 + (k * (X * Math.sin(rad(roll)) + y * Math.cos(rad(roll)))) / h,
    ];
  };
}
test("a square corrects perspective and roll in both orientations and both hands, even outside its edges", () => {
  for (const [w, h] of [
    [1280, 720],
    [720, 1280],
  ])
    for (const roll of [-17, 13])
      for (const tilt of [-45, -25, 0, 30, 45]) {
        const project = camera(roll, tilt, w, h);
        const plane = calibrate(corners.map(project), w, h);
        assert.ok(plane);
        for (const side of ["right", "left"] as const)
          for (const id of [5, 6, 9, 11, 12, 17, 23, 25, 43]) {
            for (const angle of [0, 15, 38, 62, 87, 110, 145]) {
              const pair = [5, 6, 11, 12].includes(id);
              const sign =
                (side === "right" ? 1 : -1) *
                ([6, 12, 23, 25, 43].includes(id) ? -1 : 1);
              const tip: Point = [
                1.2 * sign * Math.sin(rad(angle)),
                (pair ? -1 : 1) * 1.2 * Math.cos(rad(angle)),
              ];
              const points: Point[] = pair
                ? [[0, 0], tip]
                : [[0, -1], [0, 0], tip];
              const result = measure(
                id,
                side,
                points.map(project),
                w,
                h,
                plane,
              );
              assert.ok(
                result && Math.abs(result.angle - angle) < 1e-7,
                "angle " + angle + " id " + id + " got " + result?.angle,
              );
              assert.ok(Number.isFinite(result.imageSweep));
            }
          }
      }
});
test("a plumb line corrects roll without subtracting a patient's nonzero starting angle", () => {
  for (const roll of [-30, 0, 12, 33]) {
    const project = camera(roll, 0, 1280, 720);
    const ref = calibrate([project([0, -1]), project([0, 1])], 1280, 720);
    assert.ok(ref);
    for (const side of ["right", "left"] as const)
      for (const id of [5, 6, 11, 12]) {
        const dir = (id % 2 === 1 ? 1 : -1) * (side === "right" ? 1 : -1);
        const p = [
          project([0, 0]),
          project([dir * Math.sin(rad(21)), -Math.cos(rad(21))]),
        ];
        const measured = measure(id, side, p, 1280, 720, ref)!;
        assert.ok(Math.abs(measured.angle - 21) < 1e-7);
        assert.ok(Math.abs(measured.imageSweep! - dir * rad(21)) < 1e-7);
        assert.equal(measure(id, side, p, 720, 1280, ref), null);
      }
  }
});
test("reject missing, wrong order, crossing, tiny and degenerate calibration references", () => {
  const a: Point = [0.2, 0.2],
    b: Point = [0.8, 0.2],
    c: Point = [0.8, 0.8],
    d: Point = [0.2, 0.8];
  for (const points of [
    [],
    [a],
    [a, b],
    [d, a],
    [a, a],
    [a, b, c],
    [a, d, c, b],
    [a, c, b, d],
    [a, a, b, c],
    [a, b, c, [NaN, 0.8]],
    [a, [0.201, 0.2], [0.201, 0.201], [0.2, 0.201]],
    [b, c, d, a],
  ] as Point[][])
    assert.equal(calibrate(points, 640, 480), null);
});
