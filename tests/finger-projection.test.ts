import test from "node:test";
import assert from "node:assert/strict";
import { measure, needsCloserView } from "../lib/geometry";
import { gripCheck, type Hands } from "../lib/landmarkers";
import { patientFrame } from "../lib/tracking";

const pixel = (x: number, y: number, z = 0) => ({
  x: x / 200,
  y: y / 200,
  z: z / 200,
  visibility: 1,
});
function sample(folded: boolean): Hands {
  const p = [
    pixel(100, 160),
    pixel(30, 130),
    pixel(26, 115),
    pixel(18, 102),
    pixel(10, 90),
  ];
  for (const x of [55, 85, 115, 145]) {
    p.push(
      pixel(x, 100),
      pixel(x, 80),
      folded ? pixel(x + 7, 87) : pixel(x, 72),
      folded ? pixel(x + 9, 95) : pixel(x, 64),
    );
  }
  return {
    landmarks: [p],
    handedness: [
      [
        {
          categoryName: "Right",
          displayName: "Right",
          index: 1,
          score: folded ? 0.98 : 0.8,
        },
      ],
    ],
  };
}
test("a short projected finger cannot be silently changed by depth alone", () => {
  for (const side of ["left", "right"] as const) {
    const sampleHand = sample(false);
    const p = sampleHand.landmarks[0];
    p[5] = pixel(35, 75);
    p[6] = pixel(50, 75, 14);
    p[7] = pixel(43, 79, 23);
    sampleHand.handedness[0][0].categoryName =
      side === "left" ? "Left" : "Right";
    const raw = measure(
      23,
      side,
      [p[5], p[6], p[7]].map((p) => [p.x, p.y]),
      200,
      200,
    );
    assert.ok(raw);
    const actual = patientFrame(23, side, 200, 200, undefined, sampleHand);
    assert.equal(actual?.angle, raw.angle);
    assert.ok(needsCloserView(raw, 23, side, 200, 200, "auto"));
  }
});
test("a short grasp requires three corroborating views and preserves the adjacent PIP score", () => {
  const base = sample(false),
    alt = sample(true);
  const none: Hands = { landmarks: [], handedness: [] };
  let i = 0;
  assert.equal(
    gripCheck(base, "right", 200, 200, () => (++i < 3 ? alt : none)),
    undefined,
  );
  i = 0;
  const grip = gripCheck(base, "right", 200, 200, () => (++i < 4 ? alt : none));
  assert.ok(grip);
  const view = { ...base, grip };
  const main = patientFrame(29, "right", 200, 200, undefined, view);
  assert.ok(main && Math.abs(main.angle - 135) < 1e-10);
  assert.ok(main?.verifyVisibility);
  assert.equal(
    patientFrame(27, "right", 200, 200, undefined, view)?.extra?.[29],
    main?.angle,
  );
  assert.equal(
    patientFrame(30, "right", 200, 200, undefined, view)?.angle,
    -main.angle,
  );
  assert.equal(patientFrame(30, "left", 200, 200, undefined, view), null);
  assert.equal(patientFrame(29, "right", 200, 200, undefined, base)?.angle, 0);
});
test("distractors, mismatched side, far wrists or contrary votes veto grip substitution", () => {
  const base = sample(false);
  const alt = sample(true);
  const duplicate = sample(true);
  duplicate.landmarks.push(alt.landmarks[0]);
  const other = sample(true);
  other.handedness[0][0].categoryName = "Left";
  const far = sample(true);
  far.landmarks[0][0].x = 0.8;
  for (const vote of [other, far, duplicate])
    assert.equal(
      gripCheck(base, "right", 200, 200, () => vote),
      undefined,
    );
  const contrary = sample(true);
  contrary.landmarks[0][7].x = (55 - 7) / 200;
  let i = 0;
  assert.equal(
    gripCheck(base, "right", 200, 200, () => (++i === 4 ? contrary : alt)),
    undefined,
  );
  base.handedness[0][0].score = 0.94;
  assert.equal(
    gripCheck(base, "right", 200, 200, () => assert.fail()),
    undefined,
  );
});
test("framing cue takes both palm endpoints into account without changing their angle", () => {
  const f = measure(
    11,
    "right",
    [
      [0.3, 0.5],
      [0.42, 0.5],
    ],
    200,
    200,
  )!;
  assert.ok(needsCloserView(f, 11, "right", 200, 200, "auto"));
  assert.equal(needsCloserView(f, 11, "right", 200, 200, "markers"), false);
  assert.equal(f.angle, 90);
});
