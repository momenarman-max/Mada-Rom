import { expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

export function credentials() {
  return {
    email: "qa-" + randomUUID() + "@example.invalid",
    password: randomUUID(),
    name: "Test Therapist",
    lang: "en",
  };
}
export const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
export async function submit(page: Page, fields: object) {
  const { status, body } = await page.evaluate(async (fields) => {
    const response = await fetch("/api/clinic", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(fields),
    });
    return { status: response.status, body: await response.json() };
  }, fields);
  expect(status, JSON.stringify(body.error)).toBe(200);
  return body;
}
export async function home(p: Page, lang = "en") {
  // A navigation can switch browser processes on a COOP-protected page.
  // The account button becomes enabled only after the clinic request resolves.
  await p.goto("/", { waitUntil: "commit" });
  await expect(p.locator(".account")).toBeEnabled();
  // The account preference updates the rendered button before the effect
  // that mirrors the current language onto the root document element.
  if (lang === "en" && (await p.locator(".language").innerText()).trim() === "EN")
    await button(p, "EN").click();
  await expect(p.locator("html")).toHaveAttribute("lang", lang);
}
export async function account(p: Page) {
  await home(p);
  const fields = credentials();
  await submit(p, { action: "register", ...fields });
  await p.reload();
  await expect(p.locator(".avatar")).toBeVisible();
  return fields;
}
