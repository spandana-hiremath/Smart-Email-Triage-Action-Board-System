"use strict";

const { getSlaConfig, updateSlaConfig } = require("../services/sla.service");

function createSlaController(db) {
  return {
    list(request, response) {
      response.json({ rules: getSlaConfig(db) });
    },
    update(request, response) {
      response.json({
        rule: updateSlaConfig(db, request.params.urgency, request.body || {})
      });
    }
  };
}

module.exports = { createSlaController };
