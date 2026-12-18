import assert from "node:assert/strict";
import test from "node:test";
import { GET, POST } from "../app/api/clinic/route";
import type { Clinic } from "../lib/model";

// No developer database or working account is used by this suite.
delete process.env.DATABASE_URL;
process.env.ROM_SQLITE_PATH = ":memory:";

const origin = "https://clinic.example";
const password = "test-phrase-only";

async function api(body?: object, cookie = "", status = 200) {
  const request = new Request(origin + "/api/clinic", {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", cookie, origin },
    body: JSON.stringify(body),
  });
  const response = await (body ? POST : GET)(request);
  const payload = await response.json();
  assert.equal(response.status, status, payload.error);
  assert.match(response.headers.get("Cache-Control") ?? "", /no-store/);
  const header = response.headers.get("Set-Cookie") ?? "";
  return {
    data: payload as Clinic,
    error: payload.error,
    cookie: header.split(";")[0],
    header,
  };
}

function register(email: string) {
  return api({ action: "register", name: "ليلى", email, password, lang: "ar" });
}

test("a stale tab cannot submit a new patient or sign out a different therapist", async () => {
  const a = await register("first-tab@example.org"),
    b = await register("next-tab@example.org");
  for (const body of [
    { action: "patient", name: "Former file", side: "both" },
    { action: "logout" },
  ]) {
    const response = await POST(
      new Request(origin + "/api/clinic", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin,
          cookie: b.cookie,
          "X-Mada-Account": a.data.user!.id,
        },
        body: JSON.stringify(body),
      }),
    );
    assert.equal(response.status, 401);
  }
  const after = (await api(undefined, b.cookie)).data;
  assert.equal(after.user?.id, b.data.user?.id);
  assert.equal(after.patients.length, 0);
});

test("overlapping references submitted simultaneously yield exactly one approved range", async () => {
  const { cookie } = await register("parallel-protocol@example.org");
  const insert = (low: number) =>
    POST(
      new Request(origin + "/api/clinic", {
        method: "POST",
        headers: { origin, cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "protocol",
          rule: {
            movement: 9,
            mode: "AROM",
            sex: "all",
            minAge: 20,
            maxAge: 40,
            low,
            high: 145,
            source: "Synthetic " + low,
            url: "https://example.org/test",
            approved: true,
          },
        }),
      }),
    );
  const results = await Promise.all([insert(120), insert(125), insert(135)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
  assert.equal((await api(undefined, cookie)).data.protocols?.length, 1);
});
test("clinic rules are scoped to their therapist, reject conflicts, and preserve historical comparisons", async () => {
  const a = await register("protocols@example.com");
  const b = await register("other-protocols@example.com");
  const rule = {
    movement: 23,
    mode: "PROM",
    sex: "all",
    side: "right",
    minAge: 9,
    maxAge: 17,
    low: 55,
    high: 72,
    source: "Synthetic test v1",
    url: "https://example.org/test",
    approved: true,
  };
  const request = { action: "protocol", rule };
  const first = await api(request, a.cookie);
  const id = first.data.protocols![0].id;
  await api({ ...request, id }, b.cookie, 404);
  await api({ action: "removeProtocol", id }, b.cookie, 404);
  assert.equal((await api(undefined, b.cookie)).data.protocols?.length, 0);
  await api(request, a.cookie, 409);
  for (const invalid of [
    { minAge: 26 },
    { high: 0 },
    { sex: "other" },
    { side: "both" },
    { approved: false },
    { url: "javascript:alert(0)" },
    { source: "=4+4" },
    { movement: 0 },
    { minAge: 1.5 },
  ]) {
    await api(
      { action: "protocol", rule: { ...rule, ...invalid } },
      a.cookie,
      400,
    );
  }
  const person = await api(
    { action: "patient", side: "both", age: 12 },
    a.cookie,
  );
  const reading = {
    movement: 23,
    mode: "PROM",
    method: "auto",
    side: "right",
    start: 5,
    end: 50,
  };
  const visit = {
    action: "session",
    patientId: person.data.patients[0].id,
    readings: [
      reading,
      { ...reading, end: 62 },
      { ...reading, end: 89 },
      { ...reading, side: "left" },
      { ...reading, mode: "AROM" },
    ],
  };
  const saved = (await api(visit, a.cookie)).data.sessions[0];
  assert.deepEqual(
    saved.comparisons?.map((c) => c?.status),
    ["limited", "normal", "outside", undefined, undefined],
  );
  assert.equal(saved.comparisons?.[0]?.deficit, 5);
  await api({ ...request, id, rule: { ...rule, low: 40 } }, a.cookie);
  assert.equal(
    (await api(visit, a.cookie)).data.sessions[0].comparisons?.[0]?.status,
    "normal",
  );
  const after = await api({ action: "removeProtocol", id }, a.cookie);
  assert.deepEqual(
    after.data.sessions.find((s) => s.id === saved.id),
    saved,
  );
  assert.ok(
    (await api(visit, a.cookie)).data.sessions[0].comparisons?.every(
      (c) => c === null,
    ),
  );
});

test("registration gives one recovery code and a revocable private cookie", async () => {
  const { cookie, data, header } = await register("Therapist@Example.com");
  assert.equal(data.user?.email, "therapist@example.com");
  assert.equal(data.user?.name, "ليلى");
  assert.ok(data.recoveryCode);
  assert.match(header, /HttpOnly/);
  assert.match(header, /Secure/);
  assert.match(header, /SameSite=Strict/);
  const fresh = (await api(undefined, cookie)).data;
  assert.equal(fresh.recoveryCode, undefined);
  assert.deepEqual(fresh.user, data.user);
  await api({ action: "logout" }, cookie);
  assert.deepEqual((await api(undefined, cookie)).data, {
    user: null,
    patients: [],
    sessions: [],
  });
});

test("patient records and repeated signed measurements follow only their therapist", async () => {
  const email = "owner@example.com";
  const therapist = await register(email);
  const { data } = await api(
    {
      action: "patient",
      side: "both",
      age: 11,
      sex: "female",
      dominant: "left",
    },
    therapist.cookie,
  );
  const patient = data.patients[0];
  assert.equal(patient.name, "");
  assert.ok(patient.code);
  const reading = {
    movement: 44,
    side: "left",
    mode: "AAROM",
    method: "auto",
    start: 18,
    end: -5.4,
  };
  const visit = {
    action: "session",
    patientId: patient.id,
    readings: [reading, { ...reading, end: -4 }],
  };
  const saved = (await api(visit, therapist.cookie)).data.sessions[0];
  assert.deepEqual(saved.readings, visit.readings);
  const colleague = await register("colleague@example.com");
  assert.equal((await api(visit, colleague.cookie, 404)).error, "not_found");
  const update = { action: "patient", ...patient, age: 12 };
  await api(update, colleague.cookie, 404);
  assert.deepEqual((await api(undefined, colleague.cookie)).data.patients, []);
  assert.deepEqual((await api(undefined, colleague.cookie)).data.sessions, []);
  await api(update, therapist.cookie);
  const secondDevice = await api({ action: "login", email, password });
  assert.equal(secondDevice.data.patients[0].age, 12);
  assert.equal(secondDevice.data.sessions[0].age, 11);
  assert.equal(secondDevice.data.sessions[0].dominant, "left");
  assert.equal(secondDevice.data.sessions[0].sex, "female");
  assert.deepEqual(secondDevice.data.sessions[0], saved);
  await api(visit, "", 401);
});

test("a concurrent recovery attempt consumes the code only once and revokes all prior devices", async () => {
  const email = "recovery@example.com";
  const first = await register(email);
  const second = await api({ action: "login", email, password });
  const body = {
    action: "reset",
    email,
    password: "after-recovery",
    recoveryCode: first.data.recoveryCode,
  };
  const attempts = await Promise.all(
    [0, 1].map(() =>
      POST(
        new Request(origin + "/api/clinic", {
          method: "POST",
          headers: { origin, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      ),
    ),
  );
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 401]);
  const result = await attempts.find((r) => r.ok)!.json();
  assert.ok(
    result.recoveryCode && result.recoveryCode !== first.data.recoveryCode,
  );
  for (const device of [first, second])
    assert.equal((await api(undefined, device.cookie)).data.user, null);
  assert.equal((await api(body, "", 401)).error, "recovery");
  await api({ action: "login", email, password }, "", 401);
  await api({ action: "login", email, password: body.password });
});

test("a credential change requires the current password and retains the changing device", async () => {
  const email = "edit@example.com";
  const first = await register(email);
  const second = await api({ action: "login", email, password });
  const updated = await api(
    { action: "profile", title: "OT", clinic: "عيادة", lang: "en" },
    first.cookie,
  );
  assert.equal(updated.data.user?.title, "OT");
  assert.equal(updated.data.user?.lang, "en");
  const change = {
    action: "profile",
    password: "new-passphrase",
    email: "changed@example.com",
  };
  await api(change, first.cookie, 401);
  const success = await api(
    { ...change, currentPassword: password },
    first.cookie,
  );
  assert.equal(success.data.user?.email, change.email);
  assert.equal((await api(undefined, second.cookie)).data.user, null);
  assert.equal(
    (await api(undefined, success.cookie)).data.user?.clinic,
    "عيادة",
  );
  await api({
    action: "login",
    email: change.email,
    password: change.password,
  });
});

test("the server enforces both inactivity and absolute expiry", async (t) => {
  let now = 1800000000000;
  t.mock.method(Date, "now", () => now);
  const first = await register("idle@example.com");
  const active = await register("active@example.com");
  for (let i = 1; i < 36; i++) {
    now += 20 * 60_000;
    const signedIn = await api(undefined, active.cookie);
    assert.ok(signedIn.data.user);
    if (i === 2)
      assert.equal((await api(undefined, first.cookie)).data.user, null);
  }
  now += 20 * 60_000;
  assert.equal((await api(undefined, active.cookie)).data.user, null);
  assert.equal(
    (await api({ action: "patient", side: "left" }, first.cookie, 401)).error,
    "expired",
  );
});

test("addresses are unique and repeated invalid recovery attempts are throttled", async () => {
  const email = "limits@example.com";
  await register(email);
  const duplicate = await api(
    { action: "register", name: "Test", email: email.toUpperCase(), password },
    "",
    409,
  );
  assert.equal(duplicate.error, "email_taken");
  const second = await register("other@example.com");
  const profile = await api(
    { action: "profile", email, currentPassword: password },
    second.cookie,
    409,
  );
  assert.equal(profile.error, "email_taken");
  const reset = { action: "reset", email, recoveryCode: "wrong", password };
  for (let i = 0; i < 10; i++) await api(reset, "", 401);
  assert.equal((await api(reset, "", 429)).error, "rate_limit");
});

test("the endpoint rejects invalid data, camera payloads and cross-origin requests", async () => {
  const { cookie } = await register("boundaries@example.com");
  const bad = new Request(origin + "/api/clinic", {
    method: "POST",
    headers: {
      origin: "https://elsewhere.example",
      "Content-Type": "application/json",
      cookie,
    },
    body: JSON.stringify({ action: "logout" }),
  });
  assert.equal((await POST(bad)).status, 403);
  await api(
    { action: "profile", avatar: "https://elsewhere.example/image" },
    cookie,
    400,
  );
  await api(
    { action: "patient", side: "left", injury: "2026-02-30" },
    cookie,
    400,
  );
  await api({ action: "patient", side: "left", age: -3 }, cookie, 400);
  await api(
    { action: "patient", side: "left", notes: "a".repeat(262144) },
    cookie,
    413,
  );
  const { data } = await api({ action: "patient", side: "left" }, cookie);
  const reading = {
    movement: 1,
    side: "left",
    mode: "PROM",
    method: "markers",
    start: 0,
    end: 128,
  };
  const visit = {
    action: "session",
    patientId: data.patients[0].id,
    readings: [reading],
  };
  await api({ ...visit, readings: [] }, cookie, 400);
  await api({ ...visit, video: "data:video/webm;base64,AAAA" }, cookie, 400);
  for (const wrong of [
    { movement: 45 },
    { method: "pencil" },
    { side: "both" },
    { mode: "manual" },
    { end: null },
    { end: 999 },
    { frame: [] },
  ]) {
    await api({ ...visit, readings: [{ ...reading, ...wrong }] }, cookie, 400);
  }
  assert.deepEqual((await api(undefined, cookie)).data.sessions, []);
});

test("a complete bilateral visit retains all 264 movement, side and mode choices", async () => {
  const { cookie } = await register("all-movements@example.com");
  const { data } = await api({ action: "patient", side: "both" }, cookie);
  const patientId = data.patients[0].id;
  const readings = [];
  for (let movement = 1; movement <= 44; movement++) {
    for (const side of ["right", "left"]) {
      for (const mode of ["AROM", "AAROM", "PROM"]) {
        readings.push({
          movement,
          side,
          mode,
          method: movement === 11 || movement === 12 ? "pencil" : "auto",
          start: 20,
          end: 120,
        });
      }
    }
  }
  await api({ action: "session", patientId, readings }, cookie);
  const session = (await api(undefined, cookie)).data.sessions[0];
  assert.equal(session.readings.length, 264);
  assert.deepEqual(session.readings, readings);
  assert.equal(session.age, null);
});
