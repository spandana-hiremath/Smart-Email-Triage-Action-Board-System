"use strict";

const express = require("express");
const { createTicketController } = require("../controllers/ticket.controller");

function createTicketRoutes(db) {
  const router = express.Router();
  const controller = createTicketController(db);

  router.get("/", controller.list);
  router.get("/agents", controller.agents);
  router.post("/", controller.create);
  router.get("/:id/recommendations", controller.recommendations);
  router.post("/:id/reply-suggestion", controller.replySuggestion);
  router.get("/:id/emails", controller.emails);
  router.get("/:id", controller.get);
  router.patch("/:id/status", controller.status);
  router.patch("/:id/assignment", controller.assignment);
  router.post("/:id/notes", controller.note);
  router.patch("/:id/priority", controller.priority);
  router.patch("/:id/stage", controller.stage);
  router.post("/:id/resolve", controller.resolve);
  return router;
}

module.exports = { createTicketRoutes };
