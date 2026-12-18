import { openLandmarkers, type Hands } from "./landmarkers";
import {
  armNeedsReview,
  measure,
  fromLandmarks,
  needsCloserView,
  verticalReference,
  type Frame,
  type Landmark,
  type Side,
} from "./geometry";
import type { Reading } from "./model";
import type { Calibration } from "./calibration";
import { markerReader } from "./vision-markers";

export type { Frame } from "./geometry";
type Tracker = {
  read: (calibration?: Calibration, preview?: boolean) => Frame | null;
  close: () => void;
};

// Require an unambiguous first subject. After that, allow a second person in
// view only when the measured joint can be matched to its previous location.
export function patientFrame(
  id: number,
  side: Side,
  width: number,
  height: number,
  poses?: Landmark[][],
  hands?: Hands,
  previous?: Frame,
  calibration?: Calibration,
): Frame | null {
  const pivot = verticalReference(id) ? 0 : 1;
  const prior = previous?.points[pivot];
  const scale = Math.min(width, height);
  let selected: Frame | null = null;
  for (const pose of poses ?? [[]]) {
    for (const [index, hand] of (hands?.landmarks ?? [[]]).entries()) {
      if (hands) {
        // Tasks Vision uses the subject's side for raw, unmirrored frames.
        const label = hands.handedness[index]?.[0];
        if (
          label?.categoryName.toLowerCase() !== side ||
          !(label.score >= 0.72)
        )
          continue;
      }
      let frame = fromLandmarks(
        id,
        side,
        width,
        height,
        pose,
        hand,
        calibration,
      );
      if (!frame) continue;
      let thumbScaleConfirmed = false;
      // Keep the natural estimate for sub-degree changes unless the second
      // exposure confirms their direction. Require visibility in both views.
      const reference = hands?.natural ?? hands?.scaleReference;
      if (reference && hands?.landmarks.length === 1) {
        const original = fromLandmarks(
          id,
          side,
          width,
          height,
          pose,
          reference,
          calibration,
        );
        if (!original) continue;
        const corroboration = hands.check
          ? fromLandmarks(
              id,
              side,
              width,
              height,
              pose,
              hands.check,
              calibration,
            )
          : null;
        const current = frame;
        const estimate = (points?: Landmark[]) =>
          points
            ? fromLandmarks(id, side, width, height, pose, points, calibration)
            : null;
        const probe = estimate(hands.scaleProbe);
        const strong = estimate(hands.scaleStrong);
        // A scale correction needs a material, same-direction vote when a
        // second scale is available. Decide independently for each joint.
        const choose = (
          movement: number,
          get: (f: Frame) => number | undefined,
        ) => {
          const a = get(original),
            b = get(current);
          if (a === undefined || b === undefined) return undefined;
          const delta = (x: number) => ((x - a + 540) % 360) - 180;
          const d = delta(b);
          if (hands.scaleReference) {
            // In a compact hand, the enlarged view gives the most
            // evidence at the tips. A middle joint has two short rays
            // that can each move by the 3-degree framing tolerance.
            const interior =
              movement >= 17 &&
              (movement < 21
                ? movement < 19
                : !hands.mildZoom && (movement - 21) % 6 < 4);
            const distalThumb = movement === 19 || movement === 20;
            const tolerance = hands.compactZoom
              ? interior
                ? 6
                : distalThumb
                  ? 1
                  : 1.5
              : 1.5;
            if (Math.abs(d) < tolerance) return original;
            const vote = probe ? get(probe) : undefined;
            if (vote !== undefined) {
              const change = delta(vote);
              if (d * change <= 0) return original;
              if (Math.abs(change) < 1.25) {
                // A higher resolution view can resolve a large displacement
                // missed by the padded views. Keep the equal blend only
                // when the intermediate view agrees on direction.
                return hands.nativeScale && Math.abs(d) >= 3
                  ? current
                  : original;
              }
              if (strong && Math.abs(d) >= 2.5 && get(strong) !== undefined)
                return strong;
            }
            return current;
          }
          const check = corroboration ? get(corroboration) : undefined;
          return Math.abs(d) < 0.5 &&
            !(
              check !== undefined &&
              Math.abs(delta(check)) > 0.5 &&
              d * delta(check) > 0
            )
            ? original
            : current;
        };
        const main = choose(id, (f) => f.angle) ?? frame;
        if (hands.scaleReference && (id === 17 || id === 18))
          thumbScaleConfirmed = main !== original;
        const extra: Record<number, number> = {};
        for (const key of Object.keys(frame.extra ?? {})) {
          const n = Number(key);
          const winner = choose(n, (f) => f.extra?.[n]);
          if (hands.scaleReference && (n === 17 || n === 18))
            thumbScaleConfirmed = !!winner && winner !== original;
          const value = winner?.extra?.[n];
          if (value !== undefined) extra[n] = value;
        }
        frame = {
          ...main,
          extra: frame.extra ? extra : undefined,
          verifyVisibility:
            original.verifyVisibility ||
            frame.verifyVisibility ||
            main.verifyVisibility,
        };
      }
      if (
        !thumbScaleConfirmed &&
        hands?.thumbView &&
        hands.landmarks.length === 1 &&
        id >= 17 &&
        id <= 20
      ) {
        // The thumb base may be the selected joint or a neighboring score.
        // Keep the selected ray and its displayed angle from the same view.
        const mcp = id % 2 === 1 ? 17 : 18;
        const candidate = fromLandmarks(
          mcp,
          side,
          width,
          height,
          pose,
          hands.thumbView,
          calibration,
        );
        const current = id === mcp ? frame.angle : frame.extra?.[mcp];
        if (candidate && current !== undefined) {
          const shift = Math.abs(
            ((candidate.angle - current + 540) % 360) - 180,
          );
          if (shift >= 1.25 && shift <= 6) {
            const verifyVisibility =
              frame.verifyVisibility || candidate.verifyVisibility;
            frame =
              id === mcp
                ? { ...candidate, extra: frame.extra, verifyVisibility }
                : {
                    ...frame,
                    extra: { ...frame.extra, [mcp]: candidate.angle },
                    verifyVisibility,
                  };
          }
        }
      }
      if (
        (id === 11 || id === 12) &&
        hands?.rotationReview &&
        hands.landmarks.length === 1
      ) {
        const q = hands.rotationVote;
        const corrected =
          q && calibration?.kind !== "square"
            ? fromLandmarks(id, side, width, height, pose, q, calibration)
            : null;
        if (corrected) {
          const d = Math.abs(
            ((corrected.angle - frame.angle + 540) % 360) - 180,
          );
          // Never change sign on a small, local adjustment. The separate
          // multi-view reversal check returns its own pair of MCP positions.
          if (d >= 135 || Math.sign(corrected.angle) === Math.sign(frame.angle))
            frame = corrected;
        }
        frame = { ...frame, verifyVisibility: true };
      }
      if (
        id >= 21 &&
        hands?.grip &&
        hands.landmarks.length === 1 &&
        !calibration
      ) {
        const pip = id - ((id - 21) % 6) + (id % 2 ? 2 : 3);
        const base = pip === id ? frame.angle : frame.extra?.[pip];
        const alternative = fromLandmarks(
          pip,
          side,
          width,
          height,
          pose,
          hands.grip,
        );
        if (
          base !== undefined &&
          Math.abs(base) < 30 &&
          alternative &&
          Math.abs(alternative.angle) >= 90
        ) {
          frame =
            pip === id
              ? { ...alternative, extra: frame.extra, verifyVisibility: true }
              : {
                  ...frame,
                  extra: { ...frame.extra, [pip]: alternative.angle },
                  verifyVisibility: true,
                };
        }
      }
      const arm = pose[side === "left" ? 13 : 14]?.reflectedArm;
      if (
        arm &&
        ((id <= 4 && arm[3]) ||
          id === 5 ||
          id === 6 ||
          id === 9 ||
          id === 10) &&
        calibration?.kind !== "square"
      ) {
        const candidate = measure(
          id,
          side,
          id <= 4 && arm[3]
            ? [arm[3], arm[0], arm[1]]
            : id <= 6
              ? [arm[1], arm[2]]
              : [arm[0], arm[1], arm[2]],
          width,
          height,
          calibration,
        );
        if (candidate) {
          const turn = Math.abs(
            ((candidate.angle - frame.angle + 540) % 360) - 180,
          );
          // A profile can mix up sides even when both wrists look plausible.
          // Require twice the usual angular separation there before preferring
          // a reflected limb. Keep the measured view on close calls.
          const threshold = arm[3] ? 12 : 6;
          if (turn >= threshold && turn < 90)
            frame = { ...candidate, verifyVisibility: true };
        }
      }
      const points = frame.points;
      const [x, y] = points[pivot];
      if (
        prior &&
        Math.hypot((x - prior[0]) * width, (y - prior[1]) * height) >
          scale * 0.2
      )
        continue;
      if (selected) return null;
      if (
        hands?.landmarks.some(
          (other, i) =>
            i !== index &&
            other.some((p) =>
              points.some(
                ([px, py]) =>
                  Math.hypot((px - p.x) * width, (py - p.y) * height) <
                  scale * 0.055,
              ),
            ),
        )
      )
        return null;
      selected = armNeedsReview(id, side, pose, width, height)
        ? { ...frame, verifyVisibility: true }
        : frame;
    }
  }
  return selected;
}

async function automatic(
  video: HTMLVideoElement,
  id: number,
  side: Side,
  quality: "full" | "heavy",
): Promise<Tracker> {
  const engine = await openLandmarkers(
    id <= 10 || (id >= 13 && id <= 16) ? quality : undefined,
    id >= 11,
  );
  let previous: Frame | undefined;
  let lastSeen = -Infinity;
  return {
    read(calibration, preview) {
      // Let the operator reframe before starting. Keep the identity guard
      // throughout a trial even if the limb is temporarily hidden.
      if (preview && video.currentTime - lastSeen > 1) previous = undefined;
      const { poses, hand } = engine.detect(video, side, id);
      const frame = patientFrame(
        id,
        side,
        video.videoWidth,
        video.videoHeight,
        poses,
        hand,
        previous,
        calibration,
      );
      if (frame) {
        previous = frame;
        lastSeen = video.currentTime;
      }
      return frame;
    },
    close() {
      previous = undefined;
      engine.close();
    },
  };
}

export async function createTracker(
  video: HTMLVideoElement,
  id: number,
  side: Side,
  method: Reading["method"],
  quality: "full" | "heavy" = "full",
): Promise<Tracker> {
  if (
    !Number.isInteger(id) ||
    id < 1 ||
    id > 44 ||
    (method === "pencil" && id !== 11 && id !== 12)
  ) {
    throw new RangeError("Unsupported movement");
  }
  const tracker =
    method === "auto"
      ? await automatic(video, id, side, quality)
      : await markerReader(video, id, side);
  let closed = false;
  let time = -1;
  let last: Frame | null = null;
  let pending: Frame | null = null;
  let plane: Calibration | undefined;
  return {
    read(calibration, preview) {
      if (closed || video.readyState < 2 || video.currentTime === time)
        return null;
      const delta = video.currentTime - time;
      time = video.currentTime;
      if (plane !== calibration || delta <= 0 || delta > 0.8) {
        last = null;
        pending = null;
        plane = calibration;
      }
      const frame = tracker.read(calibration, preview);
      const jump =
        frame &&
        last &&
        delta < 0.18 &&
        Math.abs(last.angle - frame.angle) > 40 &&
        (!pending || Math.abs(pending.angle - frame.angle) > 15);
      if (jump) {
        pending = frame;
        return null;
      }
      pending = null;
      last = frame;
      if (
        frame &&
        needsCloserView(
          frame,
          id,
          side,
          video.videoWidth,
          video.videoHeight,
          method,
          calibration,
        )
      )
        frame.smallProjection = true;
      return frame;
    },
    close() {
      if (!closed) tracker.close();
      closed = true;
      pending = null;
      last = null;
    },
  };
}
