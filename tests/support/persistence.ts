import assert from "node:assert/strict";
import { resolve } from "node:path";
import { POST } from "../../app/api/clinic/route";
import type { Clinic } from "../../lib/model";

export const databaseFile = resolve("tests/support/persistence.ts");
let cookie = "";
async function submit(payload: object) {
  const origin = "https://clinic.example";
  const response = await POST(
    new Request(origin + "/api/clinic", {
      method: "POST",
      headers: { origin, cookie, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  );
  assert.equal(response.status, 200);
  cookie = response.headers.get("Set-Cookie")?.split(";")[0] || cookie;
  return (await response.json()) as Clinic;
}

const owner = {
  email: "verify@example.invalid",
  password: "test-password",
  name: "Fixture",
  lang: "ar",
};
const other = { ...owner, email: "second@example.invalid" };
export async function createFixture() {
  await submit({ action: "register", ...other });
  await submit({ action: "register", ...owner });
  const patient = (
    await submit({ action: "patient", name: "رمز تجريبي", side: "both" })
  ).patients[0];
  const result = await submit({
    action: "session",
    patientId: patient.id,
    readings: [
      {
        movement: 44,
        side: "left",
        mode: "AAROM",
        method: "auto",
        start: -60,
        end: -4,
      },
    ],
  });
  return [result.patients[0], result.sessions[0]];
}
export async function reopenFixture() {
  const result = await submit({ action: "login", ...owner });
  const isolated = await submit({ action: "login", ...other });
  assert.equal(isolated.sessions.length, 0);
  assert.equal(isolated.patients.length, 0);
  return [result.patients[0], result.sessions[0]];
}
if (process.argv[1] === databaseFile) {
  const file = process.env.ROM_SQLITE_PATH;
  assert.ok(
    file?.startsWith(resolve(".tools", "clinic-test-")) &&
      !process.env.DATABASE_URL,
  );
  const op =
    process.argv[2] === createFixture.name ? createFixture : reopenFixture;
  op()
    .then((result) => console.log(JSON.stringify(result)))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
}
