"use strict";

const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
const { initializeSchema } = require("./schema");

function createDatabase(databasePath = process.env.DB_PATH) {
  const resolvedPath = databasePath || path.join(__dirname, "..", "data", "smart-triage.sqlite");
  if (resolvedPath !== ":memory:") {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new Database(resolvedPath);
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  if (resolvedPath !== ":memory:") db.pragma("journal_mode = WAL");
  initializeSchema(db);
  return db;
}

module.exports = { createDatabase };
