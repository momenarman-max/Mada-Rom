import type { Point } from "./geometry";

export type Calibration = {
  width: number;
  height: number;
  kind: "vertical" | "square";
  toPlane: (point: Point) => Point | null;
  toImage: (point: Point) => Point | null;
};

// A planar projective map. Input and output are normalized coordinates.
// The local scale in the rectified plane is the length of one reference edge.
function transform([a, b, c, d, e, f, g, h, i]: number[]) {
  return ([x, y]: Point): Point | null => {
    const z = g * x + h * y + i;
    if (!Number.isFinite(z) || z <= 1e-8) return null;
    const out: Point = [(a * x + b * y + c) / z, (d * x + e * y + f) / z];
    return out.every((v) => Number.isFinite(v) && Math.abs(v) <= 6)
      ? out
      : null;
  };
}
function inverse([a, b, c, d, e, f, g, h, i]: number[]) {
  return transform([
    e * i - f * h,
    c * h - b * i,
    b * f - c * e,
    f * g - d * i,
    a * i - c * g,
    c * d - a * f,
    d * h - e * g,
    b * g - a * h,
    a * e - b * d,
  ]);
}
export function calibrate(
  points: Point[],
  width: number,
  height: number,
): Calibration | null {
  if (
    ![2, 4].includes(points.length) ||
    ![width, height].every((v) => Number.isFinite(v) && v > 0) ||
    !points.every((p) => p.every((v) => v > 0 && v < 1))
  )
    return null;
  const distance = (a: Point, b: Point) =>
    Math.hypot((a[0] - b[0]) * width, (a[1] - b[1]) * height);
  const minEdge = Math.min(width, height) * 0.15;
  const [a, b, c, d] = points;
  const edge = distance(a, b);
  if (edge < minEdge) return null;
  let matrix: number[];
  if (points.length === 2) {
    // A stationary plumb line comes from the scene, never from the patient's limb.
    const x = b[0] - a[0],
      y = b[1] - a[1];
    if (y * height < 0.65 * edge) return null;
    matrix = [
      (y * height) / width,
      x,
      a[0],
      (-x * width) / height,
      y,
      a[1],
      0,
      0,
      1,
    ];
  } else {
    // Upright square, clockwise from its top-left. Reject an ambiguous
    // orientation, acute corners, crossed edges and extreme foreshortening.
    for (let i = 0; i < 4; i++) {
      const p = points[i],
        q = points[(i + 1) % 4],
        r = points[(i + 2) % 4];
      const dx = (q[0] - p[0]) * width,
        dy = (q[1] - p[1]) * height;
      const length = distance(p, q),
        next = distance(q, r);
      const turn = dx * (r[1] - q[1]) * height - dy * (r[0] - q[0]) * width;
      if (
        length < minEdge ||
        turn < 0.38 * length * next ||
        [dx, dy, -dx, -dy][i] < 0.53 * length ||
        length > 3 * next ||
        next > 3 * length
      )
        return null;
    }
    const x1 = b[0] - c[0],
      y1 = b[1] - c[1],
      x2 = d[0] - c[0],
      y2 = d[1] - c[1];
    const dx = a[0] - b[0] + c[0] - d[0],
      dy = a[1] - b[1] + c[1] - d[1];
    const det = x1 * y2 - x2 * y1;
    if (Math.abs(det) < 1e-8) return null;
    const g = (dx * y2 - x2 * dy) / det,
      h = (x1 * dy - dx * y1) / det;
    if (Math.min(1 + g, 1 + h, 1 + g + h) < 0.25) return null;
    matrix = [
      b[0] * (1 + g) - a[0],
      d[0] * (1 + h) - a[0],
      a[0],
      b[1] * (1 + g) - a[1],
      d[1] * (1 + h) - a[1],
      a[1],
      g,
      h,
      1,
    ];
  }
  return {
    width,
    height,
    kind: points.length === 2 ? "vertical" : "square",
    toPlane: inverse(matrix),
    toImage: transform(matrix),
  };
}

// Project an angle's neutral ray back onto the real image. The angle label
// belongs to the rectified plane; the overlay must stay on the visible limb.
export function imageSweep(
  cal: Calibration,
  pivot: Point,
  tip: Point,
  sweep: number,
) {
  const p = cal.toPlane(pivot),
    t = cal.toPlane(tip);
  if (!p || !t) return null;
  const neutral = Math.atan2(t[1] - p[1], t[0] - p[0]) - sweep;
  const z = cal.toImage([
    p[0] + 0.01 * Math.cos(neutral),
    p[1] + 0.01 * Math.sin(neutral),
  ]);
  if (!z) return null;
  const bearing = (q: Point) =>
    Math.atan2((q[1] - pivot[1]) * cal.height, (q[0] - pivot[0]) * cal.width);
  const delta = bearing(tip) - bearing(z);
  return delta + 2 * Math.PI * Math.round((sweep - delta) / (2 * Math.PI));
}
