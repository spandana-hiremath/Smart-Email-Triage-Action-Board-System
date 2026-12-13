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
const port = Number(process.env.PORT || 3137);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  db.close();
  throw new Error(`PORT must be an integer between 1 and 65535. Received: ${process.env.PORT}`);
}
const server = app.listen(port, () => {
  console.log(`Smart Email Triage server listening on http://localhost:${port}`);
});
server.on("error", (error) => {
  db.close();
  if (error.code === "EADDRINUSE") {
    console.error(`Cannot start Smart Email Triage: port ${port} is already in use.`);
    console.error("Stop the existing server process, then run npm start again.");
  } else {
    console.error(`Cannot start Smart Email Triage on port ${port}: ${error.message}`);
  }
  process.exitCode = 1;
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
