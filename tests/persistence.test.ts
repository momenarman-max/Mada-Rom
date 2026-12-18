import { test } from "node:test";
import assert from "node:assert/strict";
import {
  databaseFile,
  createFixture,
  reopenFixture,
} from "./support/persistence";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmdirSync,
  unlinkSync,
  existsSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { DatabaseSync, backup } from "node:sqlite";

test("a file-backed clinic survives restart and online backup with consistent, isolated data", async () => {
  mkdirSync(".tools", { recursive: true });
  const folder = mkdtempSync(resolve(".tools", "clinic-test-"));
  const original = join(folder, "new.sqlite");
  const snapshot = join(folder, "snapshot.sqlite");
  function run(
    path: string,
    operation: typeof createFixture | typeof reopenFixture,
  ) {
    const output = execFileSync(
      process.execPath,
      ["--import", "tsx", databaseFile, operation.name],
      {
        encoding: "utf8",
        env: { ...process.env, DATABASE_URL: "", ROM_SQLITE_PATH: path },
        timeout: 30000,
      },
    );
    return JSON.parse(output);
  }
  try {
    const before = run(original, createFixture);
    assert.deepEqual(run(original, reopenFixture), before);
    const db = new DatabaseSync(original, { readOnly: true });
    try {
      assert.equal(
        db.prepare("PRAGMA integrity_check").get()?.integrity_check,
        "ok",
      );
      assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
      await backup(db, snapshot);
    } finally {
      db.close();
    }
    assert.deepEqual(run(snapshot, reopenFixture), before);
  } finally {
    for (const file of [original, snapshot])
      for (const suffix of ["", "-wal", "-shm", "-journal"]) {
        if (existsSync(file + suffix)) unlinkSync(file + suffix);
      }
    rmdirSync(folder);
  }
});
