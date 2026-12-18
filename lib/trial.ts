import type { Frame } from "./geometry";
import type { Reading } from "./model";
import type { Setup } from "./labels";
function median(values: number[]) {
  const ordered = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2
    ? ordered[middle]
    : (ordered[middle - 1] + ordered[middle]) / 2;
}
const rounded = (value: number) => Math.round(10 * value) / 10;

type Sample = { t: number; frame: Frame };

// A narrow range can still be a slow, continuous movement. Check whether
// elapsed time explains a consistent trend across the unsmoothed samples.
function drifting(samples: Sample[], endHold = false) {
  const n = samples.length;
  if (n < 4) return endHold;
  const t0 = samples[0].t;
  let t = 0,
    a = 0;
  for (const s of samples) {
    t += s.t - t0;
    a += s.frame.angle;
  }
  t /= n;
  a /= n;
  let xx = 0,
    xy = 0,
    yy = 0;
  for (const s of samples) {
    const x = s.t - t0 - t,
      y = s.frame.angle - a;
    xx += x * x;
    xy += x * y;
    yy += y * y;
  }
  if (xx === 0) return true;
  const speed = (Math.abs(xy) * 1000) / xx;
  if (!endHold) return xy * xy > 0.85 * xx * yy && speed > 0.2;
  // A noisy trace needs a longer observation than a clean one. This
  // residual-based margin is a stop heuristic, not clinical uncertainty.
  const residual = Math.max(0, yy - (xy * xy) / xx);
  const margin = 2.5 * 1000 * Math.sqrt(residual / ((n - 2) * xx));
  return speed + margin > 0.33;
}

// Presentation only. Never pass a filtered value back into Trial. Keep the
// landmarks live and withhold isolated jumps until a second frame agrees.
export class LiveAngle {
  private samples: Sample[] = [];
  reset() {
    this.samples = [];
  }
  feed(frame: Frame | null, now: number) {
    const before = this.samples.at(-1);
    if (!frame || !Number.isFinite(frame.angle) || !Number.isFinite(now)) {
      this.reset();
      return null;
    }
    if (before && (now <= before.t || now - before.t > 800)) this.reset();
    this.samples = this.samples.filter((s) => now - s.t <= 1500);
    this.samples.push({ frame, t: now });
    const tail = this.samples.slice(-3);
    if (tail.length < 3) return null;
    const values = tail.map((s) => s.frame.angle);
    const recent = median(values);
    const d0 = values[1] - values[0],
      d1 = values[2] - values[1];
    const v0 = d0 / (tail[1].t - tail[0].t),
      v1 = d1 / (tail[2].t - tail[1].t);
    // Do not trail a clear, consistent movement on a slow device.
    const moving =
      Math.abs(d0 + d1) > 3 &&
      v0 * v1 > 0 &&
      Math.max(Math.abs(v0), Math.abs(v1)) <=
        2.5 * Math.min(Math.abs(v0), Math.abs(v1));
    // A large, unsupported displacement is not a real-time estimate.
    if (
      !moving &&
      Math.abs(frame.angle - recent) > 6 &&
      Math.abs(frame.angle - values[1]) > 6
    )
      return null;
    const window = this.samples.filter(
      (s) => now - s.t <= Math.max(220, now - tail[0].t),
    );
    const local = window.map((s) => s.frame.angle);
    const angle = moving
      ? frame.angle
      : Math.max(...local) - Math.min(...local) <= 5
        ? median(local)
        : recent;
    const first = this.samples.at(-4);
    const hold = this.samples.filter(
      (s) => now - s.t <= Math.max(450, now - (first?.t ?? now)),
    );
    const h = hold.map((s) => s.frame.angle);
    const span = Math.max(...h) - Math.min(...h);
    const stable =
      h.length >= 4 && now - hold[0].t >= 310 && span <= 4 && !drifting(hold);
    return { angle: rounded(angle), stable, span: rounded(span) };
  }
}
// Initial research settings, not a validated clinical filter. Only sustained values
// enter the result. A visibility gap resets the window, never the actual start.
export class Trial {
  private history: Sample[] = [];
  private hold: Sample[] = [];
  stable = false;
  verifyVisibility = false;
  smallProjection = false;
  start?: number;
  peak?: number;
  complete = false;
  opposite = false;
  private extras = new Map<number, { start: number; end?: number }>();
  feed(frame: Frame | null, now: number) {
    this.stable = false;
    const previous = this.history.at(-1);
    if (
      !frame ||
      !Number.isFinite(frame.angle) ||
      !Number.isFinite(now) ||
      (previous && (now <= previous.t || now - previous.t > 800))
    ) {
      this.history = [];
      this.hold = [];
      return;
    }
    // Allow a low frame-rate phone enough time for four consecutive samples
    // without letting an occlusion bridge two readings.
    const oldest = this.history.at(-3)?.t;
    const windowMs =
      oldest === undefined ? 1500 : Math.min(1500, Math.max(650, now - oldest));
    this.history = this.history.filter((s) => now - s.t <= windowMs);
    this.history.push({ frame, t: now });
    if (this.history.length < 4 || now - this.history[0].t < 310) return;
    const values = this.history.map((s) => s.frame.angle);
    if (Math.max(...values) - Math.min(...values) > 4) {
      this.hold = [];
      return;
    }
    if (this.start !== undefined) {
      this.hold.push({ t: now, frame });
      while (this.hold.length && now - this.hold[0].t > 6500) this.hold.shift();
    }
    if (drifting(this.history)) return;
    this.stable = true;
    if (this.history.some((s) => s.frame.verifyVisibility))
      this.verifyVisibility = true;
    if (this.history.some((s) => s.frame.smallProjection))
      this.smallProjection = true;
    const a = rounded(median(values));
    for (const key of Object.keys(frame.extra || {})) {
      const data = this.history.map((s) => s.frame.extra?.[Number(key)] ?? NaN);
      if (
        !data.every(Number.isFinite) ||
        Math.max(...data) - Math.min(...data) > 5
      )
        continue;
      const item = this.extras.get(+key),
        value = rounded(median(data));
      if (this.start === undefined) this.extras.set(+key, { start: value });
      else if (
        item &&
        (a > this.start + 2 || value > item.start + 2) &&
        value >= item.start
      )
        item.end = Math.max(value, item.end ?? value);
    }
    if (this.start === undefined) {
      this.start = a;
      return;
    }
    if (a < this.start - 4 && (this.peak ?? this.start) <= this.start + 2) {
      this.opposite = true;
      this.hold = [];
      return;
    }
    if (a > this.start + 2) this.opposite = false;
    if (a >= this.start && (this.peak === undefined || a > this.peak))
      this.peak = a;
    if (this.peak === undefined) return;
    if (this.peak - this.start >= 5 && this.peak - a <= 3 && this.hold.length) {
      // A nearly flat terminal plateau can stand on its own after a slow
      // approach. For noisy input use all the evidence, not a lucky subset.
      if (now - this.hold[0].t < 1600) return;
      let first = this.hold.length - 1;
      while (first > 0 && now - this.hold[first].t < 1600) first--;
      const tail = this.hold.slice(first);
      const span = (samples: Sample[]) => {
        const angles = samples.map((s) => s.frame.angle);
        return Math.max(...angles) - Math.min(...angles);
      };
      const segment = span(tail) <= 0.25 ? tail : this.hold;
      if (span(segment) <= 4 && !drifting(segment, true)) this.complete = true;
    } else if (this.peak - a > 3) this.hold = [];
  }
  readings({ side, method, mode, movement }: Setup): Reading[] {
    if (this.opposite || this.start === undefined || this.peak === undefined)
      return [];
    const base = { side, method, mode };
    const other: Reading[] = [];
    for (const [movement, { start, end }] of this.extras) {
      if (end !== undefined) other.push({ ...base, movement, start, end });
    }
    return [{ ...base, movement, start: this.start, end: this.peak }, ...other];
  }
}
