"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { initializeSchema } = require("./schema");

function createDatabase(databasePath = process.env.DB_PATH) {
  const resolvedPath = databasePath || path.join(__dirname, "..", "data", "smart-triage.sqlite");
  if (resolvedPath !== ":memory:") {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const sqlite = new DatabaseSync(resolvedPath);
  let transactionDepth = 0;
  let savepointId = 0;

  const db = {
    exec: (sql) => sqlite.exec(sql),
    prepare: (sql) => sqlite.prepare(sql),
    pragma: (sql) => sqlite.exec(`PRAGMA ${sql}`),
    transaction(callback) {
      return (...args) => {
        const outermost = transactionDepth === 0;
        const parentDepth = transactionDepth;
        const savepoint = `triage_sp_${++savepointId}`;
        sqlite.exec(outermost ? "BEGIN IMMEDIATE" : `SAVEPOINT ${savepoint}`);
        transactionDepth = parentDepth + 1;

        try {
          const result = callback(...args);
          sqlite.exec(outermost ? "COMMIT" : `RELEASE SAVEPOINT ${savepoint}`);
          transactionDepth = parentDepth;
          return result;
        } catch (error) {
          transactionDepth = parentDepth;
          sqlite.exec(outermost
            ? "ROLLBACK"
            : `ROLLBACK TO SAVEPOINT ${savepoint}; RELEASE SAVEPOINT ${savepoint}`);
          throw error;
        }
      };
    },
    close: () => sqlite.close()
  };

  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  if (resolvedPath !== ":memory:") db.pragma("journal_mode = WAL");
  initializeSchema(db);
  return db;
}

module.exports = { createDatabase };
