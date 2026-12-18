import type { Reading } from "./model";

export type ClinicianRange = Pick<Reading, "movement" | "mode"> & {
  minAge: number;
  maxAge: number;
  sex: "male" | "female" | "all";
  side?: Reading["side"];
  arm?: "dominant" | "nondominant";
  low: number;
  high: number;
  source: string;
  url: string;
  approved: true;
};

// Add only clinician-approved, versioned protocols. See docs/references.md.
export const clinicianRanges: ClinicianRange[] = [];
export type Protocol = ClinicianRange & { id: string };

export function overlapping(a: ClinicianRange, b: ClinicianRange) {
  return (
    a.movement === b.movement &&
    a.mode === b.mode &&
    a.minAge <= b.maxAge &&
    b.minAge <= a.maxAge &&
    (a.sex === "all" || b.sex === "all" || a.sex === b.sex) &&
    (!a.side || !b.side || a.side === b.side) &&
    (!a.arm || !b.arm || a.arm === b.arm)
  );
}
