import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { movements, reference, studyMean } from "../lib/catalog";
import { clinicianRanges, type ClinicianRange } from "../lib/clinician-ranges";
import { fullName, modeName, shortDate, round } from "../lib/labels";

test("Arabic and English report labels keep all 264 side, movement and mode combinations distinct", () => {
  for (const lang of ["ar", "en"] as const) {
    const names = new Set<string>();
    for (const { id } of movements)
      for (const side of ["left", "right"] as const)
        for (const mode of ["AROM", "PROM", "AAROM"] as const) {
          const title = fullName(lang, {
            movement: id,
            side,
            mode,
            method: "auto",
            start: 0,
            end: 45,
          });
          assert.ok(title.includes(mode) && !title.includes("undefined"));
          assert.ok(modeName(lang, mode));
          names.add(title);
        }
    assert.equal(names.size, 264);
    assert.match(shortDate(lang, "2026-04-02T08:15:00.000Z"), /2026/);
  }
  assert.equal(round(-12.36), -12.4);
});

// Test the shipped research data independently of any protocols installed by a clinic.
const localProtocols = clinicianRanges.splice(0);
test("descriptive finger means have no diagnostic status and apply only to the studied ages and active motion", () => {
  const r = {
    movement: 21,
    mode: "AROM",
    side: "left",
    method: "auto",
    start: 10,
    end: 70,
  } as const;
  for (let movement = 1; movement <= 44; movement++)
    assert.equal(Boolean(studyMean({ ...r, movement }, 25)), movement >= 21);
  assert.equal(studyMean(r, 18)?.mean, 86);
  assert.equal(studyMean({ ...r, movement: 44 }, 60)?.sd, 6.7);
  for (const age of [17, null, 61, 19.8]) assert.equal(studyMean(r, age), null);
  assert.equal(studyMean({ ...r, mode: "AAROM" }, 21), null);
  assert.equal(studyMean({ ...r, mode: "PROM" }, 21), null);
  assert.equal(reference(21, "AROM", 22, "female", 70, "left"), null);
});
after(() => {
  clinicianRanges.splice(0, clinicianRanges.length, ...localProtocols);
});

test("the bilingual catalog follows all 44 movement IDs in the requirements", () => {
  const rows = readFileSync("ROM-Requirements.md", "utf8")
    .split("## 4.")[0]
    .split(/\r?\n/)
    .filter((line) => /^\| \d{2} \|/.test(line))
    .map((row) =>
      row
        .split("|")
        .map((cell) => cell.trim())
        .filter(Boolean),
    );
  assert.equal(rows.length, 44);
  assert.equal(movements.length, 44);
  movements.forEach((m, i) => {
    assert.equal(m.id, i + 1);
    assert.equal(m.id, Number(rows[i][0]));
    assert.equal(m.ar, rows[i].at(-2));
    const label = rows[i]
      .at(-1)
      ?.replace(/^(Shoulder|Elbow|Forearm|Wrist|\w+ (?:MCP|PIP|DIP|IP)) /, "");
    assert.equal(m.en.toLowerCase(), label?.toLowerCase());
    assert.equal(
      m.group,
      i < 8 ? "shoulder" : i < 12 ? "elbow" : i < 16 ? "wrist" : "hand",
    );
    for (const text of [m, m.view, m.instruction]) {
      assert.match(text.en, /[a-z]/i);
      assert.match(text.ar, /\p{Script=Arabic}/u);
    }
  });
  assert.match(movements[20].instruction.ar, /قاعدة السبابة/);
  assert.match(
    movements[29].instruction.en,
    /middle joint of the middle finger/,
  );
  assert.match(movements[37].instruction.ar, /طرف البنصر/);
  assert.match(movements[43].instruction.en, /tip of the little finger/);
});

test("published shoulder quartiles are selected by age, side, sex and movement", () => {
  const result = reference(1, "AROM", 24, "male", 169, "right");
  assert.ok(result);
  assert.equal(result.approved, false);
  assert.match(result.url, /s12891-020-03665-9#Tab1$/);
  assert.deepEqual(
    [result.low, result.high, result.status, result.deficit],
    [170, 180, "limited", 1],
  );
  assert.equal(reference(1, "AROM", 24, "male", 169, "left")?.low, 160);
  assert.equal(reference(1, "AROM", 25, "male", 169, "right")?.low, 160);
  assert.equal(reference(1, "AROM", 25, "female", 169, "right")?.low, 155);
  assert.equal(reference(3, "AROM", 25, "female", 169, "right")?.low, 150);
  assert.equal(
    reference(3, "AROM", 91, "female", 159, "right")?.status,
    "outside",
  );
  for (let age = 20; age <= 91; age++) {
    for (const id of [1, 3]) {
      for (const sex of ["male", "female"]) {
        for (const side of ["left", "right"] as const) {
          const band = reference(id, "AROM", age, sex, 150, side);
          assert.ok(
            band && band.low > 0 && band.low < band.high && band.high <= 180,
          );
          for (const boundary of [band.low, band.high]) {
            assert.equal(
              reference(id, "AROM", age, sex, boundary, side)?.status,
              "normal",
            );
          }
        }
      }
    }
  }
});

test("active elbow comparison respects dominance and the sign of extension", () => {
  const extension = reference(10, "AROM", 20, "female", -20, "left", "left");
  assert.ok(extension && !extension.approved);
  assert.deepEqual(
    [extension.low, extension.high, extension.deficit],
    [-5.33, 22.67, 14.67],
  );
  assert.equal(
    reference(10, "AROM", 40, "female", 0, "left", "right")?.high,
    29.33,
  );
  assert.equal(
    reference(9, "AROM", 30, "female", 150, "right", "left")?.low,
    140,
  );
  assert.equal(
    reference(9, "AROM", 30, "female", 150, "left", "left")?.low,
    136.33,
  );
  assert.equal(reference(9, "AROM", 30, "female", 150, "left", "both"), null);
  assert.equal(reference(9, "AROM", 30, "male", 150, "left", "right"), null);
  assert.equal(reference(9, "AROM", 41, "female", 150, "left", "right"), null);
});

test("no invented fallback for unmatched measurements or missing information", () => {
  for (const age of [null, 19, 23.5, 92, NaN]) {
    assert.equal(reference(1, "AROM", age, "female", 150, "right"), null);
  }
  assert.equal(reference(1, "AROM", 32, "", 150, "right"), null);
  assert.equal(reference(1, "AROM", 32, "female", 150), null);
  assert.equal(reference(1, "AROM", 32, "female", NaN, "right"), null);
  assert.equal(reference(1, "AROM", 32, "female", Infinity, "right"), null);
  for (const movement of movements) {
    for (const mode of ["PROM", "AAROM"] as const) {
      assert.equal(
        reference(movement.id, mode, 32, "female", 150, "right", "right"),
        null,
      );
    }
  }
});

test("approved local protocols apply only to exact matches and reject ambiguous or invalid bands", () => {
  // Synthetic fixture. No clinical cut-off is shipped.
  const rule: ClinicianRange = {
    movement: 44,
    mode: "PROM",
    minAge: 20,
    maxAge: 25,
    sex: "male",
    side: "left",
    arm: "dominant",
    low: -1,
    high: 2,
    approved: true,
    source: "Test only",
    url: "https://example.org/test",
  };
  const originalLength = clinicianRanges.length;
  try {
    clinicianRanges.push(rule);
    const check = (end: number) =>
      reference(44, "PROM", 25, "male", end, "left", "left");
    assert.equal(check(0)?.approved, true);
    assert.equal(check(-1)?.status, "normal");
    assert.equal(check(-1.5)?.deficit, 0.5);
    assert.equal(check(3)?.status, "outside");
    assert.equal(check(3)?.deficit, 0);
    assert.equal(reference(43, "PROM", 25, "male", 0, "left", "left"), null);
    assert.equal(reference(44, "AROM", 25, "male", 0, "left", "left"), null);
    assert.equal(reference(44, "PROM", 26, "male", 0, "left", "left"), null);
    assert.equal(reference(44, "PROM", 25, "female", 0, "left", "left"), null);
    assert.equal(reference(44, "PROM", 25, "male", 0, "left", "right"), null);
    clinicianRanges.push(rule);
    assert.equal(check(1), null);
    clinicianRanges.pop();
    rule.low = 3;
    assert.equal(check(1), null);
    rule.low = -1;
    rule.url = "javascript:void(0)";
    assert.equal(check(1), null);
  } finally {
    clinicianRanges.length = originalLength;
  }
});
