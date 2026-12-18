import { test, expect, type Page } from "@playwright/test";
import { home, button, account } from "./helpers";

declare global {
  interface Window {
    angleUnderTest: number;
    hiddenMarkers: boolean;
    streams: MediaStream[];
    constraints: MediaStreamConstraints[];
  }
}

async function fakeLens(p: Page) {
  await p.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document") return route.continue();
    const response = await route.fetch();
    return route.fulfill({
      response,
      headers: {
        ...response.headers(),
        "permissions-policy": "camera=(), microphone=()",
      },
    });
  });
  test.skip(
    !(await p.evaluate(
      () =>
        typeof MediaStream === "function" &&
        typeof HTMLCanvasElement.prototype.captureStream === "function",
    )),
    "This browser build lacks MediaStream or canvas.captureStream",
  );
  await p.addInitScript(() => {
    window.angleUnderTest = 20;
    window.streams = [];
    window.constraints = [];
    Object.defineProperty(window, "SpeechRecognition", {
      value: undefined,
      configurable: true,
    });
    Object.defineProperty(window, "webkitSpeechRecognition", {
      value: undefined,
    });
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: async (input: MediaStreamConstraints) => {
          window.constraints.push(input);
          const c = document.createElement("canvas");
          c.width = 640;
          c.height = 480;
          const ctx = c.getContext("2d")!;
          const stream = c.captureStream(30);
          const track = stream.getVideoTracks()[0];
          const settings = track.getSettings.bind(track);
          const facingMode = (
            (input.video as MediaTrackConstraints).facingMode as {
              ideal: string;
            }
          ).ideal;
          track.getSettings = () => ({ ...settings(), facingMode });
          window.streams.push(stream);
          function draw() {
            ctx.fillStyle = "#dddedf";
            ctx.fillRect(0, 0, 640, 480);
            const a = (window.angleUnderTest * Math.PI) / 180;
            function dot(color: string, x: number, y: number) {
              ctx.beginPath();
              ctx.fillStyle = color;
              ctx.arc(x, y, 10, 0, Math.PI * 2);
              ctx.fill();
            }
            if (!window.hiddenMarkers) {
              dot("red", 240, 60);
              dot("lime", 240, 240);
              dot("blue", 240 + 165 * Math.sin(a), 240 + 165 * Math.cos(a));
            }
            if (stream.active) requestAnimationFrame(draw);
          }
          draw();
          return stream;
        },
      },
    });
  });
}

async function elbow(p: Page) {
  await p.locator(".pin1").click();
  await button(p, "Continue to positioning").click();
  await p.locator("select").first().selectOption("markers");
  await button(p, "Enable camera").click();
}

async function tapReference(p: Page, x: number, y: number) {
  const layer = p.locator(".reference-layer");
  await layer.scrollIntoViewIfNeeded();
  const box = (await layer.boundingBox())!;
  const scale = Math.min(box.width / 640, box.height / 480);
  await layer.click({
    position: {
      x: box.width / 2 + (x - 320) * scale,
      y: box.height / 2 + (y - 240) * scale,
    },
  });
}
async function closeAngle(p: Page, expected: number) {
  await expect
    .poll(async () =>
      Math.abs(
        Number((await p.locator("strong.angle").innerText()).replace("°", "")) -
          expected,
      ),
    )
    .toBeLessThan(1.35);
}
test("live angle is corroborated, clears on loss, and stop requires a fresh stable hold", async ({
  page: p,
}) => {
  await fakeLens(p);
  await home(p);
  await elbow(p);
  const label = p.locator(".live-reading span");
  await expect(label).toContainText("Steady");
  await closeAngle(p, 20);
  await expect(label).toContainText("Spread");
  const image = await p.locator(".feed").boundingBox();
  const readout = await p.locator(".live-reading").boundingBox();
  expect(readout!.y).toBeGreaterThanOrEqual(image!.y + image!.height - 1);
  await button(p, "Start in 3 seconds").click();
  const stop = button(p, "Stop and review");
  await expect(stop).toBeEnabled();
  await p.evaluate(() => {
    window.hiddenMarkers = true;
  });
  await expect(p.locator("strong.angle")).toHaveText("—");
  await expect(stop).toBeDisabled();
  await p.evaluate(() => {
    window.angleUnderTest = 63;
    window.hiddenMarkers = false;
  });
  await closeAngle(p, 63);
  await expect(stop).toBeEnabled();
  await stop.click();
  await expect(p.locator(".stats bdi")).toHaveText(["20°", "63°", "43°"]);
});
test("square calibration rectifies foreshortening and resets after a lens change", async ({
  page: p,
}) => {
  await fakeLens(p);
  await home(p);
  await p.evaluate(() => {
    window.angleUnderTest = (Math.atan(Math.SQRT1_2) * 180) / Math.PI;
  });
  await elbow(p);
  await closeAngle(p, 35.26);
  await button(p, "Calibrate camera tilt").click();
  await expect(button(p, "Start in 3 seconds")).toBeDisabled();
  await expect(button(p, "Flip camera")).toBeDisabled();
  await expect(
    p.getByRole("link", { name: "Download printable square (PDF)" }),
  ).toHaveAttribute("href", "/calibration-square.pdf");
  const target = await p.request.get("/calibration-square.pdf");
  expect((await target.body()).subarray(0, 5).toString()).toEqual("%PDF-");
  await tapReference(p, 214, 90);
  await button(p, "Undo").click();
  await expect(button(p, "Undo")).toBeDisabled();
  for (const [x, y] of [
    [214, 90],
    [426, 90],
    [426, 390],
  ])
    await tapReference(p, x, y);
  await expect(button(p, "Apply")).toBeDisabled();
  await tapReference(p, 214, 390);
  await button(p, "Apply").click();
  await closeAngle(p, 45);
  await expect(button(p, "Clear calibration")).toBeVisible();
  await button(p, "Flip camera").click();
  await expect
    .poll(() => p.evaluate(() => window.streams.map((s) => s.active)))
    .toEqual([false, true]);
  await closeAngle(p, 35.26);
  await expect(button(p, "Calibrate camera tilt")).toBeVisible();
  await button(p, "Back to positioning").click();
});
test("pencil rotation uses a plumb line instead of zeroing the initial posture", async ({
  page: p,
}) => {
  await fakeLens(p);
  await home(p);
  await p.evaluate(() => {
    window.angleUnderTest = 123;
  });
  await p.locator(".pin1").click();
  await p.locator(".settings select").last().selectOption("11");
  await button(p, "Continue to positioning").click();
  await p.locator("select").first().selectOption("pencil");
  await button(p, "Enable camera").click();
  await closeAngle(p, 57);
  await button(p, "Calibrate camera tilt").click();
  await button(p, "Vertical line").click();
  await tapReference(p, 286, 400);
  await tapReference(p, 354, 80);
  await expect(button(p, "Apply")).toBeDisabled();
  await expect(
    p.getByRole("alert").filter({ hasText: "Check point order" }),
  ).toBeVisible();
  await button(p, "Undo").click();
  await button(p, "Undo").click();
  await tapReference(p, 354, 80);
  await tapReference(p, 286, 400);
  await button(p, "Apply").click();
  await closeAngle(p, 45);
  await button(p, "Clear calibration").click();
  await closeAngle(p, 57);
  await button(p, "Back to positioning").click();
});
test("simulated phone roll preserves a nonzero start and cancels a trial if the device moves", async ({
  page: p,
}) => {
  await fakeLens(p);
  await p.addInitScript(() => {
    // Desktop browsers can emit an empty native sample even after the
    // constructor is mocked. Only feed the scripted sequence to this test.
    window.addEventListener(
      "deviceorientation",
      (event) => {
        if (event.isTrusted) event.stopImmediatePropagation();
      },
      { capture: true },
    );
    Object.defineProperty(screen.orientation, "angle", { value: 0 });
    Object.defineProperty(window, "DeviceOrientationEvent", {
      value: { requestPermission: async () => "granted" },
      configurable: true,
    });
  });
  await home(p);
  await p.evaluate(() => {
    window.angleUnderTest = 123;
  });
  await p.locator(".pin1").click();
  await p.locator(".settings select").last().selectOption("11");
  await button(p, "Continue to positioning").click();
  await p.locator("select").first().selectOption("pencil");
  await button(p, "Enable camera").click();
  await closeAngle(p, 57);
  const auto = button(p, "Calibrate with phone sensors");
  await auto.click();
  await expect(button(p, "Start in 3 seconds")).toBeDisabled();
  async function send(beta: number, gamma: number, count = 1) {
    await p.evaluate(
      async ({ beta, gamma, count }) => {
        for (let i = 0; i < count; i++) {
          window.dispatchEvent(
            Object.assign(new Event("deviceorientation"), { beta, gamma }),
          );
          if (count > 1) await new Promise((r) => setTimeout(r, 110));
        }
      },
      { beta, gamma, count },
    );
  }
  await send(15, 0);
  await expect(p.getByText(/Hold the phone upright/)).toBeVisible();
  await send(78, 90, 6);
  await closeAngle(p, 45);
  await button(p, "Start in 3 seconds").click();
  await send(69, 90);
  await expect(p.getByText(/Phone tilt changed/)).toBeVisible();
  await expect(button(p, "Start in 3 seconds")).toBeEnabled();
  await closeAngle(p, 57);
  await button(p, "Flip camera").click();
  await expect
    .poll(() => p.evaluate(() => window.streams.map((s) => s.active)))
    .toEqual([false, true]);
  await auto.click();
  await send(78, -90, 6);
  await closeAngle(p, 45);
  await button(p, "Clear calibration").click();
  await p.evaluate(() => {
    Object.defineProperty(window, "DeviceOrientationEvent", {
      value: { requestPermission: async () => "denied" },
    });
  });
  await auto.click();
  await expect(p.getByText(/Sensor permission was not granted/)).toBeVisible();
  await closeAngle(p, 57);
  await button(p, "Calibrate camera tilt").click();
  await expect(button(p, "Square")).toBeVisible();
});

test("permission denied, unavailable camera and manual retry", async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    let count = 0;
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        async getUserMedia() {
          throw new DOMException(
            "Test",
            count++ ? "NotFoundError" : "NotAllowedError",
          );
        },
      },
    });
  });
  await home(p);
  await elbow(p);
  await expect(p.getByText(/Camera blocked/)).toBeVisible();
  await button(p, "Retry camera").click();
  await expect(p.getByText(/Camera unavailable/)).toBeVisible();
  await button(p, "Back to positioning").click();
  await expect(button(p, "Enable camera")).toBeEnabled();
});

test("marker measurement waits through loss, captures a stable 20° to 120° arc, stops all video and persists only values", async ({
  page: p,
}) => {
  await fakeLens(p);
  await account(p);
  await button(p, "Select patient").click();
  await button(p, "Add patient").click();
  await p.locator("input[name=name]").fill("Calibration");
  await p.locator("[name=side]").selectOption("right");
  await button(p, "Save record").click();
  await expect(button(p, "Calibration")).toBeVisible();
  const outbound: string[] = [];
  const writes: string[] = [];
  const origin = new URL(p.url()).origin;
  p.on("request", (r) => {
    if (r.url().startsWith("http") && new URL(r.url()).origin !== origin)
      outbound.push(r.url());
    if (r.method() === "POST") writes.push(r.postData() || "");
  });
  await elbow(p);
  await expect(p.locator("strong.angle")).toHaveText(/20(\.\d)?°?/);
  await button(p, "Local voice commands").click();
  await expect(p.getByText(/Local recognition unavailable/)).toBeVisible();
  await button(p, "Flip camera").click();
  await expect
    .poll(() => p.evaluate(() => window.streams.map((s) => s.active)))
    .toEqual([false, true]);
  await p.evaluate(() => {
    window.hiddenMarkers = true;
  });
  await expect(p.getByText(/Landmarks missing/)).toBeVisible();
  await button(p, "Start in 3 seconds").click();
  await expect(p.getByText(/Waiting for landmarks/)).toBeVisible();
  await button(p, "Cancel countdown").click();
  await button(p, "Start in 3 seconds").click();
  // The countdown must not finish on a blank image, even after its full delay.
  await expect(
    button(p, "Stop and review").waitFor({ timeout: 3300 }),
  ).rejects.toThrow(/Timeout/);
  await p.evaluate(() => {
    window.hiddenMarkers = false;
  });
  await expect(p.getByText(/Move, then hold/)).toBeVisible();
  await p.evaluate(() => {
    window.hiddenMarkers = true;
  });
  await expect(p.getByText(/Landmarks missing/)).toBeVisible();
  await expect(button(p, "Stop and review")).toBeDisabled();
  await p.evaluate(() => {
    window.angleUnderTest = 120;
    window.hiddenMarkers = false;
  });
  await expect(button(p, "Accept trial")).toBeVisible();
  await expect(p.locator(".stats bdi")).toHaveText(["20°", "120°", "100°"]);
  expect(await p.evaluate(() => window.streams.some((s) => s.active))).toBe(
    false,
  );
  expect(
    await p.evaluate(() => window.constraints.map((c) => c.audio)),
  ).toEqual([false, false]);
  expect(writes).toEqual([]);
  await button(p, "Accept trial").click();
  await button(p, "Save session").click();
  await expect(button(p, "CSV")).toBeVisible();
  expect(outbound).toEqual([]);
  expect(writes).toHaveLength(1);
  const saved = JSON.parse(writes[0]);
  expect(Object.keys(saved).sort()).toEqual([
    "action",
    "patientId",
    "readings",
  ]);
  expect(saved.readings).toEqual([
    {
      movement: 9,
      method: "markers",
      mode: "AROM",
      side: "right",
      start: 20,
      end: 120,
    },
  ]);
});
test("local speech events support manual stop, review, repeat and cancel without saving", async ({
  page: p,
}) => {
  await fakeLens(p);
  await home(p);
  await p.evaluate(() => {
    class LocalCommands {
      static async available({ processLocally }: { processLocally: boolean }) {
        return processLocally ? "available" : "unavailable";
      }
      private local = false;
      set processLocally(v: boolean) {
        this.local = v;
      }
      onresult!: (event: unknown) => void;
      send = (e: Event) =>
        this.onresult({
          resultIndex: 0,
          results: [[{ transcript: (e as CustomEvent).detail }]],
        });
      start() {
        if (!this.local) throw new Error("No remote speech recognition");
        document.addEventListener("fixture-voice", this.send);
        document.body.dataset.mic = "on";
      }
      abort() {
        document.removeEventListener("fixture-voice", this.send);
        document.body.dataset.mic = "off";
      }
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: LocalCommands,
    });
  });
  const say = (text: string) =>
    p.evaluate((text) => {
      document.dispatchEvent(
        new CustomEvent("fixture-voice", { detail: text }),
      );
    }, text);
  await elbow(p);
  await expect(p.locator(".overlay circle")).toHaveCount(3);
  await button(p, "Local voice commands").click();
  await expect(p.locator("body")).toHaveAttribute("data-mic", "on");
  await say("restart");
  await expect(button(p, "Start in 3 seconds")).toBeEnabled();
  for (const cmd of ["start", "ابدأ"]) {
    await say(cmd);
    await expect(button(p, "Stop and review")).toBeEnabled();
    await say(cmd === "start" ? "stop" : "أوقف");
    await expect(button(p, "Accept trial")).toBeVisible();
    await say("do not accept");
    await expect(button(p, "Repeat")).toBeVisible();
    if (cmd === "start") {
      await say("أعد");
      await expect(button(p, "Start in 3 seconds")).toBeEnabled();
      await expect(p.locator(".overlay circle")).toHaveCount(3);
    }
  }
  await button(p, "Cancel").click();
  await expect(button(p, "Enable camera")).toBeVisible();
  await expect(p.locator("body")).toHaveAttribute("data-mic", "off");
  expect(await p.evaluate(() => window.streams.some((s) => s.active))).toBe(
    false,
  );
});
test("hiding the page releases the camera and requires a new attempt", async ({
  page: p,
}) => {
  await fakeLens(p);
  await home(p);
  await elbow(p);
  await expect(p.locator(".overlay circle")).toHaveCount(3);
  await p.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      value: true,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(p.getByText(/Camera stopped/)).toBeAttached();
  expect(await p.evaluate(() => window.streams.some((s) => s.active))).toBe(
    false,
  );
  // The hosted client also hides the page while it is in the background.
  await p.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      value: false,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(p.getByText(/Camera stopped/)).toBeVisible();
  expect(await p.evaluate(() => window.streams.some((s) => s.active))).toBe(
    false,
  );
});
