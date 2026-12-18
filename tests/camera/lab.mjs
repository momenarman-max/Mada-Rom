import { createTracker, patientFrame } from "/tracking";
import { Trial } from "/trial";
import { openLandmarkers } from "/landmarkers";
import { calibrate } from "/calibration";
import { measure } from "/geometry";

async function fixture(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0];
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  document.body.appendChild(video);
  const playing = video.play();
  async function frame(draw) {
    const ready = new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Synthetic video frame timed out")),
        5000,
      );
      video.requestVideoFrameCallback(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    ctx.fillStyle = "#ddd";
    ctx.fillRect(0, 0, width, height);
    draw?.(ctx);
    track.requestFrame();
    await ready;
  }
  await frame();
  await playing;
  // Flush the canvas's initial automatic frame before logging measurements.
  await frame();
  return {
    video,
    frame,
    close() {
      track.stop();
      video.srcObject = null;
      video.remove();
    },
  };
}

const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

// Project the reference independently of the moving limb. The estimator
// receives just the corner taps, quantized with deterministic pointing errors.
function reference(w, h, roll, tilt, line = false) {
  const c = Math.cos(toRad(roll)),
    s = Math.sin(toRad(roll)),
    f = 1.15 * Math.max(w, h);
  const radius = 0.31 * Math.min(w, h);
  const target = line
    ? [
        [0, -1],
        [0, 1],
      ]
    : [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ];
  const taps = target.map(([u, v], i) => {
    const k = (radius * f) / (f - radius * u * Math.sin(toRad(tilt)));
    const x = u * Math.cos(toRad(tilt));
    return [
      (Math.round(w / 2 + k * (x * c - v * s)) + [1, -1, 2, -2][i]) / w,
      (Math.round(h / 2 + k * (x * s + v * c)) + [-2, 1, -1, 2][i]) / h,
    ];
  });
  const ref = calibrate(taps, w, h);
  if (!ref) throw new Error("Invalid simulated reference");
  return ref;
}
export async function markers() {
  const rows = [];
  const tests = [
    ["landscape", 1280, 720],
    ["portrait", 720, 1280],
    ["lowResolution", 320, 240],
    ["dim", 640, 480, { gain: 0.42 }],
    ["roll", 1280, 720, { roll: 23 }],
    ["small", 640, 480, { scale: 0.48 }],
    ["distant", 640, 480, { scale: 0.16 }],
    ["tilt15", 640, 480, { tilt: 15 }],
    ["tilt30", 640, 480, { tilt: 30 }],
    ["tilt45", 640, 480, { tilt: 45 }],
    ["occluded", 640, 480, { missing: true }],
    ["ambiguous", 640, 480, { duplicate: true }],
  ];
  for (const [condition, width, height, options = {}] of tests) {
    const {
      gain = 1,
      scale = 1,
      roll = 0,
      tilt = 0,
      missing = false,
      duplicate = false,
    } = options;
    const feed = await fixture(width, height);
    const length = Math.min(width, height) * 0.34 * scale;
    const focal = Math.max(width, height) * 1.15;
    const cs = Math.cos(toRad(roll)),
      sn = Math.sin(toRad(roll));
    const foreshortening = Math.cos(toRad(tilt));
    const plane = tilt ? reference(width, height, roll, tilt) : undefined;
    try {
      for (const side of ["right", "left"]) {
        const tracker = await createTracker(feed.video, 9, side, "markers");
        try {
          for (let expected = 0; expected <= 150; expected += 15) {
            for (let repeat = 0; repeat < 3; repeat++) {
              const theta = toRad(expected);
              const center = [
                width / 2 + [0.5, 0.14, -0.32][repeat],
                height / 2 + [-0.4, 0.5, 0.23][repeat],
              ];
              await feed.frame((ctx) => {
                function spot(x, y, rgb) {
                  const k = focal / (focal - x * Math.sin(toRad(tilt)));
                  const X = (x * foreshortening * cs - y * sn) * k + center[0];
                  const Y = (x * foreshortening * sn + y * cs) * k + center[1];
                  ctx.fillStyle =
                    "rgb(" +
                    rgb.map((v) => Math.round(v * gain)).join(",") +
                    ")";
                  ctx.beginPath();
                  ctx.ellipse(
                    X,
                    Y,
                    length * 0.075 * k * foreshortening,
                    length * 0.075 * k,
                    toRad(roll),
                    0,
                    Math.PI * 2,
                  );
                  ctx.fill();
                }
                spot(0, -length, [217, 39, 28]);
                spot(0, 0, [38, 188, 56]);
                if (!missing)
                  spot(
                    (side === "right" ? 1 : -1) * length * Math.sin(theta),
                    length * Math.cos(theta),
                    [41, 61, 202],
                  );
                if (duplicate)
                  spot((side === "right" ? -1 : 1) * length, 0, [41, 61, 202]);
              });
              const frame = tracker.read(plane);
              const raw =
                frame && measure(9, side, frame.points, width, height);
              const projected = toDeg(
                Math.atan2(Math.sin(theta) * foreshortening, Math.cos(theta)),
              );
              rows.push({
                condition,
                width,
                height,
                side,
                repeat: repeat + 1,
                expected: missing || duplicate ? null : expected,
                angle: frame?.angle ?? null,
                projected: missing || duplicate ? null : projected,
                error: frame ? frame.angle - expected : null,
                rawAngle: raw?.angle ?? null,
                rawError: raw ? raw.angle - expected : null,
              });
            }
          }
        } finally {
          tracker.close();
        }
      }
    } finally {
      feed.close();
    }
    console.log("Done " + condition);
  }
  return rows;
}

// Orientations in the movement guide. Each pair is a vector at zero and a
// second vector at +90 degrees in the right limb's projection.
const U = [0, -1],
  D = [0, 1],
  R = [1, 0],
  L = [-1, 0];
const neutral = [D, D, D, D, U, U, U, R, D, D, U, U, R, R, U, U, R, R, R, R];
const quadrant = [R, L, L, R, R, L, R, U, R, L, R, L, D, U, R, L, U, D, U, D];
for (let i = 0; i < 12; i++) {
  neutral.push(R, R);
  quadrant.push(D, U);
}
function render(ctx, id, side, angle, roll = 0, overlap = false, tilt = 0) {
  const vertical = [5, 6, 11, 12].includes(id);
  const [x, y] = neutral[id - 1],
    [u, v] = quadrant[id - 1];
  const a = toRad(angle);
  const base =
    id <= 4 || id === 15 || id === 16 ? D : id === 9 || id === 10 ? U : L;
  ctx.save();
  ctx.translate(320.3, 239.7);
  ctx.rotate(toRad(roll));
  ctx.scale(side === "left" ? -1 : 1, 1);
  function dot([x, y], color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    const k =
      736 /
      (736 - (side === "left" ? -1 : 1) * x * 156 * Math.sin(toRad(tilt)));
    ctx.ellipse(
      x * 156 * k * Math.cos(toRad(tilt)),
      y * 156 * k,
      12 * k * Math.cos(toRad(tilt)),
      12 * k,
      0,
      0,
      2 * Math.PI,
    );
    ctx.fill();
  }
  // The hip and elbow share a ray in neutral shoulder postures. Keep the
  // two landmarks distinct except in the deliberate occlusion control.
  if (!vertical) dot(id <= 4 && !overlap ? [0, 1.32] : base, "#d9271c");
  dot([0, 0], "#26bc38");
  dot(
    [x * Math.cos(a) + u * Math.sin(a), y * Math.cos(a) + v * Math.sin(a)],
    "#293dca",
  );
  ctx.restore();
}
export async function movement() {
  const rows = [];
  const feed = await fixture(640, 480);
  try {
    for (const roll of [0, 12]) {
      const cal = roll ? reference(640, 480, roll, 0, true) : undefined;
      for (const side of ["right", "left"])
        for (let id = 1; id <= 44; id++) {
          const vertical = [5, 6, 11, 12].includes(id);
          if (roll && !vertical) continue;
          const method = id === 11 || id === 12 ? "pencil" : "markers";
          const tracker = await createTracker(feed.video, id, side, method);
          try {
            for (const expected of [0, 20, 40, 60, 80]) {
              await feed.frame((ctx) => render(ctx, id, side, expected, roll));
              const frame = tracker.read(cal);
              const angle = frame?.angle ?? null;
              const raw = frame && measure(id, side, frame.points, 640, 480);
              rows.push({
                condition: roll ? "verticalRoll12" : "aligned",
                movement: id,
                method,
                side,
                expected,
                angle,
                error: angle === null ? null : angle - expected,
                rawAngle: raw?.angle ?? null,
                rawError: raw ? raw.angle - expected : null,
              });
            }
            if (id <= 4 && !roll) {
              await feed.frame((ctx) => render(ctx, id, side, 0, 0, true));
              rows.push({
                condition: "coincident",
                movement: id,
                method,
                side,
                expected: null,
                angle: tracker.read()?.angle ?? null,
                error: null,
              });
            }
          } finally {
            tracker.close();
          }
        }
    }
  } finally {
    feed.close();
  }
  return rows;
}

// Stress the zero crossing, endpoint signs and extended arcs. These are test
// vectors, never patient instructions or reference ranges.
function arcs(id) {
  const samples = [-10, 0, 20, 40, 60, 80];
  if ([1, 3].includes(id)) samples.push(100, 120, 140, 160, 180);
  if (id === 9) samples.push(100, 120, 140, 150);
  if (id === 8) samples.push(100, 120, 130);
  if ([5, 6, 11, 12, 19, 21, 27, 33, 39].includes(id)) samples.push(90);
  if ([23, 29, 35, 41].includes(id)) samples.push(90, 100, 110);
  return samples;
}
export async function calibrated() {
  const rows = [];
  const feed = await fixture(640, 480);
  try {
    for (const [tilt, roll] of [
      [-35, -12],
      [45, 15],
    ]) {
      const plane = reference(640, 480, roll, tilt);
      for (const side of ["left", "right"])
        for (let movement = 1; movement <= 44; movement++) {
          const method = [11, 12].includes(movement) ? "pencil" : "markers";
          const tracker = await createTracker(
            feed.video,
            movement,
            side,
            method,
          );
          try {
            for (const expected of arcs(movement)) {
              await feed.frame((ctx) =>
                render(ctx, movement, side, expected, roll, false, tilt),
              );
              const frame = tracker.read(plane);
              const raw =
                frame && measure(movement, side, frame.points, 640, 480);
              rows.push({
                condition: "tilt" + tilt + "roll" + roll,
                movement,
                method,
                side,
                expected,
                angle: frame?.angle ?? null,
                error: frame ? frame.angle - expected : null,
                rawAngle: raw?.angle ?? null,
                rawError: raw ? raw.angle - expected : null,
              });
            }
          } finally {
            tracker.close();
          }
        }
    }
  } finally {
    feed.close();
  }
  return rows;
}

export async function motion() {
  const rows = [];
  const feed = await fixture(640, 480);
  try {
    for (const side of ["right", "left"])
      for (const fps of [5, 15])
        for (const loss of [false, true]) {
          const tracker = await createTracker(feed.video, 9, side, "markers");
          const trial = new Trial();
          let early = false,
            missing = 0,
            seen = 0;
          try {
            for (let i = 0; i <= 9 * fps; i++) {
              const time = i / fps;
              const expected =
                time <= 1.4 ? 20 : Math.min(120, 20 + (time - 1.4) * 25);
              const covered = loss && time >= 3 && time < 3.6;
              await feed.frame((ctx) => {
                if (!covered) render(ctx, 9, side, expected);
              });
              const frame = tracker.read();
              if (frame) seen++;
              else missing++;
              if (covered && frame)
                throw new Error("occlusion generated a reading");
              // Use a deterministic presentation clock independent of the test CPU.
              trial.feed(frame, time * 1000);
              if (trial.complete) {
                early = time < 5.4;
                break;
              }
            }
            rows.push({
              condition: loss ? "interrupted" : "continuous",
              fps,
              side,
              expected: 120,
              angle: trial.peak ?? null,
              start: trial.start ?? null,
              error: trial.peak === undefined ? null : trial.peak - 120,
              early,
              complete: trial.complete,
              seen,
              missing,
            });
          } finally {
            tracker.close();
          }
        }
  } finally {
    feed.close();
  }
  return rows;
}

// Reference is computed by the law of cosines on separately published 2D points.
// Use signed flexion/abduction relative to the zero axis for each study posture.
function truth(a, b, c, id, side) {
  const sq = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  const ab = sq(a, b),
    bc = sq(b, c),
    ac = sq(a, c);
  const interior = toDeg(
    Math.acos(
      Math.max(-1, Math.min(1, (ab + bc - ac) / (2 * Math.sqrt(ab * bc)))),
    ),
  );
  const cross = (a[0] - b[0]) * (c[1] - b[1]) - (a[1] - b[1]) * (c[0] - b[0]);
  const sign =
    (side === "right" ? 1 : -1) * (id >= 21 ? -1 : 1) * (cross < 0 ? -1 : 1);
  return sign * (id === 3 ? interior : 180 - interior);
}

async function loadFixture(name) {
  const image = new Image();
  image.src = "/" + name + ".jpg";
  await image.decode();
  const raw = await (await fetch("/" + name + "_landmarks.pbtxt")).text();
  const pts = Array.from(
    raw
      .split("world_landmarks")[0]
      .matchAll(/landmark\s*\{\s*x:\s*([-\d.e]+)\s*y:\s*([-\d.e]+)/g),
    (m) => [+m[1] * image.naturalWidth, +m[2] * image.naturalHeight],
  );
  return { image, pts };
}
export const anatomy = () => compare(false);
export const extraHands = () => compare(true);
export const rotation = () => compare(false, true);
export const stress = () => transformed("stress");
export const framing = () => transformed("framing");
async function transformed(suite) {
  const rows = [];
  for (const [group, extra, rotation] of [
    ["anatomy", false, false],
    ["extraHands", true, false],
    ["rotation", false, true],
  ]) {
    const block = await compare(extra, rotation, suite);
    rows.push(...block.map((r) => ({ group, ...r })));
  }
  return rows;
}
async function compare(extra, rotation = false, stressTest = false) {
  const rows = [];
  for (const model of extra ? ["Hand"] : ["Full", "Heavy", "Hand"]) {
    const hand = model === "Hand";
    const detector = await openLandmarkers(
      hand ? undefined : model.toLowerCase(),
      hand,
    );
    try {
      for (const name of extra
        ? ["victory", "fist"]
        : hand
          ? [
              "thumb_up",
              "pointing_up",
              ...(rotation ? ["victory", "fist"] : []),
            ]
          : ["pose"]) {
        const { image, pts } = await loadFixture(name);
        const w = image.naturalWidth,
          h = image.naturalHeight;
        const feed = await fixture(w, h);
        try {
          const scenarios =
            stressTest === "framing"
              ? [["framing", 0.85, 0.8, -4, -0.02, 0.015]]
              : stressTest
                ? [
                    ["offCenter", 0.95, 0.86, 5, 0.025, -0.025],
                    ["darker", 0.6, 0.71, -12, -0.025, 0.03],
                    ["compact", 1.05, 0.61, 0, 0.04, -0.015],
                    ...(hand ? [["extreme", 0.87, 0.52, 0, 0.06, 0.04]] : []),
                  ]
                : [
                    ["natural", 1, 1],
                    ["dim", 0.52, 1],
                    ["small", 1, 0.55],
                  ];
          for (const [
            scenario,
            gain,
            scale,
            roll = 0,
            sx = 0,
            sy = 0,
          ] of scenarios) {
            for (const mirrored of [false, true]) {
              // Blank frames reset temporal tracking between independent poses.
              for (let i = 0; i < 2; i++) {
                await feed.frame();
                detector.detect(feed.video, mirrored ? "left" : "right");
              }
              const theta = (roll * Math.PI) / 180,
                sin = Math.sin(theta),
                cos = Math.cos(theta);
              const coords = pts.map(([x, y]) => {
                if (!stressTest) return [mirrored ? w - x : x, y];
                const u = (x - w / 2) * (mirrored ? -scale : scale),
                  v = (y - h / 2) * scale;
                return [
                  (0.5 + sx) * w + u * cos - v * sin,
                  (0.5 + sy) * h + u * sin + v * cos,
                ];
              });
              const cases = rotation
                ? hand
                  ? [
                      [11, [17, 5]],
                      [12, [17, 5]],
                    ]
                  : [
                      [5, [14, 16]],
                      [6, [14, 16]],
                      [5, [13, 15]],
                      [6, [13, 15]],
                    ]
                : hand
                  ? [
                      [17, [1, 2, 3]],
                      [19, [2, 3, 4]],
                      [21, [0, 5, 6]],
                      [23, [5, 6, 7]],
                      [25, [6, 7, 8]],
                      // The V gesture also exposes all three middle-finger joints.
                      ...(name === "victory"
                        ? [
                            [27, [0, 9, 10]],
                            [29, [9, 10, 11]],
                            [31, [10, 11, 12]],
                          ]
                        : []),
                    ]
                  : [
                      [3, [24, 12, 14]],
                      [9, [12, 14, 16]],
                      [3, [23, 11, 13]],
                      [9, [11, 13, 15]],
                    ];
              for (let repeat = 1; repeat <= (stressTest ? 1 : 3); repeat++) {
                await feed.frame((ctx) => {
                  ctx.save();
                  ctx.translate((0.5 + sx) * w, (0.5 + sy) * h);
                  if (roll) ctx.rotate(theta);
                  ctx.scale((mirrored ? -1 : 1) * scale, scale);
                  ctx.filter = "brightness(" + gain + ")";
                  ctx.drawImage(image, -w / 2, -h / 2);
                  ctx.restore();
                });
                const result = detector.detect(
                  feed.video,
                  mirrored ? "left" : "right",
                );
                {
                  for (const [id, indices] of cases) {
                    const originalRight = hand || indices[0] % 2 === 0;
                    const side = originalRight !== mirrored ? "right" : "left";
                    const points = indices.map((i) => coords[i]);
                    const [a, b] = points;
                    const expected = rotation
                      ? toDeg(Math.atan2(b[0] - a[0], a[1] - b[1])) *
                        (side === "right" ? 1 : -1) *
                        (id % 2 === 1 ? 1 : -1)
                      : truth(...points, id, side);
                    const f = patientFrame(
                      id,
                      side,
                      w,
                      h,
                      result.poses,
                      result.hand,
                    );
                    const angle = f?.angle ?? null;
                    rows.push({
                      condition: model + "-" + scenario,
                      name,
                      mirrored,
                      side,
                      movement: id,
                      repeat,
                      expected,
                      angle,
                      error: f ? angle - expected : null,
                    });
                  }
                }
              }
            }
          }
        } finally {
          feed.close();
        }
      }
    } finally {
      detector.close();
    }
    console.log("Done " + model);
  }
  return rows;
}
