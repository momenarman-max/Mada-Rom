import { randomBytes, randomUUID } from "node:crypto";
import type { Clinic, Patient, Session } from "../model";
import { check, type Fields, patientFields, readings, text } from "./input";
import { rows } from "./storage";
import { reference } from "../catalog";
import { getProtocols } from "./protocols";

async function findPatient(owner: string, id: string) {
  const [patient] = await rows(
    "SELECT details FROM rom_private.patients WHERE owner_id = $1 AND id = $2",
    owner,
    id,
  );
  check(patient, "not_found", 404);
  return JSON.parse(patient.details) as Omit<Patient, "id" | "code">;
}

export async function savePatient(owner: string, fields: Fields) {
  const id = text(fields.id, 36);
  if (id) {
    const current = await findPatient(owner, id);
    const details = patientFields({ ...current, ...fields });
    await rows(
      "UPDATE rom_private.patients SET details = $1 WHERE owner_id = $2 AND id = $3",
      JSON.stringify(details),
      owner,
      id,
    );
    return;
  }
  const code = "P-" + randomBytes(5).toString("hex").toUpperCase();
  await rows(
    "INSERT INTO rom_private.patients (owner_id, id, code, details, created_at) VALUES ($1, $2, $3, $4, $5)",
    owner,
    randomUUID(),
    code,
    JSON.stringify(patientFields(fields)),
    Date.now(),
  );
}

export async function saveSession(owner: string, fields: Fields) {
  check(
    Object.keys(fields).every((key) =>
      ["action", "patientId", "readings"].includes(key),
    ),
  );
  const patient = text(fields.patientId, 36);
  const approved = readings(fields.readings);
  const { age, sex, dominant } = await findPatient(owner, patient);
  const protocols = await getProtocols(owner);
  const comparisons = approved.map((r) =>
    reference(r.movement, r.mode, age, sex, r.end, r.side, dominant, protocols),
  );
  const result = JSON.stringify({
    age,
    sex,
    dominant,
    readings: approved,
    comparisons,
  });
  await rows(
    "INSERT INTO rom_private.visits (owner_id, patient_id, id, measured_at, readings) VALUES ($1, $2, $3, $4, $5)",
    owner,
    patient,
    randomUUID(),
    new Date().toISOString(),
    result,
  );
}

export async function records(
  owner: string,
): Promise<Pick<Clinic, "patients" | "sessions" | "protocols">> {
  const [patients, visits, protocols] = await Promise.all([
    rows(
      "SELECT id, code, details FROM rom_private.patients WHERE owner_id = $1 ORDER BY created_at DESC, id",
      owner,
    ),
    rows(
      "SELECT id, patient_id, measured_at, readings FROM rom_private.visits WHERE owner_id = $1 ORDER BY measured_at DESC, id",
      owner,
    ),
    getProtocols(owner),
  ]);
  return {
    protocols,
    patients: patients.map((p): Patient => ({
      id: p.id,
      code: p.code,
      ...JSON.parse(p.details),
    })),
    sessions: visits.map((v): Session => ({
      id: v.id,
      patientId: v.patient_id,
      date: v.measured_at,
      ...JSON.parse(v.readings),
    })),
  };
}
