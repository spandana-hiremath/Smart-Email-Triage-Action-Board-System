"use strict";

const { HttpError } = require("../utils/errors");
const { URGENCY_RANK } = require("./classification.service");

const VALID_URGENCIES = Object.keys(URGENCY_RANK);

function getSlaConfig(db, urgency) {
  if (urgency) return db.prepare("SELECT * FROM sla_config WHERE urgency = ?").get(urgency);
  return db.prepare("SELECT * FROM sla_config ORDER BY response_minutes").all();
}

function updateSlaConfig(db, urgency, values) {
  if (!VALID_URGENCIES.includes(urgency)) throw new HttpError(400, "Invalid urgency.");
  const current = getSlaConfig(db, urgency);
  if (!current) throw new HttpError(404, "SLA configuration not found.");

  const responseMinutes = values.responseMinutes ?? current.response_minutes;
  const warningMinutes = values.warningMinutes ?? current.warning_minutes;
  const escalationMinutes = values.escalationMinutes ?? current.escalation_minutes;
  for (const [field, value, minimum] of [
    ["responseMinutes", responseMinutes, 1],
    ["warningMinutes", warningMinutes, 0],
    ["escalationMinutes", escalationMinutes, 0]
  ]) {
    if (!Number.isInteger(value) || value < minimum || value > 525600) {
      throw new HttpError(400, `${field} must be an integer between ${minimum} and 525600.`);
    }
  }

  db.prepare(`
    UPDATE sla_config
    SET response_minutes = ?, warning_minutes = ?, escalation_minutes = ?, updated_at = ?
    WHERE urgency = ?
  `).run(responseMinutes, warningMinutes, escalationMinutes, new Date().toISOString(), urgency);
  return getSlaConfig(db, urgency);
}

function refreshSlaStatuses(db, now = Date.now()) {
  const tickets = db.prepare(`
    SELECT t.id, t.priority, t.sla_due_at, t.sla_status, t.escalated, s.warning_minutes, s.escalation_minutes
    FROM tickets t
    JOIN sla_config s ON s.urgency = t.priority
    WHERE t.status NOT IN ('Resolved', 'Closed')
  `).all();
  const update = db.prepare(`
    UPDATE tickets SET sla_status = ?, escalated = ?, updated_at = ?
    WHERE id = ?
  `);
  const stamp = new Date(now).toISOString();
  const transaction = db.transaction(() => {
    tickets.forEach((ticket) => {
      const remaining = new Date(ticket.sla_due_at).getTime() - now;
      const status = remaining <= 0
        ? "overdue"
        : remaining <= ticket.warning_minutes * 60000
          ? "approaching"
          : "on_track";
      const escalated = remaining <= -(ticket.escalation_minutes * 60000) ? 1 : 0;
      if (ticket.sla_status !== status || ticket.escalated !== escalated) {
        update.run(status, escalated, stamp, ticket.id);
      }
    });
  });
  transaction();
}

function serializeSla(ticket, now = Date.now()) {
  const dueAt = new Date(ticket.sla_due_at).getTime();
  const remainingMs = Math.max(0, dueAt - now);
  return {
    deadline: ticket.sla_due_at,
    status: ticket.sla_status,
    remainingMs: dueAt - now,
    overdue: ticket.sla_status === "overdue",
    escalated: Boolean(ticket.escalated)
  };
}

module.exports = {
  getSlaConfig,
  updateSlaConfig,
  refreshSlaStatuses,
  serializeSla
};
