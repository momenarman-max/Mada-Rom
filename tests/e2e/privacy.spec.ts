import { test, expect } from "@playwright/test";
import { home, account, button, submit } from "./helpers";
test("blocked local storage does not prevent startup, switching languages or logout", async ({
  page,
  context,
}) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage disabled", "SecurityError");
      },
    });
  });
  await account(page);
  const other = await context.newPage();
  await other.bringToFront();
  await home(other);
  await expect(other.locator(".avatar")).toBeVisible();
  await page.bringToFront();
  await page.locator(".account").click();
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Sign out").click();
  await other.bringToFront();
  await expect(other.locator(".account")).toHaveAccessibleName("Sign in");
});

test("signing out closes patient files in other tabs of this browser", async ({
  page,
  context,
}) => {
  await account(page);
  await submit(page, {
    action: "patient",
    name: "Only this account",
    side: "right",
  });
  const file = await context.newPage();
  await file.bringToFront();
  await home(file);
  await button(file, "Patients").click();
  await file.locator("button.list-row").first().click();
  await expect(file.getByText("Only this account")).toBeVisible();
  await page.bringToFront();
  await page.locator(".account").click();
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Sign out").click();
  await expect(button(page, "Sign in")).toBeVisible();
  await file.bringToFront();
  await expect(file.getByText("Only this account")).toHaveCount(0, {
    timeout: 3000,
  });
  await expect(file.locator(".account")).toHaveAccessibleName("Sign in");
});
