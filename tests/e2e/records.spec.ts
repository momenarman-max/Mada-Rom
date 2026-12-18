import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { read, utils } from "xlsx";
import { account, button, credentials, home, submit } from "./helpers";

test("a therapist registers, creates a code-only record, recovers the account and can reopen it", async ({
  page: p,
}) => {
  const details = credentials();
  await home(p);
  await button(p, "Select patient").click();
  await p
    .getByRole("dialog", { name: "Sign in" })
    .getByRole("button", { name: "Create therapist account", exact: true })
    .click();
  const type = (name: string, value: string) =>
    p.locator("dialog input[name=" + name + "]").fill(value);
  await type("name", details.name);
  await type("email", details.email);
  await type("password", details.password);
  await button(p, "Create account").click();
  const recovery = await p.locator("dialog code").innerText();
  expect(recovery.length).toBeGreaterThan(12);
  await button(p, "I saved the code").click();
  await button(p, "Add patient").click();
  await p.locator("[name=side]").selectOption("both");
  await button(p, "Save record").click();
  const patient = await p
    .getByRole("button", { name: /P-[0-9A-F]{10}/ })
    .innerText();
  await p.locator(".account").click();
  p.once("dialog", (d) => d.accept());
  await button(p, "Sign out").click();
  await expect(p.locator(".account")).toHaveAccessibleName("Sign in");
  await p.locator(".account").click();
  await button(p, "Forgot password?").click();
  await type("email", details.email);
  await type("recoveryCode", recovery);
  await type("password", randomUUID());
  await button(p, "Set password").click();
  await expect(p.locator("dialog code")).toBeVisible();
  expect(await p.locator("dialog code").innerText()).not.toBe(recovery);
  await button(p, "I saved the code").click();
  await button(p, "Patients").click();
  await expect(p.locator(".list-row").first()).toContainText(patient.trim());
});

test("session history, comparisons, coded spreadsheets, printing and preserved references", async ({
  page: p,
  browserName,
}) => {
  test.setTimeout(85000);
  await account(p);
  const patient = await submit(p, {
    action: "patient",
    name: "PrivateFixture",
    side: "both",
    age: 29,
    sex: "female",
    dominant: "right",
  });
  const { id, code } = patient.patients[0];
  await p.locator(".account").click();
  await button(p, "Clinical references").click();
  await button(p, "Add reference").click();
  await p.locator("select[name=movement]").selectOption("9");
  for (const [name, value] of Object.entries({
    minAge: "20",
    maxAge: "30",
    low: "125",
    high: "145",
    source: "Fixture range v1",
    url: "https://example.org/fixture",
  }))
    await p.locator("input[name=" + name + "]").fill(value);
  await p.locator("input[name=approved]").check();
  await button(p, "Save reference").click();
  await expect(button(p, "Edit reference")).toBeVisible();
  await button(p, "Close").click();
  const base = {
    movement: 9,
    start: 20,
    end: 100,
    mode: "AROM",
    side: "right",
    method: "markers",
  };
  const session = (readings: object[]) =>
    submit(p, { action: "session", patientId: id, readings });
  await session([base]);
  await session([{ ...base, end: 110 }]);
  const latest = await session([
    { ...base, end: 120 },
    { ...base, end: 48, side: "left" },
    { ...base, end: 130 },
    { ...base, end: 55, mode: "AAROM" },
    { ...base, end: 69, mode: "PROM" },
    { ...base, end: 73, method: "auto" },
    { ...base, movement: 10, start: -96, end: -17 },
    { ...base, movement: 10, start: -80, end: 6 },
  ]);
  await submit(p, { action: "removeProtocol", id: latest.protocols[0].id });
  await p.reload();
  await button(p, "Patients").click();
  await p.locator("button.list-row").first().click();
  await expect(p.locator("svg.plot circle")).toHaveCount(3);
  await expect(p.getByText("+25°", { exact: true })).toBeVisible();
  await p.locator(".pair select").first().selectOption("1");
  await expect(p.getByText("+15°", { exact: true })).toBeVisible();
  await p.locator("button.list-row").first().click();
  const first = p.locator(".report-section").first();
  await expect(first).toContainText("125°");
  await expect(first).toContainText("Limited");
  await expect(first).toContainText("Normal");
  await expect(p.getByText(/Extension deficit/).first()).toBeVisible();
  await expect(p.getByText(/Hyperextension/).first()).toBeVisible();
  for (const kind of ["CSV", "Excel"]) {
    const [file] = await Promise.all([
      p.waitForEvent("download"),
      button(p, kind).click(),
    ]);
    expect(file.suggestedFilename()).toContain(code);
    const buf = readFileSync(await file.path());
    const wb = read(buf, { type: "buffer" });
    const rows = utils.sheet_to_json<Record<string, string | number>>(
      wb.Sheets[wb.SheetNames[0]],
    );
    expect(JSON.stringify(rows)).not.toContain("PrivateFixture");
    expect(rows).toHaveLength(8);
    expect(rows[0]).toMatchObject({
      Trial: 1,
      VisitReading: 1,
      PatientCode: code,
      StartDeg: 20,
      EndDeg: 120,
      ExcursionDeg: 100,
      MeanEndDeg: 125,
      BestEndDeg: 130,
      ClinicalStatus: "limited",
      DifferenceBelowDeg: 5,
    });
    expect(rows[1]).toMatchObject({ Trial: 1, Side: "left" });
    expect(rows[2]).toMatchObject({
      Trial: 2,
      VisitReading: 3,
      ClinicalStatus: "normal",
    });
    expect(rows[3]).toMatchObject({
      Type: "AAROM",
      ClinicalStatus: "unclassified",
    });
    expect(rows[4]).toMatchObject({
      Type: "PROM",
      ClinicalStatus: "unclassified",
    });
    expect(rows[5]).toMatchObject({ Trial: 1, MeanEndDeg: 73, Method: "auto" });
    expect(rows[6].ExtensionDeficitDeg).toEqual(17);
    expect(rows[7].HyperextensionDeg).toEqual(6);
  }
  if (browserName === "chromium") {
    await p.emulateMedia({ media: "print" });
    await expect(button(p, "CSV")).toBeHidden();
    await expect(first).toBeVisible();
    const pdf = await p.pdf({ format: "A4" });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(9000);
  }
});
