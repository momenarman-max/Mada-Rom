import type { ClinicError, Patient, Reading, User } from "../model";

export type Fields = Record<string, unknown>;

export class ClinicFailure extends Error {
  readonly code: ClinicError;
  readonly status: number;
  constructor(code: ClinicError, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export function check(
  condition: unknown,
  code: ClinicError = "invalid",
  status = 400,
): asserts condition {
  if (!condition) throw new ClinicFailure(code, status);
}

export function object(input: unknown): Fields {
  check(input && typeof input === "object" && !Array.isArray(input));
  return input as Fields;
}

export function text(input: unknown = "", max = 120) {
  check(
    typeof input === "string" && input.length <= max && !input.includes("\0"),
  );
  return input.trim();
}

function choice<T extends string>(value: unknown, ...allowed: T[]): T {
  check(allowed.includes(value as T));
  return value as T;
}

export function parseEmail(value: unknown) {
  const email = text(value, 254).toLowerCase();
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  return email;
}

export function parsePassword(value: unknown) {
  check(
    typeof value === "string" &&
      value.trim().length >= 8 &&
      value.length <= 256,
    "password",
  );
  return value;
}

export function profile(fields: Fields): Omit<User, "id" | "email"> {
  const name = text(fields.name);
  check(name);
  const avatar = text(fields.avatar, 96000);
  if (avatar) {
    const prefix = "data:image/jpeg;base64,";
    check(avatar.startsWith(prefix));
    const encoded = avatar.slice(prefix.length);
    const image = Buffer.from(encoded, "base64");
    check(
      image.length >= 4 &&
        image.length <= 70 * 1024 &&
        image.toString("base64") === encoded,
    );
    check(
      image.readUInt16BE(0) === 0xffd8 &&
        image[2] === 0xff &&
        image.readUInt16BE(image.length - 2) === 0xffd9,
    );
  }
  return {
    name,
    title: text(fields.title),
    clinic: text(fields.clinic, 200),
    lang: choice(fields.lang ?? "ar", "ar", "en"),
    ...(avatar ? { avatar } : {}),
  };
}

export function patientFields(fields: Fields): Omit<Patient, "id" | "code"> {
  const age = fields.age ?? null;
  check(
    age === null ||
      (typeof age === "number" &&
        Number.isInteger(age) &&
        age >= 0 &&
        age <= 130),
  );
  const injury = text(fields.injury, 10);
  if (injury) {
    const time = Date.parse(injury);
    check(
      /^\d{4}-\d{2}-\d{2}$/.test(injury) &&
        Number.isFinite(time) &&
        new Date(time).toISOString().startsWith(injury),
    );
  }
  return {
    name: text(fields.name),
    age,
    sex: choice(fields.sex ?? "", "", "male", "female"),
    side: choice(fields.side, "right", "left", "both"),
    dominant: choice(fields.dominant ?? "", "", "right", "left", "both"),
    diagnosis: text(fields.diagnosis, 500),
    injury,
    notes: text(fields.notes, 5000),
  };
}

function angle(value: unknown) {
  check(
    typeof value === "number" &&
      Number.isFinite(value) &&
      Math.abs(value) <= 360,
  );
  return value;
}

export function readings(input: unknown): Reading[] {
  check(Array.isArray(input) && input.length > 0 && input.length <= 1500);
  return input.map((value) => {
    const item = object(value);
    check(Object.keys(item).length === 6);
    const movement = item.movement;
    check(
      typeof movement === "number" &&
        Number.isInteger(movement) &&
        movement >= 1 &&
        movement <= 44,
    );
    check(item.method !== "pencil" || movement === 11 || movement === 12);
    return {
      movement,
      side: choice(item.side, "right", "left"),
      mode: choice(item.mode, "AROM", "AAROM", "PROM"),
      start: angle(item.start),
      end: angle(item.end),
      method: choice(item.method, "auto", "markers", "pencil"),
    };
  });
}

export async function body(request: Request) {
  const limit = 256 * 1024;
  check(
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ===
      "application/json",
    "invalid",
    415,
  );
  check(
    Number(request.headers.get("content-length") ?? 0) <= limit,
    "invalid",
    413,
  );
  const reader = request.body?.getReader();
  check(reader);
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new ClinicFailure("invalid", 413);
    }
    chunks.push(value);
  }
  try {
    return object(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch {
    throw new ClinicFailure("invalid");
  }
}
