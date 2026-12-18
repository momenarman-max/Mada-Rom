import { measure, verticalReference, type Point, type Side } from "./geometry";
import type { Calibration } from "./calibration";

// The neural classifier's output was tabulated for every 5-bit RGB triple.
// This keeps browser inference to one byte lookup per pixel, even on a phone.
async function colourModel() {
  const response = await fetch("/marker-colours.bin");
  if (!response.ok) throw Error("Colour model unavailable");
  const data = new Uint8Array(await response.arrayBuffer());
  if (data.length !== 32768 || data.some((c) => c > 3))
    throw Error("Invalid colour model");
  return data;
}

// Experimental. Red = proximal, green = pivot, blue = distal. Rotation uses
// green and blue only, including tape on the lower and thumb ends of a pencil.
export function markerPoints(
  { data, width, height }: ImageData,
  pair: boolean,
  colours?: Uint8Array,
): Point[] | null {
  const pixels = new Uint8Array(width * height);
  for (let i = 0; i < pixels.length; i++) {
    const r = data[4 * i],
      g = data[4 * i + 1],
      b = data[4 * i + 2];
    if (colours) {
      const cls = colours[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)];
      pixels[i] = pair && cls === 1 ? 0 : cls;
    } else if (!pair && r > 100 && r > 1.8 * Math.max(g, b)) pixels[i] = 1;
    else if (g > 90 && g > 1.45 * Math.max(r, b)) pixels[i] = 2;
    else if (b > 105 && b > 1.55 * Math.max(r, g)) pixels[i] = 3;
  }

  // Connected components prevent two separate patches from creating a false
  // joint between them. Ignore tiny noise, frame edges and non-compact shapes.
  const points: Point[] = [];
  const queue = new Int32Array(pixels.length);
  const neighbors = [-1, 1, -width, width];
  for (let start = 0; start < pixels.length; start++) {
    const color = pixels[start];
    if (!color) continue;
    pixels[start] = 0;
    queue[0] = start;
    let size = 1,
      sumX = 0,
      sumY = 0;
    let left = width,
      right = 0,
      top = height,
      bottom = 0;
    for (let i = 0; i < size; i++) {
      const index = queue[i],
        x = index % width,
        y = Math.floor(index / width);
      sumX += x;
      sumY += y;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      for (const offset of neighbors) {
        const next = index + offset;
        if (pixels[next] === color) {
          pixels[next] = 0;
          queue[size++] = next;
        }
      }
    }
    const w = right - left + 1,
      h = bottom - top + 1;
    if (
      size < 14 ||
      size > pixels.length * 0.018 ||
      size < 0.42 * w * h ||
      w > 2.5 * h ||
      h > 2.5 * w ||
      !left ||
      !top ||
      right === width - 1 ||
      bottom === height - 1
    )
      continue;
    if (points[color]) return null;
    points[color] = [(sumX / size + 0.5) / width, (sumY / size + 0.5) / height];
  }
  if (!points[2] || !points[3] || (!pair && !points[1])) return null;
  return points.slice(pair ? 2 : 1);
}

export async function markerReader(
  video: HTMLVideoElement,
  id: number,
  side: Side,
) {
  const colours = await colourModel();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas unavailable");
  return {
    read(calibration?: Calibration) {
      const scale = Math.min(
        1,
        640 / Math.max(video.videoWidth, video.videoHeight),
      );
      const w = Math.round(video.videoWidth * scale),
        h = Math.round(video.videoHeight * scale);
      if (video.readyState < 2 || !w || !h) return null;
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      ctx.drawImage(video, 0, 0, w, h);
      const points = markerPoints(
        ctx.getImageData(0, 0, w, h),
        verticalReference(id),
        colours,
      );
      ctx.clearRect(0, 0, w, h);
      return (
        points &&
        measure(
          id,
          side,
          points,
          video.videoWidth,
          video.videoHeight,
          calibration,
        )
      );
    },
    close() {
      canvas.width = canvas.height = 0;
    },
  };
}
