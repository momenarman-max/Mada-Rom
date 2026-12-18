import { test, expect } from "@playwright/test";
import { button, credentials, home } from "./helpers";
test("public signup works from the link, recovery warns before closing and a signed-in visitor stays signed in", async ({
  page: p,
}) => {
  await p.goto("/#signup");
  const d = p.locator("dialog");
  await expect(
    d.getByRole("heading", { name: "إنشاء حساب معالج" }),
  ).toBeVisible();
  const details = credentials();
  for (const k of ["name", "email", "password"] as const)
    await d.locator("input[name=" + k + "]").fill(details[k]);
  await d.getByRole("button", { name: "إنشاء الحساب", exact: true }).click();
  await expect(d.locator("code")).toBeVisible();
  p.once("dialog", (prompt) => prompt.dismiss());
  await button(p, "إغلاق").click();
  await expect(d.locator("code")).toBeVisible();
  await button(p, "حفظت الرمز").click();
  await expect(p.locator(".avatar")).toBeVisible();
  await p.goto("/#signup");
  await p.reload();
  await expect(p.locator(".avatar")).toBeVisible();
  await expect(d).toHaveCount(0);
});
test("guest registration and sign in are easy to reach in both languages on narrow phones", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 320, height: 740 });
  await home(p, "ar");
  for (const ar of [true, false]) {
    if (!ar) await button(p, "EN").click();
    await p.locator(".trial-access button").click();
    await expect(p.locator("dialog input[name=email]")).toBeVisible();
    const fits = await p.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          ".trial-access,dialog,.dialog-content,dialog input",
        ),
      ).every((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    expect(fits).toBe(true);
    await button(p, ar ? "إغلاق" : "Close").click();
    await p.locator(".account").click();
    await expect(p.locator("dialog input[name=password]")).toBeVisible();
    await button(p, ar ? "إغلاق" : "Close").click();
  }
  await p.goto("/#login");
  await expect(p.locator("dialog input[name=email]")).toBeVisible();
  await expect(p.locator("dialog input[name=name]")).toHaveCount(0);
});
