"use strict";

const { getDashboardStats, getDashboardAnalytics } = require("../services/dashboard.service");

function createDashboardController(db) {
  return {
    stats(request, response) {
      response.json({ stats: getDashboardStats(db) });
    },
    analytics(request, response) {
      response.json({ analytics: getDashboardAnalytics(db) });
    }
  };
}

module.exports = { createDashboardController };
