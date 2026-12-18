import type { Reading } from "./model";
import { imageSweep, type Calibration } from "./calibration";

export type Point = [number, number];
export type Frame = {
  angle: number;
  points: Point[];
  extra?: Record<number, number>;
  imageSweep?: number;
  verifyVisibility?: boolean;
  smallProjection?: boolean;
};
export type Landmark = {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
  presence?: number;
  depthPair?: number[];
  originalXY?: Point;
  // Reflection disagreement in degrees for the arm segment ending here.
  armRaySpread?: number;
  elbowProjection?: [Point, Point];
  reflectedArm?: [Point, Point, Point, Point?];
};
export type Side = Reading["side"];

export function verticalReference(id: number) {
  return id === 5 || id === 6 || id === 11 || id === 12;
}

// How much would one detector pixel at a joint change this projection?
// Evaluate both axes in the calibrated plane. This is a framing cue, not
// an estimate of anatomical error or a probability of accuracy.
export function needsCloserView(
  frame: Frame,
  id: number,
  side: Side,
  w: number,
  h: number,
  method: Reading["method"],
  plane?: Calibration,
) {
  const scale = method === "auto" ? 1 : Math.min(1, 640 / Math.max(w, h));
  const size = [Math.round(w * scale), Math.round(h * scale)];
  let combined = 0;
  for (let i = 0; i < frame.points.length; i++) {
    let squared = 0;
    for (const axis of [0, 1] as const) {
      const points = frame.points.slice();
      const point: Point = [...points[i]];
      point[axis] += 1 / size[axis];
      points[i] = point;
      const moved = measure(id, side, points, w, h, plane);
      if (!moved) return true;
      const change = ((moved.angle - frame.angle + 540) % 360) - 180;
      squared += change * change;
    }
    if (squared > 9) return true;
    // The orientation of the palm depends on both endpoints. Two
    // independent pixel perturbations can matter even if neither alone
    // crosses the framing threshold. This is a cue, not an error bound.
    if (method === "auto" && (id === 11 || id === 12)) {
      combined += squared;
      if (combined > 9) return true;
    }
  }
  return false;
}

// Clockwise is positive for the SVG coordinate system. Measurement reports
// positive motion in the selected direction relative to anatomical zero.
function pairDirection(id: number, side: Side) {
  const reversed = id <= 2 || id === 9 || id === 10 || (id >= 17 && id <= 20);
  return (side === "right" ? 1 : -1) * (reversed ? -1 : 1);
}

export function projectionSign(id: number, side: Side) {
  return pairDirection(id, side) * (id % 2 ? 1 : -1);
}

// Unmirrored image, x right, y down. atan2 is clockwise-positive in this plane.
// All projection conventions assume the camera positions in the movement guide.
export function measure(
  id: number,
  side: Side,
  points: Point[],
  width: number,
  height: number,
  calibration?: Calibration,
): Frame | null {
  const vertical = verticalReference(id);
  if (
    !Number.isInteger(id) ||
    id < 1 ||
    id > 44 ||
    !(
      Number.isFinite(width) &&
      width > 0 &&
      Number.isFinite(height) &&
      height > 0
    ) ||
    points.length !== (vertical ? 2 : 3) ||
    !points.every(([x, y]) => x > 0 && x < 1 && y > 0 && y < 1)
  )
    return null;

  const [a, b, c] = vertical ? [points[0], ...points] : points;
  let vx = (c[0] - b[0]) * width;
  let vy = (c[1] - b[1]) * height;
  let ux = vertical ? 0 : (b[0] - a[0]) * width;
  let uy = vertical ? -1 : (b[1] - a[1]) * height;
  // Short projections are particularly sensitive to single-pixel landmark errors.
  const minimum = Math.max(6, Math.min(width, height) * 0.018);
  if (
    Math.hypot(vx, vy) < minimum ||
    (!vertical && Math.hypot(ux, uy) < minimum)
  )
    return null;

  if (calibration) {
    if (calibration.width !== width || calibration.height !== height)
      return null;
    const [base, center, tip] = [a, b, c].map(calibration.toPlane);
    if (!base || !center || !tip) return null;
    vx = tip[0] - center[0];
    vy = tip[1] - center[1];
    if (!vertical) {
      ux = center[0] - base[0];
      uy = center[1] - base[1];
    }
  }
  // The trunk reference runs from shoulder to hip, opposite to the other chains.
  const reference = id <= 4 ? -1 : 1;
  const direction = pairDirection(id, side);
  let angle =
    (direction *
      Math.atan2(
        reference * (ux * vy - uy * vx),
        reference * (ux * vx + uy * vy),
      ) *
      180) /
    Math.PI;
  if (id <= 4) {
    // Keep overhead motion continuous through 180 degrees.
    if (angle < -90) angle += 360;
  } else if (id === 7) {
    // Forward is perpendicular to the shoulder line. Horizontal adduction starts lateral.
    angle += 90;
    if (angle > 180) angle -= 360;
  } else if (id === 8) {
    if (angle > 90) angle -= 360;
  }
  // The even movement of each pair measures the opposite direction, preserving deficits.
  if (id % 2 === 0) angle = -angle;
  if (!Number.isFinite(angle)) return null;
  if (calibration) {
    const sweep = imageSweep(
      calibration,
      b,
      c,
      (projectionSign(id, side) * angle * Math.PI) / 180,
    );
    if (sweep === null) return null;
    return { angle: angle || 0, points, imageSweep: sweep };
  }
  return { angle: angle || 0, points };
}

function reliable(point?: Landmark) {
  return (
    point != null &&
    point.x > 0 &&
    point.x < 1 &&
    point.y > 0 &&
    point.y < 1 &&
    (point.visibility ?? 1) >= 0.65 &&
    (point.presence ?? 1) >= 0.65
  );
}

function xy({ x, y }: Landmark): Point {
  return [x, y];
}

// Framing checks only. Never infer the other side's angle from an
// overlapping arm or silently remove a sample from the comparison.
export function armNeedsReview(
  id: number,
  side: Side,
  pose: Landmark[],
  width: number,
  height: number,
) {
  if (id < 1 || id > 10) return false;
  const s = side === "left" ? 0 : 1;
  const hip = pose[23 + s],
    shoulder = pose[11 + s],
    elbow = pose[13 + s],
    wrist = pose[15 + s];
  const distance = (p: Landmark, q: Landmark) =>
    Math.hypot((p.x - q.x) * width, (p.y - q.y) * height);
  const wristBased = id === 5 || id === 6 || id === 9 || id === 10;
  if (!reliable(elbow) || !reliable(shoulder)) return wristBased;
  // A doubled-back torso can reverse the shoulder reference. Preserve the
  // observed angle for review, even when both wrists look well localized.
  const knee = pose[25 + s],
    ankle = pose[27 + s];
  if (
    reliable(hip) &&
    reliable(knee) &&
    reliable(ankle) &&
    hip.y < shoulder.y &&
    shoulder.y < knee.y &&
    knee.y < ankle.y
  )
    return true;
  const upper = distance(shoulder, elbow);
  if (upper <= 0) return true;
  if ((id <= 4 || id >= 9) && (elbow.armRaySpread ?? 0) >= 9) return true;
  if (!wristBased) {
    const across = pose[12 - s];
    if (id > 4 || !reliable(hip)) return false;
    const trunk = distance(hip, shoulder);
    return (
      upper > 2 * trunk ||
      (upper > trunk && reliable(across) && distance(shoulder, across) > trunk)
    );
  }
  if (!reliable(wrist) || (wrist.armRaySpread ?? 0) >= 9) return true;
  const forearm = distance(elbow, wrist);
  if (forearm < upper / 3 || upper < forearm / 3) return true;
  const farShoulder = pose[12 - s],
    farWrist = pose[16 - s];
  if (reliable(farWrist) && distance(wrist, farWrist) < forearm * 0.15)
    return true;
  return (
    reliable(hip) &&
    reliable(farShoulder) &&
    !reliable(farWrist) &&
    distance(shoulder, farShoulder) < distance(shoulder, hip) / 4
  );
}

// If every fingertip is projected within roughly a palm length of the
// wrist, a different exposure cannot resolve the ambiguity of a closed or
// foreshortened hand. Use one exposure and flag the finger view for review.
export function compactHand(hand: Landmark[], aspect: number) {
  if (hand.length !== 21) return true;
  const length = (i: number) =>
    Math.hypot(hand[i].x - hand[0].x, (hand[i].y - hand[0].y) * aspect);
  const palm = length(9);
  return [4, 8, 12, 16, 20].every((i) => length(i) <= 1.2 * palm);
}

// Hand Landmarker does not supply per-joint visibility. Reject an overlapped joint
// when another digit projects in front of it, and allow other visible joints to stand.
export function occluded(
  hand: Landmark[],
  key: number,
  heightOverWidth: number,
  usePair = true,
) {
  if (key === 0) return false;
  const p = hand[key];
  const digit = Math.floor((key - 1) / 4);
  const span = Math.hypot(
    hand[9].x - hand[0].x,
    (hand[9].y - hand[0].y) * heightOverWidth,
  );
  return hand.some((q, index) => {
    if (index === 0 || Math.floor((index - 1) / 4) === digit) return false;
    const gap = Math.hypot(q.x - p.x, (q.y - p.y) * heightOverWidth);
    if (gap >= span * 0.1) return false;
    // Coincident points cannot be separated from this view. In the wider
    // uncertainty band, consult both metric-depth estimates only if the two
    // scales localized each point consistently.
    if (gap < span * 0.05) return true;
    const other = q.depthPair;
    if (usePair && p.depthPair?.length === 2 && other?.length === 2) {
      // Require both estimates to place the separation primarily across
      // the image plane or to put this point in front. A depth-dominated
      // overlap in either view blocks it. Flag all such close calls for review.
      return p.depthPair.some(
        (z, i) => !Number.isFinite(z - other[i]) || (z - other[i]) * span > gap,
      );
    }
    return (p.z ?? 0) - (q.z ?? 0) > span * 0.04;
  });
}

export function fromLandmarks(
  id: number,
  side: Side,
  width: number,
  height: number,
  pose: Landmark[] = [],
  hand: Landmark[] = [],
  calibration?: Calibration,
): Frame | null {
  if (!Number.isInteger(id) || id < 1 || id > 44) return null;
  const s = side === "left" ? 0 : 1;
  const shoulder = pose[11 + s];
  const elbow = pose[13 + s];
  const wrist = pose[15 + s];
  if (id <= 10) {
    const chain =
      id <= 4
        ? [pose[23 + s], shoulder, elbow]
        : id <= 6
          ? [elbow, wrist]
          : id <= 8
            ? [pose[12 - s], shoulder, elbow]
            : [shoulder, elbow, wrist];
    if (!chain.every(reliable)) return null;
    const adjusted = measure(
      id,
      side,
      chain.map(xy),
      width,
      height,
      calibration,
    );
    if (!adjusted || !chain.some((p) => p.originalXY)) return adjusted;
    const original = measure(
      id,
      side,
      chain.map((p) => p.originalXY ?? xy(p)),
      width,
      height,
      calibration,
    );
    if (!original) return null;
    const deadband = 1.5;
    const change = Math.abs(original.angle - adjusted.angle);
    const sameSign = Math.sign(original.angle) === Math.sign(adjusted.angle);
    const preferred = sameSign && change < deadband ? original : adjusted;
    // Near a straight elbow, image and projected angles may nearly cancel.
    // Use the paired projected rays only inside the existing tolerance,
    // without changing the sign of the reading or the segment lengths.
    const ends = elbow.elbowProjection;
    if (
      id >= 9 &&
      ends &&
      calibration?.kind !== "square" &&
      Math.abs(preferred.angle) < deadband
    ) {
      const projected = measure(
        id,
        side,
        [ends[0], xy(elbow), ends[1]],
        width,
        height,
        calibration,
      );
      if (
        projected &&
        preferred.angle * projected.angle > 0 &&
        Math.abs(projected.angle - preferred.angle) <= 2 * deadband
      )
        return projected;
    }
    if (!sameSign || change < deadband) return preferred;
    // Avoid amplifying a clear bend when the two directions of the same
    // segment disagree by more than the proposed increase. A projective
    // square calibration does not preserve angles in the image plane.
    const tolerance = 2 * deadband;
    if (
      calibration?.kind !== "square" &&
      Math.abs(original.angle) > tolerance &&
      Math.abs(adjusted.angle) > Math.abs(original.angle) &&
      chain
        .slice(1)
        .some((p) => (p.armRaySpread ?? 0) > Math.max(change, tolerance))
    )
      return original;
    return adjusted;
  }

  if (hand.length !== 21) return null;
  for (const p of hand) {
    if (
      !p ||
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      !Number.isFinite(p.z ?? 0)
    )
      return null;
  }
  if (id <= 12)
    return measure(
      id,
      side,
      [xy(hand[17]), xy(hand[5])],
      width,
      height,
      calibration,
    );
  if (id <= 16) {
    if (!reliable(elbow) || !reliable(wrist)) return null;
    // Match hand and body detections at the wrist before combining their coordinates.
    const distance = (p: Landmark) =>
      Math.hypot((wrist.x - p.x) * width, (wrist.y - p.y) * height);
    if (distance(hand[0]) > 0.32 * distance(elbow)) return null;
    return measure(
      id,
      side,
      [xy(elbow), xy(hand[0]), xy(hand[9])],
      width,
      height,
      calibration,
    );
  }

  const thumb = id < 21;
  const digit = thumb ? 0 : 1 + Math.floor((id - 21) / 6);
  const first = thumb ? 17 : 21 + (digit - 1) * 6;
  const root = digit * 4 + 1;
  const extra: Record<number, number> = {};
  let verify = compactHand(hand, height / width);
  let selected: Frame | null = null;
  for (let joint = 0; joint < (thumb ? 2 : 3); joint++) {
    const movement = first + 2 * joint + (id % 2 === 0 ? 1 : 0);
    const pivot = root + joint + (thumb ? 1 : 0);
    const keys = [joint === 0 && !thumb ? 0 : pivot - 1, pivot, pivot + 1];
    if (keys.some((key) => occluded(hand, key, height / width))) continue;
    const frame = measure(
      movement,
      side,
      keys.map((key) => xy(hand[key])),
      width,
      height,
      calibration,
    );
    if (
      frame &&
      keys.some(
        (key) =>
          hand[key].depthPair && occluded(hand, key, height / width, false),
      )
    )
      verify = true;
    if (movement === id) selected = frame;
    else if (frame) extra[movement] = frame.angle;
  }
  return (
    selected && {
      ...selected,
      extra,
      ...(verify ? { verifyVisibility: true } : {}),
    }
  );
}
