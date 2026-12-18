import test from "node:test";
import assert from "node:assert/strict";
import { LiveAngle, Trial } from "../lib/trial";
import { measure, needsCloserView, type Frame } from "../lib/geometry";
import { fromRoll } from "../lib/phone-level";
import { ramps, steady } from "./camera/angle-traces";
import { compactHand } from "../lib/geometry";
test("packed fingertips are flagged for review rather than a second exposure", () => {
  const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.37 }));
  hand[0] = { x: 0.5, y: 0.7 };
  assert.equal(compactHand(hand, 1), true);
  hand[8] = { x: 0.5, y: 0.1 };
  assert.equal(compactHand(hand, 1), false);
});
test("steady display reduces injected jitter on paired samples and waits for two startup frames", () => {
  const x = steady();
  assert.equal(x.waiting, 48);
  assert.equal(x.raw.n, x.filtered.n);
  assert.ok(x.filtered.meanAbsoluteError < x.raw.meanAbsoluteError);
});
test("no premature stop or missing holds across repeated noisy presentation clocks", () => {
  for (const other of [false, true]) {
    const batch = ramps(Trial, other);
    assert.equal(batch.attempts, 1600);
    assert.equal(batch.missing, 0);
    assert.equal(batch.early, 0);
    assert.ok(batch.max !== undefined && batch.max < 2);
  }
});
const frame = (angle: number): Frame => ({ angle, points: [] });

test("angle does not draw until corroborated, tolerates a spike and reboots on loss, stalls and resets", () => {
  const ui = new LiveAngle();
  assert.equal(ui.feed(frame(62), 0), null);
  assert.equal(ui.feed(frame(63), 50), null);
  assert.equal(ui.feed(frame(61), 100)?.angle, 62);
  assert.equal(ui.feed(frame(78), 150), null);
  assert.equal(ui.feed(frame(62), 200)?.angle, 62);
  assert.equal(ui.feed(null, 210), null);
  assert.equal(ui.feed(frame(-30), 300), null);
  assert.equal(ui.feed(frame(-30), 400), null);
  assert.equal(ui.feed(frame(-30), 500)?.angle, -30);
  assert.equal(ui.feed(frame(-30), 650)?.stable, true);
  assert.equal(ui.feed(frame(-30), 1500), null);
  ui.feed(frame(-30), 1600);
  ui.reset();
  assert.equal(ui.feed(frame(1), 1700), null);
});
test("median is unbiased between two center samples and readout follows steady fast movement", () => {
  const ui = new LiveAngle(),
    t = new Trial();
  for (const [i, n] of [19, 21, 19, 21].entries()) t.feed(frame(n), i * 120);
  assert.equal(t.start, 20);
  for (let i = 0; i < 8; i++) {
    const r = ui.feed(frame(10 * i), i * 200);
    if (i >= 2) {
      assert.equal(r?.angle, 10 * i);
      assert.equal(r?.stable, false);
    }
  }
});
test("the current stability gate prevents a stale endpoint after occlusion or while changing", () => {
  const t = new Trial();
  for (let i = 0; i <= 10; i++) t.feed(frame(20), 100 * i);
  assert.equal(t.stable, true);
  t.feed(frame(90), 1100);
  assert.equal(t.stable, false);
  t.feed(null, 1200);
  assert.equal(t.stable, false);
  t.feed(frame(110), 1300);
  assert.equal(t.stable, false);
  for (let i = 14; i <= 25; i++)
    t.feed(
      { ...frame(110), smallProjection: i === 14, verifyVisibility: i === 15 },
      100 * i,
    );
  assert.equal(t.peak, 110);
  assert.equal(t.stable, true);
  assert.equal(t.verifyVisibility, true);
  assert.equal(t.smallProjection, true);
});
test("no premature completion in slow ramps, either side of anatomical zero, with a final hold", () => {
  for (const fps of [3, 5, 10, 15, 30])
    for (const speed of [0.35, 0.5, 1, 1.2, 2, 4, 10])
      for (const base of [20, -45]) {
        const t = new Trial();
        const end = 2 + 20 / speed;
        for (let i = 0; i < (end + 5) * fps; i++) {
          const now = i / fps,
            a = base + Math.min(20, Math.max(0, (now - 2) * speed));
          t.feed(frame(a), now * 1000);
          if (t.complete) {
            assert.ok(now >= end, "premature at " + [speed, now, end]);
            break;
          }
        }
        assert.equal(t.complete, true, "no hold " + [fps, speed]);
        assert.equal(t.peak, base + 20);
      }
});
test("framing check uses detector pixels and preserves calibrated angles", () => {
  const w = 1920,
    h = 1080;
  const f = measure(
    9,
    "right",
    [
      [0.5, 0.45],
      [0.5, 0.5],
      [0.512, 0.545],
    ],
    w,
    h,
  )!;
  const old = structuredClone(f);
  assert.equal(needsCloserView(f, 9, "right", w, h, "auto"), false);
  assert.equal(needsCloserView(f, 9, "right", w, h, "markers"), true);
  assert.deepEqual(f, old);
  const plane = fromRoll(15, w, h)!;
  const vertical = measure(
    11,
    "left",
    [
      [0.5, 0.5],
      [0.42, 0.2],
    ],
    w,
    h,
    plane,
  )!;
  assert.equal(
    needsCloserView(vertical, 11, "left", w, h, "auto", plane),
    false,
  );
});
