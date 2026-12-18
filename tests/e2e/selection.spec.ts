import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { home, button } from "./helpers";

test("all 44 movements can be reached in Arabic and English, with left/right and all three modes", async ({
  page: p,
}) => {
  test.setTimeout(120000);
  await home(p, "ar");
  for (const lang of ["ar", "en"]) {
    if (lang === "en") await button(p, "EN").click();
    await expect(p.locator("html")).toHaveAttribute(
      "dir",
      lang === "ar" ? "rtl" : "ltr",
    );
    const ids: number[] = [];
    const checkOptions = async () => {
      const select = p.locator(".settings select").last();
      const values = await select
        .locator("option")
        .evaluateAll((o) => o.map((item) => (item as HTMLOptionElement).value));
      for (const id of values) {
        await select.selectOption(id);
        await expect(select).toHaveValue(id);
        ids.push(+id);
      }
    };
    for (let i = 0; i < 4; i++) {
      await p.locator(".arm-stage .pin" + i).click();
      if (i === 3) {
        for (let f = 0; f < 5; f++) {
          await p.locator(".digits button").nth(f).click();
          for (const joint of f ? ["MCP", "PIP", "DIP"] : ["MCP", "IP"]) {
            await p.locator(".settings select").nth(1).selectOption(joint);
            await checkOptions();
          }
        }
      } else await checkOptions();
    }
    expect(ids).toEqual(Array.from({ length: 44 }, (_, i) => i + 1));
    for (const side of [1, 0]) {
      await p.locator(".segmented button").nth(side).click();
      await expect(p.locator(".arm-board")).toHaveAttribute(
        "data-side",
        side ? "left" : "right",
      );
      for (const mode of ["PROM", "AAROM", "AROM"]) {
        await p
          .locator(".modes label")
          .filter({ has: p.locator("[value=" + mode + "]") })
          .click();
        await expect(p.locator("input:checked")).toHaveValue(mode);
      }
    }
    await p.locator(".primary.go").click();
    await expect(p.locator(".diagram h2")).toContainText("DIP");
    await expect(p.locator(".guide-copy p").first()).not.toBeEmpty();
    await p.locator(".page-heading .title-line button").click();
  }
});
test("narrow phones, tablets and desktops can reach fingers, zoom and help", async ({
  page: p,
}) => {
  await home(p, "ar");
  for (const width of [320, 360, 390, 540, 768, 810, 1024, 1440]) {
    await p.setViewportSize({ width, height: 840 });
    await p.locator(".pin3").click();
    const clipped = await p.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          ".modes,.segmented,.tools,.bar-inner,.steps,.settings,.digits,.pin,nav",
        ),
      ]
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          return (
            rect.left < -1 ||
            rect.right > innerWidth + 1 ||
            el.scrollWidth > el.clientWidth + 4
          );
        })
        .map((el) => el.className),
    );
    expect(clipped, "width " + width).toEqual([]);
  }
  await p.setViewportSize({ width: 360, height: 730 });
  await p.locator(".viewer-controls button").click();
  await expect(
    p.locator("dialog .joint-button[data-active=true] .target"),
  ).toBeInViewport();
  await p.keyboard.press("Escape");
  await button(p, "المساعدة").click();
  await expect(p.locator("dialog")).toBeVisible();
  await p.locator(".dialog-title button").click();
});
test("exposed setup, positioning and sign-in controls pass automated accessibility checks", async ({
  page: p,
}) => {
  test.setTimeout(90000);
  await home(p);
  const failures: string[] = [];
  for (const view of ["setup", "position", "login"]) {
    if (view === "position") await button(p, "Continue to positioning").click();
    if (view === "login") await p.locator(".account").click();
    const report = await new AxeBuilder({ page: p })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    failures.push(
      ...report.violations.map(
        (v) =>
          view +
          " " +
          v.id +
          " " +
          v.nodes.map((n) => n.target.join(" ")).join(","),
      ),
    );
  }
  expect(failures).toEqual([]);
});
