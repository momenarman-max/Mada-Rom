import type { Reference } from "./catalog";
import type { Protocol } from "./clinician-ranges";

export type User = {
  id: string;
  name: string;
  email: string;
  title: string;
  clinic: string;
  lang: "ar" | "en";
  avatar?: string;
};

export type Patient = {
  id: string;
  code: string;
  name: string;
  age: number | null;
  sex: string;
  side: "right" | "left" | "both";
  dominant: string;
  diagnosis: string;
  injury: string;
  notes: string;
};

export type Reading = {
  movement: number;
  side: "right" | "left";
  mode: "AROM" | "AAROM" | "PROM";
  start: number;
  end: number;
  method: "auto" | "markers" | "pencil";
};

export type Session = {
  id: string;
  patientId: string;
  date: string;
  readings: Reading[];
  comparisons?: (Reference | null)[];
  age?: number | null;
  sex?: string;
  dominant?: string;
};

export type Clinic = {
  user: User | null;
  patients: Patient[];
  sessions: Session[];
  protocols?: Protocol[];
  recoveryCode?: string;
};

export type ClinicError =
  | "overlap"
  | "invalid"
  | "password"
  | "credentials"
  | "recovery"
  | "email_taken"
  | "expired"
  | "not_found"
  | "rate_limit"
  | "forbidden"
  | "server";
