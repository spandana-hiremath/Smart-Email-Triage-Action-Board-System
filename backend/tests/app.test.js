"use strict";

const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../app");
const { createDatabase } = require("../database/connection");
const { refreshSlaStatuses } = require("../services/sla.service");
const {
  createIngestEmail,
  getEmailById,
  getTicketById
} = require("../services/email.service");
const classifier = require("../../frontend/js/email-classifier");
const { TICKETS } = require("../services/demo.service");

const servers = [];
const databases = [];
const temporaryDirectories = [];

after(async () => {
  await Promise.all(servers.map((server) =>
    new Promise((resolve) => server.close(resolve))
  ));
  databases.forEach((db) => db.close());
  temporaryDirectories.forEach((directory) =>
    fs.rmSync(directory, { recursive: true, force: true })
  );
});

async function startTestApp(databasePath = ":memory:") {
  const db = createDatabase(databasePath);
  const server = createApp(db).listen(0, "127.0.0.1");
  databases.push(db);
  servers.push(server);
  await once(server, "listening");
  return {
    db,
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`
  };
}

async function jsonRequest(baseUrl, route, method = "GET", body) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const payload = await response.json();
  return { response, payload };
}

function email(senderEmail, subject, body, extra = {}) {
  return { senderEmail, sender: senderEmail, subject, body, ...extra };
}

test("classification distinguishes the eight support categories and assigns realistic sample priorities", () => {
  const invoice = classifier.classifyEmail({
    subject: "Invoice PDF is missing the tax breakdown",
    body: "I downloaded my invoice and need a corrected tax breakdown when convenient."
  });
  assert.equal(invoice.category, "General Enquiries");
  assert.equal(invoice.urgency, "Low");

  const sampleCategories = classifier.SAMPLE_EMAILS.map((sample) =>
    classifier.classifyEmail(sample).category
  );
  assert.deepEqual(sampleCategories, [
    "Technical Support",
    "Refunds",
    "General Enquiries",
    "Spam",
    "General Enquiries"
  ]);
  assert.equal(classifier.classifyEmail({ subject: "App crashes", body: "It crashes every time." }).supportType, "Bug Reports");
  assert.equal(classifier.classifyEmail({ subject: "Refund request", body: "Please refund my order." }).supportType, "Refund Requests");
  assert.equal(classifier.classifyEmail({ subject: "Where is my receipt?", body: "Could you help me find it?" }).supportType, "General Inquiries");
  assert.equal(classifier.classifyEmail(classifier.SAMPLE_EMAILS[3]).supportType, "Spam");

  const categoryCounts = {};
  const names = new Set();
  const addresses = new Set();
  const priorities = new Set();
  TICKETS.forEach((sample) => {
    const result = classifier.classifyEmail(sample);
    categoryCounts[result.category] = (categoryCounts[result.category] || 0) + 1;
    names.add(sample.customerName);
    addresses.add(sample.senderEmail);
    priorities.add(result.urgency);
    assert.ok(result.suggestedAction);
  });
  assert.equal(TICKETS.length, 30);
  assert.equal(names.size, 30);
  assert.equal(addresses.size, 30);
  assert.deepEqual(categoryCounts, {
    Payment: 4,
    Shopping: 5,
    Orders: 3,
    Delivery: 4,
    Refunds: 4,
    "Account Issues": 3,
    "Technical Support": 4,
    "General Enquiries": 3
  });
  assert.deepEqual(priorities, new Set(["Critical", "High", "Medium", "Low"]));
});

test("health and all seven persistent schema tables are initialized", async () => {
  const { db, baseUrl } = await startTestApp();
  const { response, payload } = await jsonRequest(baseUrl, "/api/health");
  assert.equal(response.status, 200);
  assert.deepEqual(payload, { status: "ok", database: "connected" });

  const tables = db.prepare(`
    SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name
  `).all()
    .map((row) => row.name)
    .filter((name) => name !== "sqlite_sequence");
  assert.deepEqual(tables, [
    "demo_batches",
    "email_threads",
    "emails",
    "sla_config",
    "ticket_history",
    "tickets",
    "workflow_history"
  ]);
  assert.equal(db.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
  assert.ok(db.prepare("PRAGMA table_info(emails)").all().some((column) => column.name === "suggested_action"));
});

test("known earlier sample records are marked demo without changing their content", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "triage-legacy-demo-"));
  temporaryDirectories.push(directory);
  const databasePath = path.join(directory, "legacy.sqlite");
  const original = {
    sender: "maya.patel@example.com",
    senderEmail: "maya.patel@example.com",
    subject: "Production checkout crashes with a 500 error",
    body: "A previously loaded fictional test message."
  };
  const firstDb = createDatabase(databasePath);
  createIngestEmail(firstDb)(original);
  firstDb.close();

  const migrated = createDatabase(databasePath);
  const stored = migrated.prepare("SELECT body, is_demo FROM emails").get();
  assert.equal(stored.body, original.body);
  assert.equal(stored.is_demo, 1);
  const demoEmail = getEmailById(migrated, 1);
  assert.equal(demoEmail.customerName, "Maya Patel");
  const demoTicket = getTicketById(migrated, 1);
  assert.equal(demoEmail.priority, demoTicket.priority);
  assert.equal(demoTicket.customerName, "Maya Patel");
  assert.equal(migrated.prepare("SELECT COUNT(*) AS count FROM tickets WHERE is_demo = 1").get().count, 1);
  assert.equal(migrated.prepare("SELECT COUNT(*) AS count FROM demo_batches WHERE batch_key = 'legacy-demo-v1'").get().count, 1);
  migrated.close();
});

test("judge demo seed is idempotent, demonstrates smart features and removes only tagged records", async () => {
  const { db, baseUrl } = await startTestApp();
  const personal = await jsonRequest(baseUrl, "/api/emails", "POST", email(
    "judge@example.test",
    "My existing support request",
    "Please help me understand my account settings."
  ));
  assert.equal(personal.response.status, 201);

  const firstSeed = await jsonRequest(baseUrl, "/api/demo/seed", "POST", {});
  assert.equal(firstSeed.response.status, 201);
  assert.equal(firstSeed.payload.demo.seeded, true);
  assert.equal(firstSeed.payload.demo.emailCount, 30);
  assert.equal(firstSeed.payload.demo.ticketCount, 30);

  const secondSeed = await jsonRequest(baseUrl, "/api/demo/seed", "POST", {});
  assert.equal(secondSeed.payload.demo.seeded, false);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM emails").get().count, 31);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM tickets").get().count, 31);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM emails WHERE is_demo = 1").get().count, 30);
  const demoEmails = (await jsonRequest(baseUrl, "/api/emails")).payload.emails
    .filter((item) => item.isDemo);
  assert.equal(demoEmails.length, 30);
  assert.ok(demoEmails.every((item) =>
    item.customerName && item.priority && item.urgency && item.processingStatus
  ));
  const demoAgents = new Set((await jsonRequest(baseUrl, "/api/tickets")).payload.tickets
    .filter((ticket) => ticket.isDemo)
    .map((ticket) => ticket.assignedAgent));
  assert.deepEqual(demoAgents, new Set([
    "Alex Johnson", "Sarah Williams", "David Miller", "Emma Wilson"
  ]));
  const demoEmail = demoEmails
    .find((item) => item.senderEmail === "elena.fischer@example.test");
  assert.equal(demoEmail.isDemo, true);
  assert.equal(demoEmail.processingStatus, "processed");

  const sameSenderRealMessage = await jsonRequest(baseUrl, "/api/emails", "POST", email(
    "elena.fischer@example.test",
    "A separate real-world follow-up",
    "I have a new, unrelated question about my account preferences."
  ));
  assert.equal(sameSenderRealMessage.response.status, 201);
  assert.notEqual(sameSenderRealMessage.payload.ticket.id, demoEmail.ticketId);
  assert.equal(sameSenderRealMessage.payload.ticket.isDemo, false);

  const tickets = (await jsonRequest(baseUrl, "/api/tickets")).payload.tickets;
  assert.equal(tickets.filter((ticket) => ticket.isDemo).length, 30);
  assert.ok(tickets.filter((ticket) => ticket.isDemo).every((ticket) => ticket.assignedAgent));
  assert.deepEqual(new Set(tickets.filter((ticket) => ticket.isDemo).map((ticket) => ticket.status)), new Set([
    "New", "In Progress", "Waiting for Customer", "Resolved", "Closed"
  ]));
  assert.ok(tickets.some((ticket) => ticket.isDemo && ticket.sla.status === "on_track"));
  assert.ok(tickets.some((ticket) => ticket.isDemo && ticket.sla.status === "approaching"));
  assert.ok(tickets.some((ticket) => ticket.isDemo && ticket.sla.status === "overdue" && !ticket.sla.escalated));
  assert.ok(tickets.some((ticket) => ticket.isDemo && ticket.sla.escalated));
  const escalationTicket = tickets.find((ticket) => ticket.isDemo && ticket.sla.escalated);
  const escalationDetails = (await jsonRequest(
    baseUrl, `/api/tickets/${escalationTicket.publicId}`
  )).payload.ticket;
  assert.equal(escalationDetails.escalationRecommendation.level, "immediate");

  const historyTicket = tickets.find((ticket) =>
    ticket.customerEmail === "elena.fischer@example.test" && ticket.isDemo
  );
  const historyDetails = (await jsonRequest(baseUrl, `/api/tickets/${historyTicket.publicId}`)).payload.ticket;
  assert.equal(historyDetails.emails.length, 1);
  assert.ok(historyDetails.history.length >= 2);
  assert.equal(historyDetails.workflowHistory.length, 2);

  const sampleTicket = tickets.find((ticket) => ticket.customerEmail === "isaac.romero@example.test");
  const sampleDetails = (await jsonRequest(baseUrl, `/api/tickets/${sampleTicket.publicId}`)).payload.ticket;
  assert.equal(sampleDetails.category, "Technical Support");
  assert.ok(sampleDetails.suggestedAction);
  const reply = (await jsonRequest(
    baseUrl, `/api/tickets/${sampleTicket.publicId}/reply-suggestion`, "POST", {}
  )).payload;
  assert.equal(reply.mode, "local-rule-based");
  assert.match(reply.suggestion, /Mobile application crashes/);

  const stats = (await jsonRequest(baseUrl, "/api/dashboard/stats")).payload.stats;
  assert.equal(stats.totalEmails, 32);
  assert.equal(stats.totalTickets, 32);
  assert.ok(stats.escalatedTickets >= 1);
  assert.ok(stats.slaCompliance.percentage >= 0 && stats.slaCompliance.percentage <= 100);
  assert.ok(stats.priorityDistribution.length >= 3);
  assert.ok(stats.sentimentDistribution.length >= 3);
  assert.equal(stats.emailCategoryDistribution.length, 9);
  assert.equal(stats.categoryCounts.Payment, 4);
  assert.equal(stats.categoryCounts.Shopping, 5);
  assert.equal(stats.highPriorityEmails, db.prepare(`
    SELECT COUNT(*) AS count FROM emails e LEFT JOIN tickets t ON t.id = e.ticket_id
    WHERE COALESCE(t.priority, e.urgency) IN ('Critical', 'High')
  `).get().count);
  assert.ok(stats.recentActivity.some((item) => item.isDemo));
  assert.ok(stats.recentActivity.filter((item) => item.isDemo)
    .every((item) => item.customerName && !item.customerName.includes("@")));

  const removed = await jsonRequest(baseUrl, "/api/demo", "DELETE");
  assert.equal(removed.payload.demo.emailCount, 30);
  assert.equal(removed.payload.demo.ticketCount, 30);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM emails").get().count, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM tickets").get().count, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM emails WHERE is_demo = 1").get().count, 0);
});

test("email submission classifies, persists, creates a ticket and updates dashboard stats", async () => {
  const { db, baseUrl } = await startTestApp();
  const submitted = await jsonRequest(baseUrl, "/api/emails", "POST", email(
    "riley@example.test",
    "Checkout is down",
    "Our production checkout is down for all users. Please investigate immediately.",
    { orderId: "ORD-1001" }
  ));

  assert.equal(submitted.response.status, 201);
  assert.equal(submitted.payload.classification.category, "Technical Support");
  assert.equal(submitted.payload.classification.urgency, "Critical");
  assert.equal(submitted.payload.classification.sentiment, "Negative");
  assert.equal(submitted.payload.ticket.workflowStage, "New");
  assert.ok(submitted.payload.classification.suggestedAction);
  assert.equal(submitted.payload.ticket.suggestedAction, submitted.payload.classification.suggestedAction);
  assert.ok(submitted.payload.ticket.sla.deadline);
  assert.ok(submitted.payload.ticket.sla.remainingMs > 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM emails").get().count, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM tickets").get().count, 1);

  const { payload: stats } = await jsonRequest(baseUrl, "/api/dashboard/stats");
  assert.equal(stats.stats.totalEmails, 1);
  assert.equal(stats.stats.totalTickets, 1);
  assert.equal(stats.stats.urgentTickets, 1);
  assert.equal(stats.stats.highPriorityEmails, 1);
  assert.equal(stats.stats.pendingTickets, 1);

  const { payload: list } = await jsonRequest(baseUrl, "/api/emails");
  assert.equal(list.emails[0].orderId, "ORD-1001");
});

test("manual email intake validates fields, saves duplicates, and attaches follow-ups", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "triage-manual-email-"));
  temporaryDirectories.push(directory);
  const databasePath = path.join(directory, "manual.sqlite");
  const { db, server, baseUrl } = await startTestApp(databasePath);
  const invalid = await jsonRequest(baseUrl, "/api/emails", "POST", {
    customerName: "Dana Brooks",
    sender: "Dana Brooks",
    senderEmail: "not-an-address",
    subject: "Refund status",
    body: "Please check the refund for order ORD-77182."
  });
  assert.equal(invalid.response.status, 400);

  const missingMessage = await jsonRequest(baseUrl, "/api/emails", "POST", {
    customerName: "Dana Brooks",
    sender: "Dana Brooks",
    senderEmail: "dana.brooks@example.test",
    subject: "Refund status",
    body: " "
  });
  assert.equal(missingMessage.response.status, 400);

  const first = await jsonRequest(baseUrl, "/api/emails", "POST", {
    customerName: "Dana Brooks",
    sender: "Dana Brooks",
    senderEmail: "dana.brooks@example.test",
    subject: "Refund status for order ORD-77182",
    body: "Hello, I returned my order ORD-77182 last week and the refund has not appeared. Please check the refund status and let me know when it will arrive."
  });
  assert.equal(first.response.status, 201);
  assert.equal(first.payload.classification.category, "Refunds");
  assert.equal(first.payload.classification.supportType, "Refund Requests");
  assert.equal(first.payload.email.supportType, "Refund Requests");
  assert.equal(first.payload.email.customerName, "Dana Brooks");
  assert.equal(first.payload.email.orderId, "ORD-77182");
  assert.equal(first.payload.email.processingStatus, "processed");
  assert.ok(first.payload.email.issueSummary);
  assert.ok(first.payload.classification.suggestedAction);
  const ticketId = first.payload.ticket.publicId;

  const duplicate = await jsonRequest(baseUrl, "/api/emails", "POST", {
    customerName: "Dana Brooks",
    sender: "Dana Brooks",
    senderEmail: "dana.brooks@example.test",
    subject: "Refund status for order ORD-77182",
    body: "Hello, I returned my order ORD-77182 last week and the refund has not appeared. Please check the refund status and let me know when it will arrive."
  });
  assert.equal(duplicate.response.status, 200);
  assert.equal(duplicate.payload.duplicate, true);
  assert.equal(duplicate.payload.ticket.publicId, ticketId);

  const followup = await jsonRequest(baseUrl, "/api/emails", "POST", {
    customerName: "Dana Brooks",
    sender: "Dana Brooks",
    senderEmail: "dana.brooks@example.test",
    subject: "Re: Refund status for order ORD-77182",
    body: "I am following up about my refund for order ORD-77182. It still has not arrived; could you share an update?"
  });
  assert.equal(followup.response.status, 200);
  assert.equal(followup.payload.duplicate, false);
  assert.equal(followup.payload.ticket.publicId, ticketId);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM emails").get().count, 3);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM tickets").get().count, 1);

  const storedEmails = (await jsonRequest(baseUrl, "/api/emails")).payload.emails;
  assert.equal(storedEmails.filter((item) => item.senderEmail === "dana.brooks@example.test").length, 3);
  const ticket = (await jsonRequest(baseUrl, `/api/tickets/${ticketId}`)).payload.ticket;
  assert.equal(ticket.emails.length, 3);
  assert.ok(ticket.history.some((entry) => entry.eventType === "email_merged"));
  const stats = (await jsonRequest(baseUrl, "/api/dashboard/stats")).payload.stats;
  assert.equal(stats.totalEmails, 3);
  assert.equal(stats.totalTickets, 1);
  assert.equal(stats.categoryCounts.Refunds, 3);

  await new Promise((resolve) => server.close(resolve));
  servers.splice(servers.indexOf(server), 1);
  db.close();
  databases.splice(databases.indexOf(db), 1);
  const reopened = createDatabase(databasePath);
  databases.push(reopened);
  assert.equal(reopened.prepare("SELECT COUNT(*) AS count FROM emails").get().count, 3);
  assert.equal(reopened.prepare("SELECT COUNT(*) AS count FROM tickets").get().count, 1);
  const persistedEmail = reopened.prepare(`
    SELECT customer_name, order_id FROM emails
    WHERE sender_email = 'dana.brooks@example.test'
    ORDER BY id DESC LIMIT 1
  `).get();
  assert.equal(persistedEmail.customer_name, "Dana Brooks");
  assert.equal(persistedEmail.order_id, "ORD-77182");
});

test("exact duplicates and follow-ups merge into the original ticket", async () => {
  const { db, baseUrl } = await startTestApp();
  const first = await jsonRequest(baseUrl, "/api/emails", "POST", email(
    "casey@example.test",
    "Payment form fails during checkout",
    "The checkout payment form crashes after I select my card."
  ));
  assert.equal(first.response.status, 201);

  const duplicate = await jsonRequest(baseUrl, "/api/emails", "POST", email(
    "casey@example.test",
    "Payment form fails during checkout",
    "The checkout payment form crashes after I select my card."
  ));
  assert.equal(duplicate.response.status, 200);
  assert.equal(duplicate.payload.duplicate, true);
  assert.equal(duplicate.payload.ticket.publicId, first.payload.ticket.publicId);

  const closed = await jsonRequest(
    baseUrl, `/api/tickets/${first.payload.ticket.publicId}/status`, "PATCH", { status: "Closed" }
  );
  assert.equal(closed.payload.ticket.status, "Closed");

  const followup = await jsonRequest(baseUrl, "/api/emails", "POST", email(
    "casey@example.test",
    "Re: Payment form fails during checkout",
    "The payment form still crashes when I submit my card."
  ));
  assert.equal(followup.response.status, 200);
  assert.equal(followup.payload.ticket.publicId, first.payload.ticket.publicId);
  assert.equal(followup.payload.ticket.status, "New");
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM tickets").get().count, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM emails").get().count, 3);
  const reopened = (await jsonRequest(
    baseUrl, `/api/tickets/${first.payload.ticket.publicId}`
  )).payload.ticket;
  assert.ok(reopened.history.some((entry) => entry.eventType === "ticket_reopened"));
  assert.ok(reopened.history.some((entry) => /Closed to New/.test(entry.description)));
});

test("ticket status, priority, resolution note, reply suggestion and recommendations work", async () => {
  const { baseUrl } = await startTestApp();
  const original = await jsonRequest(baseUrl, "/api/emails", "POST", email(
    "original@example.test",
    "Mobile app crashes on sign in",
    "The mobile app crashes when I sign in and returns an error."
  ));
  const ticketId = original.payload.ticket.publicId;

  const progress = await jsonRequest(baseUrl, `/api/tickets/${ticketId}/status`, "PATCH", {
    status: "In Progress"
  });
  assert.equal(progress.response.status, 200);
  assert.equal(progress.payload.ticket.workflowStage, "Ticket Created");

  const pending = await jsonRequest(baseUrl, `/api/tickets/${ticketId}/status`, "PATCH", {
    status: "Waiting for Customer"
  });
  assert.equal(pending.response.status, 200);
  assert.equal(pending.payload.ticket.status, "Waiting for Customer");
  assert.equal(pending.payload.ticket.workflowStage, "Draft Ready");

  const invalidStatus = await jsonRequest(baseUrl, `/api/tickets/${ticketId}/status`, "PATCH", {
    status: "Open"
  });
  assert.equal(invalidStatus.response.status, 400);

  const backInProgress = await jsonRequest(baseUrl, `/api/tickets/${ticketId}/status`, "PATCH", {
    status: "In Progress"
  });
  assert.equal(backInProgress.payload.ticket.workflowStage, "Ticket Created");

  const priority = await jsonRequest(baseUrl, `/api/tickets/${ticketId}/priority`, "PATCH", {
    priority: "High"
  });
  assert.equal(priority.payload.ticket.priority, "High");
  assert.ok(priority.payload.ticket.sla.deadline);

  const resolved = await jsonRequest(baseUrl, `/api/tickets/${ticketId}/resolve`, "POST", {
    resolutionNote: "Cleared the stored session token and verified a fresh login."
  });
  assert.equal(resolved.payload.ticket.status, "Resolved");
  assert.equal(resolved.payload.ticket.resolutionNote, "Cleared the stored session token and verified a fresh login.");

  const similar = await jsonRequest(baseUrl, "/api/emails", "POST", email(
    "new-customer@example.test",
    "Mobile app crashes during sign in",
    "The mobile app crashes whenever I sign in."
  ));
  const ticket = await jsonRequest(baseUrl, `/api/tickets/${similar.payload.ticket.publicId}`);
  assert.equal(ticket.payload.ticket.frustrationRisk.level, "low");
  assert.ok(ticket.payload.ticket.recommendations.length > 0);
  assert.match(ticket.payload.ticket.recommendations[0].resolution, /stored session token/);

  const suggestion = await jsonRequest(
    baseUrl,
    `/api/tickets/${similar.payload.ticket.publicId}/reply-suggestion`,
    "POST",
    {}
  );
  assert.equal(suggestion.payload.mode, "local-rule-based");
  assert.match(suggestion.payload.disclaimer, /not AI-generated/);
  assert.match(suggestion.payload.suggestion, /mobile app/i);
});

test("ticket assignment, lifecycle statuses, internal notes, activity and dashboard persist", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "triage-ticket-management-"));
  temporaryDirectories.push(directory);
  const databasePath = path.join(directory, "tickets.sqlite");
  const { db, server, baseUrl } = await startTestApp(databasePath);
  const created = await jsonRequest(baseUrl, "/api/emails", "POST", email(
    "ticket-owner@example.test",
    "Please investigate my account issue",
    "I cannot sign in to my account and need help resetting the password."
  ));
  const ticketId = created.payload.ticket.publicId;
  assert.equal(created.response.status, 201);

  const { payload: availableAgents } = await jsonRequest(baseUrl, "/api/tickets/agents");
  assert.deepEqual(availableAgents.agents, [
    "Alex Johnson", "Sarah Williams", "David Miller", "Emma Wilson"
  ]);
  const assigned = await jsonRequest(baseUrl, `/api/tickets/${ticketId}/assignment`, "PATCH", {
    assignedAgent: "Alex Johnson"
  });
  assert.equal(assigned.payload.ticket.assignedAgent, "Alex Johnson");
  const reassigned = await jsonRequest(baseUrl, `/api/tickets/${ticketId}/assignment`, "PATCH", {
    assignedAgent: "Sarah Williams"
  });
  assert.equal(reassigned.payload.ticket.assignedAgent, "Sarah Williams");
  const invalidAssignment = await jsonRequest(baseUrl, `/api/tickets/${ticketId}/assignment`, "PATCH", {
    assignedAgent: 123
  });
  assert.equal(invalidAssignment.response.status, 400);

  for (const status of ["In Progress", "Waiting for Customer", "Resolved", "Closed", "New"]) {
    const changed = await jsonRequest(baseUrl, `/api/tickets/${ticketId}/status`, "PATCH", {
      status,
      actor: "Sarah Williams"
    });
    assert.equal(changed.response.status, 200);
    assert.equal(changed.payload.ticket.status, status);
  }
  const closed = await jsonRequest(baseUrl, `/api/tickets/${ticketId}/status`, "PATCH", {
    status: "Closed",
    actor: "Sarah Williams"
  });
  assert.equal(closed.payload.ticket.status, "Closed");

  const emptyNote = await jsonRequest(baseUrl, `/api/tickets/${ticketId}/notes`, "POST", {
    note: " ",
    author: "Sarah Williams"
  });
  assert.equal(emptyNote.response.status, 400);
  const note = await jsonRequest(baseUrl, `/api/tickets/${ticketId}/notes`, "POST", {
    note: "Verified the account lock and sent the customer password reset guidance.",
    author: "Sarah Williams"
  });
  assert.equal(note.response.status, 201);

  const details = (await jsonRequest(baseUrl, `/api/tickets/${ticketId}`)).payload.ticket;
  assert.equal(details.emails.length, 1);
  assert.match(details.emails[0].body, /cannot sign in/i);
  assert.ok(details.history.some((entry) => entry.eventType === "email_received"));
  assert.ok(details.history.some((entry) => entry.eventType === "ticket_assigned" && /Alex Johnson to Sarah Williams/.test(entry.description)));
  assert.ok(details.history.some((entry) =>
    entry.eventType === "internal_note" &&
    entry.author === "Sarah Williams" &&
    /password reset guidance/.test(entry.description)
  ));
  assert.ok(details.history.some((entry) => entry.eventType === "ticket_resolved"));
  assert.ok(details.history.some((entry) => entry.eventType === "ticket_closed"));

  const { payload: dashboard } = await jsonRequest(baseUrl, "/api/dashboard/stats");
  assert.equal(dashboard.stats.totalTickets, 1);
  assert.equal(dashboard.stats.closedTickets, 1);
  assert.equal(dashboard.stats.ticketsByAgent.find((agent) => agent.name === "Sarah Williams").count, 1);

  await new Promise((resolve) => server.close(resolve));
  servers.splice(servers.indexOf(server), 1);
  db.close();
  databases.splice(databases.indexOf(db), 1);
  const reopened = createDatabase(databasePath);
  databases.push(reopened);
  const persisted = getTicketById(reopened, details.id);
  assert.equal(persisted.status, "Closed");
  assert.equal(persisted.assignedAgent, "Sarah Williams");
  const persistedHistory = reopened.prepare(`
    SELECT event_type, author, description FROM ticket_history
    WHERE ticket_id = ? AND event_type = 'internal_note'
  `).get(details.id);
  assert.equal(persistedHistory.author, "Sarah Williams");
  assert.match(persistedHistory.description, /password reset guidance/);
});

test("legacy ticket statuses migrate without losing email or history relationships", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "triage-ticket-migration-"));
  temporaryDirectories.push(directory);
  const databasePath = path.join(directory, "legacy-tickets.sqlite");
  const db = createDatabase(databasePath);
  const original = createIngestEmail(db, { isDemo: true })(email(
    "legacy@example.test",
    "Refund is delayed",
    "My refund for order ORD-4441 is still pending. Please check its status."
  ));
  db.pragma("foreign_keys = OFF");
  db.exec(`
    BEGIN;
    CREATE TABLE tickets_legacy (
      id INTEGER PRIMARY KEY AUTOINCREMENT, public_id TEXT UNIQUE, thread_id INTEGER,
      subject TEXT NOT NULL, category TEXT NOT NULL, urgency TEXT NOT NULL, priority TEXT NOT NULL,
      sentiment TEXT NOT NULL, confidence REAL NOT NULL, reasoning_tags_json TEXT NOT NULL,
      issue_summary TEXT NOT NULL, suggested_action TEXT NOT NULL DEFAULT '', customer_name TEXT,
      customer_email TEXT NOT NULL, order_id TEXT,
      status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('New','Open','In Progress','Pending','Resolved','Escalated')),
      workflow_stage TEXT NOT NULL, resolution_note TEXT, assigned_agent TEXT, sla_due_at TEXT NOT NULL,
      sla_status TEXT NOT NULL DEFAULT 'on_track', escalated INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      resolved_at TEXT, FOREIGN KEY (thread_id) REFERENCES email_threads(id) ON DELETE SET NULL
    );
    INSERT INTO tickets_legacy
      SELECT id, public_id, thread_id, subject, category, urgency, priority, sentiment, confidence,
        reasoning_tags_json, issue_summary, suggested_action, customer_name, customer_email, order_id,
        'Pending', workflow_stage, resolution_note, 'Avery Brooks', sla_due_at, sla_status,
        escalated, 1, created_at, updated_at, resolved_at
      FROM tickets;
    DROP TABLE tickets;
    ALTER TABLE tickets_legacy RENAME TO tickets;
    COMMIT;
  `);
  db.close();
  const migrated = createDatabase(databasePath);
  databases.push(migrated);
  const migratedTicket = getTicketById(migrated, original.ticket.id);
  assert.equal(migratedTicket.status, "Waiting for Customer");
  assert.equal(migratedTicket.assignedAgent, "Alex Johnson");
  assert.equal(migrated.prepare("SELECT COUNT(*) AS count FROM emails WHERE ticket_id = ?").get(original.ticket.id).count, 1);
  assert.ok(migrated.prepare(`
    SELECT 1 FROM ticket_history
    WHERE ticket_id = ? AND event_type = 'ticket_assigned'
      AND old_value = 'Avery Brooks' AND new_value = 'Alex Johnson'
  `).get(original.ticket.id));
  assert.equal(migrated.prepare("PRAGMA foreign_key_check").all().length, 0);
});

test("CSV/JSON import validates records and duplicate submissions are idempotent", async () => {
  const { db, baseUrl } = await startTestApp();
  const invalid = await jsonRequest(baseUrl, "/api/emails", "POST", {
    senderEmail: "not-an-email",
    subject: "Invalid",
    body: "Reject this"
  });
  assert.equal(invalid.response.status, 400);

  const form = new FormData();
  form.append("file", new Blob([
    "senderEmail,subject,body,order_id\n" +
    "import@example.test,Refund delayed,My refund has not arrived,ORD-2002\n"
  ], { type: "text/csv" }), "emails.csv");
  const importedResponse = await fetch(`${baseUrl}/api/emails/import`, {
    method: "POST",
    body: form
  });
  const imported = await importedResponse.json();
  assert.equal(importedResponse.status, 201);
  assert.equal(imported.imported, 1);
  assert.equal(imported.results[0].email.orderId, "ORD-2002");
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM emails").get().count, 1);
});

test("SLA approaching, overdue and escalation states are calculated and persisted", async () => {
  const { db, baseUrl } = await startTestApp();
  const created = await jsonRequest(baseUrl, "/api/emails", "POST", email(
    "sla@example.test",
    "Service error affecting production",
    "Production is down. All users are affected immediately."
  ));
  const id = created.payload.ticket.id;
  const approachingAt = Date.now() + 50 * 60000;
  refreshSlaStatuses(db, approachingAt);
  let state = db.prepare("SELECT sla_status, escalated FROM tickets WHERE id = ?").get(id);
  assert.equal(state.sla_status, "approaching");
  assert.equal(state.escalated, 0);

  const dueAt = new Date(Date.now() - 10 * 60000).toISOString();
  db.prepare("UPDATE tickets SET sla_due_at = ? WHERE id = ?").run(dueAt, id);

  refreshSlaStatuses(db);
  state = db.prepare("SELECT sla_status, escalated FROM tickets WHERE id = ?").get(id);
  assert.equal(state.sla_status, "overdue");
  assert.equal(state.escalated, 0);

  const pastEscalation = new Date(Date.now() + 40 * 60000).getTime();
  refreshSlaStatuses(db, pastEscalation);
  state = db.prepare("SELECT sla_status, escalated FROM tickets WHERE id = ?").get(id);
  assert.equal(state.sla_status, "overdue");
  assert.equal(state.escalated, 1);

  db.prepare("UPDATE tickets SET sla_due_at = ? WHERE id = ?")
    .run(new Date(Date.now() - 60 * 60000).toISOString(), id);
  const { payload: analytics } = await jsonRequest(baseUrl, "/api/dashboard/analytics");
  assert.equal(analytics.analytics.sla.overdue, 1);
  assert.equal(analytics.analytics.sla.escalated, 1);
});

test("database records remain after closing and reopening the SQLite file", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "triage-persistence-"));
  temporaryDirectories.push(directory);
  const databasePath = path.join(directory, "persistent.sqlite");
  const firstDb = createDatabase(databasePath);
  firstDb.prepare(`
    INSERT INTO email_threads (subject_normalized, sender_email, category, created_at, updated_at)
    VALUES ('question', 'persist@example.test', 'General Inquiry', ?, ?)
  `).run(new Date().toISOString(), new Date().toISOString());
  firstDb.close();

  const reopened = createDatabase(databasePath);
  databases.push(reopened);
  assert.equal(reopened.prepare("SELECT COUNT(*) AS count FROM email_threads").get().count, 1);
});

test("semantically similar customer emails attach to the existing ticket", async () => {
  const { db, baseUrl } = await startTestApp();
  const original = await jsonRequest(baseUrl, "/api/emails", "POST", email(
    "semantic-refund@example.test",
    "Refund missing for order ORD-9001",
    "I requested a refund for order ORD-9001 because the item was returned, but the money has not reached my account."
  ));
  assert.equal(original.response.status, 201);

  const reworded = await jsonRequest(baseUrl, "/api/emails", "POST", email(
    "semantic-refund@example.test",
    "Reimbursement status for ORD-9001",
    "Please check the reimbursement for ORD-9001; the returned item amount is still missing from my bank."
  ));
  assert.equal(reworded.response.status, 200);
  assert.equal(reworded.payload.duplicate, true);
  assert.equal(reworded.payload.duplicateType, "semantic");
  assert.equal(reworded.payload.ticket.publicId, original.payload.ticket.publicId);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM tickets").get().count, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM emails").get().count, 2);
  const ticket = (await jsonRequest(
    baseUrl, `/api/tickets/${original.payload.ticket.publicId}`
  )).payload.ticket;
  assert.ok(ticket.history.some((entry) =>
    entry.eventType === "email_merged" &&
    /Semantically similar duplicate/.test(entry.description)
  ));

  const differentOrder = await jsonRequest(baseUrl, "/api/emails", "POST", email(
    "semantic-refund@example.test",
    "Confirm refund status for ORD-9002",
    "Please confirm the refund status for order ORD-9002."
  ));
  assert.equal(differentOrder.response.status, 201);
  assert.equal(differentOrder.payload.duplicate, false);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM tickets").get().count, 2);
});

test("personal and Gmail-only tables are removed without deleting support records", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "triage-personal-cleanup-"));
  temporaryDirectories.push(directory);
  const databasePath = path.join(directory, "cleanup.sqlite");
  const firstDb = createDatabase(databasePath);
  createIngestEmail(firstDb)(email(
    "cleanup-support@example.test",
    "Refund status",
    "Please check the refund status for order ORD-9101."
  ));
  firstDb.exec(`
    CREATE TABLE personal_emails (id INTEGER PRIMARY KEY);
    CREATE TABLE personal_tasks (id INTEGER PRIMARY KEY);
    CREATE TABLE gmail_connections (id INTEGER PRIMARY KEY);
    CREATE TABLE gmail_oauth_states (state_hash TEXT PRIMARY KEY);
    CREATE TABLE app_sessions (session_hash TEXT PRIMARY KEY);
    CREATE TABLE ticket_drafts (ticket_id INTEGER PRIMARY KEY);
  `);
  firstDb.close();

  const reopened = createDatabase(databasePath);
  databases.push(reopened);
  assert.equal(reopened.prepare("SELECT COUNT(*) AS count FROM emails").get().count, 1);
  assert.equal(reopened.prepare("SELECT COUNT(*) AS count FROM tickets").get().count, 1);
  const removedTables = reopened.prepare(`
    SELECT name FROM sqlite_master WHERE type = 'table'
      AND name IN (
        'personal_emails', 'personal_tasks', 'gmail_connections',
        'gmail_oauth_states', 'app_sessions', 'ticket_drafts'
      )
  `).all();
  assert.deepEqual(removedTables, []);
});
