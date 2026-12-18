import type {
  HandLandmarker,
  HandLandmarkerResult,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";
import type { Landmark, Side, Point } from "./geometry";
import { compactHand, occluded } from "./geometry";

/** Fuse two representations from the same body detection at the ray level.
 * The overlay stays on the original camera projection. World Z is only
 * used for abstention. Never add world Z to image coordinates. */
export function refineProjection(
  pose: Landmark[],
  fullWorld: Landmark[] | undefined,
  width: number,
  height: number,
): Landmark[] {
  if (pose.length !== 33 || fullWorld?.length !== 33) return pose;
  const output = pose.slice();
  for (const side of [0, 1]) {
    const ids = [23 + side, 11 + side, 13 + side, 15 + side];
    // Never create a missing or hidden landmark. Require the complete
    // chain before adjusting any of its points.
    if (
      !ids.every((i) => {
        const p = pose[i],
          q = fullWorld[i];
        return (
          p &&
          q &&
          p.x > 0 &&
          p.x < 1 &&
          p.y > 0 &&
          p.y < 1 &&
          (p.visibility ?? 1) >= 0.8 &&
          (p.presence ?? 1) >= 0.8 &&
          (q.visibility ?? 1) >= 0.8 &&
          (q.presence ?? 1) >= 0.8 &&
          [q.x, q.y, q.z].every(Number.isFinite)
        );
      })
    )
      continue;
    const dx = [0],
      dy = [0];
    for (let j = 1; j < ids.length; j++) {
      const a = ids[j - 1],
        b = ids[j];
      const x = (pose[b].x - pose[a].x) * width,
        y = (pose[b].y - pose[a].y) * height;
      const u = fullWorld[b].x - fullWorld[a].x,
        v = fullWorld[b].y - fullWorld[a].y;
      const dz = fullWorld[b].z! - fullWorld[a].z!;
      const correction = Math.atan2(x * v - y * u, x * u + y * v);
      // Preserve the full raw chain on large disagreement or foreshortening.
      if (
        Math.hypot(x, y) < Math.max(12, 0.03 * Math.min(width, height)) ||
        Math.hypot(u, v) < 0.8 * Math.hypot(u, v, dz) ||
        Math.hypot(u, v) < 0.02 ||
        Math.abs(correction) > Math.PI / 15
      )
        break;
      // Two projected directions from the reflected pair and one image
      // direction. Bound the correction before applying the 2:1 blend.
      const turn = (correction * 2) / 3;
      const c = Math.cos(turn),
        s = Math.sin(turn);
      dx.push(dx[j - 1] + (c - 1) * x - s * y);
      dy.push(dy[j - 1] + s * x + (c - 1) * y);
    }
    if (dx.length !== 4) continue;
    const mx = dx.reduce((a, b) => a + b, 0) / 4,
      my = dy.reduce((a, b) => a + b, 0) / 4;
    // Re-center for the least squared total displacement of the four points.
    const adjusted = ids.map((i, j) => ({
      ...pose[i],
      x: pose[i].x + (dx[j] - mx) / width,
      y: pose[i].y + (dy[j] - my) / height,
    }));
    if (
      adjusted.every(
        (p, j) =>
          p.x > 0 &&
          p.x < 1 &&
          p.y > 0 &&
          p.y < 1 &&
          Math.hypot(dx[j] - mx, dy[j] - my) < 0.025 * Math.min(width, height),
      )
    ) {
      // Keep the two projected rays for elbow decisions only after both
      // reflected views and the complete chain have passed the checks above.
      const pivot = adjusted[2];
      if (
        pivot.armRaySpread !== undefined &&
        adjusted[3].armRaySpread !== undefined
      ) {
        const elbow = fullWorld[ids[2]];
        const endpoint = (j: number): [number, number] => {
          const target = fullWorld[ids[j]];
          const u = target.x - elbow.x,
            v = target.y - elbow.y;
          const length = Math.hypot(
            (adjusted[j].x - pivot.x) * width,
            (adjusted[j].y - pivot.y) * height,
          );
          const factor = length / Math.hypot(u, v);
          return [
            pivot.x + (u * factor) / width,
            pivot.y + (v * factor) / height,
          ];
        };
        const endpoints: [[number, number], [number, number]] = [
          endpoint(1),
          endpoint(3),
        ];
        const withinMargin = endpoints.every(([x, y], i) => {
          const p = adjusted[i === 0 ? 1 : 3];
          return (
            x > 0 &&
            x < 1 &&
            y > 0 &&
            y < 1 &&
            Math.hypot((x - p.x) * width, (y - p.y) * height) <
              0.025 * Math.min(width, height)
          );
        });
        if (withinMargin) pivot.elbowProjection = endpoints;
      }
      ids.forEach((i, j) => {
        output[i] = adjusted[j];
      });
    }
  }
  return output;
}

// Unsigned angle between a segment and its reflection. Compare each ray
// in its own coordinate system. World XY already uses uniform units.
function reflectionSpread(
  a: Landmark,
  b: Landmark,
  ma: Landmark,
  mb: Landmark,
  w = 1,
  h = 1,
) {
  const x = (b.x - a.x) * w,
    y = (b.y - a.y) * h;
  const u = (ma.x - mb.x) * w,
    v = (mb.y - ma.y) * h;
  if (!Math.hypot(x, y) || !Math.hypot(u, v)) return 180;
  return (Math.abs(Math.atan2(x * v - y * u, x * u + y * v)) * 180) / Math.PI;
}

// The second Full pass sees the same pixels horizontally reflected. Only
// average matching, visible anatomy. Reverse the subject labels and image
// orientation, but do not translate model-relative metric coordinates.
export function reconcileBody(
  pose: Landmark[],
  world: Landmark[] | undefined,
  mirror: Landmark[] | undefined,
  mirrorWorld: Landmark[] | undefined,
  w: number,
  h: number,
  hasHeavy: boolean,
) {
  if (!world || pose.length !== 33 || world.length !== 33) return pose;
  if (mirror?.length !== 33 || mirrorWorld?.length !== 33)
    return refineProjection(pose, world, w, h);
  const p = pose.slice(),
    q = world.slice(),
    scale = Math.min(w, h);
  const weight = hasHeavy ? 1 / 3 : 1 / 2;
  for (const side of [0, 1]) {
    const joints = [11, 13, 15, 23];
    const ok = joints.every((j) => {
      const a = pose[j + side],
        b = mirror[j + 1 - side],
        c = world[j + side],
        d = mirrorWorld[j + 1 - side];
      return (
        [a, b, c, d].every(
          (k) => k && (k.visibility ?? 1) >= 0.8 && (k.presence ?? 1) >= 0.8,
        ) &&
        [a, b].every((k) => k.x > 0 && k.x < 1 && k.y > 0 && k.y < 1) &&
        [c, d].every((k) => [k.x, k.y, k.z].every(Number.isFinite)) &&
        Math.hypot((1 - b.x - a.x) * w, (b.y - a.y) * h) < scale * 0.05 &&
        Math.hypot(c.x + d.x, c.y - d.y) < 0.12
      );
    });
    if (!ok) continue;
    for (const j of joints) {
      const i = j + side,
        k = j + 1 - side;
      const a = pose[i],
        b = mirror[k],
        c = world[i],
        d = mirrorWorld[k];
      p[i] = {
        ...a,
        x: a.x + (1 - b.x - a.x) * weight,
        y: a.y + (b.y - a.y) * weight,
      };
      if (j === 13 || j === 15) {
        p[i].armRaySpread = Math.max(
          reflectionSpread(pose[i - 2], a, mirror[k - 2], b, w, h),
          reflectionSpread(world[i - 2], c, mirrorWorld[k - 2], d),
        );
      }
      q[i] = {
        ...c,
        x: (c.x - d.x) / 2,
        y: (c.y + d.y) / 2,
        z: (c.z! + d.z!) / 2,
      };
    }
  }
  const adjusted = refineProjection(p, q, w, h).map<Landmark>((point, i) =>
    point.x === pose[i].x && point.y === pose[i].y
      ? pose[i]
      : {
          ...point,
          originalXY: [pose[i].x, pose[i].y],
        },
  );
  for (const side of [0, 1]) {
    const arm = reflectedArm(adjusted, mirror, side, w, h);
    if (arm)
      adjusted[13 + side] = { ...adjusted[13 + side], reflectedArm: arm };
  }
  return adjusted;
}

// The reflected detection is the same arm mapped back into the image.
// Keep the normal projection for well-conditioned chains. A shoulder
// replacement additionally requires two matching hip and shoulder anchors.
export function reflectedArm(
  pose: Landmark[],
  mirror: Landmark[],
  side: number,
  w: number,
  h: number,
): [Point, Point, Point, Point?] | undefined {
  const arm = [11, 13, 15].map((j) => pose[j + side]);
  const reflected = [12, 14, 16].map((j) => mirror[j - side]);
  const confident = (p?: Landmark) =>
    !!p &&
    p.x > 0 &&
    p.x < 1 &&
    p.y > 0 &&
    p.y < 1 &&
    (p.visibility ?? 0) >= 0.8 &&
    (p.presence ?? 1) >= 0.8;
  if (!confident(arm[0]) || !confident(arm[1]) || !reflected.every(confident))
    return;
  const wrist = arm[2];
  if (
    !wrist ||
    !(
      wrist.x > 0 &&
      wrist.x < 1 &&
      wrist.y > 0 &&
      wrist.y < 1 &&
      (wrist.visibility ?? 0) >= 0.65 &&
      (wrist.presence ?? 1) >= 0.8
    )
  )
    return;
  const distance = (a: Landmark, b: Landmark) =>
    Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);
  const [s, e, p] = arm;
  const [rs, re, rp] = reflected;
  const upper = distance(s, e),
    forearm = distance(e, p);
  const projected = distance(re, rp);
  const hip = pose[23 + side],
    farShoulder = pose[12 - side];
  if (!(upper >= 12 && forearm >= 6 && projected >= 6)) return;
  // Prefer the less foreshortened forearm or a demonstrably more visible
  // wrist when the opposite arm disappears behind the subject's profile.
  const short =
    confident(p) &&
    forearm < upper / 3 &&
    projected >= forearm &&
    reflected.every((q) => (q.visibility ?? 0) >= 0.9);
  const rh = mirror[24 - side];
  const profile =
    confident(hip) &&
    confident(farShoulder) &&
    confident(rh) &&
    distance(s, farShoulder) < distance(s, hip) / 3 &&
    reflected.every((q) => (q.visibility ?? 0) >= 0.85) &&
    (pose[16 - side]?.visibility ?? 1) < 0.65 &&
    (pose[14 - side]?.visibility ?? 1) < 0.5 &&
    (rp.visibility ?? 0) > (p.visibility ?? 1) + 0.05;
  if (!short && !profile) return;
  const near = (a: Landmark, b: Landmark, fraction: number) =>
    Math.hypot((a.x + b.x - 1) * w, (a.y - b.y) * h) <= upper * fraction;
  const limbLimit = profile ? 0.5 : 0.25;
  if (!near(s, rs, 0.2) || !near(e, re, limbLimit) || !near(p, rp, limbLimit))
    return;
  if (profile && !near(hip, rh, 0.2)) return;
  const points: [Point, Point, Point, Point?] = [
    [1 - rs.x, rs.y],
    [1 - re.x, re.y],
    [1 - rp.x, rp.y],
  ];
  if (profile) points[3] = [1 - rh.x, rh.y];
  return points;
}

export type Hands = Pick<HandLandmarkerResult, "landmarks" | "handedness"> &
  Partial<Pick<HandLandmarkerResult, "worldLandmarks">> & {
    natural?: Landmark[];
    check?: Landmark[];
    scaleReference?: Landmark[];
    compactZoom?: boolean;
    mildZoom?: boolean;
    nativeScale?: boolean;
    scaleProbe?: Landmark[];
    scaleStrong?: Landmark[];
    thumbView?: Landmark[];
    rotationReview?: boolean;
    rotationVote?: Landmark[];
    grip?: Landmark[];
  };

// Fuse only when the two estimates identify the same body. Full remains the
// primary detector when a second subject makes a correspondence ambiguous.
export function combinePoses(
  full: Landmark[][],
  heavy: Landmark[][],
  width: number,
  height: number,
) {
  if (full.length !== 1 || heavy.length !== 1) return full;
  const a = full[0],
    b = heavy[0];
  const scale = Math.min(width, height);
  const near = (p: Landmark, q: Landmark) =>
    q && Math.hypot((p.x - q.x) * width, (p.y - q.y) * height) < scale * 0.08;
  if (![11, 12, 23, 24].every((i) => a[i] && near(a[i], b[i]))) return full;
  return [
    a.map((p, i) => {
      const q = b[i];
      if (!near(p, q) || (q.visibility ?? 1) < 0.65 || (q.presence ?? 1) < 0.65)
        return p;
      return { ...p, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    }),
  ];
}

// Present either side to the same detector orientation. Add a margin around
// the hand before estimating joints, then undo that transform in camera space.
export function unpadHands(
  raw: Hands,
  side: Side,
  paddingScale: number,
): Hands {
  const flip = side === "left";
  return {
    worldLandmarks: raw.worldLandmarks,
    landmarks: raw.landmarks.map((hand) =>
      hand.map((p) => ({
        ...p,
        x: 0.5 + ((p.x - 0.5) * (flip ? -1 : 1)) / paddingScale,
        y: 0.5 + (p.y - 0.5) / paddingScale,
        z: p.z / paddingScale,
      })),
    ),
    handedness: raw.handedness.map((row) =>
      row.map((label) => {
        if (!flip) return label;
        const name = label.categoryName.toLowerCase();
        if (name !== "right" && name !== "left") return label;
        const categoryName = name === "right" ? "Left" : "Right";
        return { ...label, categoryName, displayName: categoryName };
      }),
    ),
  };
}

// Estimate a high percentile of brightness in a disposable thumbnail.
// Leave well-lit frames and near-black frames unchanged.
function exposureReader() {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 24;
  const ctx = canvas.getContext("2d", {
    alpha: false,
    willReadFrequently: true,
  });
  if (!ctx) return () => 1;
  const bins = new Uint16Array(256);
  return (source: CanvasImageSource) => {
    bins.fill(0);
    try {
      ctx.drawImage(source, 0, 0, 32, 24);
      const { data } = ctx.getImageData(0, 0, 32, 24);
      for (let i = 0; i < data.length; i += 4)
        bins[Math.max(data[i], data[i + 1], data[i + 2])]++;
      let count = 0;
      for (let p = 0; p < 256; p++) {
        count += bins[p];
        if (count >= 0.95 * 32 * 24)
          return p >= 160 || p < 32 ? 1 : Math.min(1.8, 205 / p);
      }
      return 1;
    } finally {
      ctx.clearRect(0, 0, 32, 24);
      bins.fill(0);
    }
  };
}

function buffer() {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas unavailable");
  return { canvas, ctx };
}

export function mergeHands(a: Hands, b: Hands, w: number, h: number): Hands {
  // A scale change must not join two hands or resurrect an ambiguous detection.
  if (a.landmarks.length !== 1 || b.landmarks.length !== 1)
    return b.landmarks.length > 1 ? b : a;
  const x = a.landmarks[0],
    y = b.landmarks[0];
  const first = a.handedness[0]?.[0],
    second = b.handedness[0]?.[0];
  const uncertain = { landmarks: [], handedness: [] };
  if (
    !first ||
    !second ||
    first.categoryName !== second.categoryName ||
    Math.min(first.score, second.score) < 0.72 ||
    x.length !== 21 ||
    y.length !== 21
  )
    return uncertain;
  const span = Math.hypot((x[0].x - x[9].x) * w, (x[0].y - x[9].y) * h);
  if (
    ![0, 5, 9, 17].every(
      (i) =>
        Math.hypot((x[i].x - y[i].x) * w, (x[i].y - y[i].y) * h) < span * 0.18,
    )
  )
    return uncertain;
  // Express estimated depth in projected palm lengths, the same unit we
  // use for visible finger separation. Each scale has its own metric origin.
  function depth(hand: Hands) {
    const palm = hand.worldLandmarks?.[0];
    if (palm?.length !== 21) return;
    const length = Math.hypot(palm[0].x - palm[9].x, palm[0].y - palm[9].y);
    if (!(length > 0)) return;
    return palm.map((p) => p.z / length);
  }
  const firstZ = depth(a),
    secondZ = depth(b);
  return {
    handedness: a.handedness,
    landmarks: [
      x.map((p, i) => {
        const q = y[i];
        const close =
          Math.hypot((p.x - q.x) * w, (p.y - q.y) * h) < span * 0.05;
        return {
          ...p,
          x: (p.x + q.x) / 2,
          y: (p.y + q.y) / 2,
          z: (p.z + q.z) / 2,
          depthPair:
            close && firstZ && secondZ ? [firstZ[i], secondZ[i]] : undefined,
        };
      }),
    ],
  };
}

// Compare the same frame at two exposures. This is deliberately distinct
// from estimating depth at two scales: retain the original world coordinates.
export function fuseExposure(
  base: Hands,
  bright: Hands,
  w: number,
  h: number,
): Hands {
  if (base.landmarks.length !== 1) return base;
  if (bright.landmarks.length > 1) return { landmarks: [], handedness: [] };
  const [a] = base.landmarks,
    [b] = bright.landmarks;
  if (a.length !== 21 || b?.length !== 21) return base;
  const span = Math.hypot((a[0].x - a[9].x) * w, (a[0].y - a[9].y) * h);
  if (
    !a.every(
      (p, i) =>
        Math.hypot((p.x - b[i].x) * w, (p.y - b[i].y) * h) <= 0.1 * span,
    )
  )
    return base;
  const pair = mergeHands(base, bright, w, h);
  const fused = pair.landmarks[0];
  if (!fused || fused.some((_, i) => occluded(fused, i, h / w, false)))
    return base;
  return {
    ...base,
    landmarks: [fused.map((p, i) => ({ ...a[i], x: p.x, y: p.y, z: p.z }))],
  };
}

// For compressed poses, the unscaled detector sees more pixels along each
// finger than the padded one. Retain both votes, preserving the original
// depth evidence and rejecting newly obscured joints.
export function refineCompactHand(
  merged: Hands,
  native: Hands,
  w: number,
  h: number,
  weight = 0.5,
): Hands {
  if (
    merged.landmarks.length !== 1 ||
    native.landmarks.length !== 1 ||
    merged === native
  )
    return merged;
  const original = merged.landmarks[0],
    full = native.landmarks[0];
  if (original.length !== 21 || full.length !== 21) return merged;
  const points = original.map((p, i) => ({
    ...p,
    x: (1 - weight) * p.x + weight * full[i].x,
    y: (1 - weight) * p.y + weight * full[i].y,
    z: (1 - weight) * p.z + weight * full[i].z,
  }));
  if (
    points.some(
      (_, i) => occluded(points, i, h / w) && !occluded(original, i, h / w),
    )
  )
    return merged;
  return { ...merged, landmarks: [points] };
}

// Compare angular directions in their own coordinate spaces to avoid
// mixing camera pixels with world coordinates. Move only the distal thumb.
function thumbTurn(p: Landmark[], sx: number, sy: number) {
  const direction = (i: number) =>
    Math.atan2((p[i + 1].y - p[i].y) * sy, (p[i + 1].x - p[i].x) * sx);
  return direction(3) - direction(2);
}
function wrapped(a: number) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
function turnThumbTip(base: Hands, turn: number, w: number, h: number): Hands {
  const [p] = base.landmarks;
  const a = p[3],
    t = p[4],
    x = (t.x - a.x) * w,
    y = (t.y - a.y) * h;
  if (
    !Number.isFinite(turn) ||
    Math.hypot(x, y) < 12 ||
    [2, 3, 4].some((i) => occluded(p, i, h / w))
  )
    return base;
  const c = Math.cos(turn),
    s = Math.sin(turn),
    q = p.slice();
  q[4] = { ...t, x: a.x + (c * x - s * y) / w, y: a.y + (s * x + c * y) / h };
  if (
    !(q[4].x > 0 && q[4].x < 1 && q[4].y > 0 && q[4].y < 1) ||
    p.some(
      (_, i) =>
        occluded(p, i, h / w) !== occluded(q, i, h / w) ||
        occluded(p, i, h / w, false) !== occluded(q, i, h / w, false),
    )
  )
    return base;
  return { ...base, landmarks: [q] };
}

// Only when a near overlap has already been resolved by two independent
// depth estimates. A subpixel correction must not change any visibility.
export function refineThumbOverlap(
  base: Hands,
  a: Hands,
  b: Hands,
  side: Side,
  w: number,
  h: number,
): Hands {
  if (
    base.landmarks.length !== 1 ||
    a.landmarks.length !== 1 ||
    b.landmarks.length !== 1
  )
    return base;
  const [p] = base.landmarks;
  if (
    p.length !== 21 ||
    (p[4] as Landmark).depthPair?.length !== 2 ||
    !occluded(p, 4, h / w, false) ||
    occluded(p, 4, h / w)
  )
    return base;
  const degree = Math.PI / 180,
    ref = thumbTurn(p, w, h);
  const [u, v] = [a, b].map((hand) => {
    const q = hand.worldLandmarks?.[0];
    if (
      q?.length !== 21 ||
      ![2, 3].every((i) => {
        const d = Math.hypot(q[i].x - q[i + 1].x, q[i].y - q[i + 1].y);
        return d > 0.01 && Math.abs(q[i].z - q[i + 1].z) < 0.75 * d;
      })
    )
      return NaN;
    return wrapped(thumbTurn(q, side === "left" ? -1 : 1, 1) - ref);
  });
  const tol = 3 * degree;
  if (
    !(
      u * v > 0 &&
      Math.abs(u - v) < tol &&
      Math.min(Math.abs(u), Math.abs(v)) > 2 * tol &&
      Math.max(Math.abs(u), Math.abs(v)) < 4 * tol
    )
  )
    return base;
  const length = Math.hypot((p[3].x - p[4].x) * w, (p[3].y - p[4].y) * h);
  return turnThumbTip(
    base,
    Math.sign(u) * Math.min(0.5 / length, tol / 2),
    w,
    h,
  );
}

type AxisReview = { rotationVote?: Landmark[]; rotationReview?: boolean };
// Keep the measured MCP edge unless its projected width is so short that
// a one-pixel endpoint shift can change the angle by ~3 degrees.
export function palmAxisCheck(
  hand: Hands,
  side: Side,
  w: number,
  h: number,
  alternate: (r: number) => Hands,
): AxisReview {
  if (hand.landmarks.length !== 1 || hand.natural || hand.scaleReference)
    return {};
  const p = hand.landmarks[0],
    label = hand.handedness[0]?.[0];
  if (
    !label ||
    label.categoryName.toLowerCase() !== side ||
    !(label.score >= 0.72) ||
    p?.length !== 21
  )
    return {};
  const dist = (a: Landmark, b: Landmark) =>
    Math.hypot((b.x - a.x) * w, (b.y - a.y) * h);
  const span = dist(p[0], p[9]),
    edge = dist(p[17], p[5]),
    limit = Math.PI / 60;
  if (!(edge >= 6 && edge < 1 / Math.tan(limit) && edge < span / 2)) return {};
  const ray = (a: Landmark, b: Landmark) =>
    Math.atan2((b.y - a.y) * h, (b.x - a.x) * w);
  const base = ray(p[17], p[5]);
  const delta = (a: Landmark, b: Landmark) =>
    Math.atan2(Math.sin(ray(a, b) - base), Math.cos(ray(a, b) - base));
  const dz = (p[5].z! - p[17].z!) * w,
    dzPalm = (p[9].z! - p[0].z!) * w;
  const dot = edge * span * Math.cos(delta(p[0], p[9])) + dz * dzPalm;
  const parallel =
    Math.abs(dot) >
    Math.SQRT1_2 * Math.hypot(edge, dz) * Math.hypot(span, dzPalm);
  const flag = { rotationReview: true };
  if (parallel && dist(p[4], p[9]) < span / 3) {
    // A buried thumb and almost parallel length/width axes can indicate
    // a misassigned digit. Seek a visibly separated thumb at wider framing.
    // Keep the original in ambiguous cases, never infer a simple 180° flip.
    const votes: Landmark[][] = [];
    for (let j = 0; j < 12; j++) {
      const view = alternate((j * Math.PI) / 6);
      if (view.landmarks.length > 1) return flag;
      const q = view.landmarks[0],
        tag = view.handedness[0]?.[0];
      if (
        q?.length !== 21 ||
        !tag ||
        tag.score < 0.72 ||
        tag.categoryName.toLowerCase() !== side
      )
        continue;
      if (
        !(
          dist(p[0], q[0]) < span / 2 &&
          dist(p[9], q[9]) < span / 3 &&
          dist(q[17], q[5]) > edge * 1.25 &&
          dist(q[4], q[9]) > dist(q[0], q[9]) * 0.75
        )
      )
        continue;
      if (Math.abs(delta(q[17], q[5])) < Math.PI * 0.75) return flag;
      if (
        votes.some(
          (v) =>
            [0, 4, 5, 9, 17].some((i) => dist(v[i], q[i]) > 0.18 * span) ||
            Math.abs(Math.sin((delta(v[17], v[5]) - delta(q[17], q[5])) / 2)) >
              Math.sin(limit),
        )
      )
        return flag;
      votes.push(q);
    }
    if (votes.length < 3) return flag;
    // Use the measured candidate nearest the other axes, with its own points.
    const score = (a: Landmark[]) =>
      votes.reduce((sum, b) => sum + dist(a[17], b[17]) + dist(a[5], b[5]), 0);
    return {
      ...flag,
      rotationVote: votes.sort((a, b) => score(a) - score(b))[0],
    };
  }
  // The inner MCP edges and the corresponding index/little PIP and DIP
  // edges can corroborate direction, but they are not equivalent axes.
  // For a depth-dominated edge, require all four to vote the same way
  // and constrain each MCP displacement to one source pixel.
  if (!(Math.abs(dz) > 1.5 * edge)) return {};
  const pairs = [
    [17, 9],
    [13, 9],
    [18, 6],
    [19, 7],
  ];
  if (pairs.some(([i, j]) => dist(p[i], p[j]) < 2)) return flag;
  const steps = pairs.map(([i, j]) => delta(p[i], p[j])).sort((x, y) => x - y);
  if (steps[0] * steps[3] <= 0 || steps.some((a) => Math.abs(a) >= Math.PI / 2))
    return flag;
  const median = (steps[1] + steps[2]) / 2;
  if (!(Math.abs(median) >= limit)) return flag;
  const turn =
    Math.sign(median) * Math.min(Math.abs(median) / 2, Math.atan2(2, edge));
  const vx = (edge * (Math.cos(base + turn) - Math.cos(base))) / 2 / w;
  const vy = (edge * (Math.sin(base + turn) - Math.sin(base))) / 2 / h;
  const q = p.slice();
  q[5] = { ...p[5], x: p[5].x + vx, y: p[5].y + vy };
  q[17] = { ...p[17], x: p[17].x - vx, y: p[17].y - vy };
  return { ...flag, rotationVote: q };
}

// If several fingers appear straight but their middle phalanges are
// extremely short, a grasp can be mistaken for an open hand. Require
// a majority of four oblique views to recover the same three bends.
// Never use an alternative to supply a joint missing in the original view.
export function gripCheck(
  hand: Hands,
  side: Side,
  w: number,
  h: number,
  alternate: (r: number) => Hands,
): Landmark[] | undefined {
  const p = hand.landmarks[0],
    label = hand.handedness[0]?.[0];
  if (
    hand.landmarks.length !== 1 ||
    p?.length !== 21 ||
    !label ||
    label.categoryName.toLowerCase() !== side ||
    !(label.score >= 0.72 && label.score < 0.9) ||
    hand.natural ||
    hand.scaleReference
  )
    return;
  const distance = (a: Landmark, b: Landmark) =>
    Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);
  const palm = distance(p[0], p[9]);
  const roots = [5, 9, 13, 17];
  const bend = (a: Landmark[], i: number) => {
    const u = (a[i + 1].x - a[i].x) * w,
      v = (a[i + 1].y - a[i].y) * h;
    const x = (a[i + 2].x - a[i + 1].x) * w,
      y = (a[i + 2].y - a[i + 1].y) * h;
    return Math.atan2(u * y - v * x, u * x + v * y);
  };
  const minimum = Math.max(6, 0.018 * Math.min(w, h));
  const short = roots.filter((i) => {
    const l = distance(p[i + 1], p[i + 2]);
    return (
      l >= minimum &&
      l < 1 / Math.tan(Math.PI / 36) &&
      Math.abs(bend(p, i)) < Math.PI / 6
    );
  });
  if (short.length < 3 || !(palm >= 2 * minimum)) return;
  const votes: Landmark[][] = [];
  for (const angle of [-120, -60, 60, 120]) {
    const view = alternate((angle * Math.PI) / 180);
    if (view.landmarks.length > 1) return;
    const q = view.landmarks[0],
      tag = view.handedness[0]?.[0];
    if (
      q?.length !== 21 ||
      !tag ||
      tag.categoryName.toLowerCase() !== side ||
      !(tag.score >= 0.9) ||
      !(distance(q[0], p[0]) < palm * 0.2) ||
      roots.some((i) => distance(p[i], q[i]) > palm * 0.3)
    )
      continue;
    if (
      short.some(
        (i) =>
          distance(q[i + 1], q[i + 2]) < minimum ||
          Math.abs(bend(q, i)) < Math.PI / 2 ||
          [i, i + 1, i + 2].some((k) => occluded(q, k, h / w)),
      )
    )
      continue;
    votes.push(q);
  }
  if (votes.length < 3) return;
  if (
    votes.some((a) =>
      votes.some((b) =>
        short.some(
          (i) =>
            Math.abs(bend(a, i) - bend(b, i)) > Math.PI / 9 ||
            [i, i + 1, i + 2].some((k) => distance(a[k], b[k]) > palm * 0.2),
        ),
      ),
    )
  )
    return;
  // Reproject first and average points only after spatial and angular
  // consensus. This avoids selecting a noisy endpoint from one rotation.
  return votes[0].map((point, i) => ({
    ...point,
    x: votes.reduce((sum, q) => sum + q[i].x, 0) / votes.length,
    y: votes.reduce((sum, q) => sum + q[i].y, 0) / votes.length,
    z: votes.reduce((sum, q) => sum + (q[i].z ?? 0), 0) / votes.length,
  }));
}

export async function openLandmarkers(
  body: "full" | "heavy" | undefined,
  withHands: boolean,
) {
  const vision = await import("@mediapipe/tasks-vision");
  const files = await vision.FilesetResolver.forVisionTasks("/vision");
  const refine = !!body && !withHands;
  const framed = withHands || refine ? buffer() : undefined;
  const exposure =
    withHands && !body && framed && "filter" in framed.ctx
      ? exposureReader()
      : undefined;
  const snapshot = body || withHands ? buffer() : undefined;
  let primary: PoseLandmarker | undefined,
    second: PoseLandmarker | undefined,
    hands: HandLandmarker | undefined;
  function close() {
    primary?.close();
    second?.close();
    hands?.close();
    primary = second = hands = undefined;
    for (const b of [snapshot, framed])
      if (b) b.canvas.width = b.canvas.height = 0;
  }
  const pose = (kind: string) =>
    vision.PoseLandmarker.createFromOptions(files, {
      baseOptions: {
        modelAssetPath: "/vision/pose_landmarker_" + kind + ".task",
      },
      runningMode: refine && kind === "full" ? "IMAGE" : "VIDEO",
      numPoses: 2,
      minPoseDetectionConfidence: 0.6,
      minPosePresenceConfidence: 0.65,
      minTrackingConfidence: 0.65,
    });
  try {
    if (body) primary = await pose("full");
    if (body === "heavy") second = await pose("heavy");
    if (withHands)
      hands = await vision.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: "/vision/hand_landmarker.task" },
        runningMode: "IMAGE",
        numHands: 3,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.7,
      });
  } catch (error) {
    close();
    throw error;
  }
  function detect(video: HTMLVideoElement, side: Side, movement?: number) {
    const w = video.videoWidth,
      h = video.videoHeight;
    const now = performance.now();
    for (const b of [framed, snapshot]) {
      if (!b) continue;
      if (b.canvas.width !== w) b.canvas.width = w;
      if (b.canvas.height !== h) b.canvas.height = h;
    }
    let first: ReturnType<PoseLandmarker["detectForVideo"]> | undefined;
    let next: typeof first, mirrored: typeof first;
    try {
      snapshot?.ctx.drawImage(video, 0, 0, w, h);
      const source = snapshot?.canvas ?? video;
      first = refine
        ? primary?.detect(source)
        : primary?.detectForVideo(source, now);
      next = second?.detectForVideo(source, now);
      let poses: Landmark[][] | undefined =
        first && next
          ? combinePoses(first.landmarks, next.landmarks, w, h)
          : first?.landmarks;
      if (
        refine &&
        first &&
        primary &&
        framed &&
        poses?.length === 1 &&
        (!next || next.landmarks.length === 1)
      ) {
        const { ctx, canvas } = framed;
        ctx.save();
        try {
          ctx.translate(w, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(source, 0, 0, w, h);
        } finally {
          ctx.restore();
        }
        mirrored = primary.detect(canvas);
        if (mirrored.landmarks.length === 1) {
          poses = [
            reconcileBody(
              poses[0],
              first.worldLandmarks[0],
              mirrored.landmarks[0],
              mirrored.worldLandmarks[0],
              w,
              h,
              !!next && poses !== first.landmarks,
            ),
          ];
        }
      }
      let hand: Hands | undefined;
      if (hands && framed) {
        const { ctx, canvas } = framed;
        const detector = hands;
        const gain = exposure?.(source) ?? 1;
        function estimate(
          scale: number,
          brightness = 1,
          cx = w / 2,
          cy = h / 2,
        ) {
          ctx.fillStyle = "#ddd";
          ctx.fillRect(0, 0, w, h);
          ctx.save();
          try {
            ctx.translate(w / 2, h / 2);
            ctx.scale(side === "left" ? -scale : scale, scale);
            if (brightness > 1) ctx.filter = "brightness(" + brightness + ")";
            ctx.drawImage(source, -cx, -cy);
          } finally {
            ctx.restore();
          }
          const result = unpadHands(detector.detect(canvas), side, scale);
          // Return crop coordinates to the unmirrored, full sensor frame.
          if (cx !== w / 2 || cy !== h / 2)
            for (const points of result.landmarks)
              for (const p of points) {
                p.x += cx / w - 0.5;
                p.y += cy / h - 0.5;
              }
          return result;
        }
        function paired(raw: Hands, scale: number) {
          return gain > 1 &&
            raw.landmarks.length === 1 &&
            !compactHand(raw.landmarks[0], h / w)
            ? fuseExposure(raw, estimate(scale, gain), w, h)
            : raw;
        }
        let natural = estimate(0.75);
        const withThumb =
          movement === undefined || (movement >= 17 && movement <= 20);
        hand = paired(natural, 0.75);
        let multi = false;
        const first = hand.landmarks[0];
        let thumbView: Landmark[] | undefined;
        if (hand.landmarks.length === 1 && first) {
          const span = Math.hypot(
            (first[0].x - first[9].x) * w,
            (first[0].y - first[9].y) * h,
          );
          if (
            span < Math.min(w, h) * 0.22 ||
            first.some((_, i) => occluded(first, i, h / w))
          ) {
            multi = true;
            const full = estimate(1);
            const corrected = paired(full, 1);
            // An ambiguous second exposure is a veto, not a missed scale.
            if (full.landmarks.length === 1 && !corrected.landmarks.length)
              return { poses, hand: corrected };
            const same = natural === hand && corrected === full;
            hand = mergeHands(hand, corrected, w, h);
            if (withThumb && same && !compactHand(first, h / w))
              hand = refineThumbOverlap(hand, natural, full, side, w, h);
            natural = same ? hand : mergeHands(natural, full, w, h);
            if (!natural.landmarks.length) return { poses, hand: natural };
            if (
              same &&
              span < Math.min(w, h) * 0.22 &&
              compactHand(first, h / w)
            ) {
              hand = refineCompactHand(hand, corrected, w, h);
              // At 1.5x a tight fist has more usable pixels. Require a margin
              // inside the crop, with the same hand visible at both scales.
              if (
                hand.landmarks.length === 1 &&
                corrected.landmarks.length === 1 &&
                hand.landmarks[0].every(
                  (p) =>
                    Math.max(Math.abs(p.x - 0.5), Math.abs(p.y - 0.5)) < 0.3,
                )
              ) {
                const crop = estimate(1.5);
                let zoomed = fuseExposure(hand, crop, w, h);
                // If the initial native reweighting failed its occlusion check,
                // give the validated 1.5x view weight proportional to its resolution.
                if (hand === natural && zoomed !== hand)
                  zoomed = refineCompactHand(zoomed, crop, w, h, 0.2);
                if (zoomed !== hand)
                  hand = {
                    ...zoomed,
                    compactZoom: true,
                    scaleReference: natural.landmarks[0],
                  };
              }
            }
          }
          const compact = compactHand(first, h / w);
          // Large compact hands normally have only the padded estimate.
          // Cross-check the distal thumb against native resolution.
          if (
            withThumb &&
            compact &&
            !multi &&
            span >= Math.min(w, h) * 0.3 &&
            gain === 1
          ) {
            const native = fuseExposure(hand, estimate(1), w, h);
            if (!native.landmarks.length) return { poses, hand: native };
            if (native !== hand) {
              const d = wrapped(
                thumbTurn(native.landmarks[0], w, h) - thumbTurn(first, w, h),
              );
              if (
                Math.abs(d) >= (1.5 * Math.PI) / 180 &&
                Math.abs(d) <= (6 * Math.PI) / 180
              ) {
                hand = turnThumbTip(hand, d, w, h);
                natural = hand;
              }
            }
          }
          // Only compare matched views from the same capture. For an open
          // hand, recheck the direction with an intermediate scale before
          // increasing the weight of a large correction.
          const small = span < Math.min(w, h) * 0.25;
          if (
            gain === 1 &&
            hand.landmarks.length === 1 &&
            (small || (compact && span < Math.min(w, h) * 0.3)) &&
            (!compact ||
              (!multi &&
                first.every(
                  (p) =>
                    Math.max(Math.abs(p.x - 0.5), Math.abs(p.y - 0.5)) < 0.4,
                )))
          ) {
            const candidate = estimate(compact ? 1.1 : multi ? 0.65 : 1);
            const refined = fuseExposure(hand, candidate, w, h);
            if (!refined.landmarks.length) return { poses, hand: refined };
            if (refined !== hand) {
              const secondary = compact ? undefined : estimate(0.9);
              const probe = secondary
                ? fuseExposure(hand, secondary, w, h)
                : hand;
              if (!probe.landmarks.length) return { poses, hand: probe };
              let strong: Hands | undefined;
              if (secondary && probe !== hand) {
                // Both views matched the reference. Prefer their direct
                // agreement. If their full chains cannot merge safely, keep
                // the reference in the blend instead of trusting either alone.
                const consensus = fuseExposure(candidate, secondary, w, h);
                strong =
                  consensus === candidate
                    ? fuseExposure(refined, candidate, w, h)
                    : consensus;
              }
              hand = {
                ...refined,
                scaleReference: hand.landmarks[0],
                compactZoom: compact,
                mildZoom: compact && !multi,
                nativeScale: !compact && !multi,
                scaleProbe: probe === hand ? undefined : probe.landmarks[0],
                scaleStrong: strong?.landmarks[0],
              };
            }
          }
          // Center the base of the thumb in a hand-relative view. Aim for
          // a palm spanning 30% of the shorter axis, leaving a finger margin.
          if (
            withThumb &&
            !compact &&
            (small || gain > 1) &&
            hand.landmarks.length === 1 &&
            natural.landmarks.length === 1 &&
            span > 0
          ) {
            const p = natural.landmarks[0],
              xs = p.map((pt) => pt.x * w),
              ys = p.map((pt) => pt.y * h);
            const x = (Math.min(...xs) + Math.max(...xs)) / 2,
              y = (Math.min(...ys) + Math.max(...ys)) / 2;
            const box = Math.max(
              (Math.max(...xs) - Math.min(...xs)) / w,
              (Math.max(...ys) - Math.min(...ys)) / h,
            );
            const palm =
              Math.hypot((p[0].x - p[9].x) * w, (p[0].y - p[9].y) * h) /
              Math.min(w, h);
            const scale = Math.min(0.3 / palm, 0.86 / box, 2.5);
            const centered = fuseExposure(
              natural,
              estimate(scale, 1, x, y),
              w,
              h,
            );
            if (!centered.landmarks.length) return { poses, hand: centered };
            if (centered !== natural) thumbView = centered.landmarks[0];
          }
        }
        if (
          !hand.scaleReference &&
          natural !== hand &&
          natural.landmarks.length === 1 &&
          hand.landmarks.length === 1
        ) {
          const check = multi
            ? undefined
            : fuseExposure(
                natural,
                estimate(0.75, Math.min(1.9, gain + 0.1)),
                w,
                h,
              );
          hand =
            check && !check.landmarks.length
              ? check
              : {
                  ...hand,
                  natural: natural.landmarks[0],
                  check: check?.landmarks[0],
                };
        }
        if (thumbView && hand.landmarks.length === 1)
          hand = { ...hand, thumbView };
        const alternate = (r: number): Hands => {
          // Same image, farther back with a neutral margin, restoring
          // every landmark to original pixel coordinates before voting.
          const zoom = 0.55,
            c = Math.cos(r),
            s = Math.sin(r);
          ctx.save();
          try {
            ctx.fillStyle = "#ddd";
            ctx.fillRect(0, 0, w, h);
            ctx.translate(w / 2, h / 2);
            ctx.scale(side === "left" ? -zoom : zoom, zoom);
            ctx.rotate(r);
            ctx.drawImage(source, -w / 2, -h / 2);
          } finally {
            ctx.restore();
          }
          const est = unpadHands(detector.detect(canvas), side, zoom);
          for (const pts of est.landmarks)
            for (const p of pts) {
              const x = (p.x - 0.5) * w,
                y = (p.y - 0.5) * h;
              p.x = 0.5 + (x * c + y * s) / w;
              p.y = 0.5 + (-x * s + y * c) / h;
            }
          return est;
        };
        if (movement === undefined || movement === 11 || movement === 12) {
          const correction = palmAxisCheck(hand, side, w, h, alternate);
          if (correction.rotationReview) hand = { ...hand, ...correction };
        }
        if (movement === undefined || movement >= 21) {
          const grip = gripCheck(hand, side, w, h, alternate);
          if (grip) hand = { ...hand, grip };
        }
      }
      return { poses, hand };
    } finally {
      first?.close();
      next?.close();
      mirrored?.close();
      for (const b of [snapshot, framed]) b?.ctx.clearRect(0, 0, w, h);
    }
  }
  return { detect, close };
}
