"use strict";

const { createDatabase } = require("../database/connection");
const { seedDemoData, removeDemoData } = require("../services/demo.service");

const action = process.argv[2];
if (!["seed", "remove"].includes(action)) {
  console.error("Usage: node backend/scripts/demo-data.js <seed|remove>");
  process.exitCode = 2;
} else {
  const db = createDatabase();
  try {
    const result = action === "seed" ? seedDemoData(db) : removeDemoData(db);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(`Demo data ${action} failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}
