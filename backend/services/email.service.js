"use strict";

const { normalizeEmailInput, parsePastedEmail, getBodyHash } = require("../utils/email");
const { findComplaintMatch, normalizeSubject } = require("../utils/similarity");
const { HttpError } = require("../utils/errors");
const { classifyEmail, maxUrgency, supportTypeFor } = require("./classification.service");
const { refreshSlaStatuses, serializeSla } = require("./sla.service");

const THREAD_LOOKBACK_DAYS = 30;
const EMAIL_SELECT = `
  SELECT e.*, t.priority AS ticket_priority,
    t.customer_name AS ticket_customer_name
  FROM emails e
  LEFT JOIN tickets t ON t.id = e.ticket_id
`;

function makePublicId(id) {
  return `TKT-${String(id).padStart(6, "0")}`;
}

function getDemoCustomerName(row) {
  const name = row.customer_name || row.ticket_customer_name;
  if (name) return name;
  if (!row.is_demo) return null;

  const sender = row.sender || row.customer_email || row.sender_email || "";
  const localPart = sender.includes("@") ? sender.slice(0, sender.indexOf("@")) : sender;
  const displayName = localPart
    .replace(/[._+-]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
  return displayName || null;
}

function parseInput(input) {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const raw = input.rawEmail || input.pastedEmail;
    if (typeof raw === "string" && raw.trim()) {
      const parsed = parsePastedEmail(raw);
      return normalizeEmailInput({
        ...input,
        sender: input.sender || parsed.sender,
        subject: input.subject || parsed.subject,
        orderId: input.orderId || parsed.orderId,
        body: input.body || parsed.body
      });
    }
  }
  if (typeof input === "string") {
    const parsed = parsePastedEmail(input);
    return normalizeEmailInput(parsed);
  }
  return normalizeEmailInput(input);
}

function createIngestEmail(db, { isDemo = false } = {}) {
  const getSla = db.prepare("SELECT response_minutes FROM sla_config WHERE urgency = ?");
  const candidates = db.prepare(`
    SELECT
      t.id AS ticket_id, t.public_id, t.category, t.urgency, t.priority, t.status,
      t.workflow_stage, t.sla_due_at, t.created_at AS ticket_created_at,
      th.id AS thread_id, th.order_id,
      e.subject, e.body, e.body_hash
    FROM email_threads th
    JOIN tickets t ON t.id = th.ticket_id
    JOIN emails e ON e.id = (
      SELECT e2.id FROM emails e2
      WHERE e2.thread_id = th.id
      ORDER BY e2.received_at DESC, e2.id DESC LIMIT 1
    )
    WHERE lower(th.sender_email) = ? AND th.updated_at >= ? AND t.is_demo = ?
    ORDER BY th.updated_at DESC
    LIMIT 100
  `);
  const insertThread = db.prepare(`
    INSERT INTO email_threads
      (subject_normalized, sender_email, order_id, category, created_at, updated_at, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertTicket = db.prepare(`
    INSERT INTO tickets
      (thread_id, subject, category, urgency, priority, sentiment, confidence,
       reasoning_tags_json, issue_summary, suggested_action, customer_name, customer_email, order_id,
       status, workflow_stage, sla_due_at, created_at, updated_at, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New', 'New', ?, ?, ?, ?)
  `);
  const insertEmail = db.prepare(`
    INSERT INTO emails
      (thread_id, ticket_id, sender, sender_email, subject, body, received_at,
       category, urgency, sentiment, confidence, reasoning_tags_json, issue_summary,
       suggested_action, customer_name, order_id, body_hash, created_at, processing_status, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertHistory = db.prepare(`
    INSERT INTO ticket_history
      (ticket_id, event_type, description, created_at)
    VALUES (?, ?, ?, ?)
  `);
  const insertEmailActivity = db.prepare(`
    INSERT INTO ticket_history
      (ticket_id, event_type, description, author, created_at)
    VALUES (?, 'email_received', ?, ?, ?)
  `);
  const insertWorkflow = db.prepare(`
    INSERT INTO workflow_history (ticket_id, from_stage, to_stage, actor, created_at)
    VALUES (?, NULL, 'New', 'system', ?)
  `);

  return function ingest(input) {
    const email = parseInput(input);
    const classification = classifyEmail(email);
    const bodyHash = getBodyHash(email.body);
    const normalizedEmail = {
      ...email,
      bodyHash,
      category: classification.category,
      subjectNormalized: normalizeSubject(email.subject)
    };
    const cutoff = new Date(Date.now() - THREAD_LOOKBACK_DAYS * 86400000).toISOString();
    const matched = classification.category === "Spam"
      ? null
      : findComplaintMatch(
        normalizedEmail,
        candidates.all(email.senderEmail, cutoff, isDemo ? 1 : 0)
      );
    const now = new Date().toISOString();

    const write = db.transaction(() => {
      let ticketId;
      let threadId;
      let created = false;
      let urgency = classification.urgency;

      if (matched) {
        ticketId = matched.ticket_id;
        threadId = matched.thread_id;
        urgency = maxUrgency(matched.priority, classification.urgency);
        const slaRule = getSla.get(urgency);
        const dueAt = new Date(
          new Date(matched.ticket_created_at).getTime() + slaRule.response_minutes * 60000
        ).toISOString();

        insertEmail.run(
          threadId, ticketId, email.sender, email.senderEmail, email.subject, email.body,
          email.receivedAt, classification.category, classification.urgency,
          classification.sentiment, classification.confidence,
          JSON.stringify(classification.reasoningTags), classification.issueSummary,
          classification.suggestedAction,
          email.customerName, email.orderId, bodyHash, now,
          classification.category === "Spam" ? "spam_filtered" : "processed",
          isDemo ? 1 : 0
        );
        db.prepare(`
          UPDATE email_threads
          SET updated_at = ?, order_id = COALESCE(order_id, ?)
          WHERE id = ?
        `).run(now, email.orderId, threadId);

        const reopened = ["Resolved", "Closed"].includes(matched.status);
        db.prepare(`
          UPDATE tickets
          SET urgency = ?, priority = ?, sentiment = ?, confidence = ?,
              reasoning_tags_json = ?, issue_summary = ?, suggested_action = ?,
              customer_name = COALESCE(customer_name, ?),
              order_id = COALESCE(order_id, ?), sla_due_at = ?,
              status = CASE WHEN ? THEN 'New' ELSE status END,
              workflow_stage = CASE WHEN ? THEN 'New' ELSE workflow_stage END,
              resolved_at = CASE WHEN ? THEN NULL ELSE resolved_at END,
              updated_at = ?
          WHERE id = ?
        `).run(
          urgency, urgency, classification.sentiment, classification.confidence,
          JSON.stringify(classification.reasoningTags), classification.issueSummary,
          classification.suggestedAction,
          email.customerName, email.orderId, dueAt, reopened ? 1 : 0,
          reopened ? 1 : 0, reopened ? 1 : 0, now, ticketId
        );
        insertEmailActivity.run(
          ticketId, `Customer email received: ${email.subject}`,
          email.sender || email.senderEmail, now
        );
        insertHistory.run(
          ticketId,
          "email_merged",
          matched.exactBody
            ? "Duplicate email recorded in the existing ticket thread."
            : matched.semanticMatch
              ? "Semantically similar duplicate email recorded in the existing ticket thread."
              : "Follow-up email merged into the existing ticket thread.",
          now
        );
        if (reopened) {
          insertHistory.run(
            ticketId, "status_changed",
            `Ticket status changed from ${matched.status} to New after a customer follow-up.`,
            now
          );
          db.prepare(`
            INSERT INTO workflow_history (ticket_id, from_stage, to_stage, actor, created_at)
            VALUES (?, 'Resolved', 'New', 'system', ?)
          `).run(ticketId, now);
          insertHistory.run(ticketId, "ticket_reopened", "Ticket reopened after a customer follow-up.", now);
        }
      } else {
        const slaRule = getSla.get(classification.urgency);
        const dueAt = new Date(
          new Date(email.receivedAt).getTime() + slaRule.response_minutes * 60000
        ).toISOString();
        const thread = insertThread.run(
          normalizedEmail.subjectNormalized, email.senderEmail, email.orderId,
          classification.category, now, now, isDemo ? 1 : 0
        );
        threadId = Number(thread.lastInsertRowid);
        const ticket = insertTicket.run(
          threadId, email.subject, classification.category, classification.urgency,
          classification.urgency, classification.sentiment, classification.confidence,
          JSON.stringify(classification.reasoningTags), classification.issueSummary,
          classification.suggestedAction,
          email.customerName, email.senderEmail, email.orderId, dueAt, now, now,
          isDemo ? 1 : 0
        );
        ticketId = Number(ticket.lastInsertRowid);
        db.prepare("UPDATE tickets SET public_id = ? WHERE id = ?").run(makePublicId(ticketId), ticketId);
        db.prepare("UPDATE email_threads SET ticket_id = ? WHERE id = ?").run(ticketId, threadId);
        insertEmail.run(
          threadId, ticketId, email.sender, email.senderEmail, email.subject, email.body,
          email.receivedAt, classification.category, classification.urgency,
          classification.sentiment, classification.confidence,
          JSON.stringify(classification.reasoningTags), classification.issueSummary,
          classification.suggestedAction,
          email.customerName, email.orderId, bodyHash, now,
          classification.category === "Spam" ? "spam_filtered" : "processed",
          isDemo ? 1 : 0
        );
        insertEmailActivity.run(
          ticketId, `Customer email received: ${email.subject}`,
          email.sender || email.senderEmail, now
        );
        insertWorkflow.run(ticketId, now);
        insertHistory.run(ticketId, "ticket_created", "Ticket created from an incoming email.", now);
        created = true;
      }

      return { ticketId, threadId, created, classification };
    });

    const outcome = write();
    refreshSlaStatuses(db);
    return {
      email: getEmailById(db, db.prepare(`
        SELECT id FROM emails WHERE thread_id = ? ORDER BY id DESC LIMIT 1
      `).get(outcome.threadId).id),
      ticket: getTicketById(db, outcome.ticketId),
      threadId: outcome.threadId,
      created: outcome.created,
      duplicate: Boolean(matched && (matched.exactBody || matched.semanticMatch)),
      duplicateType: matched?.duplicateType || null,
      classification: outcome.classification
    };
  };
}

function serializeEmail(row) {
  if (!row) return null;
  return {
    id: row.id,
    threadId: row.thread_id,
    ticketId: row.ticket_id,
    sender: row.sender,
    senderEmail: row.sender_email,
    subject: row.subject,
    body: row.body,
    receivedAt: row.received_at,
    category: row.category,
    supportType: supportTypeFor(row.category),
    urgency: row.urgency,
    priority: row.ticket_priority || row.urgency,
    sentiment: row.sentiment,
    confidence: row.confidence,
    reasoningTags: JSON.parse(row.reasoning_tags_json),
    issueSummary: row.issue_summary,
    suggestedAction: row.suggested_action,
    customerName: getDemoCustomerName(row),
    orderId: row.order_id,
    processingStatus: row.processing_status || "processed",
    isDemo: Boolean(row.is_demo)
  };
}

function getEmailById(db, id) {
  const row = db.prepare(`${EMAIL_SELECT} WHERE e.id = ?`).get(id);
  return serializeEmail(row);
}

function listEmails(db) {
  return db.prepare(`${EMAIL_SELECT} ORDER BY e.received_at DESC, e.id DESC`)
    .all().map(serializeEmail);
}

function getEmailHistory(db, ticketId) {
  return db.prepare(`${EMAIL_SELECT} WHERE e.ticket_id = ? ORDER BY e.received_at, e.id`)
    .all(ticketId).map(serializeEmail);
}

function serializeTicket(row) {
  if (!row) return null;
  return {
    id: row.id,
    publicId: row.public_id,
    threadId: row.thread_id,
    subject: row.subject,
    category: row.category,
    supportType: supportTypeFor(row.category),
    urgency: row.urgency,
    priority: row.priority,
    sentiment: row.sentiment,
    confidence: row.confidence,
    reasoningTags: JSON.parse(row.reasoning_tags_json),
    issueSummary: row.issue_summary,
    suggestedAction: row.suggested_action,
    customerName: getDemoCustomerName({
      customer_name: row.customer_name,
      is_demo: row.is_demo,
      customer_email: row.customer_email
    }),
    customerEmail: row.customer_email,
    assignedAgent: row.assigned_agent || null,
    orderId: row.order_id,
    status: row.status,
    workflowStage: row.workflow_stage,
    resolutionNote: row.resolution_note,
    isDemo: Boolean(row.is_demo),
    sla: serializeSla(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at
  };
}

function getTicketById(db, id) {
  const row = db.prepare("SELECT * FROM tickets WHERE id = ? OR public_id = ?").get(id, String(id));
  return serializeTicket(row);
}

function requireTicket(db, id) {
  const row = db.prepare("SELECT * FROM tickets WHERE id = ? OR public_id = ?").get(id, String(id));
  if (!row) throw new HttpError(404, "Ticket not found.");
  return row;
}

function listTicketEmails(db, id) {
  requireTicket(db, id);
  return getEmailHistory(db, requireTicket(db, id).id);
}

function importEmails(db, emails) {
  if (!Array.isArray(emails)) throw new HttpError(400, "emails must be an array.");
  if (emails.length < 1 || emails.length > 500) {
    throw new HttpError(400, "Import must contain between 1 and 500 emails.");
  }
  const ingest = createIngestEmail(db);
  const transaction = db.transaction((batch) => batch.map((email) => ingest(email)));
  return transaction(emails);
}

function loadSamples(db, samples) {
  const ingest = createIngestEmail(db, { isDemo: true });
  const results = [];
  for (const sample of samples) {
    const existing = db.prepare(`
      SELECT e.id FROM emails e
      WHERE e.sender_email = ? AND e.subject = ? AND e.body = ?
      LIMIT 1
    `).get(sample.senderEmail || sample.sender, sample.subject, sample.body);
    if (!existing) results.push(ingest(sample));
  }
  return results;
}

function getFullTicket(db, id) {
  const ticketRow = requireTicket(db, id);
  const ticket = serializeTicket(ticketRow);
  ticket.emails = getEmailHistory(db, ticketRow.id);
  ticket.history = db.prepare(`
    SELECT id, event_type AS eventType, field_name AS fieldName,
      old_value AS oldValue, new_value AS newValue, description, author, created_at AS createdAt
    FROM ticket_history WHERE ticket_id = ? ORDER BY created_at, id
  `).all(ticketRow.id);
  ticket.workflowHistory = db.prepare(`
    SELECT from_stage AS fromStage, to_stage AS toStage, actor, created_at AS createdAt
    FROM workflow_history WHERE ticket_id = ? ORDER BY id
  `).all(ticketRow.id);
  return ticket;
}

module.exports = {
  createIngestEmail,
  importEmails,
  loadSamples,
  listEmails,
  getEmailById,
  listTicketEmails,
  serializeTicket,
  getDemoCustomerName,
  getTicketById,
  requireTicket,
  getFullTicket,
  makePublicId
};
