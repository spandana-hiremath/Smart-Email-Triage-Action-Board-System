"use strict";

const path = require("node:path");
const express = require("express");
const { createEmailRoutes } = require("./routes/email.routes");
const { createTicketRoutes } = require("./routes/ticket.routes");
const { createDashboardRoutes } = require("./routes/dashboard.routes");
const { createSlaRoutes } = require("./routes/sla.routes");
const { createDemoRoutes } = require("./routes/demo.routes");
const { errorHandler } = require("./middleware/error-handler");
const { HttpError } = require("./utils/errors");

function createApp(db) {
  const app = express();
  const frontendPath = path.join(__dirname, "..", "frontend");
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (request, response) => {
    response.json({ status: "ok", database: "connected" });
  });
  app.use("/api/emails", createEmailRoutes(db));
  app.use("/api/tickets", createTicketRoutes(db));
  app.use("/api/dashboard", createDashboardRoutes(db));
  app.use("/api/sla", createSlaRoutes(db));
  app.use("/api/demo", createDemoRoutes(db));
  app.use("/api", (request, response, next) => {
    next(new HttpError(404, "API endpoint not found."));
  });
  app.get("/", (request, response) => {
    response.sendFile(path.join(frontendPath, "dashboard.html"));
  });
  app.use(express.static(frontendPath));
  app.use((request, response, next) => {
    next(new HttpError(404, "Page not found."));
  });
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
