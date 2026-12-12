"use strict";

const express = require("express");
const { createDemoController } = require("../controllers/demo.controller");

function createDemoRoutes(db) {
  const router = express.Router();
  const controller = createDemoController(db);
  router.get("/", controller.status);
  router.post("/seed", controller.seed);
  router.delete("/", controller.remove);
  return router;
}

module.exports = { createDemoRoutes };
