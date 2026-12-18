import type { Frame } from "./geometry";
import type { Reading } from "./model";

// Advisory for a hypothetical two-pixel displacement at each landmark.
// Each segment vector can change by at most four pixels. Sum the two
// direction bounds conservatively because the segments share the elbow.
// This concerns image geometry only, before any calibration.
export function elbowNeedsCloserView(
  movement: number,
  frame: Frame | null,
  width: number,
  height: number,
  method: Reading["method"],
): boolean {
  if (
    (movement !== 9 && movement !== 10) ||
    frame?.points.length !== 3 ||
    method === "pencil" ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  )
    return false;

  // Use the same image dimensions as the marker reader.
  const scale =
    method === "markers" ? Math.min(1, 640 / Math.max(width, height)) : 1;
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  if (!w || !h) return false;
  const [[sx, sy], [ex, ey], [wx, wy]] = frame.points;
  const upper = Math.hypot((sx - ex) * w, (sy - ey) * h);
  const lower = Math.hypot((wx - ex) * w, (wy - ey) * h);
  if (!(upper > 0 && lower > 0 && Number.isFinite(upper + lower))) return false;
  if (upper <= 4 || lower <= 4) return true;
  const nineDegrees = Math.PI / 20;
  return Math.asin(4 / upper) + Math.asin(4 / lower) >= nineDegrees;
}

// Framing cue only. At half the shorter ray's length from the elbow,
// flag a lateral separation below one sixth of that length. Compare in
// image pixels before any perspective correction, on the same side of
// the elbow. This is a heuristic, not a physical estimate of arm width.
export function elbowOverlap(
  movement: number,
  frame: Frame | null,
  aspect: number,
): boolean {
  if (
    (movement !== 9 && movement !== 10) ||
    frame?.points.length !== 3 ||
    !Number.isFinite(aspect) ||
    aspect <= 0
  )
    return false;
  const [s, e, w] = frame.points;
  const ux = (s[0] - e[0]) * aspect;
  const uy = s[1] - e[1];
  const vx = (w[0] - e[0]) * aspect;
  const vy = w[1] - e[1];
  const product = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  return (
    product > 0 &&
    ux * vx + uy * vy > 0 &&
    3 * Math.abs(ux * vy - uy * vx) < product
  );
}
