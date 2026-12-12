"use strict";

const express = require("express");
const { createSlaController } = require("../controllers/sla.controller");

function createSlaRoutes(db) {
  const router = express.Router();
  const controller = createSlaController(db);
  router.get("/", controller.list);
  router.put("/:urgency", controller.update);
  return router;
}

module.exports = { createSlaRoutes };
