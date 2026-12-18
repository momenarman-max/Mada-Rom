import assert from "node:assert/strict";
import { test } from "node:test";
import { Trial } from "../lib/trial";
const config = {
  movement: 9,
  mode: "AROM",
  method: "auto",
  side: "right",
  voice: false,
  quality: "full",
} as const;
function run(data: (number | null)[]) {
  const v = new Trial();
  data.forEach((a, i) => {
    v.feed(a == null ? null : { angle: a, points: [] }, 100 * i);
  });
  return v;
}
const repeat = (x: number | null, n = 10) => new Array(n).fill(x);
test("a sustained movement in the opposite direction never produces a zero arc or a new endpoint", () => {
  const v = run([...repeat(25), ...repeat(-20, 20)]);
  assert.deepEqual(v.readings(config), []);
  for (let i = 30; i < 60; i++) v.feed({ angle: 85, points: [] }, i * 100);
  assert.equal(v.readings(config)[0]?.end, 85);
});
test("a slow continuous movement must not trigger automatic completion before the hold", () => {
  const v = new Trial();
  for (let i = 0; i < 95; i++) {
    v.feed({ angle: i < 10 ? 20 : 20 + (i - 10) * 0.4, points: [] }, i * 100);
    assert.equal(v.complete, false, "still moving at sample " + i);
  }
  for (let i = 95; i < 130; i++) v.feed({ angle: 54, points: [] }, i * 100);
  assert.equal(v.complete, true);
  assert.equal(v.peak, 54);
});
test("a slow phone can establish a stable angle but gaps still clear the window", () => {
  const trial = new Trial();
  const send = (angle: number, t: number) =>
    trial.feed({ angle, points: [] }, t);
  for (let i = 0; i < 3; i++) send(10, i * 340);
  trial.feed(null, 1040);
  for (let i = 0; i < 3; i++) send(18, 1380 + i * 340);
  assert.equal(trial.start, undefined);
  send(18, 2400);
  for (let i = 0; i < 13; i++) send(115, 2740 + i * 340);
  assert.equal(trial.start, 18);
  assert.equal(trial.peak, 115);
  assert.equal(trial.complete, true);
});
test("uses measured start and stable maximum, not an outlier", () => {
  const v = run([...repeat(20), ...repeat(120), 151, ...repeat(119, 30)]);
  assert.equal(v.start, 20);
  assert.equal(v.peak, 120);
  assert.ok(v.complete);
  assert.equal(v.readings(config).length, 1);
});
test("lost or unstable landmarks cannot become saved zero measurements", () => {
  assert.deepEqual(
    run([5, 90, null, 90, 90, 90, null, ...repeat(null)]).readings(config),
    [],
  );
});
test("extension preserves the deficit instead of forcing zero", () => {
  const v = run([...repeat(-105), ...repeat(-20)]);
  assert.equal(v.peak, -20);
});
test("a finger joint visible only at baseline cannot be accepted", () => {
  const v = new Trial();
  for (let i = 0; i < 40; i++)
    v.feed(
      {
        angle: i < 10 ? 5 : 50,
        points: [],
        extra: i < 10 ? { 23: 8, 25: 3 } : { 23: 55 },
      },
      i * 100,
    );
  assert.deepEqual(
    v.readings({ ...config, movement: 21 }).map((r) => r.movement),
    [21, 23],
  );
});
test("a neighboring finger joint can move even when the primary joint stays fixed", () => {
  const v = new Trial();
  for (let i = 0; i < 25; i++)
    v.feed({ angle: 5, points: [], extra: { 23: i < 10 ? 12 : 63 } }, i * 100);
  assert.deepEqual(
    v
      .readings({ ...config, movement: 21 })
      .map((r) => [r.movement, r.start, r.end]),
    [
      [21, 5, 5],
      [23, 12, 63],
    ],
  );
});
