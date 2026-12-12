"use strict";

const { HttpError } = require("../utils/errors");
const { EMAIL_PATTERN } = require("../utils/email");
const { classifyEmail, URGENCY_RANK } = require("./classification.service");
const { getSlaConfig, refreshSlaStatuses } = require("./sla.service");
const { getTicketInsights } = require("./insights.service");
const {
  getFullTicket,
  getTicketById,
  requireTicket,
  makePublicId,
  serializeTicket
} = require("./email.service");

const CATEGORIES = [
  "Payment", "Shopping", "Orders", "Delivery", "Refunds",
  "Account Issues", "Technical Support", "General Enquiries", "Spam"
];
const URGENCIES = Object.keys(URGENCY_RANK);
const STAGES = ["New", "Draft Ready", "Ticket Created", "Resolved"];
const STATUSES = ["New", "Open", "In Progress", "Pending", "Resolved", "Escalated"];
const STATUS_TO_STAGE = {
  New: "New",
  Open: "New",
  "In Progress": "Ticket Created",
  Pending: "Draft Ready",
  Resolved: "Resolved",
  Escalated: "Ticket Created"
};
const STAGE_TO_STATUS = {
  New: "Open",
  "Draft Ready": "Pending",
  "Ticket Created": "In Progress",
  Resolved: "Resolved"
};

function validateTicketId(db, id) {
  return requireTicket(db, id);
}

function listTickets(db, filters = {}) {
  refreshSlaStatuses(db);
  const clauses = [];
  const values = [];
  if (filters.stage) {
    if (!STAGES.includes(filters.stage)) throw new HttpError(400, "Invalid workflow stage.");
    clauses.push("workflow_stage = ?");
    values.push(filters.stage);
  }
  if (filters.status) {
    if (!STATUSES.includes(filters.status)) throw new HttpError(400, "Invalid ticket status.");
    clauses.push("status = ?");
    values.push(filters.status);
  }
  if (filters.priority) {
    if (!URGENCIES.includes(filters.priority)) throw new HttpError(400, "Invalid priority.");
    clauses.push("priority = ?");
    values.push(filters.priority);
  }
  if (filters.category) {
    if (!CATEGORIES.includes(filters.category)) throw new HttpError(400, "Invalid category.");
    clauses.push("category = ?");
    values.push(filters.category);
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db.prepare(`
    SELECT * FROM tickets ${where}
    ORDER BY CASE priority
      WHEN 'Critical' THEN 4 WHEN 'High' THEN 3 WHEN 'Medium' THEN 2 ELSE 1 END DESC,
      created_at DESC
  `).all(...values);
  return rows.map(serializeTicket);
}

function addHistory(db, ticketId, eventType, fieldName, oldValue, newValue, description, now) {
  db.prepare(`
    INSERT INTO ticket_history
      (ticket_id, event_type, field_name, old_value, new_value, description, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(ticketId, eventType, fieldName, oldValue, newValue, description, now);
}

function createTicket(db, input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpError(400, "Ticket payload must be an object.");
  }
  const subject = String(input.subject || "").trim();
  const issueSummary = String(input.issueSummary || input.summary || input.body || "").trim();
  const customerEmail = String(input.customerEmail || input.senderEmail || "").trim().toLowerCase();
  const customerName = String(input.customerName || "").trim() || null;
  const orderId = String(input.orderId || "").trim() || null;
  const assignedAgent = String(input.assignedAgent || "").trim() || null;
  if (!subject || subject.length > 1000) throw new HttpError(400, "subject is required and must be at most 1000 characters.");
  if (!issueSummary || issueSummary.length > 10000) throw new HttpError(400, "issueSummary is required and must be at most 10000 characters.");
  if (!EMAIL_PATTERN.test(customerEmail)) throw new HttpError(400, "customerEmail must be a valid email address.");
  if (assignedAgent && assignedAgent.length > 100) throw new HttpError(400, "assignedAgent must be at most 100 characters.");

  const inferred = classifyEmail({ subject, body: issueSummary });
  const category = input.category || inferred.category;
  const priority = input.priority || input.urgency || inferred.urgency;
  const sentiment = input.sentiment || inferred.sentiment;
  if (!CATEGORIES.includes(category)) throw new HttpError(400, "Invalid category.");
  if (!URGENCIES.includes(priority)) throw new HttpError(400, "Invalid priority.");
  if (!["Positive", "Neutral", "Negative", "Frustrated"].includes(sentiment)) {
    throw new HttpError(400, "Invalid sentiment.");
  }

  const now = new Date().toISOString();
  const config = getSlaConfig(db, priority);
  const dueAt = new Date(Date.now() + config.response_minutes * 60000).toISOString();
  const tags = Array.isArray(input.reasoningTags) ? input.reasoningTags : inferred.reasoningTags;

  const create = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO tickets
        (subject, category, urgency, priority, sentiment, confidence,
         reasoning_tags_json, issue_summary, suggested_action, customer_name, customer_email, order_id,
         assigned_agent, status, workflow_stage, sla_due_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', 'New', ?, ?, ?)
    `).run(
      subject, category, priority, priority, sentiment,
      Number.isFinite(input.confidence) ? Math.min(1, Math.max(0, input.confidence)) : inferred.confidence,
      JSON.stringify(tags), issueSummary, input.suggestedAction || inferred.suggestedAction,
      customerName, customerEmail, orderId,
      assignedAgent, dueAt, now, now
    );
    const id = Number(result.lastInsertRowid);
    db.prepare("UPDATE tickets SET public_id = ? WHERE id = ?").run(makePublicId(id), id);
    db.prepare(`
      INSERT INTO ticket_history (ticket_id, event_type, description, created_at)
      VALUES (?, 'ticket_created', 'Ticket created manually.', ?)
    `).run(id, now);
    db.prepare(`
      INSERT INTO workflow_history (ticket_id, from_stage, to_stage, actor, created_at)
      VALUES (?, NULL, 'New', ?, ?)
    `).run(id, String(input.actor || "user").slice(0, 100), now);
    return id;
  });

  const id = create();
  refreshSlaStatuses(db);
  return getFullTicket(db, id);
}

function updatePriority(db, id, priority, actor = "user") {
  if (!URGENCIES.includes(priority)) throw new HttpError(400, "Invalid priority.");
  const ticket = validateTicketId(db, id);
  const oldPriority = ticket.priority;
  if (oldPriority === priority) return getFullTicket(db, ticket.id);

  const config = getSlaConfig(db, priority);
  const dueAt = new Date(
    new Date(ticket.created_at).getTime() + config.response_minutes * 60000
  ).toISOString();
  const now = new Date().toISOString();
  const update = db.transaction(() => {
    db.prepare(`
      UPDATE tickets
      SET priority = ?, urgency = ?, sla_due_at = ?, updated_at = ?
      WHERE id = ?
    `).run(priority, priority, dueAt, now, ticket.id);
    addHistory(
      db, ticket.id, "priority_changed", "priority", oldPriority, priority,
      `Priority changed from ${oldPriority} to ${priority}.`, now
    );
    db.prepare(`
      INSERT INTO ticket_history (ticket_id, event_type, description, created_at)
      VALUES (?, 'priority_actor', ?, ?)
    `).run(ticket.id, `Updated by ${String(actor).slice(0, 100)}.`, now);
  });
  update();
  refreshSlaStatuses(db);
  return getFullTicket(db, ticket.id);
}

function updateStage(db, id, stage, actor = "user", resolutionNote = "") {
  if (!STAGES.includes(stage)) throw new HttpError(400, "Invalid workflow stage.");
  const ticket = validateTicketId(db, id);
  if (typeof resolutionNote !== "string" || resolutionNote.length > 5000) {
    throw new HttpError(400, "resolutionNote must be a string of at most 5000 characters.");
  }
  const oldStage = ticket.workflow_stage;
  if (oldStage === stage) return getFullTicket(db, ticket.id);
  const now = new Date().toISOString();
  const status = STAGE_TO_STATUS[stage];

  const update = db.transaction(() => {
    db.prepare(`
      UPDATE tickets
      SET workflow_stage = ?, status = ?, resolved_at = ?, resolution_note =
        CASE WHEN ? = '' THEN resolution_note ELSE ? END, updated_at = ?
      WHERE id = ?
    `).run(
      stage, status, stage === "Resolved" ? now : null,
      resolutionNote, resolutionNote, now, ticket.id
    );
    db.prepare(`
      INSERT INTO workflow_history (ticket_id, from_stage, to_stage, actor, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(ticket.id, oldStage, stage, String(actor).slice(0, 100), now);
    addHistory(
      db, ticket.id, "workflow_stage_changed", "workflow_stage", oldStage, stage,
      `Workflow stage changed from ${oldStage} to ${stage}.`, now
    );
  });
  update();
  refreshSlaStatuses(db);
  return getFullTicket(db, ticket.id);
}

function updateStatus(db, id, status, actor = "user", resolutionNote = "") {
  if (!STATUSES.includes(status)) throw new HttpError(400, "Invalid ticket status.");
  refreshSlaStatuses(db);
  let ticket = validateTicketId(db, id);
  if (status === "Escalated" && !ticket.escalated) {
    throw new HttpError(400, "Escalated status requires an SLA breach that has reached its escalation threshold.");
  }
  const stage = STATUS_TO_STAGE[status];
  if (ticket.workflow_stage !== stage) {
    updateStage(db, id, stage, actor, resolutionNote);
    ticket = validateTicketId(db, id);
  }
  if (ticket.status !== status) {
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE tickets
      SET status = ?, resolved_at = ?, updated_at = ?
      WHERE id = ?
    `).run(status, status === "Resolved" ? (ticket.resolved_at || now) : null, now, ticket.id);
    addHistory(
      db, ticket.id, "status_changed", "status", ticket.status, status,
      `Ticket status changed from ${ticket.status} to ${status}.`, now
    );
  }
  refreshSlaStatuses(db);
  return getFullTicket(db, ticket.id);
}

function resolveTicket(db, id, actor = "user", resolutionNote = "") {
  return updateStage(db, id, "Resolved", actor, resolutionNote);
}

function getTicket(db, id) {
  refreshSlaStatuses(db);
  const ticket = getTicketById(db, id);
  if (!ticket) throw new HttpError(404, "Ticket not found.");
  const fullTicket = getFullTicket(db, ticket.id);
  return { ...fullTicket, ...getTicketInsights(db, ticket.id) };
}

module.exports = {
  listTickets,
  createTicket,
  updatePriority,
  updateStage,
  updateStatus,
  resolveTicket,
  getTicket
};
