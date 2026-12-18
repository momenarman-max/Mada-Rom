// Replay deterministic angle traces independently of any camera/landmarker.
// These check timing and sensitivity to jitter, not anatomical accuracy.
import { Trial, LiveAngle } from "../../lib/trial";
function metrics(errors: number[]) {
  const e = errors.map(Math.abs).sort((a, b) => a - b);
  return {
    n: e.length,
    meanAbsoluteError: e.reduce((s, n) => s + n, 0) / e.length,
    max: e.at(-1),
    p95: e[Math.ceil(e.length * 0.95) - 1],
  };
}
function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}
export function ramps(Model: typeof Trial, other = false) {
  let early = 0,
    missing = 0,
    n = 0;
  const errors: number[] = [],
    delays: number[] = [];
  for (const noise of [0, 0.25, 0.75, 1.25])
    for (const fps of other ? [6, 12, 20, 24] : [5, 10, 15, 30])
      for (const speed of other
        ? [0.45, 0.75, 1.5, 3.5, 8]
        : [0.5, 1, 2, 4, 10])
        for (const base of [-45, 20])
          for (let k = 0; k < 10; k++) {
            // The input sequence is independent of the time the prior trial stopped.
            const rand = random((other ? 41009 : 20261217) + n * 1337);
            const t = new Model(),
              end = 2 + 20 / speed;
            for (let i = 0; i < (end + 7) * fps; i++) {
              const now = i / fps,
                angle = base + Math.min(20, Math.max(0, (now - 2) * speed));
              t.feed(
                { angle: angle + (2 * rand() - 1) * noise, points: [] },
                now * 1000,
              );
              if (t.complete) {
                if (now < end) early++;
                else delays.push(now - end);
                break;
              }
            }
            n++;
            if (!t.complete || t.peak === undefined) missing++;
            else errors.push(t.peak - (base + 20));
          }
  return {
    attempts: n,
    early,
    missing,
    ...metrics(errors),
    delay: metrics(delays),
  };
}
export function steady() {
  const rand = random(2026),
    old: number[] = [],
    curr: number[] = [];
  let waiting = 0;
  for (const fps of [5, 10, 15, 30])
    for (const position of [-40, 0, 35, 95, 120, 160]) {
      const ui = new LiveAngle();
      for (let i = 0; i < 10 * fps; i++) {
        const angle = position + (rand() - 0.5) * 3;
        const r = ui.feed({ angle, points: [] }, (1000 * i) / fps);
        if (!r) {
          waiting++;
          continue;
        }
        curr.push(r.angle - position);
        old.push(Math.round(angle * 10) / 10 - position);
      }
    }
  return { waiting, raw: metrics(old), filtered: metrics(curr) };
}
