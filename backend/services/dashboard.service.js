"use strict";

const { refreshSlaStatuses } = require("./sla.service");
const { getDemoDataStatus } = require("./demo.service");
const { getDemoCustomerName } = require("./email.service");
const { getAgents } = require("./ticket.service");

const EMAIL_CATEGORIES = [
  "Payment", "Shopping", "Orders", "Delivery", "Refunds",
  "Account Issues", "Technical Support", "General Enquiries", "Spam"
];

function getDashboardStats(db) {
  refreshSlaStatuses(db);
  const totals = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM emails) AS totalEmails,
      (SELECT COUNT(*) FROM emails WHERE processing_status = 'review_needed') AS unprocessedEmails,
      COUNT(*) AS totalTickets,
      COALESCE(SUM(CASE WHEN status = 'New' THEN 1 ELSE 0 END), 0) AS newTickets,
      COALESCE(SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END), 0) AS inProgressTickets,
      COALESCE(SUM(CASE WHEN status = 'Waiting for Customer' THEN 1 ELSE 0 END), 0) AS waitingForCustomerTickets,
      COALESCE(SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END), 0) AS resolvedTickets,
      COALESCE(SUM(CASE WHEN status = 'Closed' THEN 1 ELSE 0 END), 0) AS closedTickets,
      COALESCE(SUM(CASE WHEN status NOT IN ('Resolved', 'Closed') THEN 1 ELSE 0 END), 0) AS openTickets,
      COALESCE(SUM(CASE WHEN priority IN ('Critical', 'High') AND status NOT IN ('Resolved', 'Closed') THEN 1 ELSE 0 END), 0) AS urgentTickets,
      COALESCE(SUM(CASE WHEN priority IN ('Critical', 'High') AND status NOT IN ('Resolved', 'Closed') THEN 1 ELSE 0 END), 0) AS highPriorityTickets,
      COALESCE(SUM(CASE WHEN sla_status = 'overdue' AND status NOT IN ('Resolved', 'Closed') THEN 1 ELSE 0 END), 0) AS overdueTickets,
      COALESCE(SUM(CASE WHEN escalated = 1 AND status NOT IN ('Resolved', 'Closed') THEN 1 ELSE 0 END), 0) AS escalatedTickets,
      COALESCE(SUM(CASE
        WHEN (status IN ('Resolved', 'Closed') AND resolved_at <= sla_due_at)
          OR (status NOT IN ('Resolved', 'Closed') AND sla_status != 'overdue')
        THEN 1 ELSE 0 END), 0) AS slaCompliantTickets
    FROM tickets
  `).get();
  const agentCounts = db.prepare(`
    SELECT assigned_agent AS name, COUNT(*) AS count
    FROM tickets WHERE assigned_agent IS NOT NULL
    GROUP BY assigned_agent
  `).all();
  const countsByAgent = new Map(agentCounts.map((row) => [row.name, row.count]));
  const ticketsByAgent = getAgents(db).map((name) => ({
    name,
    count: countsByAgent.get(name) || 0
  }));
  const emailCategoryRows = db.prepare(`
    SELECT category AS name, COUNT(*) AS count
    FROM emails GROUP BY category ORDER BY category
  `).all();
  const categoryCounts = Object.fromEntries(EMAIL_CATEGORIES.map((category) => [category, 0]));
  emailCategoryRows.forEach((row) => {
    categoryCounts[row.name] = row.count;
  });
  const emailCategoryDistribution = EMAIL_CATEGORIES.map((name) => ({
    name,
    count: categoryCounts[name]
  }));
  const highPriorityEmails = db.prepare(`
    SELECT COUNT(*) AS count
    FROM emails e
    LEFT JOIN tickets t ON t.id = e.ticket_id
    WHERE COALESCE(t.priority, e.urgency) IN ('Critical', 'High')
  `).get().count;
  const priorityRows = db.prepare(`
    SELECT priority AS name, COUNT(*) AS count
    FROM tickets GROUP BY priority
    ORDER BY CASE priority
      WHEN 'Critical' THEN 4 WHEN 'High' THEN 3 WHEN 'Medium' THEN 2 ELSE 1 END DESC
  `).all();
  const sentimentRows = db.prepare(`
    SELECT sentiment AS name, COUNT(*) AS count
    FROM emails GROUP BY sentiment
    ORDER BY CASE sentiment
      WHEN 'Frustrated' THEN 4 WHEN 'Negative' THEN 3 WHEN 'Neutral' THEN 2 ELSE 1 END DESC
  `).all();
  const recentActivity = db.prepare(`
    SELECT e.id, e.sender, e.sender_email AS customerEmail, e.customer_name,
      t.customer_name AS ticket_customer_name,
      e.subject, e.category, e.sentiment, e.received_at AS receivedAt,
      e.is_demo AS isDemo, e.processing_status AS processingStatus,
      t.public_id AS ticketId, t.status AS ticketStatus, t.priority
    FROM emails e
    LEFT JOIN tickets t ON t.id = e.ticket_id
    ORDER BY e.received_at DESC, e.id DESC
    LIMIT 8
  `).all().map((row) => ({
    id: row.id,
    customerName: getDemoCustomerName({
      customer_name: row.customer_name,
      ticket_customer_name: row.ticket_customer_name,
      is_demo: row.isDemo,
      sender: row.sender,
      customer_email: row.customerEmail
    }) || row.sender || row.customerEmail,
    customerEmail: row.customerEmail,
    subject: row.subject,
    category: row.category,
    sentiment: row.sentiment,
    receivedAt: row.receivedAt,
    isDemo: Boolean(row.isDemo),
    processingStatus: row.processingStatus,
    ticketId: row.ticketId,
    ticketStatus: row.ticketStatus,
    priority: row.priority
  }));
  const recentTicketActivity = db.prepare(`
    SELECT id, public_id AS ticketId, customer_name, customer_email AS customerEmail,
      subject, status, priority, updated_at AS updatedAt, is_demo AS isSample
    FROM tickets
    ORDER BY updated_at DESC, id DESC
    LIMIT 8
  `).all().map((row) => ({
    id: row.id,
    ticketId: row.ticketId,
    customerName: getDemoCustomerName({
      customer_name: row.customer_name,
      is_demo: row.isSample,
      customer_email: row.customerEmail
    }) || row.customerName || row.customerEmail,
    customerEmail: row.customerEmail,
    subject: row.subject,
    status: row.status,
    priority: row.priority,
    updatedAt: row.updatedAt,
    isSample: Boolean(row.isSample)
  }));
  const slaComplianceRate = totals.totalTickets
    ? Math.round((totals.slaCompliantTickets / totals.totalTickets) * 100)
    : 100;
  const demoData = getDemoDataStatus(db);

  return {
    ...totals,
    highPriorityEmails,
    pendingTickets: totals.openTickets,
    ticketsByAgent,
    categoryCounts,
    categoryDistribution: emailCategoryDistribution,
    emailCategoryDistribution,
    sentimentDistribution: sentimentRows,
    priorityDistribution: priorityRows,
    slaCompliance: {
      percentage: slaComplianceRate,
      compliantTickets: totals.slaCompliantTickets,
      totalTickets: totals.totalTickets
    },
    recentActivity,
    recentEmails: recentActivity,
    recentTicketActivity,
    demoData
  };
}

function getDashboardAnalytics(db) {
  refreshSlaStatuses(db);
  const categoryDistribution = db.prepare(`
    SELECT category AS name, COUNT(*) AS count
    FROM emails
    GROUP BY category
    ORDER BY category
  `).all();
  const sentimentDistribution = db.prepare(`
    SELECT sentiment AS name, COUNT(*) AS count
    FROM emails
    GROUP BY sentiment
    ORDER BY sentiment
  `).all();
  const dailyVolume = db.prepare(`
    SELECT date(received_at) AS date, COUNT(*) AS count
    FROM emails
    WHERE received_at >= datetime('now', '-13 days')
    GROUP BY date(received_at)
    ORDER BY date
  `).all();
  const frustration = db.prepare(`
    SELECT COUNT(DISTINCT sender_email) AS customers
    FROM emails
    WHERE received_at >= datetime('now', '-30 days')
      AND sentiment IN ('Negative', 'Frustrated')
  `).get();
  const sla = db.prepare(`
    SELECT
      SUM(CASE WHEN sla_status = 'approaching' AND status NOT IN ('Resolved', 'Closed') THEN 1 ELSE 0 END) AS approaching,
      SUM(CASE WHEN sla_status = 'overdue' AND status NOT IN ('Resolved', 'Closed') THEN 1 ELSE 0 END) AS overdue,
      SUM(CASE WHEN escalated = 1 AND status NOT IN ('Resolved', 'Closed') THEN 1 ELSE 0 END) AS escalated
    FROM tickets
  `).get();

  return {
    categoryDistribution,
    sentimentDistribution,
    dailyVolume,
    frustratedCustomers: frustration.customers,
    sla
  };
}

module.exports = { getDashboardStats, getDashboardAnalytics };
