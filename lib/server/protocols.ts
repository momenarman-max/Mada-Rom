import { randomUUID } from "node:crypto";
import {
  clinicianRanges,
  overlapping,
  type ClinicianRange,
  type Protocol,
} from "../clinician-ranges";
import { rows, editForOwner } from "./storage";
import { check, object, text, type Fields } from "./input";

export async function getProtocols(
  owner: string,
  run = rows,
): Promise<Protocol[]> {
  const data = await run(
    "SELECT id, rule FROM rom_private.protocols WHERE owner_id = $1 ORDER BY id",
    owner,
  );
  return data.map(({ id, rule }) => ({ ...JSON.parse(rule), id }));
}

function number(value: unknown, lo: number, hi: number, integer = true) {
  check(
    typeof value === "number" &&
      Number.isFinite(value) &&
      value >= lo &&
      value <= hi &&
      (!integer || Number.isInteger(value)),
  );
  return value;
}

export async function updateProtocols(owner: string, fields: Fields) {
  const id = text(fields.id, 36);
  if (fields.action === "removeProtocol") {
    const result = await rows(
      "DELETE FROM rom_private.protocols WHERE owner_id=$1 AND id=$2 RETURNING id",
      owner,
      id,
    );
    check(result.length, "not_found", 404);
    return;
  }
  const row = object(fields.rule);
  const { mode, sex, side, arm } = row;
  check(mode === "PROM" || mode === "AROM" || mode === "AAROM");
  check(sex === "male" || sex === "female" || sex === "all");
  check(
    side === undefined || side === "" || side === "left" || side === "right",
  );
  check(
    arm === undefined ||
      arm === "" ||
      arm === "dominant" ||
      arm === "nondominant",
  );
  const source = text(row.source, 125),
    url = text(row.url, 500);
  check(
    row.approved === true &&
      source &&
      !/^[=+@-]/.test(source) &&
      /^https:\/\//i.test(url) &&
      URL.canParse(url),
  );
  const address = new URL(url);
  check(!address.username && !address.password);
  const low = number(row.low, -360, 360, false),
    minAge = number(row.minAge, 0, 130);
  const rule: ClinicianRange = {
    movement: number(row.movement, 1, 44),
    mode,
    sex,
    side: side || undefined,
    arm: arm || undefined,
    low,
    high: number(row.high, low, 360, false),
    minAge,
    maxAge: number(row.maxAge, minAge, 130),
    source,
    url: address.href,
    approved: true,
  };
  await editForOwner(owner, async (run) => {
    const existing = await getProtocols(owner, run);
    check(!id || existing.some((r) => r.id === id), "not_found", 404);
    check(
      ![...clinicianRanges, ...existing.filter((r) => r.id !== id)].some((r) =>
        overlapping(rule, r),
      ),
      "overlap",
      409,
    );
    if (id) {
      const updated = await run(
        "UPDATE rom_private.protocols SET rule=$1 WHERE owner_id=$2 AND id=$3 RETURNING id",
        JSON.stringify(rule),
        owner,
        id,
      );
      check(updated.length, "not_found", 404);
    } else {
      await run(
        "INSERT INTO rom_private.protocols (owner_id,id,rule) VALUES ($1,$2,$3)",
        owner,
        randomUUID(),
        JSON.stringify(rule),
      );
    }
  });
}
