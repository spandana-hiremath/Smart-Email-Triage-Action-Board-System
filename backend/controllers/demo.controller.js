"use strict";

const demo = require("../services/demo.service");

function createDemoController(db) {
  return {
    status(request, response) {
      response.json({ demo: demo.getDemoDataStatus(db) });
    },
    seed(request, response) {
      response.status(201).json({ demo: demo.seedDemoData(db) });
    },
    remove(request, response) {
      response.json({ demo: demo.removeDemoData(db) });
    }
  };
}

module.exports = { createDemoController };
