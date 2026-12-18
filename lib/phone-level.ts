import { calibrate, type Calibration } from "./calibration";

type Lens = "environment" | "user";
type Sample = { roll: number; pitch: number; turn: number };
export type LevelState =
  | "off"
  | "sampling"
  | "upright"
  | "denied"
  | "unavailable"
  | "unstable"
  | "moved";
export const collecting = (state: LevelState) =>
  state === "sampling" || state === "upright";
const rad = Math.PI / 180;

// Device Orientation intrinsic Z-X'-Y''. The third row of the rotation
// matrix gives world up in device coordinates. Heading cancels out.
// Phone screens rotate independently of the physical device axes.
export function projectedUp(
  beta: number | null,
  gamma: number | null,
  turn: number,
  lens: Lens,
): Sample | null {
  if (
    beta === null ||
    gamma === null ||
    ![beta, gamma, turn].every(Number.isFinite) ||
    Math.abs(beta) > 180 ||
    Math.abs(gamma) > 90 ||
    turn % 90 !== 0
  )
    return null;
  const x = -Math.cos(beta * rad) * Math.sin(gamma * rad);
  const y = Math.sin(beta * rad);
  const z = Math.cos(beta * rad) * Math.cos(gamma * rad);
  const c = Math.cos(turn * rad),
    s = Math.sin(turn * rad);
  const right = x * c - y * s;
  const up = x * s + y * c;
  // Both video elements show native unmirrored frames. The front camera
  // looks in the opposite direction, so its image-right axis is reversed.
  const roll = Math.atan2(lens === "user" ? -right : right, up) / rad;
  const pitch = Math.asin(Math.max(-1, Math.min(1, z))) / rad;
  return { roll, pitch, turn };
}

export const usable = (s: Sample) =>
  Math.abs(s.pitch) <= 10 && Math.abs(s.roll) <= 35;

export function fromRoll(roll: number, width: number, height: number) {
  const radius = 0.32 * Math.min(width, height);
  const dx = (Math.sin(rad * roll) * radius) / width,
    dy = (Math.cos(rad * roll) * radius) / height;
  return calibrate(
    [
      [0.5 + dx, 0.5 - dy],
      [0.5 - dx, 0.5 + dy],
    ],
    width,
    height,
  );
}
function distance(a: Sample, b: Sample) {
  return a.turn === b.turn
    ? Math.max(Math.abs(a.pitch - b.pitch), Math.abs(a.roll - b.roll))
    : Infinity;
}

// Only use a stable window. Never subtract the angle of the patient's limb.
export class StableLevel {
  private values: (Sample & { time: number })[] = [];
  sample(value: Sample | null, time: number) {
    if (!value || !usable(value)) {
      this.values = [];
      return;
    }
    this.values = this.values.filter((s) => time - s.time < 1200);
    if (this.values.some((s) => distance(s, value) > 1.5)) this.values = [];
    this.values.push({ ...value, time });
    if (this.values.length < 4 || time - this.values[0].time < 350) return;
    const median = (key: "roll" | "pitch") =>
      this.values.map((s) => s[key]).sort((a, b) => a - b)[
        Math.floor(this.values.length / 2)
      ];
    return { roll: median("roll"), pitch: median("pitch"), turn: value.turn };
  }
}

function screenTurn() {
  const legacy = (window as Window & { orientation?: number }).orientation;
  return window.screen.orientation?.angle ?? legacy ?? NaN;
}

// Call synchronously from a user gesture so permission prompts work on iOS.
// No orientation events, camera data or calibration are persisted.
export function watchLevel(
  video: HTMLVideoElement,
  change: (state: LevelState) => void,
  accept: (plane: Calibration, roll: number) => void,
  invalid: () => void,
) {
  const signal = new AbortController();
  const track = (video.srcObject as MediaStream | null)?.getVideoTracks()[0];
  const lens = track?.getSettings?.().facingMode;
  const supported = lens === "user" || lens === "environment";
  const filter = new StableLevel();
  let fixed: Sample | undefined;
  let timer: number | undefined;
  const stop = () => {
    signal.abort();
    window.clearTimeout(timer);
  };
  const fail = (why: LevelState) => {
    if (signal.signal.aborted) return;
    stop();
    if (fixed) invalid();
    change(why);
  };
  function read(event: DeviceOrientationEvent) {
    if (signal.signal.aborted || !supported) return;
    const s = projectedUp(event.beta, event.gamma, screenTurn(), lens);
    if (fixed) {
      if (!s || !usable(s) || distance(fixed, s) > 2.5) fail("moved");
      return;
    }
    change(s && !usable(s) ? "upright" : "sampling");
    const good = filter.sample(s, performance.now());
    if (!good) return;
    const plane = fromRoll(good.roll, video.videoWidth, video.videoHeight);
    if (!plane) {
      fail("unavailable");
      return;
    }
    window.clearTimeout(timer);
    fixed = good;
    accept(plane, good.roll);
  }
  async function begin() {
    if (
      !supported ||
      !Number.isFinite(screenTurn()) ||
      !window.isSecureContext ||
      typeof DeviceOrientationEvent === "undefined"
    ) {
      fail("unavailable");
      return;
    }
    change("sampling");
    const api = DeviceOrientationEvent as typeof DeviceOrientationEvent & {
      requestPermission?: () => Promise<string>;
    };
    if (
      api.requestPermission &&
      (await api.requestPermission()) !== "granted"
    ) {
      fail("denied");
      return;
    }
    if (signal.signal.aborted) return;
    const opts = { signal: signal.signal };
    window.addEventListener("deviceorientation", read, opts);
    window.screen.orientation?.addEventListener(
      "change",
      () => fail("moved"),
      opts,
    );
    window.addEventListener("orientationchange", () => fail("moved"), opts);
    timer = window.setTimeout(() => fail("unstable"), 9000);
  }
  begin().catch(() => fail("denied"));
  return stop;
}
