import { test } from "node:test";
import assert from "node:assert/strict";
import { projectedUp, fromRoll, usable, StableLevel } from "../lib/phone-level";
import { measure } from "../lib/geometry";

test("sensor roll and screen orientation cancel image rotation, including signed nonzero starts", () => {
  let count = 0;
  for (const turn of [0, 90, 180, 270])
    for (const lens of ["user", "environment"] as const)
      for (const lean of [-29, -12, 0, 13, 30]) {
        const natural = ((lean + turn + 540) % 360) - 180;
        const sample = projectedUp(
          90 - Math.abs(natural),
          natural > 0 ? -90 : 90,
          turn,
          lens,
        );
        assert.ok(sample && usable(sample));
        const expectedRoll = lens === "user" ? -lean : lean;
        assert.ok(Math.abs(sample.roll - expectedRoll) < 1e-7);
        const [w, h] = turn % 180 ? [1280, 720] : [720, 1280];
        const reference = fromRoll(sample.roll, w, h);
        assert.ok(reference);
        for (const id of [5, 6, 11, 12])
          for (const side of ["left", "right"] as const)
            for (const degrees of [-10, 0, 18, 45, 85]) {
              const theta =
                ((expectedRoll +
                  degrees *
                    (side === "right" ? 1 : -1) *
                    (id % 2 === 1 ? 1 : -1)) *
                  Math.PI) /
                180;
              const frame = measure(
                id,
                side,
                [
                  [0.5, 0.5],
                  [
                    0.5 + (165 * Math.sin(theta)) / w,
                    0.5 - (165 * Math.cos(theta)) / h,
                  ],
                ],
                w,
                h,
                reference,
              );
              assert.ok(frame && Math.abs(frame.angle - degrees) < 1e-7);
              count++;
            }
      }
  assert.equal(count, 1600);
});
test("reject absent, face-up, misaligned, or unstable phone data", () => {
  assert.equal(projectedUp(null, 0, 0, "user"), null);
  assert.equal(projectedUp(90, NaN, 90, "environment"), null);
  assert.equal(projectedUp(90, 0, 37, "user"), null);
  assert.equal(usable(projectedUp(0, 0, 0, "environment")!), false);
  assert.equal(usable(projectedUp(45, 90, 0, "user")!), false);
  const level = new StableLevel();
  for (let i = 0; i < 25; i++)
    assert.equal(
      level.sample({ pitch: 0, roll: i % 2 ? 5 : 15, turn: 0 }, i * 100),
      undefined,
    );
  assert.equal(level.sample(null, 2550), undefined);
  for (let i = 0; i < 4; i++)
    assert.equal(
      level.sample({ pitch: 0, roll: 10 + i * 0.1, turn: 0 }, 2600 + i * 100),
      undefined,
    );
  const fixed = level.sample({ pitch: 0, roll: 10.4, turn: 0 }, 3000);
  assert.equal(fixed?.roll, 10.2);
});
