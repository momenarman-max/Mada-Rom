import assert from "node:assert/strict";
import test from "node:test";
import {
  fromLandmarks,
  measure,
  projectionSign,
  type Point,
} from "../lib/geometry";
import { patientFrame, createTracker } from "../lib/tracking";
import { markerPoints } from "../lib/vision-markers";

// Pixel offsets in a landscape video, mirrored for the left limb.
const up: Point = [0, -80],
  down: Point = [0, 80],
  right: Point = [80, 0],
  left: Point = [-80, 0];
const pivot: Point = [0, 0];
test("the displayed arc starts at neutral and covers the signed reading, including elbow flexion beyond 90 degrees", () => {
  for (const mirror of [false, true]) {
    const side = mirror ? "left" : "right";
    const end: Point = [
      80 * Math.sin((2 * Math.PI) / 3),
      80 * Math.cos((2 * Math.PI) / 3),
    ];
    for (const id of [9, 10]) {
      const result = frame(id, [up, pivot, end], mirror)!;
      assert.ok(Math.abs(result.angle - (id === 9 ? 120 : -120)) < 1e-6);
      const distal = Math.atan2(end[1], mirror ? -end[0] : end[0]);
      const start =
        distal - (projectionSign(id, side) * result.angle * Math.PI) / 180;
      // The left-side arc may cross the atan2 seam at ±π.
      assert.ok(Math.abs(Math.cos(start)) < 1e-6);
      assert.ok(Math.abs(Math.sin(start) - 1) < 1e-6);
    }
  }
});
function frame(id: number, offsets: Point[], mirror = false) {
  return measure(
    id,
    mirror ? "left" : "right",
    offsets.map(([x, y]) => [0.5 + (mirror ? -x : x) / 640, 0.5 + y / 360]),
    640,
    360,
  );
}

test("movement directions on both sides of the body, from unmirrored camera pixels", () => {
  const cases: Point[][] = [
    [down, pivot, right],
    [down, pivot, left],
    [down, pivot, left],
    [down, pivot, right],
    [pivot, right],
    [pivot, left],
    [left, pivot, right],
    [left, pivot, up],
    [up, pivot, right],
    [up, pivot, left],
    [pivot, right],
    [pivot, left],
    [left, pivot, down],
    [left, pivot, up],
    [down, pivot, right],
    [down, pivot, left],
    [left, pivot, up],
    [left, pivot, down],
    [left, pivot, up],
    [left, pivot, down],
  ];
  for (let i = 0; i < 12; i++)
    cases.push([left, pivot, down], [left, pivot, up]);
  assert.equal(cases.length, 44);
  for (const [index, points] of cases.entries()) {
    for (const mirror of [false, true]) {
      assert.equal(
        frame(index + 1, points, mirror)?.angle,
        90,
        `id ${index + 1}, mirror ${mirror}`,
      );
    }
  }
});

test("non-zero elbow start, flexion, extension deficit and hyperextension", () => {
  const elbow = (degrees: number): Point[] => {
    const radians = (degrees * Math.PI) / 180;
    return [up, pivot, [80 * Math.sin(radians), 80 * Math.cos(radians)]];
  };
  const start = frame(9, elbow(20))!.angle;
  const end = frame(9, elbow(120))!.angle;
  assert.equal(Math.round(end - start), 100);
  assert.equal(Math.round(frame(10, elbow(20))!.angle), -20);
  assert.equal(Math.round(frame(10, elbow(-8))!.angle), 8);
  assert.equal(Math.round(frame(1, [down, pivot, [-1, -80]])!.angle), 181);
});

test("1,056 angle projections across both sides, two aspect ratios, non-cardinal angles and tilted views", () => {
  // A point at 90° in the right-side guide and the corresponding neutral vector.
  // Interpolation on the circle is independent of the production atan2 implementation.
  const ends: Point[] = [
    right,
    left,
    left,
    right,
    right,
    left,
    right,
    up,
    right,
    left,
    right,
    left,
    down,
    up,
    right,
    left,
    up,
    down,
    up,
    down,
  ];
  const neutral: Point[] = [
    down,
    down,
    down,
    down,
    up,
    up,
    up,
    right,
    down,
    down,
    up,
    up,
    right,
    right,
    up,
    up,
    right,
    right,
    right,
    right,
  ];
  for (let k = 0; k < 12; k++) {
    ends.push(down, up);
    neutral.push(right, right);
  }
  let samples = 0;
  for (let i = 0; i < 44; i++) {
    const [x, y] = neutral[i],
      [u, v] = ends[i];
    const base: Point =
      i < 4 || i === 14 || i === 15 ? down : i === 8 || i === 9 ? up : left;
    const vertical = [4, 5, 10, 11].includes(i);
    for (const angle of [8.25, 34.5, 78.75])
      for (const tilt of [0, 0.71]) {
        const alpha = (angle * Math.PI) / 180;
        const beta = vertical ? 0 : tilt;
        const tip: Point = [
          x * Math.cos(alpha) + u * Math.sin(alpha),
          y * Math.cos(alpha) + v * Math.sin(alpha),
        ];
        for (const [width, height] of [
          [360, 640],
          [640, 360],
        ])
          for (const mirror of [1, -1]) {
            const points = (vertical ? [pivot, tip] : [base, pivot, tip]).map(
              ([a, b]): Point => [
                0.45 +
                  (mirror * (a * Math.cos(beta) - b * Math.sin(beta))) / width,
                0.54 + (a * Math.sin(beta) + b * Math.cos(beta)) / height,
              ],
            );
            const result = measure(
              i + 1,
              mirror === 1 ? "right" : "left",
              points,
              width,
              height,
            );
            assert.ok(
              result && Math.abs(result.angle - angle) < 1e-7,
              "movement " +
                (i + 1) +
                " expected " +
                angle +
                " got " +
                result?.angle,
            );
            samples++;
          }
      }
  }
  assert.equal(samples, 1056);
});

test("a malformed hand detection or invalid video dimensions cannot produce a reading", () => {
  const hand = landmarks(21);
  assert.equal(fromLandmarks(17, "right", Infinity, 360, [], hand), null);
  hand[1].x = Number.NaN;
  assert.equal(fromLandmarks(23, "right", 640, 360, [], hand), null);
  const sparse = landmarks(21);
  Reflect.deleteProperty(sparse, 6);
  assert.equal(fromLandmarks(23, "right", 640, 360, [], sparse), null);
});

test("non-square video preserved in either orientation, tiny or missing projections rejected", () => {
  for (const [w, h] of [
    [360, 640],
    [640, 360],
  ]) {
    const angle = measure(
      13,
      "right",
      [
        [0.25, 0.5],
        [0.5, 0.5],
        [0.5 + 60 / w, 0.5 + 60 / h],
      ],
      w,
      h,
    )!.angle;
    assert.equal(Math.round(angle), 45);
  }
  assert.equal(frame(9, [up, pivot, [1, 1]]), null);
  assert.equal(frame(9, [up, pivot, [NaN, 2]]), null);
  assert.equal(frame(9, [up, pivot, [0, 180]]), null);
  assert.equal(frame(5, [right]), null);
  assert.equal(frame(45, [up, pivot, right]), null);
});

function landmarks(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    x: 0.1 + (i % 7) * 0.1,
    y: 0.1 + Math.floor(i / 7) * 0.1,
    visibility: 1,
    z: 0,
  }));
}

test("all 44 movements use present landmarks and only the selected side", () => {
  const pose = landmarks(33);
  const hand = landmarks(21);
  for (const side of ["right", "left"] as const) {
    const s = side === "right" ? 1 : 0;
    hand[0] = pose[15 + s];
    for (let id = 1; id <= 44; id++) {
      const result = fromLandmarks(id, side, 640, 360, pose, hand);
      assert.ok(result, `id ${id}, side ${side}`);
      if (id === 1)
        assert.deepEqual(result.points[1], [pose[11 + s].x, pose[11 + s].y]);
      if (id >= 17) {
        const first = id < 21 ? 17 : 21 + Math.floor((id - 21) / 6) * 6;
        const keys = Array.from(
          { length: id < 21 ? 2 : 3 },
          (_, i) => first + i * 2 + (id % 2 === 0 ? 1 : 0),
        );
        assert.deepEqual(
          Object.keys(result.extra!).map(Number),
          keys.filter((n) => n !== id),
        );
      }
    }
  }
});

test("reject ambiguous patients, hidden elbow and mismatched wrist", () => {
  const pose = landmarks(33);
  const hand = landmarks(21);
  const initial = patientFrame(9, "right", 640, 360, [pose])!;
  assert.ok(initial);
  assert.equal(patientFrame(9, "right", 640, 360, [pose, pose]), null);
  const other = pose.map((p) => ({ ...p, x: p.x + 0.24 }));
  assert.deepEqual(
    patientFrame(9, "right", 640, 360, [other, pose], undefined, initial),
    initial,
  );
  assert.equal(
    patientFrame(9, "right", 640, 360, [other], undefined, initial),
    null,
  );
  assert.equal(fromLandmarks(13, "right", 640, 360, pose, hand), null);
  pose[14].visibility = 0.1;
  assert.equal(fromLandmarks(9, "right", 640, 360, pose), null);
  assert.ok(fromLandmarks(9, "left", 640, 360, pose));
});

test("reject opposite or ambiguous hands and omit an obstructed neighboring joint", () => {
  const hand = landmarks(21);
  const right = [
    { categoryName: "Right", displayName: "Right", score: 0.92, index: 0 },
  ];
  const hands = { landmarks: [hand], handedness: [right] };
  assert.equal(patientFrame(21, "left", 640, 360, undefined, hands), null);
  assert.equal(
    patientFrame(21, "right", 640, 360, undefined, {
      landmarks: [hand, hand],
      handedness: [right, right],
    }),
    null,
  );
  hand[12] = { ...hand[8], z: -0.1 };
  const mcp = patientFrame(21, "right", 640, 360, undefined, hands)!;
  assert.deepEqual(Object.keys(mcp.extra!), ["23"]);
  assert.equal(patientFrame(25, "right", 640, 360, undefined, hands), null);
  right[0].score = 0.51;
  assert.equal(patientFrame(21, "right", 640, 360, undefined, hands), null);
});

test("marker and pencil detection reject missing or ambiguous color patches", async () => {
  const data = new Uint8ClampedArray(120 * 90 * 4);
  const image = { data, width: 120, height: 90 } as ImageData;
  function dot(x: number, y: number, color: number) {
    for (let u = x; u < x + 6; u++) {
      for (let v = y; v < y + 6; v++) data[(v * 120 + u) * 4 + color] = 240;
    }
  }
  dot(57, 42, 1);
  assert.equal(markerPoints(image, true), null);
  dot(87, 42, 2);
  assert.deepEqual(markerPoints(image, true), [
    [0.5, 0.5],
    [0.75, 0.5],
  ]);
  assert.equal(markerPoints(image, false), null);
  dot(57, 12, 0);
  assert.equal(
    measure(9, "right", markerPoints(image, false)!, 120, 90)?.angle,
    90,
  );
  dot(27, 42, 2);
  assert.equal(markerPoints(image, true), null);
  await assert.rejects(
    createTracker({} as HTMLVideoElement, 9, "right", "pencil"),
    RangeError,
  );
});
