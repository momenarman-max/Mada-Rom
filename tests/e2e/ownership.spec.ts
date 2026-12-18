import { test, expect, type Page } from "@playwright/test";
import { credentials, home, submit } from "./helpers";

test("independent therapist accounts cannot read or change one another's data, even with a patient ID", async ({
  page: a,
  browser,
}) => {
  const other = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
  });
  const b = await other.newPage();
  const one = credentials(),
    two = credentials();
  const request = (p: Page, action?: object, account?: string) =>
    p.evaluate(
      async ({ action, account }) => {
        const r = await fetch("/api/clinic", {
          method: action ? "POST" : "GET",
          headers: {
            "Content-Type": "application/json",
            ...(account ? { "X-Mada-Account": account } : {}),
          },
          body: action ? JSON.stringify(action) : undefined,
        });
        return {
          status: r.status,
          json: await r.json(),
          cache: r.headers.get("Cache-Control"),
        };
      },
      { action, account },
    );
  const reading = (end: number) => ({
    movement: 9,
    side: "right",
    mode: "AROM",
    method: "markers",
    start: 15,
    end,
  });
  try {
    await Promise.all([home(a), home(b)]);
    for (const p of [a, b]) {
      const guest = await request(p);
      expect(guest.json).toEqual({ user: null, patients: [], sessions: [] });
      expect(guest.cache).toContain("no-store");
      expect(
        (await request(p, { action: "patient", name: "guest", side: "left" }))
          .status,
      ).toBe(401);
    }
    const [a1, b1] = await Promise.all([
      submit(a, { action: "register", ...one }),
      submit(b, { action: "register", ...two }),
    ]);
    expect(a1.user.id).not.toBe(b1.user.id);
    const [pa, pb] = await Promise.all([
      submit(a, { action: "patient", name: "Test Alpha", side: "right" }),
      submit(b, { action: "patient", name: "Test Beta", side: "right" }),
    ]);
    const idA = pa.patients[0].id,
      idB = pb.patients[0].id;
    expect(idA).not.toBe(idB);
    for (const [p, id, end] of [
      [a, idA, 100],
      [b, idB, 64],
    ] as const) {
      const result = await submit(p, {
        action: "session",
        patientId: id,
        readings: [reading(end)],
      });
      expect(result.sessions).toHaveLength(1);
      expect(result.sessions[0].patientId).toBe(id);
    }
    for (const [p, foreign, foreignOwner] of [
      [a, idB, b1.user.id],
      [b, idA, a1.user.id],
    ] as const) {
      for (const action of [
        {
          action: "patient",
          name: "foreign update",
          side: "both",
          id: foreign,
        },
        { action: "session", patientId: foreign, readings: [reading(99)] },
      ]) {
        const blocked = await request(p, action);
        expect(blocked.status).toEqual(404);
        expect(blocked.json).toEqual({ error: "not_found" });
      }
      expect(
        (
          await request(
            p,
            { action: "patient", name: "foreign", side: "both" },
            foreignOwner,
          )
        ).status,
      ).toBe(401);
    }
    for (const [p, auth, own, name, otherId, end] of [
      [a, one, idA, "Test Alpha", idB, 100],
      [b, two, idB, "Test Beta", idA, 64],
    ] as const) {
      await submit(p, { action: "logout" });
      expect((await request(p)).json).toEqual({
        user: null,
        patients: [],
        sessions: [],
      });
      await submit(p, {
        action: "login",
        email: auth.email,
        password: auth.password,
      });
      const { json } = await request(p);
      expect(json.patients).toHaveLength(1);
      expect(json.patients[0]).toMatchObject({ id: own, name });
      expect(json.sessions).toHaveLength(1);
      expect(json.sessions[0]).toMatchObject({
        patientId: own,
        readings: [reading(end)],
      });
      expect(JSON.stringify(json)).not.toContain(otherId);
    }
  } finally {
    await other.close();
  }
});
