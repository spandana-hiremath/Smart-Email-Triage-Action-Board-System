"use strict";

const { jaccardSimilarity } = require("../utils/similarity");
const { requireTicket } = require("./email.service");
const { refreshSlaStatuses } = require("./sla.service");

function getFrustrationRisk(db, ticket) {
  const cutoff = new Date(Date.now() - 30 * 86400000).toISOString();
  const row = db.prepare(`
    SELECT COUNT(*) AS count
    FROM emails
    WHERE lower(sender_email) = lower(?)
      AND received_at >= ?
      AND sentiment IN ('Negative', 'Frustrated')
  `).get(ticket.customer_email, cutoff);
  const count = row.count;

  if (ticket.sentiment === "Frustrated" || count >= 3) {
    return {
      level: "high",
      negativeMessageCount: count,
      reason: ticket.sentiment === "Frustrated"
        ? "The latest message contains explicit frustration language."
        : "The customer has sent multiple negative messages in the last 30 days."
    };
  }
  if (count >= 2) {
    return {
      level: "medium",
      negativeMessageCount: count,
      reason: "Several negative messages from this customer were recorded recently."
    };
  }
  return {
    level: "low",
    negativeMessageCount: count,
    reason: "No repeated negative-message pattern detected."
  };
}

function getSimilarResolvedTickets(db, id) {
  const current = requireTicket(db, id);
  const candidates = db.prepare(`
    SELECT id, public_id, subject, category, priority, issue_summary,
      resolution_note, updated_at
    FROM tickets
    WHERE status = 'Resolved' AND category = ? AND id != ?
    ORDER BY updated_at DESC
    LIMIT 100
  `).all(current.category, current.id);

  return candidates.map((candidate) => {
    const subjectScore = jaccardSimilarity(current.subject, candidate.subject);
    const summaryScore = jaccardSimilarity(current.issue_summary, candidate.issue_summary);
    return {
      publicId: candidate.public_id,
      subject: candidate.subject,
      category: candidate.category,
      priority: candidate.priority,
      resolution: candidate.resolution_note || "No resolution note was saved; review the ticket history.",
      similarity: Math.round(Math.max(subjectScore, summaryScore) * 100) / 100
    };
  })
    .filter((candidate) => candidate.similarity >= 0.2)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 3);
}

function createReplySuggestion(ticket) {
  const greeting = ticket.customer_name ? `Hello ${ticket.customer_name}` : "Hello";
  const empathy = ticket.sentiment === "Frustrated" || ticket.sentiment === "Negative"
    ? "We understand this has been frustrating, and we appreciate you bringing it to our attention. "
    : "Thank you for contacting our support team. ";

  const nextStepByCategory = {
    Payment: "Our support team will verify the transaction and confirm the payment status or next steps.",
    Shopping: "Our support team will check the product information and help with your shopping question.",
    Orders: "Our support team will verify the order and review the requested order update.",
    Delivery: "Our support team will check the carrier details and share a verified delivery update.",
    Refunds: "Our support team will review the return and refund status and confirm the expected timeline.",
    "Account Issues": "Our support team will help restore account access after verifying your details securely.",
    "Technical Support": "Our support team will investigate the technical issue and share troubleshooting steps.",
    "General Enquiries": "Our support team will review your question and provide a clear response.",
    Spam: "This message was classified as potentially unwanted, so no customer reply is recommended."
  };

  const orderContext = ticket.order_id
    ? ` We noted the reference ${ticket.order_id}.`
    : "";
  const body = ticket.category === "Spam"
    ? "No reply is recommended for a message classified as spam."
    : `${empathy}We have recorded your message about "${ticket.subject}". ${nextStepByCategory[ticket.category]}${orderContext}\n\nIf there is any additional context you would like us to consider, please reply to this message.`;

  return {
    suggestion: `${greeting},\n\n${body}\n\nBest,\nSupport Team`,
    mode: "local-rule-based",
    disclaimer: "Local rule-based draft only. It is not AI-generated, has not been sent, and must be reviewed and approved by an agent."
  };
}

function getEscalationRecommendation(ticket, frustrationRisk) {
  if (ticket.escalated || ticket.status === "Escalated") {
    return {
      level: "immediate",
      recommendation: "The configured SLA escalation threshold has been crossed. Notify the support lead and send the customer a verified status update."
    };
  }
  if (ticket.sla_status === "overdue") {
    return {
      level: "urgent",
      recommendation: "The SLA is breached. Prioritize an agent response and review whether a supervisor escalation is needed."
    };
  }
  if (ticket.sla_status === "approaching" || frustrationRisk.level === "high") {
    return {
      level: "review",
      recommendation: "Review this case before the deadline and consider a proactive customer update."
    };
  }
  return {
    level: "none",
    recommendation: "No escalation is recommended by the current SLA and frustration rules."
  };
}

function getTicketInsights(db, id) {
  refreshSlaStatuses(db);
  const ticket = requireTicket(db, id);
  const frustrationRisk = getFrustrationRisk(db, ticket);
  return {
    frustrationRisk,
    recommendations: getSimilarResolvedTickets(db, id),
    escalationRecommendation: getEscalationRecommendation(ticket, frustrationRisk)
  };
}

module.exports = {
  getFrustrationRisk,
  getSimilarResolvedTickets,
  createReplySuggestion,
  getEscalationRecommendation,
  getTicketInsights
};
