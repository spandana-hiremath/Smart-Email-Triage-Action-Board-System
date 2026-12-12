"use strict";

const express = require("express");
const { createDashboardController } = require("../controllers/dashboard.controller");

function createDashboardRoutes(db) {
  const router = express.Router();
  const controller = createDashboardController(db);
  router.get("/stats", controller.stats);
  router.get("/analytics", controller.analytics);
  return router;
}

module.exports = { createDashboardRoutes };
