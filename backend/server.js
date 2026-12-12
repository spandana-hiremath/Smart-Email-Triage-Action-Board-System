"use strict";

const { createDatabase } = require("./database/connection");
const { createApp } = require("./app");
const { refreshSlaStatuses } = require("./services/sla.service");
const { seedDemoData } = require("./services/demo.service");

const db = createDatabase();
const demoData = seedDemoData(db);
if (demoData.seeded) {
  console.log(`Loaded ${demoData.emailCount} fictional sample emails and ${demoData.ticketCount} tickets.`);
}
const app = createApp(db);
const port = Number(process.env.PORT || 3000);
const server = app.listen(port, () => {
  console.log(`Smart Email Triage server listening on http://localhost:${port}`);
});

const slaTimer = setInterval(() => {
  try {
    refreshSlaStatuses(db);
  } catch (error) {
    console.error("SLA status refresh failed:", error);
  }
}, 60_000);
slaTimer.unref();

function shutdown() {
  clearInterval(slaTimer);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
