import assert from "node:assert/strict";
import test from "node:test";
import { type Landmark } from "../lib/geometry";
import {
  refineProjection,
  reconcileBody,
  mergeHands,
  refineCompactHand,
  type Hands,
} from "../lib/landmarkers";
import { patientFrame } from "../lib/tracking";

const pt = (x: number, y: number) => ({ x, y, z: 0, visibility: 1 });
const rad = Math.PI / 180;
const near = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-6, [a, b].join(" ≠ "));
const chain = [23, 11, 13, 15];

function body() {
  const p = Array.from({ length: 33 }, () => pt(0.5, 0.5));
  p[23] = pt(0.4, 0.7);
  p[11] = pt(0.4, 0.45);
  p[13] = pt(0.65, 0.45);
  p[15] = pt(0.8, 0.45);
  const q = structuredClone(p);
  q[13] = pt(0.4 + 0.2 * Math.cos(8 * rad), 0.45 + 0.2 * Math.sin(8 * rad));
  q[15] = pt(q[13].x + 0.15, q[13].y);
  return { p, q };
}
test("projection reconciles directions in pixels and keeps chain length and centroid", () => {
  const { p, q } = body(),
    raw = structuredClone(p);
  const f = refineProjection(p, q, 800, 600);
  const dx = (f[13].x - f[11].x) * 800,
    dy = (f[13].y - f[11].y) * 600;
  near(Math.atan2(dy, dx) / rad, 16 / 3);
  near(Math.hypot(dx, dy), 200);
  for (const k of ["x", "y"] as const)
    near(
      chain.reduce((a, i) => a + f[i][k] - p[i][k], 0),
      0,
    );
  assert.deepEqual(p, raw);
  assert.equal(f[12], p[12]);
});
test("incomplete, uncertain, foreshortened or conflicting chains keep the original points", () => {
  const { p, q } = body();
  assert.equal(refineProjection(p, undefined, 800, 600), p);
  for (const change of [
    { visibility: 0.5 },
    { z: 1 },
    { x: 0.1 },
    { y: NaN },
  ]) {
    const v = structuredClone(q);
    Object.assign(v[13], change);
    assert.deepEqual(refineProjection(p, v, 800, 600), p);
  }
  p[15].visibility = 0.5;
  assert.deepEqual(refineProjection(p, q, 800, 600), p);
});
test("reflection reconciles opposite labels, never another subject", () => {
  const { p } = body(),
    q = structuredClone(p),
    m = structuredClone(p),
    w = structuredClone(p);
  for (const i of chain) {
    m[i + 1] = pt(1 - p[i].x - 0.01, p[i].y);
    w[i + 1] = pt(-q[i].x, q[i].y);
  }
  near(reconcileBody(p, q, m, w, 800, 600, false)[11].x, 0.405);
  near(reconcileBody(p, q, m, w, 800, 600, true)[11].x, 0.4 + 0.01 / 3);
  m[14].x += 0.15;
  assert.deepEqual(reconcileBody(p, q, m, w, 800, 600, false), p);
});

function palm(angle?: number) {
  const a = Array.from({ length: 21 }, (_, i) =>
    pt(0.1 + (i % 7) * 0.1, 0.1 + Math.floor(i / 7) * 0.1),
  );
  if (angle !== undefined) {
    a[17] = pt(0.5, 0.7);
    a[5] = pt(
      0.5 + 0.3 * Math.sin(angle * rad),
      0.7 - 0.3 * Math.cos(angle * rad),
    );
  }
  return a;
}
function single(a = palm()): Hands {
  return {
    landmarks: [a],
    handedness: [
      [{ categoryName: "Right", displayName: "Right", score: 0.95, index: 0 }],
    ],
    worldLandmarks: [structuredClone(a)],
  };
}
test("native weighting retains depth votes and rejects new fingertip overlap", () => {
  const a = single(),
    b = single();
  b.landmarks[0][6].x += 0.005;
  const merged = mergeHands(a, b, 640, 480);
  const f = refineCompactHand(merged, b, 640, 480);
  near(f.landmarks[0][6].x, 0.70375);
  assert.deepEqual(
    (f.landmarks[0][6] as Landmark).depthPair,
    (merged.landmarks[0][6] as Landmark).depthPair,
  );
  const blocked = single();
  blocked.landmarks[0][12] = {
    ...palm()[8],
    x: 2 * palm()[8].x - palm()[12].x,
    z: -0.2,
  };
  assert.equal(refineCompactHand(merged, blocked, 640, 480), merged);
  assert.equal(
    refineCompactHand(merged, { landmarks: [], handedness: [] }, 640, 480),
    merged,
  );
});
test("small exposure changes require confirmation in the same direction", () => {
  function angle(second: number, third?: number) {
    const h = single(palm(second));
    h.natural = palm(20);
    if (third !== undefined) h.check = palm(third);
    return patientFrame(11, "right", 600, 600, undefined, h)!.angle;
  }
  near(angle(20.3), 20);
  near(angle(20.3, 19), 20);
  near(angle(20.3, 20.8), 20.3);
  near(angle(21.4), 21.4);
});
test("brightening cannot reveal a joint occluded in the original image", () => {
  const a = single(),
    raw = palm();
  raw[12] = { ...raw[8], z: -0.1 };
  a.natural = raw;
  assert.equal(patientFrame(25, "right", 640, 360, undefined, a), null);
  assert.deepEqual(
    Object.keys(patientFrame(21, "right", 640, 360, undefined, a)!.extra!),
    ["23"],
  );
});
test("a scale-only correction needs a meaningful change and cannot add a hidden joint", () => {
  const hand = single(palm(21));
  hand.scaleReference = palm(20);
  near(patientFrame(11, "right", 600, 600, undefined, hand)!.angle, 20);
  hand.landmarks = [palm(22)];
  near(patientFrame(11, "right", 600, 600, undefined, hand)!.angle, 22);
  const a = single(),
    raw = palm();
  raw[12] = { ...raw[8], z: -0.1 };
  a.scaleReference = raw;
  assert.equal(patientFrame(25, "right", 640, 360, undefined, a), null);
});
test("projection preserves minor same-direction differences but combines across neutral", () => {
  function reading(a: number, b: number) {
    const points: Landmark[] = body().p;
    points[13] = pt(0.4, 0.6);
    const ray = (angle: number) =>
      pt(0.4 + 0.3 * Math.sin(angle * rad), 0.6 - 0.3 * Math.cos(angle * rad));
    const original = ray(a);
    points[15] = { ...ray(b), originalXY: [original.x, original.y] };
    return patientFrame(5, "left", 600, 600, [points])!.angle;
  }
  near(reading(10, 11), reading(10, 10));
  near(reading(-0.4, 0.4), reading(0.4, 0.4));
  near(reading(10, 13), reading(13, 13));
});
test("a second view must confirm the sign and size of a scale adjustment", () => {
  const hand = single(palm(24));
  hand.scaleReference = palm(20);
  hand.scaleStrong = palm(26);
  for (const angle of [18, 20.7, 22]) {
    hand.scaleProbe = palm(angle);
    const selected = patientFrame(11, "right", 600, 600, undefined, hand);
    near(selected!.angle, angle === 22 ? 26 : 20);
  }
  hand.scaleProbe = palm(22);
  hand.landmarks = [palm(22)];
  near(patientFrame(11, "right", 600, 600, undefined, hand)!.angle, 22);
  hand.nativeScale = true;
  hand.scaleProbe = palm(20.4);
  hand.landmarks = [palm(24)];
  near(patientFrame(11, "right", 600, 600, undefined, hand)!.angle, 24);
  hand.scaleProbe = palm(19.6);
  near(patientFrame(11, "right", 600, 600, undefined, hand)!.angle, 20);
});

function thumb(base: number, tip: number) {
  const p = palm();
  const ray = (origin: (typeof p)[number], degrees: number) =>
    pt(
      origin.x + 0.12 * Math.cos(degrees * rad),
      origin.y + 0.12 * Math.sin(degrees * rad),
    );
  p[1] = pt(0.25, 0.55);
  p[2] = ray(p[1], 0);
  p[3] = ray(p[2], base);
  p[4] = ray(p[3], base + tip);
  return p;
}
test("a compact crop retains short inner rays and keeps fingertip scores consistent", () => {
  const h = single(thumb(23, 24));
  h.scaleReference = thumb(20, 20);
  h.compactZoom = true;
  const a = patientFrame(17, "right", 600, 600, undefined, h)!;
  const b = patientFrame(19, "right", 600, 600, undefined, h)!;
  near(Math.abs(a.angle), 20);
  near(Math.abs(b.angle), 24);
  near(a.extra![19], b.angle);
  near(b.extra![17], a.angle);
});
test("a centered thumb estimate is bounded and cannot replace an agreed scale correction", () => {
  const h = single(thumb(20, 20));
  h.thumbView = thumb(24, 21);
  const verify = (expected: number, tip = 20) => {
    const a = patientFrame(17, "right", 600, 600, undefined, h)!;
    const b = patientFrame(19, "right", 600, 600, undefined, h)!;
    near(Math.abs(a.angle), expected);
    near(Math.abs(b.angle), tip);
    near(a.extra![19], b.angle);
    near(b.extra![17], a.angle);
  };
  verify(24);
  h.thumbView = thumb(30, 22);
  verify(20);
  h.thumbView = thumb(24, 21);
  h.scaleReference = thumb(18, 21);
  h.scaleProbe = thumb(20, 20);
  // A one-degree tip difference stays at its original reading.
  verify(20, 21);
});
