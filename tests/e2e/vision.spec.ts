import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { home, button } from "./helpers";

const assets = {
  "pose.jpg":
    "c8a830ed683c0276d713dd5aeda28f415f10cd6291972084a40d0d8b934ed62b",
  "pose_landmarks.pbtxt":
    "69c79cdf3964d7819776eab1172e47e70684139d72a6d7edcbdd62dbb2ca5527",
  "thumb_up.jpg":
    "5d673c081ab13b8a1812269ff57047066f9c33c07db5f4178089e8cb3fdc0291",
  "thumb_up_landmarks.pbtxt":
    "feddaa81e188b9bceae12a96766f71e8ff3b2b316b4a31d64054d8a329e6015e",
};
async function asset(name: keyof typeof assets) {
  // Fetch only public test inputs, in the runner. The app never fetches these.
  const file = ".tools/" + name;
  const bytes = existsSync(file)
    ? readFileSync(file)
    : Buffer.from(
        await (
          await fetch("https://storage.googleapis.com/mediapipe-assets/" + name)
        ).arrayBuffer(),
      );
  expect(createHash("sha256").update(bytes).digest("hex"), name).toEqual(
    assets[name],
  );
  if (!existsSync(file)) {
    mkdirSync(".tools", { recursive: true });
    writeFileSync(file, bytes);
  }
  return bytes;
}

for (const model of ["full", "heavy", "hand"] as const) {
  test(
    "local " +
      model +
      " landmarker finds the selected anatomical points in a reference frame",
    async ({ page: p }) => {
      test.setTimeout(155000);
      test.skip(
        !(await p.evaluate(
          () =>
            typeof MediaStream === "function" &&
            typeof HTMLCanvasElement.prototype.captureStream === "function",
        )),
        "This browser build lacks MediaStream or canvas.captureStream",
      );
      const hand = model === "hand";
      const img = await asset(hand ? "thumb_up.jpg" : "pose.jpg");
      const data = await asset(
        hand ? "thumb_up_landmarks.pbtxt" : "pose_landmarks.pbtxt",
      );
      const points = Array.from(
        data
          .toString()
          .matchAll(/landmark\s*\{\s*x:\s*([-\d.e]+)\s*y:\s*([-\d.e]+)/g),
        (m) => [+m[1], +m[2]],
      );
      const errors: string[] = [];
      p.on("pageerror", (e) => errors.push(e.message));
      const outside: string[] = [];
      const models: string[] = [];
      p.on("request", (r) => {
        if (
          r.url().startsWith("http") &&
          new URL(r.url()).origin !==
            new URL(test.info().project.use.baseURL!).origin
        )
          outside.push(r.url().split("?")[0]);
        if (r.url().endsWith(".task") || r.url().includes("/vision/heavy-"))
          models.push(new URL(r.url()).pathname);
      });
      await p.addInitScript(
        (src) => {
          Object.defineProperty(navigator, "mediaDevices", {
            value: {
              async getUserMedia() {
                const image = new Image();
                image.src = src;
                await image.decode();
                const canvas = document.createElement("canvas");
                canvas.width = image.naturalWidth;
                canvas.height = image.naturalHeight;
                const ctx = canvas.getContext("2d")!;
                const stream = canvas.captureStream(20);
                function draw() {
                  ctx.drawImage(image, 0, 0);
                  if (stream.active) requestAnimationFrame(draw);
                }
                draw();
                return stream;
              },
            },
          });
        },
        "data:image/jpeg;base64," + img.toString("base64"),
      );
      await home(p);
      await p.locator(hand ? ".pin3" : ".pin0").click();
      if (hand) await p.locator(".digits button").first().click();
      await p
        .locator(".settings select")
        .last()
        .selectOption(hand ? "17" : "3");
      await button(p, "Continue to positioning").click();
      if (!hand)
        await p
          .locator("select")
          .filter({ has: p.locator("option[value=heavy]") })
          .selectOption(model);
      await button(p, "Enable camera").click();
      await expect(p.locator("svg.overlay circle")).toHaveCount(3, {
        timeout: 95000,
      });
      const found = await p
        .locator("svg.overlay circle")
        .evaluateAll((circles) =>
          circles.map((el) => {
            const b = (el as SVGCircleElement).ownerSVGElement!.viewBox.baseVal;
            return [
              Number(el.getAttribute("cx")) / b.width,
              Number(el.getAttribute("cy")) / b.height,
            ];
          }),
        );
      const expected = (hand ? [1, 2, 3] : [24, 12, 14]).map((i) => points[i]);
      // A regression tolerance on normalized image coordinates, not clinical angle agreement.
      const residuals = found.map(([x, y], i) =>
        Math.hypot(x - expected[i][0], y - expected[i][1]),
      );
      expect(
        Math.max(...residuals),
        JSON.stringify({ found, expected, residuals }),
      ).toBeLessThan(0.05);
      await expect(p.locator("strong.angle")).toHaveText(/-?\d+/);
      await button(p, "Back to positioning").press("Enter");
      await expect(button(p, "Enable camera")).toBeVisible({ timeout: 20000 });
      if (model === "heavy" && models.includes("/vision/heavy-0.bin")) {
        expect(models).toContain("/vision/heavy-1.bin");
        expect(models).toContain("/vision/pose_landmarker_full.task");
      } else
        expect(models).toContain(
          "/vision/" +
            (hand ? "hand_landmarker" : "pose_landmarker_" + model) +
            ".task",
        );
      expect(outside).toEqual([]);
      expect(errors).toEqual([]);
    },
  );
}
