import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

// Both engines enforce the same composite foreign key for patient ownership.
const schema = [
  `CREATE TABLE IF NOT EXISTS rom_private.accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    profile TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    recovery_hash TEXT NOT NULL,
    revision TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS rom_private.logins (
    token_hash TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES rom_private.accounts(id) ON DELETE CASCADE,
    revision TEXT NOT NULL,
    expires_at BIGINT NOT NULL,
    idle_until BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS rom_private.limits (
    bucket TEXT PRIMARY KEY,
    hits INTEGER NOT NULL,
    until_ms BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS rom_private.patients (
    owner_id TEXT NOT NULL REFERENCES rom_private.accounts(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    code TEXT NOT NULL,
    details TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (owner_id, id),
    UNIQUE (owner_id, code)
  )`,
  `CREATE TABLE IF NOT EXISTS rom_private.protocols (
    owner_id TEXT NOT NULL REFERENCES rom_private.accounts(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    rule TEXT NOT NULL,
    PRIMARY KEY (owner_id, id)
  )`,
  `CREATE TABLE IF NOT EXISTS rom_private.visits (
    owner_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    id TEXT NOT NULL,
    measured_at TEXT NOT NULL,
    readings TEXT NOT NULL,
    PRIMARY KEY (owner_id, id),
    FOREIGN KEY (owner_id, patient_id) REFERENCES rom_private.patients(owner_id, id)
  )`,
];

type Query = (
  statement: string,
  values: (string | number)[],
) => Promise<unknown[]>;

type Edit = (query: Query) => Promise<void>;
type Connection = {
  query: Query;
  edit: (owner: string, work: Edit) => Promise<void>;
};
async function openDatabase(): Promise<Connection> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const address = new URL(url);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(
      address.hostname,
    );
    const sql = postgres(url, {
      max: 1,
      prepare: false,
      idle_timeout: 20,
      ssl: local ? false : { rejectUnauthorized: true },
      onnotice: () => {},
    });
    await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(1739920831)`;
      await tx`CREATE SCHEMA IF NOT EXISTS rom_private`;
      await tx`REVOKE ALL ON SCHEMA rom_private FROM PUBLIC`;
      for (const statement of schema) await tx.unsafe(statement);
    });
    return {
      query: async (statement, values) => sql.unsafe(statement, values),
      async edit(owner, work) {
        await sql.begin(async (tx) => {
          await tx`SELECT id FROM rom_private.accounts WHERE id = ${owner} FOR UPDATE`;
          await work(async (statement, values) => tx.unsafe(statement, values));
        });
      },
    };
  }

  const { DatabaseSync } = await import("node:sqlite");
  const file = process.env.ROM_SQLITE_PATH || resolve(".data", "clinic.sqlite");
  if (file !== ":memory:")
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(
    "PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;",
  );
  const localSQL = (statement: string) =>
    statement.replaceAll("rom_private.", "");
  for (const statement of schema) db.exec(localSQL(statement));
  const query: Query = async (statement, values) => {
    const bindings = Object.fromEntries(
      values.map((value, i) => [`$${i + 1}`, value]),
    );
    return db.prepare(localSQL(statement)).all(bindings);
  };
  // All users of this connection must wait for a pending transaction, even
  // across microtasks. BEGIN IMMEDIATE handles other SQLite connections.
  let next = Promise.resolve();
  function serialize<T>(work: () => Promise<T>) {
    const result = next.then(work);
    next = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  return {
    query: (statement, values) => serialize(() => query(statement, values)),
    edit: (_owner, work) =>
      serialize(async () => {
        db.exec("BEGIN IMMEDIATE");
        try {
          await work(query);
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      }),
  };
}

let database: Promise<Connection> | undefined;
function connection() {
  database ??= openDatabase().catch((error) => {
    database = undefined;
    throw error;
  });
  return database;
}

export async function rows<T = Record<string, string>>(
  statement: string,
  ...values: (string | number)[]
) {
  const { query } = await connection();
  return (await query(statement, values)) as T[];
}

export async function editForOwner(
  owner: string,
  work: (run: typeof rows) => Promise<void>,
) {
  const db = await connection();
  return db.edit(owner, (query) =>
    work(
      async <T>(statement: string, ...values: (string | number)[]) =>
        (await query(statement, values)) as T[],
    ),
  );
}
