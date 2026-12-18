import { test, expect } from "@playwright/test";
import { button, home } from "./helpers";

// A camera-free regression check on the actual page. Fake capture at the
// source, and disallow any real media access in the document as a second guard.
for (const side of ["right", "left"] as const) {
  test(
    "front and rear feeds preserve " +
      side +
      " elbow angles through a lens switch and an interruption",
    async ({ page: p }, info) => {
      test.skip(
        !(await p.evaluate(
          () =>
            typeof MediaStream === "function" &&
            typeof HTMLCanvasElement.prototype.captureStream === "function",
        )),
        "No synthetic video support in this browser build",
      );
      await p.route("**/*", async (route) => {
        if (route.request().resourceType() !== "document")
          return route.continue();
        const response = await route.fetch();
        return route.fulfill({
          response,
          headers: {
            ...response.headers(),
            "permissions-policy": "camera=(), microphone=()",
          },
        });
      });
      const mobile = !!info.project.use.isMobile;
      await p.addInitScript(
        ({ mobile, side }) => {
          window.streams = [];
          window.constraints = [];
          window.angleUnderTest = 0;
          Object.defineProperty(navigator, "mediaDevices", {
            value: {
              async getUserMedia(request: MediaStreamConstraints) {
                const video = request.video as MediaTrackConstraints;
                const front =
                  (video.facingMode as { ideal: string }).ideal === "user";
                const canvas = document.createElement("canvas");
                const [width, height] = mobile
                  ? front
                    ? [540, 960]
                    : [720, 1280]
                  : front
                    ? [640, 480]
                    : [1280, 720];
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext("2d")!;
                const stream = canvas.captureStream(30);
                window.streams.push(stream);
                window.constraints.push(request);
                function paint() {
                  const theta = (window.angleUnderTest * Math.PI) / 180;
                  const x = width / 2,
                    y = height / 2,
                    L = Math.min(width, height) * 0.34;
                  ctx.fillStyle = "#ededed";
                  ctx.fillRect(0, 0, width, height);
                  function spot(cx: number, cy: number, color: string) {
                    ctx.fillStyle = color;
                    ctx.beginPath();
                    ctx.arc(cx, cy, L * 0.07, 0, 2 * Math.PI);
                    ctx.fill();
                  }
                  spot(x, y - L, "#d9271c");
                  spot(x, y, "#26bc38");
                  if (!window.hiddenMarkers)
                    spot(
                      x + (side === "right" ? 1 : -1) * L * Math.sin(theta),
                      y + L * Math.cos(theta),
                      "#293dca",
                    );
                  if (stream.active) requestAnimationFrame(paint);
                }
                paint();
                return stream;
              },
            },
          });
        },
        { mobile, side },
      );
      await home(p);
      await p.locator(".pin1").click();
      await p
        .locator(".segmented button")
        .nth(side === "right" ? 0 : 1)
        .click();
      await expect(p.locator(".arm-board")).toHaveAttribute("data-side", side);
      await button(p, "Continue to positioning").click();
      await p.locator("select").first().selectOption("markers");
      await button(p, "Enable camera").click();
      const reading = p.locator("strong.angle");
      const rows = [];
      for (const lens of ["front", "rear"]) {
        if (lens === "rear") {
          await button(p, "Flip camera").click();
          await expect
            .poll(() => p.evaluate(() => window.streams.map((s) => s.active)))
            .toEqual([false, true]);
        }
        const expectedWidth = mobile
          ? lens === "front"
            ? 540
            : 720
          : lens === "front"
            ? 640
            : 1280;
        await expect
          .poll(() =>
            p
              .locator("video")
              .evaluate((el) => (el as HTMLVideoElement).videoWidth),
          )
          .toEqual(expectedWidth);
        for (const degree of [0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165]) {
          await p.evaluate((a) => {
            window.angleUnderTest = a;
          }, degree);
          await expect
            .poll(
              async () =>
                Math.abs(
                  Number((await reading.innerText()).replace("°", "")) - degree,
                ),
              { timeout: 3500, intervals: [70, 120, 200] },
            )
            .toBeLessThan(1);
          const measured = Number((await reading.innerText()).replace("°", ""));
          expect(Math.abs(measured - degree)).toBeLessThan(1);
          const overlap = p.getByText("The forearm may hide the upper arm.", {
            exact: false,
          });
          if (degree === 165) await expect(overlap).toBeVisible();
          else await expect(overlap).toHaveCount(0);
          rows.push({ side, lens, degree, measured });
        }
        await p.evaluate(() => {
          window.hiddenMarkers = true;
        });
        await expect(reading).toHaveText("—");
        await expect(p.getByText(/The forearm may hide/)).toHaveCount(0);
        await expect(p.locator(".overlay circle")).toHaveCount(0);
        await p.evaluate(() => {
          window.angleUnderTest = 0;
          window.hiddenMarkers = false;
        });
        await expect(p.locator(".overlay circle")).toHaveCount(3);
      }
      expect(
        await p.evaluate(() =>
          window.constraints.map((r) => [
            (r.video as MediaTrackConstraints).facingMode,
            r.audio,
          ]),
        ),
      ).toEqual([
        [{ ideal: "user" }, false],
        [{ ideal: "environment" }, false],
      ]);
      if (side === "right") {
        await button(p, "Start in 3 seconds").click();
        const stop = button(p, "Stop and review");
        await expect(stop).toBeEnabled();
        await p.evaluate(() => {
          window.angleUnderTest = 165;
        });
        await expect(reading).toHaveText(/165(?:\.0)?°/);
        await expect(stop).toBeEnabled();
        await stop.click();
        await expect(p.getByText(/forearm and upper arm appeared/)).toBeVisible();
        const accept = button(p, "Accept trial");
        await expect(accept).toBeDisabled();
        await p.getByLabel(/I verified the landmark positions/).check();
        await expect(accept).toBeEnabled();
      } else {
        await button(p, "Back to positioning").click();
      }
      await expect
        .poll(() => p.evaluate(() => window.streams.some((s) => s.active)))
        .toBe(false);
      await info.attach("angles", {
        body: JSON.stringify(rows),
        contentType: "application/json",
      });
    },
  );
}
