"use strict";

const express = require("express");
const multer = require("multer");
const { createEmailController } = require("../controllers/email.controller");

function createEmailRoutes(db) {
  const router = express.Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 3 * 1024 * 1024, files: 1 }
  });
  const controller = createEmailController(db);

  router.get("/", controller.list);
  router.post("/", controller.create);
  router.post("/import", upload.single("file"), controller.import);
  router.post("/samples", controller.samples);
  router.get("/:id", controller.get);
  return router;
}

module.exports = { createEmailRoutes };
